// Read-only inspection of the live gayiclub state around the build 2 rollout (Nexus task 8cb5ae9a).
// Adapted from the build 1 rollout's inspect.mjs (docs/launch/evidence/date-picking-member-rollout/scripts/):
// the same fields and the same hashing, so the December questionnaire and settings hashes compare with
// docs/launch/weekend-automation-off-2026-11-26.md and date-picking-member-rollout-2026-11-27.md, plus
// what build 2 adds: holds (date_picking_controls), stored results (date_picking_results), every
// date picking mail row by kind with whether its recipient is a club account's address, and the
// organizer list (app_admins) as a count and a hash of its IDs.
// Writes nothing to the database. No email address is written to the output, only its domain.
// Usage: node inspect.mjs <label>   (writes state-<label>.json beside this script)
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
const require = createRequire('/Volumes/Projects/gay-i-concierge/package.json');
const { initializeApp, cert } = require('firebase-admin/app');
const { getAuth } = require('firebase-admin/auth');
const { getFirestore, Timestamp } = require('firebase-admin/firestore');
const app = initializeApp({ credential: cert(require('/Volumes/Projects/gay-i-concierge/service-account.json')), projectId: 'gayiclub' });
const db = getFirestore(app); const auth = getAuth(app);
const plain = v => v instanceof Timestamp ? v.toDate().toISOString() : Array.isArray(v) ? v.map(plain) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, plain(x)])) : v;
const sha = v => createHash('sha256').update(JSON.stringify(v)).digest('hex');
const iso = t => t ? t.toDate().toISOString() : null;
const domain = email => typeof email === 'string' && email.includes('@') ? `address at ${email.split('@').pop()}` : null;
const out = { read_at: new Date().toISOString() };

let accounts = 0, token, qa = [];
const accountEmails = new Set();
do {
  const page = await auth.listUsers(1000, token);
  accounts += page.users.length;
  for (const u of page.users) { if (u.uid.startsWith('qa-')) qa.push(u.uid); if (typeof u.email === 'string' && u.email.includes('@')) accountEmails.add(u.email.trim().toLowerCase()); }
  token = page.pageToken;
} while (token);
out.auth = { accounts, accounts_with_email: accountEmails.size, qa_accounts_left: qa };
out.user_profiles = (await db.collection('user_profiles').count().get()).data().count;
const admins = await db.collection('app_admins').get();
out.organizers = { count: admins.size, ids_sha256: sha(admins.docs.map(d => d.id).sort()) };

const cfg = await db.collection('meeting_automation_config').doc('default').get();
const c = plain(cfg.data() || {}); const { enabled, ...rest } = c;
out.config = { exists: cfg.exists, enabled, enabled_type: typeof enabled, other_fields_sha256: sha(Object.keys(rest).sort().map(k => [k, rest[k]])), update_time: iso(cfg.updateTime) };

const reqDoc = await db.collection('meeting_automation_requests').doc('month-2026-12').get();
const w = plain(reqDoc.data() || {}); const ledger = await reqDoc.ref.collection('events').get();
out.december_questionnaire = { exists: reqDoc.exists, state: w.state, targetMonth: w.targetMonth, expiresAt: w.expiresAt, answeredAt: w.answeredAt ?? null, pollId: w.pollId ?? null,
  notificationsQueued: w.notificationsQueued ?? null, ledger_events: ledger.docs.map(e => e.data().type).sort(), doc_sha256: sha(Object.keys(w).sort().map(k => [k, w[k]])), update_time: iso(reqDoc.updateTime) };
out.questionnaires = (await db.collection('meeting_automation_requests').get()).docs.map(d => ({ id: d.id, state: d.data().state, update_time: iso(d.updateTime) }));

const polls = await db.collection('meeting_polls').get();
out.polls = polls.docs.map(d => { const p = plain(d.data()); return { id: d.id, kind: p.kind ?? null, status: p.status, target_month: p.target_month ?? null, update_time: iso(d.updateTime) }; });
out.open_polls = out.polls.filter(p => p.status === 'open').map(p => p.id);
out.date_picking_cycles = out.polls.filter(p => p.kind === 'date_picking' || p.id.startsWith('date-picking-'));
const options = await db.collection('meeting_poll_options').get();
out.date_picking_options = options.docs.filter(d => d.id.startsWith('date-picking-') || String(d.data().poll_id ?? '').startsWith('date-picking-')).length;
const ballots = await db.collection('meeting_poll_ballots').get();
out.date_picking_ballots = ballots.docs.filter(d => String(d.data().poll_id ?? '').startsWith('date-picking-')).length;
out.tie_decisions = (await db.collection('poll_owner_decisions').get()).docs.map(d => ({ id: d.id, state: d.data().state }));
// The automatic 24 h / 1 h meeting reminders have their own switch (lib/reminders.ts); recorded so "nothing else would email members" is read, not assumed.
const rem = await db.collection('app_settings').doc('reminders').get();
out.event_reminders_switch = { exists: rem.exists, event_reminders_enabled: rem.exists ? rem.data().event_reminders_enabled ?? null : null, update_time: iso(rem.updateTime) };

