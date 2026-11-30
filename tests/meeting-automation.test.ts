import { createHash } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { POST as callback } from '@/app/api/automation/owner-questions/[id]/events/route';
import { GET as questions } from '@/app/api/automation/owner-questions/route';
import { POST as daily } from '@/app/api/cron/meeting-polls/route';
import { FakeAdminDb } from './_fakeAdminDb';

const mocks = vi.hoisted(() => ({ db: null as unknown as FakeAdminDb }));
vi.mock('@/lib/firebase/admin', () => ({
  adminDb: () => mocks.db,
  adminAuth: () => ({ getUser: async () => ({ email: 'owner@example.com' }) }),
}));
const id = 'month-2026-10';
const dates = ['2026-10-03', '2026-10-04'];
const key = (date: string) => `date_${date.replaceAll('-', '_')}`;
const answer = (choices = ['Available', 'Unavailable']) =>
  Object.fromEntries(dates.map((date, i) => [key(date), choices[i]]));
const binding = (requestId: string) =>
  `hq_auto_${createHash('sha256').update(`gayiclub:${requestId}`).digest('hex').slice(0, 32)}`;
const sent = {
  eventId: 'sent-1',
  queryId: binding(id),
  type: 'question_sent',
  questionnaireUrl: 'https://example.com/questionnaire',
};
const answered = { eventId: 'answer-1', queryId: binding(id), type: 'answered', answers: answer() };
const before = () => structuredClone(mocks.db.collections);
const headers = { authorization: 'Bearer scheduler', 'content-type': 'application/json' };

