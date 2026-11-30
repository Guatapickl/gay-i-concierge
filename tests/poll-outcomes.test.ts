import { createHash } from 'node:crypto';
import type { Auth } from 'firebase-admin/auth';
import type { Firestore } from 'firebase-admin/firestore';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeAdminAuth } from './_fakeAdminDb';
import { MemoryFirestore, type Row } from './_memoryFirestore';
import { POST as book } from '@/app/api/polls/[id]/book/route';
import { POST as callback } from '@/app/api/automation/owner-questions/[id]/events/route';
import { GET as ownerQuestions } from '@/app/api/automation/owner-questions/route';
import { runDatePicking } from '@/lib/date-picking-organizer';
import { savePollBallot } from '@/lib/poll-ballots';
import { readPollHistory } from '@/lib/poll-history';

const mocked = vi.hoisted(() => ({ db: null as unknown }));
vi.mock('@/lib/firebase/admin', () => ({ adminDb: () => mocked.db }));
const now = new Date('2026-09-13T22:00:00Z');
const pollPath = 'meeting_polls/p';
const decisionPath = 'poll_owner_decisions/tie-p';
const poll = {
  title: 'September meeting',
  status: 'open',
  date_only: true,
  auto_schedule: true,
  event_id: null,
  closes_at: now.toISOString(),
  created_by: 'owner',
  created_at: '2026-09-06T22:00:00Z',
};
const options = (date: string, index: number) => ({
  poll_id: 'p',
  option_datetime: `2026-09-${date}T19:00:00Z`,
  date_only: true,
  label: `September ${date}`,
  sort_order: index,
});
const config = { enabled: true, ownerUid: 'owner', defaultMeetingTime: '15:00', defaultMeetingLocation: 'Community room' };
const queryId = `hq_auto_${createHash('sha256').update('gayiclub:tie-p').digest('hex').slice(0, 32)}`;
const answer = (label = 'September 19') => ({
  eventId: 'answer-1',
  queryId,
  type: 'answered',
  answers: { winning_date: label },
});
let memory: MemoryFirestore;
let db: Firestore;
let accounts: FakeAdminAuth;
const collections = [
  'meeting_polls',
  'meeting_poll_options',
  'meeting_poll_ballots',
  'meeting_poll_votes',
  'poll_outcomes',
  'poll_owner_decisions',
  'meeting_automation_requests',
  'events',
  'email_reminders',
  'meeting_automation_config',
  'profiles',
  'date_picking_controls',
];
const records = () =>
  structuredClone(
    Object.fromEntries(collections.flatMap((col) => memory.paths(col).map((path) => [path, memory.get(path)]))),
  );
const ballot = (user: string, available: string[], unavailable: string[]) =>
  memory.put(`meeting_poll_ballots/${user}`, {
    poll_id: 'p',
    user_id: user,
    available_option_ids: available,
    unavailable_option_ids: unavailable,
    created_at: now.toISOString(),
    updated_at: now.toISOString(),
  });
function setup(extra: Record<string, Row> = {}, withBallot = true) {
  memory = new MemoryFirestore({
    [pollPath]: poll,
    [`meeting_automation_config/default`]: config,
    'meeting_poll_options/a': options('19', 0),
    'meeting_poll_options/b': options('26', 1),
    ...extra,
  });
  db = memory as unknown as Firestore;
  mocked.db = memory;
  if (withBallot) ballot('m1', ['a', 'b'], []);
}
beforeEach(() => {
  setup();
  accounts = new FakeAdminAuth([
    { uid: 'owner', email: 'owner@example.com' },
    { uid: 'm1' },
    { uid: 'm2' },
    { uid: 'disabled', disabled: true },
  ]);
});
const history = () => readPollHistory(db, 'p');
async function tick(at = now) {
  const result = await runDatePicking(db, accounts as unknown as Auth, at);
  expect(result.errors).toEqual([]);
  expect(result.closes).toMatchObject({ booked: 0 });
  expect(result.started).toEqual([]);
  return result;
}
function retired(handler: (req: Request) => Response, path: string, body?: unknown, user = 'owner') {
  const request = new Request(`https://gayiclub.com${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${user}` },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  expect(handler(request).status).toBe(410);
}
const choose = (choice: Record<string, unknown>, user?: string) => retired(book, '/api/polls/p/book', choice, user);
const deliver = (body: Record<string, unknown>) => retired(callback, '/api/automation/owner-questions/tie-p/events', body);
const questions = () => retired(ownerQuestions, '/api/automation/owner-questions');
async function unchanged(action: () => unknown) {
  const before = records();
  await action();
  expect(records()).toEqual(before);
}

