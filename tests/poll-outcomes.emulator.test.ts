import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createHash, randomUUID } from 'node:crypto';
import { initializeApp, deleteApp, type App } from 'firebase-admin/app';
import { getFirestore, type Firestore } from 'firebase-admin/firestore';
import { adminPayloadOf } from '@/lib/firebase/adminDb';

const state = vi.hoisted(() => ({ db: null as unknown }));
vi.mock('@/lib/firebase/admin', () => ({
  adminDb: () => {
    if (process.env.RUN_FIREBASE_RULES_TESTS !== '1' || process.env.FIRESTORE_EMULATOR_HOST !== '127.0.0.1:8080') throw new Error('Local demo Firestore emulator required.');
    return state.db;
  },
  adminAuth: () => ({ getUser: async (uid: string) => ({ uid, email: 'owner@example.test' }), listUsers: async () => ({ users: [] }) }),
}));
import { pollEventId } from '@/lib/poll-outcomes';
import { POST as deadlineJob } from '@/app/api/cron/poll-results/route';
import { POST as legacyBooking } from '@/app/api/polls/[id]/book/route';
import { POST as tieAnswer } from '@/app/api/automation/owner-questions/[id]/events/route';
import { ballotDocId, savePollBallot } from '@/lib/poll-ballots';

