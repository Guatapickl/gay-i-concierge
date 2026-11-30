import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { randomInt, randomUUID } from 'node:crypto';
import { initializeApp, deleteApp, type App } from 'firebase-admin/app';
import { getFirestore, type Firestore } from 'firebase-admin/firestore';

const state = vi.hoisted(() => ({ db: null as unknown, callbacks: 0, transactions: 0 }));
vi.mock('@/lib/firebase/admin', () => ({
  adminDb: () => {
    if (process.env.RUN_FIREBASE_RULES_TESTS !== '1' || process.env.FIRESTORE_EMULATOR_HOST !== '127.0.0.1:8080') throw new Error('Local demo Firestore emulator required.');
    return state.db;
  },
}));
import { ballotDocId, savePollBallot } from '@/lib/poll-ballots';
import { datePickingInviteQueueId, openDatePicking, queueDatePickingInvites, readDatePickingAnswers } from '@/lib/date-picking';
import { datePickingOptionId, datePickingPollId, monthDays } from '@/lib/date-picking-days';
import type { Auth } from 'firebase-admin/auth';

// Run alone via firebase emulators:exec --project demo-gayiclub --only firestore.
// No blanket collection deletion: every fixture has a unique ID and exact cleanup.
describe.skipIf(process.env.RUN_FIREBASE_RULES_TESTS !== '1')('real Firestore date picking concurrency', () => {
  const run = randomUUID();
  // Each test takes its own far-future month so reruns and parallel files never share a cycle.
  const baseYear = 2400 + randomInt(0, 500);
  let monthIndex = 0;
  const meetingIds: string[] = [];
  const pollIds: string[] = [];
  const queueIds: string[] = [];
  let app: App;
  let db: Firestore;

  beforeAll(async () => {
    if (process.env.FIRESTORE_EMULATOR_HOST !== '127.0.0.1:8080') throw new Error('Refusing tests outside the loopback Firestore emulator.');
    app = initializeApp({ projectId: 'demo-gayiclub' }, `date-picking-${run}`);
    db = getFirestore(app);
    // Count transaction callback runs (retries included) while keeping real SDK behavior.
    state.db = new Proxy(db, {
      get(target, key) {
        if (key === 'runTransaction') return (callback: (tx: FirebaseFirestore.Transaction) => Promise<unknown>) => {
          state.transactions++;
          return target.runTransaction(tx => { state.callbacks++; return callback(tx); });
        };
        const value = Reflect.get(target, key);
        return typeof value === 'function' ? value.bind(target) : value;
      },
    });
  });
  afterAll(async () => {
    if (!db) return;
    await Promise.all(meetingIds.map(id => db.collection('events').doc(id).delete()));
    for (const pollId of pollIds) {
      for (const collection of ['meeting_poll_options', 'meeting_poll_ballots']) {
        const docs = await db.collection(collection).where('poll_id', '==', pollId).get();
        await Promise.all(docs.docs.map(doc => doc.ref.delete()));
      }
      await db.collection('meeting_polls').doc(pollId).delete();
    }
    await Promise.all(queueIds.map(id => db.collection('email_reminders').doc(id).delete()));
    await db.terminate();
    await deleteApp(app);
  });

  async function nextMonth() {
    const month = `${baseYear}-${String(++monthIndex).padStart(2, '0')}`;
    pollIds.push(datePickingPollId(month));
    // Distinct meetings establish the cycle and its closing date.
    const meeting = new Date(Date.UTC(baseYear, monthIndex - 2, 15, 23));
    const openedAt = new Date(Date.UTC(baseYear, monthIndex - 2, 10, 15));
    const id = `${run}-${month}`;
    const openerId = id + '-opener';
    meetingIds.push(id, openerId);
    await db.collection('events').doc(openerId).set({ event_datetime: openedAt });
    await db.collection('events').doc(id).set({ event_datetime: meeting });
    return { month, pollId: datePickingPollId(month), openedAt, during: new Date(Date.UTC(baseYear, monthIndex - 2, 12)), after: new Date(Date.UTC(baseYear, monthIndex - 2, 17)) };
  }
  const ballotOf = async (pollId: string, userId: string) => (await db.collection('meeting_poll_ballots').doc(ballotDocId(pollId, userId)).get()).data();

  it('simultaneous starts create one cycle', async () => {
    const { month, pollId, openedAt } = await nextMonth();
    const results = await Promise.all(Array.from({ length: 5 }, (_, i) => openDatePicking(db, { month, openedAt, createdBy: `starter-${i}` })));
    expect(results.filter(r => r.created)).toHaveLength(1);
    expect(new Set(results.map(r => r.closesAt)).size).toBe(1);
    const options = await db.collection('meeting_poll_options').where('poll_id', '==', pollId).get();
    expect(options.size).toBe(monthDays(month).length);
    expect((await db.collection('meeting_polls').doc(pollId).get()).data()).toMatchObject({ kind: 'date_picking', auto_schedule: false, ballot_revision: 0 });
  }, 60000);

  it('simultaneous saves from one member leave one whole ballot', async () => {
    const { month, pollId, openedAt, during } = await nextMonth();
    const { days } = await openDatePicking(db, { month, openedAt, createdBy: null });
    const ids = days.map(date => datePickingOptionId(pollId, date));
    // Six different answers at once: answer i marks day i unavailable and the three days after it preferred.
    const inputs = Array.from({ length: 6 }, (_, i) => ({ unavailableOptionIds: [ids[i]], preferredOptionIds: ids.slice(i + 1, i + 4) }));
    const before = { transactions: state.transactions, callbacks: state.callbacks };
    const results = await Promise.all(inputs.map(input => savePollBallot(pollId, 'member', input, during)));
    expect(results).toEqual(Array(6).fill({ ok: true }));
    expect(state.transactions - before.transactions).toBe(6);

    const ballots = await db.collection('meeting_poll_ballots').where('poll_id', '==', pollId).get();
    expect(ballots.size).toBe(1);
    const stored = ballots.docs[0].data();
    const winner = inputs.find(input => JSON.stringify(input.unavailableOptionIds) === JSON.stringify(stored.unavailable_option_ids));
    expect(winner).toBeDefined();
    expect(stored.preferred_option_ids).toEqual(winner!.preferredOptionIds);
    expect(stored.available_option_ids).toEqual(ids.filter(id => id !== winner!.unavailableOptionIds[0]));
    // Every save was applied in turn: the poll counted all six.
    expect((await db.collection('meeting_polls').doc(pollId).get()).data()!.ballot_revision).toBe(6);
  }, 60000);

  it('simultaneous saves from different members are all kept', async () => {
    const { month, pollId, openedAt, during } = await nextMonth();
    const { days } = await openDatePicking(db, { month, openedAt, createdBy: null });
    const ids = days.map(date => datePickingOptionId(pollId, date));
    const members = Array.from({ length: 5 }, (_, i) => `member-${i}`);
    await Promise.all(members.map((member, i) => savePollBallot(pollId, member, { unavailableOptionIds: [ids[i]], preferredOptionIds: [ids[i + 10]] }, during)));
    for (const [i, member] of members.entries()) {
      expect(await ballotOf(pollId, member)).toMatchObject({ user_id: member, unavailable_option_ids: [ids[i]], preferred_option_ids: [ids[i + 10]] });
    }
    expect((await db.collection('meeting_polls').doc(pollId).get()).data()!.ballot_revision).toBe(5);

    // The organizer read: five answered, the sixth roster member has no answer and is counted nowhere.
    const auth = { listUsers: async () => ({ users: [...members, 'silent'].map(uid => ({ uid, email: `${uid}@example.test` })) }) } as unknown as Auth;
    const answers = await readDatePickingAnswers(db, auth, pollId, during);
    expect(answers).toMatchObject({ answered: 5, noAnswer: 1, open: true });
    expect(answers.members.find(m => m.userId === 'silent')).toEqual({ userId: 'silent', answer: 'no_answer', savedAt: null, preferredDates: [], unavailableDates: [] });
    expect(answers.days[0]).toMatchObject({ unavailable: 1, available: 4, preferred: 0 });
    expect(answers.days[10]).toMatchObject({ unavailable: 0, available: 5, preferred: 1 });
  }, 60000);

  it('a second save replaces the first and a save after closing is refused', async () => {
    const { month, pollId, openedAt, during, after } = await nextMonth();
    const { days } = await openDatePicking(db, { month, openedAt, createdBy: null });
    const ids = days.map(date => datePickingOptionId(pollId, date));
    await savePollBallot(pollId, 'member', { unavailableOptionIds: [ids[0]], preferredOptionIds: ids.slice(1) }, during);
    expect((await ballotOf(pollId, 'member'))!.preferred_option_ids).toHaveLength(ids.length - 1);
    await savePollBallot(pollId, 'member', { unavailableOptionIds: [ids[5]], preferredOptionIds: [ids[6]] }, new Date(during.getTime() + 60_000));
    const second = await ballotOf(pollId, 'member');
    expect(second).toMatchObject({ unavailable_option_ids: [ids[5]], preferred_option_ids: [ids[6]] });
    expect(second!.created_at.toMillis()).toBe(during.getTime());
    await expect(savePollBallot(pollId, 'member', { unavailableOptionIds: [], preferredOptionIds: [] }, after)).rejects.toMatchObject({ status: 409 });
    await expect(savePollBallot(pollId, 'late', { unavailableOptionIds: [], preferredOptionIds: [] }, after)).rejects.toMatchObject({ status: 409 });
    expect(await ballotOf(pollId, 'member')).toEqual(second);
    expect(await ballotOf(pollId, 'late')).toBeUndefined();
  }, 60000);

  it('simultaneous invitation requests queue one row per address', async () => {
    const { month, pollId, openedAt } = await nextMonth();
    const { closesAt } = await openDatePicking(db, { month, openedAt, createdBy: null });
    const email = `inbox-${run}@example.test`;
    queueIds.push(datePickingInviteQueueId(pollId, email));
    const results = await Promise.all(Array.from({ length: 5 }, () => queueDatePickingInvites(db, { id: pollId, target_month: month, closes_at: closesAt }, [{ email, user_id: null }])));
    expect(results.reduce((sum, r) => sum + r.queued, 0)).toBe(1);
    const rows = await db.collection('email_reminders').where('poll_id', '==', pollId).get();
    expect(rows.size).toBe(1);
    expect(rows.docs[0].data()).toMatchObject({ kind: 'date_picking_invite', recipient_email: email, status: 'pending' });
  }, 60000);
});
