// Pure, in-memory: what the automatic start would decide from the live meetings (read once, read-only),
// as stored now and in two what-ifs. Writes nothing anywhere.
export {};
import { readFileSync } from 'node:fs';
const plan = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const { planAutomaticStarts } = await import('@/lib/date-picking-organizer');
const events = plan.meetings.map((m: { id: string; start: string }) => ({ id: m.id, event_datetime: m.start }));
const now = new Date();
const run = (label: string, evs: typeof events, at = now) => ({ label, at: at.toISOString(), ...planAutomaticStarts({ events: evs, cycleMonths: new Set(), heldMonths: new Set(), now: at }) });
console.log(JSON.stringify([
  run('as stored now', events),
  run('as stored, 2026-12-14T01:29Z (one minute before the 13 December meeting ends)', events, new Date('2026-12-14T01:29:00Z')),
  run('as stored, 2026-12-14T01:31Z (one minute after it ends)', events, new Date('2026-12-14T01:31:00Z')),
  run('what if the 13 December meeting were deleted or moved out of December today', events.filter((e: { id: string }) => e.id !== 'h54OozqepceXLj5V3wju')),
], null, 2));
process.exit(0);
