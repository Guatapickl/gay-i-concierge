// Read-only inspection of the live gayiclub state around the build 1 rollout. Writes nothing to the database.
// Hashes use the same method as the November 26 inspection, so they compare with docs/launch/weekend-automation-off-2026-11-26.md.
// Usage: node inspect.mjs <label>   (writes state-<label>.json beside this script; no email addresses are written)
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
do { const page = await auth.listUsers(1000, token); accounts += page.users.length; qa.push(...page.users.filter(u => u.uid.startsWith('qa-')).map(u => u.uid)); token = page.pageToken; } while (token);
out.auth = { accounts, qa_accounts_left: qa };
out.user_profiles = (await db.collection('user_profiles').count().get()).data().count;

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

const q = await db.collection('email_reminders').get();
out.queue = { total: q.size, by_status_kind: {}, pending: [], newest_created_at: null, newest_update_time: null, date_picking_invites: [] };
for (const d of q.docs) {
  const x = plain(d.data()); const k = `${x.status}/${x.kind}`;
  out.queue.by_status_kind[k] = (out.queue.by_status_kind[k] || 0) + 1;
  if (!out.queue.newest_created_at || x.created_at > out.queue.newest_created_at) out.queue.newest_created_at = x.created_at;
  const u = iso(d.updateTime); if (!out.queue.newest_update_time || u > out.queue.newest_update_time) out.queue.newest_update_time = u;
  if (x.status === 'pending') out.queue.pending.push({ id: d.id, kind: x.kind, send_at: x.send_at });
  if (x.kind === 'date_picking_invite' || String(x.poll_id ?? '').includes('date-picking')) out.queue.date_picking_invites.push({ id: d.id.slice(0, 12), kind: x.kind, poll_id: x.poll_id, status: x.status, recipient: domain(x.recipient_email), created_at: x.created_at, sent_at: x.sent_at ?? null });
}
out.queue.real_cycle_invites = out.queue.date_picking_invites.filter(r => String(r.poll_id).startsWith('date-picking-')).length;
const ev = await db.collection('events').get();
out.events = ev.docs.map(d => { const e = plain(d.data()); return { id: d.id, title: e.title, event_datetime: e.event_datetime, update_time: iso(d.updateTime) }; }).sort((a, b) => String(a.event_datetime).localeCompare(String(b.event_datetime)));
out.upcoming_events = out.events.filter(e => String(e.event_datetime) >= out.read_at).map(e => e.id);

const label = process.argv[2] || 'adhoc';
writeFileSync(new URL(`state-${label}.json`, import.meta.url), JSON.stringify(out, null, 2) + '\n', 'utf8');
console.log(JSON.stringify(out, null, 2));
