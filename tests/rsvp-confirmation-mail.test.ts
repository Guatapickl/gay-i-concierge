import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { Timestamp } from 'firebase-admin/firestore';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

type Row = Record<string, unknown>;
const local = vi.hoisted(() => ({ rows: new Map<string, Row>(), nextId: 0 }));
vi.mock('@/lib/firebase/admin', () => {
  const snapshot = (path: string) => ({ id: path.split('/')[1], exists: local.rows.has(path), data: () => local.rows.get(path) });
  const doc = (path: string) => ({
    get: async () => snapshot(path),
    set: async (row: Row) => { local.rows.set(path, row); },
    update: async (row: Row) => { local.rows.set(path, { ...local.rows.get(path), ...row }); },
  });
  const valueOf = (value: unknown): unknown => value && typeof value === 'object' && 'toMillis' in value
    ? (value as { toMillis(): number }).toMillis() : value;
  const collection = (name: string) => {
    const query = (filters: [string, string, unknown][] = [], max = Infinity) => ({
      where: (field: string, op: string, value: unknown) => query([...filters, [field, op, value]], max),
      orderBy: () => query(filters, max),
      limit: (limit: number) => query(filters, limit),
      get: async () => {
        const docs = [...local.rows].filter(([path, row]) => path.startsWith(`${name}/`) && filters.every(([field, op, value]) => {
          const actual = valueOf(row[field]);
          const expected = valueOf(value);
          if (op === '==') return actual === expected;
          if (op === '<=') return Number(actual) <= Number(expected);
          throw new Error(`Unsupported operator: ${op}`);
        })).slice(0, max).map(([path]) => snapshot(path));
        return { docs, empty: docs.length === 0 };
      },
    });
    return { ...query(), doc: (id: string) => doc(`${name}/${id}`), add: async (row: Row) => doc(`${name}/local-${++local.nextId}`).set(row) };
  };
  return {
    userFromRequest: async () => ({ uid: 'synthetic-member', email: 'member@example.test' }),
    adminDb: () => ({ collection, runTransaction: async (fn: (tx: unknown) => Promise<unknown>) => fn({
      get: (ref: ReturnType<typeof doc>) => ref.get(),
      update: (ref: ReturnType<typeof doc>, row: Row) => ref.update(row),
    }) }),
  };
});

import { POST } from '@/app/api/events/rsvp/route';
import { processDueReminders } from '@/lib/reminders';

beforeEach(() => {
  local.rows.clear(); local.nextId = 0;
  vi.stubEnv('RESEND_API_KEY', 'synthetic-local-capture');
  local.rows.set('user_profiles/synthetic-member', { email: 'member@example.test' });
  local.rows.set('alerts_subscribers/synthetic-member', { email: 'member@example.test', email_opt_in: true });
  // Exercise the normal organizer switch without scheduling unrelated reminders.
  local.rows.set('app_settings/reminders', { event_reminders_enabled: false });
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

const fixtures = [
  { name: 'winter', instant: '2026-12-13T23:30:00Z', when: 'Sunday, December 13 at 6:30 PM EST' },
  { name: 'summer', instant: '2026-07-12T22:30:00Z', when: 'Sunday, July 12 at 6:30 PM EDT' },
  { name: 'previous-day', instant: '2026-12-14T02:30:00Z', when: 'Sunday, December 13 at 9:30 PM EST' },
];

describe('RSVP confirmation local mail capture', () => {
  for (const fixture of fixtures) {
    it.each(['yes', 'maybe'])(`${fixture.name}: captures Eastern time for %s through the RSVP and delivery path`, async status => {
      const instant = Timestamp.fromDate(new Date(fixture.instant));
      local.rows.set('events/synthetic-meeting', { title: 'Synthetic meeting', event_datetime: instant });
      const captured: { subject: string; html: string; text: string; to: string[] }[] = [];
      // No provider request leaves this process; capture the real mail client's payload.
      vi.stubGlobal('fetch', vi.fn(async (_url: unknown, init: RequestInit) => {
        captured.push(JSON.parse(String(init.body)));
        return new Response(JSON.stringify({ id: 'local-capture' }), { status: 200 });
      }));
      const response = await POST(new NextRequest('https://example.test/api/events/rsvp', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ event_id: 'synthetic-meeting', status }),
      }));
      expect(response.status).toBe(200);
      expect(await processDueReminders()).toEqual({ attempted: 1, sent: 1, failed: 0 });
      expect(captured).toHaveLength(1);
      const mail = captured[0];
      if (process.env.RSVP_MAIL_CAPTURE_DIR) {
        mkdirSync(process.env.RSVP_MAIL_CAPTURE_DIR, { recursive: true });
        writeFileSync(join(process.env.RSVP_MAIL_CAPTURE_DIR, `${fixture.name}-${status}.json`), JSON.stringify(mail, null, 2) + '\n', 'utf8');
      }
      expect(mail.to).toEqual(['member@example.test']);
      expect(mail.text.split('\n')[1]).toBe(fixture.when);
      // Preheader, yes acknowledgement and details card all share the Eastern value.
      expect(mail.html.match(/(?:Sunday|Monday),[^<]+?(?:EST|EDT)/g)).toEqual(Array(status === 'yes' ? 3 : 2).fill(fixture.when));
      expect(local.rows.get('events/synthetic-meeting')?.event_datetime).toEqual(instant);
      expect(local.rows.get('rsvps/synthetic-meeting_synthetic-member')?.event_date).toEqual(instant);
      expect([...local.rows.values()].filter(row => row.kind === 'rsvp_confirmation')).toMatchObject([{ status: 'sent' }]);
      console.log(`${fixture.name}/${status}: ${fixture.instant} -> ${mail.text.split('\n')[1]}`);
    });
  }
});