function deliver(body: Record<string, unknown>, requestId = id) {
  return callback(
    new Request(`https://gayiclub.com/api/automation/owner-questions/${requestId}/events`, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
    }),
  );
}
function tick() {
  return daily(new Request('https://gayiclub.com/api/cron/meeting-polls', { method: 'POST', headers }));
}
async function expectRetired(...responses: Response[]) {
  for (const response of responses) {
    expect(response.status).toBe(410);
    expect(await response.json()).toHaveProperty('error');
  }
}
beforeEach(() => {
  mocks.db = new FakeAdminDb()
    .seed('meeting_automation_requests', [
      {
        id,
        data: { targetMonth: '2026-10', dates, state: 'pending', ownerUid: 'owner', expiresAt: '2026-10-03T00:00:00Z' },
      },
    ])
    .seed('meeting_automation_config', [
      { id: 'default', data: { enabled: true, ownerUid: 'owner', activatedAt: '2026-09-06T12:00:00Z' } },
    ])
    .seed('alerts_subscribers', [
      { id: 'owner', data: { email: 'owner@example.com', email_opt_in: true } },
      { id: 'owner-legacy', data: { email: ' OWNER@example.com ', email_opt_in: true } },
      { id: 'member', data: { email: 'member@example.com', email_opt_in: true } },
      { id: 'opt-out', data: { email: 'out@example.com', email_opt_in: false } },
    ]);
});
describe('retired weekend questionnaires', () => {
  it('blocks concurrent replay of a confirmed available date without publishing', async () => {
    const original = before();
    await expectRetired(deliver(sent), ...(await Promise.all([deliver(answered), deliver(answered)])));
    expect(mocks.db.collections).toEqual(original);
  });
  it('leaves the request and queue untouched when no days are available', async () => {
    const original = before();
    await expectRetired(deliver(sent), deliver({ ...answered, answers: answer(['Unavailable', 'Unavailable']) }));
    expect(mocks.db.collections).toEqual(original);
  });
  it.each([
    undefined,
    {},
    { date_2026_10_03: 'Available' },
    { date_2026_10_03: 'yes', date_2026_10_04: 'Unavailable' },
    { date_2026_10_03: ['Available'], date_2026_10_04: 'Unavailable' },
  ])('rejects incomplete or invalid answers without publishing (%j)', async (answers) => {
    const original = before();
    await expectRetired(deliver(sent), deliver({ ...answered, answers }));
    expect(mocks.db.collections).toEqual(original);
  });
  it('leaves answer-before-sent and late bindings untouched', async () => {
    const original = before();
    await expectRetired(
      deliver(answered),
      deliver(sent),
      deliver({ ...sent, eventId: 'sent-wrong', queryId: 'wrong-query' }),
    );
    expect(mocks.db.collections).toEqual(original);
  });
  it('rejects an unbound questionnaire ID from a different request', async () => {
    const original = before();
    await expectRetired(deliver({ ...answered, queryId: 'unrelated-questionnaire' }));
    expect(mocks.db.collections).toEqual(original);
  });
  it('does not start a poll when a valid December answer offers days less than a week away', async () => {
    const winter = 'month-2026-12';
    const dates = ['2026-12-05', '2026-12-06'];
    mocks.db.seed('meeting_automation_requests', [
      {
        id: winter,
        data: { targetMonth: '2026-12', dates, state: 'pending', ownerUid: 'owner', expiresAt: '2026-12-05T00:00:00Z' },
      },
    ]);
    const original = before();
    await expectRetired(
      deliver(
        {
          ...answered,
          queryId: binding(winter),
          answers: Object.fromEntries(dates.map((date) => [key(date), 'Available'])),
        },
        winter,
      ),
    );
    expect(mocks.db.collections).toEqual(original);
  });
  it('keeps bindings stable across retries including a different questionnaire with a replayed event ID', async () => {
    const original = before();
    await expectRetired(
      deliver(sent),
      deliver(sent),
      deliver({ ...sent, queryId: 'wrong' }),
      deliver({ ...answered, queryId: 'wrong' }),
    );
    expect(mocks.db.collections).toEqual(original);
  });
  it('never retries an old failed notification or duplicates its invitation', async () => {
    mocks.db.seed('email_reminders', [{ id: 'failed', data: { kind: 'poll_invite', status: 'failed' } }]);
    const original = before();
    await expectRetired(deliver(sent), deliver(answered), deliver(answered));
    expect(mocks.db.collections).toEqual(original);
  });
  it.each(['closed', 'expired'])('blocks pending invitation retries for a %s poll', async (state) => {
    mocks.db.seed('meeting_polls', [
      { id: 'automated', data: { status: state === 'closed' ? 'closed' : 'open', closes_at: '2020-01-01T00:00:00Z' } },
    ]);
    const original = before();
    await expectRetired(deliver(sent), deliver(answered), deliver(answered));
    expect(mocks.db.collections).toEqual(original);
  });
  it('rejects expired availability and already-started available dates', async () => {
    for (const expiresAt of ['2026-10-03T00:00:00Z', '2026-10-10T15:00:00Z']) {
      mocks.db.seed('meeting_automation_requests', [{ id, data: { dates, state: 'pending', expiresAt } }]);
      const original = before();
      await expectRetired(deliver(sent), deliver(answered));
      expect(mocks.db.collections).toEqual(original);
    }
  });
  it('creates no request after a last-day-of-month meeting even with the old switch on', async () => {
    mocks.db.seed('events', [{ id: 'last-day', data: { event_datetime: '2026-09-30T19:00:00Z' } }]);
    const original = before();
    await expectRetired(tick(), questions(new Request('https://gayiclub.com/api/automation/owner-questions', { headers })));
    expect(mocks.db.collections).toEqual(original);
  });
  it('creates no owner requests for meetings before activation, two qualifying meetings or a future meeting', async () => {
    mocks.db.seed(
      'events',
      ['2026-09-05', '2026-09-12', '2026-09-13', '2026-09-27'].map((date) => ({
        id: date,
        data: { event_datetime: `${date}T19:00:00Z` },
      })),
    );
    const original = before();
    await expectRetired(tick(), tick());
    expect(mocks.db.collections).toEqual(original);
  });
});