// Build 2: Robert's holds and the stored results, both server-only collections.
out.date_picking_holds = (await db.collection('date_picking_controls').get()).docs.map(d => ({ month: d.id, held: d.data().held === true, update_time: iso(d.updateTime) }));
out.date_picking_results = (await db.collection('date_picking_results').get()).docs.map(d => ({ id: d.id, update_time: iso(d.updateTime) }));

const q = await db.collection('email_reminders').get();
out.queue = { total: q.size, by_status_kind: {}, pending: [], newest_created_at: null, newest_update_time: null, date_picking_rows: [], date_picking_invites: [] };
for (const d of q.docs) {
  const x = plain(d.data()); const k = `${x.status}/${x.kind}`;
  out.queue.by_status_kind[k] = (out.queue.by_status_kind[k] || 0) + 1;
  if (!out.queue.newest_created_at || x.created_at > out.queue.newest_created_at) out.queue.newest_created_at = x.created_at;
  const u = iso(d.updateTime); if (!out.queue.newest_update_time || u > out.queue.newest_update_time) out.queue.newest_update_time = u;
  if (x.status === 'pending') out.queue.pending.push({ id: d.id, kind: x.kind, send_at: x.send_at });
  const datePicking = String(x.kind ?? '').startsWith('date_picking') || String(x.poll_id ?? '').includes('date-picking');
  if (datePicking) {
    const row = { id: d.id.slice(0, 12), kind: x.kind, poll_id: x.poll_id, status: x.status, recipient: domain(x.recipient_email),
      to_club_account_address: accountEmails.has(String(x.recipient_email ?? '').trim().toLowerCase()), test_inbox: x.test_inbox === true, created_at: x.created_at, sent_at: x.sent_at ?? null };
    out.queue.date_picking_rows.push(row);
    if (x.kind === 'date_picking_invite') out.queue.date_picking_invites.push(row);
  }
}
out.queue.date_picking_rows.sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)) || a.id.localeCompare(b.id));
out.queue.date_picking_by_status_kind = out.queue.date_picking_rows.reduce((m, r) => ({ ...m, [`${r.status}/${r.kind}`]: (m[`${r.status}/${r.kind}`] || 0) + 1 }), {});
out.queue.date_picking_to_club_account_addresses = out.queue.date_picking_rows.filter(r => r.to_club_account_address).length;
out.queue.date_picking_pending = out.queue.date_picking_rows.filter(r => r.status === 'pending').length;
out.queue.real_cycle_rows = out.queue.date_picking_rows.filter(r => String(r.poll_id).startsWith('date-picking-')).length;
out.queue.real_cycle_invites = out.queue.date_picking_invites.filter(r => String(r.poll_id).startsWith('date-picking-')).length;
const ev = await db.collection('events').get();
out.events = ev.docs.map(d => { const e = plain(d.data()); return { id: d.id, title: e.title, event_datetime: e.event_datetime, source_poll_id: e.source_poll_id ?? null, update_time: iso(d.updateTime) }; }).sort((a, b) => String(a.event_datetime).localeCompare(String(b.event_datetime)));
out.upcoming_events = out.events.filter(e => String(e.event_datetime) >= out.read_at).map(e => e.id);
// A date picking booking carries source_poll_id and has the ID pollEventId(cycle) = poll-<sha256(cycle ID)[0..40]>
// (lib/poll-outcomes.ts:19); check both, for every month from 2026-12 to 2027-12.
const bookingIds = new Set(Array.from({ length: 13 }, (_, i) => { const m = new Date(Date.UTC(2026, 11 + i, 1)).toISOString().slice(0, 7); return `poll-${createHash('sha256').update(`date-picking-${m}`).digest('hex').slice(0, 40)}`; }));
out.date_picking_bookings = out.events.filter(e => String(e.source_poll_id ?? '').startsWith('date-picking-') || bookingIds.has(e.id)).map(e => e.id);

const label = process.argv[2] || 'adhoc';
writeFileSync(new URL(`state-${label}.json`, import.meta.url), JSON.stringify(out, null, 2) + '\n', 'utf8');
console.log(JSON.stringify(out, null, 2));
