// Stub read-queue-since.mjs for the capture checks (copied under that name): two RSVP confirmations with
// full 64-character document IDs, one at the last millisecond of the newsTick run (counted as during the
// run, as a member's own RSVP) and one a millisecond after it.
import { writeFileSync } from 'node:fs';
const [since, out] = process.argv.slice(2);
writeFileSync(out, JSON.stringify({ read_at: new Date().toISOString(), since, total_rows: 64, rows_without_created_at: [],
  rows_since: [
    { id: 'a'.repeat(64), kind: 'rsvp_confirmation', status: 'sent', created_at: '2026-11-28T13:00:14.443Z', recipient: 'address at example.org' },
    { id: 'b'.repeat(64), kind: 'rsvp_confirmation', status: 'sent', created_at: '2026-11-28T13:00:14.444Z', recipient: 'address at example.org' }] }, null, 2) + '\n');
