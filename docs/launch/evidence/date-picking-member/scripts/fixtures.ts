/**
 * Emulator-only fixtures and read-backs for the date picking browser check.
 * Run with: npx vite-node --config vitest.config.ts <this file> <action> [args]
 * Refuses to run unless both loopback emulators are configured, so it can
 * never create a cycle, a user or a ballot in the live project.
 */
import { initializeApp, getApps } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore, Timestamp } from 'firebase-admin/firestore';
import { openDatePicking, readDatePickingAnswers } from '@/lib/date-picking';
import { datePickingPollId } from '@/lib/date-picking-days';
import { datePickingInviteEmail } from '@/lib/emailTemplates';
import { ballotDocId } from '@/lib/poll-ballots';
import { newYorkDate } from '@/lib/poll-scheduling';

if (process.env.FIRESTORE_EMULATOR_HOST !== '127.0.0.1:8080' || process.env.FIREBASE_AUTH_EMULATOR_HOST !== '127.0.0.1:9099') {
  throw new Error('fixtures.ts needs FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 and FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9099');
}
if (!getApps().length) initializeApp({ projectId: 'demo-gayiclub' });
const db = getFirestore();
const auth = getAuth();

const actions: Record<string, (...args: string[]) => Promise<unknown>> = {
  /** Two test members and this month's cycle for the following month, opened now. */
  async seed(month, password) {
    const member = await auth.createUser({ email: 'date-picker@example.test', password, emailVerified: true, displayName: 'Test Member' });
    const silent = await auth.createUser({ email: 'silent-member@example.test', password, emailVerified: true, displayName: 'Silent Member' });
    const cycle = await openDatePicking(db, { month, openedAt: new Date(), createdBy: null });
    const email = datePickingInviteEmail({ target_month: month, closes_at: cycle.closesAt });
    return { memberUid: member.uid, silentUid: silent.uid, cycle, emailLinkPath: new URL(email.calendarUrl).pathname, emailSubject: email.subject };
  },
  /** The member's stored ballot as dates, straight from Firestore. */
  async ballot(month, uid) {
    const pollId = datePickingPollId(month);
    const snap = await db.collection('meeting_poll_ballots').doc(ballotDocId(pollId, uid)).get();
    const count = (await db.collection('meeting_poll_ballots').where('poll_id', '==', pollId).get()).size;
    if (!snap.exists) return { exists: false, ballotsForCycle: count };
    const data = snap.data()!;
    const options = await db.collection('meeting_poll_options').where('poll_id', '==', pollId).get();
    const dateOf = new Map(options.docs.map(d => [d.id, newYorkDate((d.data().option_datetime as Timestamp).toDate().toISOString())]));
    const dates = (ids: string[]) => ids.map(id => dateOf.get(id)).sort();
    return {
      exists: true, ballotsForCycle: count, fields: Object.keys(data).sort(),
      preferred: dates(data.preferred_option_ids), unavailable: dates(data.unavailable_option_ids), availableCount: data.available_option_ids.length,
      createdAt: data.created_at.toDate().toISOString(), updatedAt: data.updated_at.toDate().toISOString(),
    };
  },
  /** What the organizer side will read. */
  async answers(month) {
    const a = await readDatePickingAnswers(db, auth, datePickingPollId(month));
    return { ...a, days: a.days.filter(d => d.preferred || d.unavailable), daysOffered: a.days.length, availableOnEveryDay: [...new Set(a.days.map(d => d.available))] };
  },
  /** Move closing time into the past, as if the week had ended. */
  async close(month) {
    await db.collection('meeting_polls').doc(datePickingPollId(month)).update({ closes_at: Timestamp.fromDate(new Date(Date.now() - 60_000)) });
    return { closed: true };
  },
};

const [, , action, ...args] = process.argv;
if (!actions[action]) throw new Error(`unknown action ${action}`);
actions[action](...args).then(result => { console.log(JSON.stringify(result)); process.exit(0); }, error => { console.error(error); process.exit(1); });