// Run alone via firebase emulators:exec --project demo-gayiclub --only firestore.
// No blanket collection deletion: every fixture has a unique ID and exact cleanup.
describe.skipIf(process.env.RUN_FIREBASE_RULES_TESTS !== '1')('real Firestore concurrency at retired ranked poll entry points', () => {
  const prefix = `poll-concurrency-${randomUUID()}`;
  const ownerUid = `${prefix}-owner`;
  const member = `${prefix}-member`;
  const deadline = new Date('2035-09-11T22:00:00Z');
  const beforeDeadline = new Date('2035-09-11T21:59:59Z');
  const afterDeadline = new Date('2035-09-11T22:00:01Z');
  const pollIds: string[] = [];
  let app: App;
  let db: Firestore;
  let previousConfig: FirebaseFirestore.DocumentData | undefined;
  beforeAll(async () => {
    if (process.env.FIRESTORE_EMULATOR_HOST !== '127.0.0.1:8080') throw new Error('Refusing tests outside the loopback Firestore emulator.');
    app = initializeApp({ projectId: 'demo-gayiclub' }, prefix);
    // The scheduler scans entire collections. Keep historical fixtures isolated from other suites.
    db = getFirestore(app, `archived-${randomUUID().slice(0, 8)}`);
    state.db = db;
    vi.stubEnv('CRON_SECRET', prefix);
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(afterDeadline);
    const config = db.collection('meeting_automation_config').doc('default');
    previousConfig = (await config.get()).data();
    await config.set({ ownerUid, defaultMeetingTime: '19:00', defaultMeetingLocation: 'Emulator test venue' });
  });
  afterAll(async () => {
    vi.unstubAllEnvs();
    vi.useRealTimers();
    if (!db) return;
    for (const pollId of pollIds) {
      for (const collection of ['meeting_poll_options', 'meeting_poll_ballots', 'meeting_poll_votes']) {
        const docs = await db.collection(collection).where('poll_id', '==', pollId).get();
        await Promise.all(docs.docs.map(doc => doc.ref.delete()));
      }
      const decision = db.collection('poll_owner_decisions').doc(`tie-${pollId}`);
      const ledger = await decision.collection('events').get();
      await Promise.all(ledger.docs.map(doc => doc.ref.delete()));
      await Promise.all([
        db.collection('meeting_polls').doc(pollId).delete(), db.collection('events').doc(pollEventId(pollId)).delete(), decision.delete(),
        db.collection('email_reminders').doc(`poll-report-${createHash('sha256').update(pollId).digest('hex')}`).delete(),
      ]);
    }
    const config = db.collection('meeting_automation_config').doc('default');
    if (previousConfig) await config.set(previousConfig); else await config.delete();
    await db.terminate();
    await deleteApp(app);
  });

  async function seed(name: string, tie = false) {
    const pollId = `${prefix}-${name}`;
    pollIds.push(pollId);
    const a = `${pollId}-a`, b = `${pollId}-b`;
    const batch = db.batch();
    batch.set(db.collection('meeting_polls').doc(pollId), adminPayloadOf({ title: `Concurrency ${name}`, status: 'open', auto_schedule: true, date_only: true, closes_at: deadline.toISOString(), created_at: beforeDeadline.toISOString(), event_id: null, ballot_revision: 0 }));
    for (const [index, id] of [a, b].entries()) batch.set(db.collection('meeting_poll_options').doc(id), { poll_id: pollId, option_datetime: `2035-09-${index ? '20' : '19'}T16:00:00Z`, date_only: true, label: index ? 'September 20' : 'September 19', sort_order: index });
    batch.set(db.collection('meeting_poll_ballots').doc(ballotDocId(pollId, member)), adminPayloadOf({ poll_id: pollId, user_id: member, available_option_ids: [a, b], unavailable_option_ids: [], created_at: beforeDeadline.toISOString(), updated_at: beforeDeadline.toISOString() }));
    batch.set(db.collection('meeting_poll_votes').doc(`${pollId}-legacy-vote`), { poll_id: pollId, user_id: member, option_id: a, rank: 1 });
    if (tie) batch.set(db.collection('meeting_poll_ballots').doc(ballotDocId(pollId, `${member}-two`)), adminPayloadOf({ poll_id: pollId, user_id: `${member}-two`, available_option_ids: [b, a], unavailable_option_ids: [], created_at: beforeDeadline.toISOString(), updated_at: beforeDeadline.toISOString() }));
    await batch.commit();
    return { pollId, a, b };
  }

  async function snapshot() {
    // Compare every root collection (including bookable events and queued mail) and the tie callback ledger.
    // The update timestamp detects rewrites that happen to produce identical contents.
    const roots = await db.listCollections();
    const ledgers = pollIds.map(id => db.collection('poll_owner_decisions').doc(`tie-${id}`).collection('events'));
    const values = await Promise.all([...roots, ...ledgers].map(async collection =>
      (await collection.get()).docs.map(doc => ({ path: doc.ref.path, data: doc.data(), updateTime: doc.updateTime })),
    ));
    return values.flat().sort((a, b) => a.path.localeCompare(b.path));
  }

  async function tick() {
    const result = await deadlineJob(new Request('http://localhost/api/cron/poll-results', {
      method: 'POST', headers: { authorization: `Bearer ${prefix}` },
    }));
    expect(result.status).toBe(200);
    expect(await result.json()).toMatchObject({ datePicking: {
      errors: [], started: [], resumedInvites: 0,
      closes: { closed: 0, booked: 0, bookingEmailsQueued: 0, failures: [] },
    } });
  }

  it('simultaneous deadline jobs preserve ranked ballots and create no meeting or owner report', async () => {
    await seed('finalize');
    const before = await snapshot();
    await Promise.all(Array.from({ length: 6 }, tick));
    expect(await snapshot()).toEqual(before);
    expect((await db.collection('events').get()).empty).toBe(true);
    expect((await db.collection('email_reminders').get()).empty).toBe(true);
  }, 60000);

  it('rejects a last-second ranked ballot racing the deadline job and keeps the previous answer intact', async () => {
    const { pollId, a, b } = await seed('ballot-race');
    const before = await snapshot();
    await Promise.all([
      expect(savePollBallot(pollId, member, { availableOptionIds: [b], unavailableOptionIds: [a] }, beforeDeadline)).rejects.toMatchObject({ status: 410 }),
      tick(),
    ]);
    const ballot = await db.collection('meeting_poll_ballots').doc(ballotDocId(pollId, member)).get();
    expect(ballot.data()).toMatchObject({ available_option_ids: [a, b], unavailable_option_ids: [] });
    expect(await snapshot()).toEqual(before);
  }, 60000);

  it('rejects concurrent duplicate tie callbacks and owner booking for a previously issued tie question', async () => {
    const { pollId, a, b } = await seed('tie-race', true);
    const id = `tie-${pollId}`;
    const queryId = `hq_auto_${createHash('sha256').update(`gayiclub:${id}`).digest('hex').slice(0, 32)}`;
    const decision = db.collection('poll_owner_decisions').doc(id);
    await decision.set({ pollId, title: 'Tied dates', state: 'awaiting_owner', ownerUid, queryId,
      choices: [{ optionId: a, label: 'September 19' }, { optionId: b, label: 'September 20' }],
      reportText: 'Tied dates', expiresAt: '2035-09-18T00:00:00.000Z' });
    await decision.collection('events').doc('issued').set({ type: 'question_sent', receivedAt: beforeDeadline.toISOString() });
    await db.collection('meeting_polls').doc(pollId).update({ status: 'closed', result_status: 'awaiting_tie_break' });
    const before = await snapshot();
    const body = { type: 'answered', eventId: `${prefix}-answer`, queryId, answers: { winning_date: 'September 19' } };
    const replay = () => tieAnswer(new Request(`http://localhost/api/automation/owner-questions/${id}/events`, {
      method: 'POST', body: JSON.stringify(body),
    }));
    const responses = await Promise.all([
      replay(), replay(), legacyBooking(new Request(`http://localhost/api/polls/${pollId}/book`, {
        method: 'POST', body: JSON.stringify({ optionId: b }),
      })),
    ]);
    expect(responses.map(response => response.status)).toEqual([410, 410, 410]);
    expect((await decision.collection('events').get()).size).toBe(1);
    expect((await decision.get()).get('state')).toBe('awaiting_owner');
    expect(await snapshot()).toEqual(before);
  }, 60000);
});
