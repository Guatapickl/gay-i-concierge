// Read-only: list the mail queue rows (email_reminders) created at or after a time, for the build 2
// rollout's check of the daily jobs (Nexus task 8cb5ae9a). Recipients are recorded by domain only.
// Rows whose created_at cannot be read are listed by their full document ID, because their creation time
// is unknown. Document IDs are recorded in full: the queue's IDs are hashes, generated IDs or test-batch
// labels and hold no address, and copy-evidence.py refuses any file that contains one.
// Writes nothing to the database.
// Usage: node read-queue-since.mjs <since-iso> <out.json>
import { createRequire } from 'node:module';
import { writeFileSync } from 'node:fs';
const require = createRequire('/Volumes/Projects/gay-i-concierge/package.json');
const { initializeApp, cert } = require('firebase-admin/app');
const { getFirestore, Timestamp } = require('firebase-admin/firestore');

const [since, outPath] = process.argv.slice(2);
if (!since || !outPath || !Number.isFinite(Date.parse(since))) {
  console.error('Usage: node read-queue-since.mjs <since-iso> <out.json>');
  process.exit(2);
}
const app = initializeApp({ credential: cert(require('/Volumes/Projects/gay-i-concierge/service-account.json')), projectId: 'gayiclub' });
const db = getFirestore(app);
const toIso = v => v instanceof Timestamp ? v.toDate().toISOString()
  : typeof v === 'string' && Number.isFinite(Date.parse(v)) ? new Date(Date.parse(v)).toISOString() : null;
const domain = email => typeof email === 'string' && email.includes('@') ? `address at ${email.split('@').pop().toLowerCase()}` : null;

const sinceMs = Date.parse(since);
const snap = await db.collection('email_reminders').get();
const rows = [], undated = [];
for (const d of snap.docs) {
  const x = d.data();
  const created = toIso(x.created_at);
  if (!created) { undated.push(d.id); continue; }
  if (Date.parse(created) < sinceMs) continue;
  rows.push({ id: d.id, kind: x.kind ?? null, status: x.status ?? null, created_at: created,
    send_at: toIso(x.send_at), sent_at: toIso(x.sent_at), poll_id: x.poll_id ?? null, recipient: domain(x.recipient_email) });
}
rows.sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id));
const out = { read_at: new Date().toISOString(), since: new Date(sinceMs).toISOString(), total_rows: snap.size,
  rows_without_created_at: undated.sort(), rows_since: rows };
writeFileSync(outPath, JSON.stringify(out, null, 2) + '\n', 'utf8');
console.log(JSON.stringify({ total_rows: out.total_rows, rows_since: rows.length, rows_without_created_at: undated.length }));
