/**
 * Send the date picking invitation to TEST INBOXES ONLY, through the same
 * mail queue (`email_reminders`) and ten-minute sender the real invitation
 * will use, so the template is proven before any member is ever invited.
 *
 * Safeguards, all structural:
 *   - Recipients are only the addresses named with --to. Nothing here looks
 *     up members to invite.
 *   - Every --to address is checked against every Firebase Auth account. If
 *     one belongs to an account, the whole run is refused and nothing is
 *     queued: a member address cannot be used as a test inbox.
 *   - The queue row ID is derived from the test cycle and the address, and the
 *     row is created only if absent, so a rerun cannot send a second copy.
 *   - No date picking cycle is created. The rows carry a test-only cycle ID
 *     that no calendar, poll or member-facing page reads.
 *
 * Dry run (default) queues nothing:
 *   GOOGLE_APPLICATION_CREDENTIALS=./service-account.json npm run dates:test-invite -- --project gayiclub --to inbox@example.com
 * Real run:
 *   ... --to inbox@example.com,second@example.com --apply
 * Check what the sender did with the rows:
 *   ... --to inbox@example.com --status
 *
 * --month YYYY-MM picks the calendar month in the email (default: next month).
 * --batch <label> starts a new test batch, for sending a changed template to
 * an inbox that already received an earlier test.
 */
/* eslint-disable no-console -- command line report */
export {}; // a module, so its top-level names stay out of the other scripts' scope
const args = process.argv.slice(2);
const flag = (name: string) => { const i = args.indexOf(`--${name}`); return i === -1 ? undefined : args[i + 1]; };
const apply = args.includes('--apply');
const status = args.includes('--status');
const project = flag('project') ?? process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID;
const batch = flag('batch') ?? '1';
const recipients = [...new Set((flag('to') ?? '').split(',').map(e => e.trim().toLowerCase()).filter(Boolean))];
const usage = 'usage: date-picking-test-invite --project <firebase-project-id> --to <address[,address]> [--month YYYY-MM] [--batch <label>] [--apply | --status]';
if (!project || !recipients.length || (apply && status) || !/^[a-z0-9-]+$/.test(batch) || recipients.some(e => !/^[^\s@,]+@[^\s@,]+\.[^\s@,]+$/.test(e))) {
  console.error(usage);
  process.exit(2);
}
process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID = project;

async function main() {
  // Import after the project id is settled: adminApp() reads it at init.
  const { adminAuth, adminDb } = await import('@/lib/firebase/admin');
  const { listAccountEmails } = await import('@/lib/meetingReminders');
  const { DATE_PICKING_INVITE_KIND, datePickingInviteQueueId, queueDatePickingInvites, scheduledMeetings } = await import('@/lib/date-picking');
  const { datePickingPollId, isMonth, resolveDatePickingDeadline } = await import('@/lib/date-picking-days');
  const { adminRowOf, adminToIso } = await import('@/lib/firebase/adminDb');
  const { newYorkDate } = await import('@/lib/poll-scheduling');
  const db = adminDb();

  const today = newYorkDate(new Date().toISOString());
  const [year, monthNumber] = today.split('-').map(Number);
  const month = flag('month') ?? (monthNumber === 12 ? `${year + 1}-01` : `${year}-${String(monthNumber + 1).padStart(2, '0')}`);
  if (!isMonth(month)) { console.error(usage); process.exit(2); }
  // Not a real cycle: no meeting_polls document has this ID, and the real cycle ID (date-picking-YYYY-MM) is never used here.
  const cycleId = `test-inbox-date-picking-${month}-${batch}`;
  const rowOf = async (email: string) => {
    const snap = await db.collection('email_reminders').doc(datePickingInviteQueueId(cycleId, email)).get();
    const data = snap.data();
    return {
      recipient: email, queueId: snap.id, exists: snap.exists,
      ...(data ? { kind: data.kind, status: data.status, subject: data.subject, attempts: data.attempts ?? 0, error: data.error ?? null, queuedAt: data.created_at?.toDate?.().toISOString() ?? null, sentAt: data.sent_at?.toDate?.().toISOString() ?? null } : {}),
    };
  };

  if (status) {
    console.log(JSON.stringify({ mode: 'status', project, cycleId, checkedAt: new Date().toISOString(), rows: await Promise.all(recipients.map(rowOf)) }, null, 2));
    return;
  }

  // A member address is never a test inbox. Compare against every account, including disabled ones.
  const auth = adminAuth();
  const accountEmails = new Set<string>();
  let accounts = 0;
  let pageToken: string | undefined;
  do {
    const page = await auth.listUsers(1000, pageToken);
    for (const user of page.users) { accounts += 1; if (user.email) accountEmails.add(user.email.trim().toLowerCase()); }
    pageToken = page.pageToken;
  } while (pageToken);
  const reachable = (await listAccountEmails(auth)).byEmail.size;
  const memberAddresses = recipients.filter(email => accountEmails.has(email));
  const report = { mode: apply ? 'apply' : 'dry-run', project, cycleId, month, kind: DATE_PICKING_INVITE_KIND, recipients, accountsChecked: accounts, accountsWithEmail: accountEmails.size, invitableMembers: reachable, recipientsThatAreAccounts: memberAddresses.length };
  if (memberAddresses.length) {
    console.error(JSON.stringify({ ...report, refused: 'A --to address belongs to a club account. Nothing was queued.' }, null, 2));
    process.exit(1);
  }
  if (!apply) {
    console.log(JSON.stringify({ ...report, wouldQueue: recipients.length, note: 'Dry run: nothing was queued. Add --apply to send.' }, null, 2));
    return;
  }
  const before = (await db.collection('email_reminders').where('kind', '==', DATE_PICKING_INVITE_KIND).get()).size;
  const now = new Date();
  const { closesAt } = await db.runTransaction(async tx => {
    const [cycle, events] = await Promise.all([
      tx.get(db.collection('meeting_polls').doc(datePickingPollId(month))), tx.get(db.collection('events')),
    ]);
    const meetings = events.docs.map(doc => adminRowOf<{ id: string; event_datetime: string }>(doc));
    const saved = cycle.data();
    const source = saved && 'source_event_id' in saved ? saved.source_event_id : scheduledMeetings(meetings).get(month)?.id;
    return resolveDatePickingDeadline(meetings, month, { ...saved, source_event_id: source, opened_at: adminToIso(saved?.opened_at) });
  });
  const result = await queueDatePickingInvites(db, { id: cycleId, target_month: month, closes_at: closesAt }, recipients.map(email => ({ email, user_id: null })), now, { testInbox: true });
  const all = await db.collection('email_reminders').where('kind', '==', DATE_PICKING_INVITE_KIND).get();
  const everyRecipient = [...new Set(all.docs.map(d => String(d.data().recipient_email)))].sort();
  console.log(JSON.stringify({
    ...report, ...result, queuedAt: now.toISOString(),
    // Every date picking invitation row that exists in the project, to show none is addressed to a member.
    invitationRowsBefore: before, invitationRowsAfter: all.size, everyInvitationRecipientInProject: everyRecipient,
    invitationRecipientsThatAreAccounts: everyRecipient.filter(email => accountEmails.has(email)).length,
    rows: await Promise.all(recipients.map(rowOf)),
  }, null, 2));
}

main().then(() => process.exit(0), error => { console.error(error); process.exit(1); });
