import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import { initializeApp, deleteApp, type App } from 'firebase-admin/app';
import { getFirestore, type Firestore } from 'firebase-admin/firestore';
import type { Auth } from 'firebase-admin/auth';
import { FakeAdminAuth } from './_fakeAdminDb';

const state = vi.hoisted(() => ({ db: null as unknown }));
vi.mock('@/lib/firebase/admin', () => ({
  adminDb: () => {
    if (process.env.RUN_FIREBASE_RULES_TESTS !== '1' || process.env.FIRESTORE_EMULATOR_HOST !== '127.0.0.1:8080') throw new Error('Local demo Firestore emulator required.');
    return state.db;
  },
}));
import { savePollBallot } from '@/lib/poll-ballots';
import { datePickingOptionId } from '@/lib/date-picking-days';
import { runDatePicking } from '@/lib/date-picking-organizer';
import { pollEventId } from '@/lib/poll-outcomes';

// Run via: firebase emulators:exec --project demo-gayiclub --only firestore
//   "RUN_FIREBASE_RULES_TESTS=1 npx vitest run tests/date-picking-organizer.emulator.test.ts"
// The scheduler reads every meeting and every cycle, so this file uses its own
// emulator database (unique per run) and never sees another test's fixtures.
describe.skipIf(process.env.RUN_FIREBASE_RULES_TESTS !== '1')('real Firestore: date picking starts itself, reminds, ranks and books', () => {
  const run = randomUUID();
  let app: App;
  let db: Firestore;
  const POLL = 'date-picking-2027-01';
  const day = (n: number) => datePickingOptionId(POLL, `2027-01-${String(n).padStart(2, '0')}`);
  const auth = new FakeAdminAuth([
    { uid: 'robert', email: 'organizer@example.test', displayName: 'Robert' },
    { uid: 'ana', email: 'ana@example.test', displayName: 'Ana' },
    { uid: 'ben', email: 'ben@example.test', displayName: 'Ben' },
    { uid: 'cy', email: 'cy@example.test', displayName: 'Cy' },
  ]) as unknown as Auth;

  beforeAll(async () => {
    if (process.env.FIRESTORE_EMULATOR_HOST !== '127.0.0.1:8080') throw new Error('Refusing tests outside the loopback Firestore emulator.');
    app = initializeApp({ projectId: 'demo-gayiclub' }, `date-picking-organizer-${run}`);
    db = getFirestore(app, `organizer-${run.slice(0, 8)}`);
    state.db = db;
    await db.collection('events').doc('test-meeting').set({ title: 'Gay I Club Meeting', event_datetime: new Date('2026-12-13T23:30:00.000Z'), location: 'Test room' });
    await db.collection('meeting_automation_config').doc('default').set({ enabled: false, ownerUid: 'robert', defaultMeetingTime: '18:30', defaultMeetingLocation: 'Test room' });
  });
  afterAll(async () => {
    if (!db) return;
    await db.terminate();
    await deleteApp(app);
  });

  it('a test meeting whose end has passed opens one cycle, even with five scheduler runs at once', async () => {
    const at = new Date('2026-12-14T01:35:00Z');
    const runs = await Promise.all(Array.from({ length: 5 }, () => runDatePicking(db, auth, at)));
    expect(runs.flatMap(r => r.errors)).toEqual([]);
    expect(runs.flatMap(r => r.started).filter(s => s.created)).toHaveLength(1);
    const polls = await db.collection('meeting_polls').get();
    expect(polls.docs.map(d => d.id)).toEqual([POLL]);
    const invites = await db.collection('email_reminders').where('kind', '==', 'date_picking_invite').get();
    expect(invites.docs.map(d => d.data().recipient_email).sort()).toEqual(['ana@example.test', 'ben@example.test', 'cy@example.test', 'organizer@example.test']);
    // Running again later creates nothing more.
    const again = await runDatePicking(db, auth, new Date('2026-12-14T02:00:00Z'));
    expect(again.started).toEqual([]);
    expect((await db.collection('meeting_polls').get()).size).toBe(1);
    expect((await db.collection('email_reminders').get()).size).toBe(4);
  }, 60000);

  it('the reminder goes once, only to members with no saved ballot', async () => {
    await savePollBallot(POLL, 'robert', { preferredOptionIds: [day(15)], unavailableOptionIds: [day(8)] }, new Date('2026-12-15T12:00:00Z'));
    await savePollBallot(POLL, 'ana', { preferredOptionIds: [day(8), day(20)], unavailableOptionIds: [day(22)] }, new Date('2026-12-15T12:00:00Z'));
    const at = new Date('2026-12-16T15:00:00Z');
    const runs = await Promise.all([runDatePicking(db, auth, at), runDatePicking(db, auth, at)]);
    expect(runs.flatMap(r => r.errors)).toEqual([]);
    await runDatePicking(db, auth, new Date('2026-12-18T15:00:00Z'));
    const reminders = await db.collection('email_reminders').where('kind', '==', 'date_picking_reminder').get();
    expect(reminders.docs.map(d => d.data().recipient_email).sort()).toEqual(['ben@example.test', 'cy@example.test']);
  }, 60000);

  it('closing books the top day once at 6:30 pm in the saved place and emails Robert and members once', async () => {
    await savePollBallot(POLL, 'ben', { preferredOptionIds: [day(8), day(20)], unavailableOptionIds: [day(15)] }, new Date('2026-12-17T12:00:00Z'));
    const at = new Date('2026-12-21T01:40:00Z');
    const runs = await Promise.all(Array.from({ length: 3 }, () => runDatePicking(db, auth, at)));
    expect(runs.flatMap(r => r.errors)).toEqual([]);
    await runDatePicking(db, auth, new Date('2026-12-21T02:00:00Z'));
    const event = await db.collection('events').doc(pollEventId(POLL)).get();
    expect(event.data()).toMatchObject({ title: 'Gay I Club Meeting', location: 'Test room', source_poll_id: POLL });
    // The 8th is dropped (Robert cannot make it); the 20th has nobody unavailable and two preferring it.
    expect(event.data()!.event_datetime.toDate().toISOString()).toBe('2027-01-20T23:30:00.000Z');
    expect((await db.collection('events').get()).size).toBe(2);
    const results = await db.collection('email_reminders').where('kind', '==', 'date_picking_results').get();
    expect(results.docs.map(d => d.data().recipient_email)).toEqual(['organizer@example.test']);
    expect(results.docs[0].data().body_text).toContain('Did not answer: Cy');
    const booked = await db.collection('email_reminders').where('kind', '==', 'date_picking_booked').get();
    expect(booked.size).toBe(4);
  }, 60000);
});