describe('ranked poll deadlines after retirement', () => {
  it.each([
    ['Next Gay-I-Club meeting: which dates work?', 'Next Gay-I-Club meeting'],
    ['Next meeting: WHICH DATES WORK?', 'Next meeting'],
    ['September meeting', 'September meeting'],
  ])('leaves the original title "%s" and does not book a meeting named "%s"', async (title, expected) => {
    memory.put(pollPath, { ...poll, title });
    await unchanged(() => tick());
    expect((await history())?.poll.title).toBe(title);
    expect(memory.paths('events').map((p) => memory.get(p)?.title)).not.toContain(expected);
  });
  it('refuses an explicitly titled manual booking without changing the original title', async () => {
    await unchanged(() => choose({ optionId: 'a', title: 'AI demo night' }));
    expect((await history())?.poll.title).toBe(poll.title);
  });
  it('books no event and queues no owner report across overlapping jobs', async () => {
    await unchanged(() => Promise.all([tick(), tick()]));
    expect(memory.paths('events')).toEqual([]);
    expect(memory.paths('email_reminders')).toEqual([]);
    expect((await history())?.outcome).toBeNull();
  });
  it('leaves a genuine points tie unresolved despite different first choices and dates', async () => {
    memory.put('meeting_poll_options/c', options('27', 2));
    ballot('m1', ['a', 'b', 'c'], []);
    ballot('m2', ['a', 'b', 'c'], []);
    ballot('m3', ['b', 'c', 'a'], []);
    await unchanged(async () => {
      await tick();
      questions();
    });
    expect(memory.paths('poll_owner_decisions')).toEqual([]);
  });
  it.each(['no_responses', 'no_available_dates', 'past_dates', 'needs_schedule'])(
    'leaves a %s archive untouched without booking or mailing',
    async (outcome) => {
      if (outcome === 'no_responses') setup({}, false);
      if (outcome === 'no_available_dates') ballot('m1', [], ['a', 'b']);
      if (outcome === 'past_dates')
        for (const path of memory.paths('meeting_poll_options'))
          memory.put(path, { ...memory.get(path), option_datetime: '2026-09-01T19:00:00Z' });
      if (outcome === 'needs_schedule')
        memory.put('meeting_automation_config/default', { enabled: true, ownerUid: 'owner' });
      await unchanged(() => tick());
      expect(memory.paths('events')).toEqual([]);
      expect(memory.paths('email_reminders')).toEqual([]);
      expect((await history())?.outcome).toBeNull();
    },
  );
  it('never substitutes a future runner-up when the former winner is in the past', async () => {
    memory.put('meeting_poll_options/a', options('12', 0));
    await unchanged(() => tick());
    expect((await history())?.poll.selected_option_id).toBeUndefined();
  });
  it('preserves an existing failed report on retries and creates no partial booking', async () => {
    const failed = { kind: 'poll_owner_report', poll_id: 'p', status: 'failed', attempts: 3 };
    memory.put('email_reminders/previous', failed);
    await unchanged(async () => {
      await tick();
      await tick();
    });
    expect(memory.get('email_reminders/previous')).toEqual(failed);
    expect(memory.paths('events')).toEqual([]);
  });
  it('ignores ranked polls before the deadline and with automatic processing disabled', async () => {
    await unchanged(() => tick(new Date(now.getTime() - 1)));
    memory.put(pollPath, { ...poll, auto_schedule: false });
    await unchanged(() => tick());
  });
  it('preserves previously booked event and closed poll without sending another report', async () => {
    const event = { title: 'Booked meeting', event_datetime: '2026-09-01T19:00:00Z', source_poll_id: 'p' };
    memory.put('events/previous', event);
    memory.put(pollPath, { ...poll, event_id: 'previous', status: 'closed', selected_option_id: 'b' });
    await unchanged(() => tick());
    expect(memory.get('events/previous')).toEqual(event);
    expect((await history())?.poll.selected_option_id).toBe('b');
  });
  it('reads the recorded response counts when Auth and profile membership have since changed', async () => {
    memory.put('poll_outcomes/p', { respondents: 1, totalMembers: 3, rows: [] });
    const lookup = vi.spyOn(accounts, 'listUsers');
    await unchanged(() => tick());
    expect((await history())?.outcome).toMatchObject({ respondents: 1, totalMembers: 3 });
    expect(lookup).not.toHaveBeenCalled();
  });
  it('honors an explicit disabled configuration', async () => {
    memory.put('meeting_automation_config/default', { ...config, enabled: false });
    await unchanged(() => tick());
  });
  it.each(['invalid_time', 'missing_location'])('leaves polls with %s unbooked', async (reason) => {
    memory.put('meeting_automation_config/default', {
      ...config,
      ...(reason === 'invalid_time' ? { defaultMeetingTime: 'nonsense' } : { defaultMeetingLocation: null }),
    });
    await unchanged(() => tick());
    expect(memory.paths('events')).toEqual([]);
  });
  it('does not book a zero-point malformed legacy preference', async () => {
    setup({ 'meeting_poll_votes/invalid': { poll_id: 'p', user_id: 'm1', option_id: 'a', rank: 99 } }, false);
    await unchanged(() => tick());
    expect((await history())?.votes[0].rank).toBe(99);
    expect(memory.paths('events')).toEqual([]);
  });
  it('refuses a ballot racing the deadline and a later save without erasing the prior ballot', async () => {
    await unchanged(async () => {
      await Promise.all([
        tick(),
        expect(
          savePollBallot('p', 'm1', { availableOptionIds: ['b'], unavailableOptionIds: ['a'] }, new Date(now.getTime() - 1)),
        ).rejects.toMatchObject({ status: 410 }),
      ]);
      await expect(
        savePollBallot('p', 'm1', { availableOptionIds: ['a'], unavailableOptionIds: ['b'] }, now),
      ).rejects.toMatchObject({ status: 410 });
    });
  });
  it('preserves both an all-unavailable ballot and the superseded legacy vote', async () => {
    memory.put('meeting_poll_votes/old', { poll_id: 'p', option_id: 'a', user_id: 'm1', rank: 1 });
    ballot('m1', [], ['a', 'b']);
    await unchanged(() => tick());
    expect(await history()).toMatchObject({
      votes: [{ rank: 1 }],
      ballots: [{ available_option_ids: [], unavailable_option_ids: ['a', 'b'] }],
    });
  });
});

describe('retired owner tie decisions and booking', () => {
  const decision = {
    pollId: 'p',
    title: poll.title,
    ownerUid: 'owner',
    state: 'pending',
    choices: [
      { optionId: 'a', label: 'September 19' },
      { optionId: 'b', label: 'September 26' },
    ],
    queryId,
    expiresAt: '2026-09-18T22:00:00Z',
  };
  beforeEach(() => {
    ballot('m2', ['b', 'a'], []);
    memory.put(decisionPath, decision);
  });
  it('refuses answer-before-sent and duplicate callbacks without creating events', async () => {
    await unchanged(() => {
      deliver(answer());
      deliver(answer());
      deliver({ eventId: 'sent', queryId, type: 'question_sent' });
      questions();
    });
    expect(memory.get(decisionPath)).toEqual(decision);
  });
  it('preserves unique recorded callback labels when two options share a display name', async () => {
    memory.put('meeting_poll_options/b', { ...options('26', 1), label: 'September 19' });
    await unchanged(() => {
      questions();
      deliver(answer(decision.choices[1].label));
    });
    expect((await history())?.decision?.choices).toEqual(decision.choices);
  });
  it('rejects wrong bindings, malformed choices, reused event IDs and expired answers', async () => {
    await unchanged(() => {
      deliver({ ...answer(), queryId: 'wrong' });
      deliver(answer('Not a tied date'));
      deliver({ eventId: 'sent', queryId, type: 'question_sent' });
      deliver({ ...answer(), eventId: 'sent' });
    });
    memory.put(decisionPath, { ...decision, expiresAt: '2000-01-01T00:00:00Z' });
    await unchanged(() => deliver(answer()));
  });
  it('refuses other admins, the owner and a late callback for a resolved decision', async () => {
    memory.put(decisionPath, { ...decision, state: 'resolved', selectedOptionId: 'b', eventId: 'original' });
    await unchanged(() => {
      choose({ optionId: 'a' }, 'other-admin');
      choose({ optionId: 'b' });
      deliver(answer());
    });
    expect((await history())?.decision?.selectedOptionId).toBe('b');
  });
  it('leaves historical answers pending even after missing defaults are supplied', async () => {
    for (const time of [null, '16:00']) {
      memory.put('meeting_automation_config/default', { ...config, defaultMeetingTime: time });
      await unchanged(() => deliver(answer()));
      expect((await history())?.decision?.state).toBe('pending');
    }
    expect(memory.paths('events')).toEqual([]);
  });
  it('rejects manual booking during a scheduler run without creating an event or report', async () => {
    await unchanged(() => Promise.all([tick(), choose({ optionId: 'b' })]));
    expect(memory.paths('events')).toEqual([]);
    expect(memory.paths('email_reminders')).toEqual([]);
  });
  it('refuses another admin before an unresolved tie has a decision document', async () => {
    setup();
    ballot('m2', ['b', 'a'], []);
    await unchanged(() => choose({ optionId: 'a' }, 'other-admin'));
    expect(memory.get(decisionPath)).toBeUndefined();
  });
  it('keeps private tie choices immutable when public result metadata or options have changed', async () => {
    memory.put(pollPath, { ...poll, result_status: 'needs_schedule', auto_schedule: false, tie_option_ids: [] });
    memory.put('meeting_poll_options/c', options('27', 2));
    await unchanged(() => {
      choose({ optionId: 'a' }, 'other-admin');
      choose({ optionId: 'c' });
      choose({ optionId: 'a' });
    });
    expect((await history())?.decision).toEqual(decision);
  });
  it('rejects a past selected date and a missing date-only time', async () => {
    memory.put('meeting_poll_options/a', options('01', 0));
    await unchanged(() => choose({ optionId: 'a' }));
    memory.put('meeting_automation_config/default', { ...config, defaultMeetingTime: null });
    await unchanged(() => choose({ optionId: 'b' }));
    expect(memory.paths('events')).toEqual([]);
  });
});
