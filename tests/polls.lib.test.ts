import { describe, it, expect } from 'vitest';
import type { Firestore } from 'firebase-admin/firestore';
import { readPollHistory } from '@/lib/poll-history';
import { MemoryFirestore, type Row } from './_memoryFirestore';

const vote = (user: string, option: string, rank: number | null, available = true) => ({
  poll_id: 'p',
  option_id: option,
  user_id: user,
  rank,
  available,
});
const record = (key: string, row: Row) => [key, row];
async function history(votes: Row[], outcome?: Row, other: Record<string, Row> = {}) {
  const memory = new MemoryFirestore({
    'meeting_polls/p': { title: 'September', status: 'closed' },
    'meeting_poll_options/b': { poll_id: 'p', sort_order: 1 },
    'meeting_poll_options/a': { poll_id: 'p', sort_order: 0 },
    'meeting_poll_votes/unrelated': { poll_id: 'another', rank: 1 },
    ...Object.fromEntries(votes.map((row, i) => record(`meeting_poll_votes/v${i}`, row))),
    ...(outcome && { 'poll_outcomes/p': outcome }),
    ...other,
  });
  const archive = await readPollHistory(memory as unknown as Firestore, 'p');
  expect(archive?.poll.id).toBe('p');
  expect(archive?.options.map((o) => o.id)).toEqual(['a', 'b']);
  expect(archive?.votes).toHaveLength(votes.length);
  expect(memory.commits).toBe(0);
  return archive!;
}
describe('archived ranked outcomes', () => {
  it('reads the recorded points, ordering, first choices and average ranks without rescoring', async () => {
    const votes = [
      ['alice', ['sep19', 'sep12', 'sep13', 'sep20']],
      ['bob', ['sep12', 'sep19', 'sep20', 'sep13']],
      ['carol', ['sep19', 'sep20', 'sep12', 'sep13']],
    ] as const;
    const rows = [
      { optionId: 'sep19', points: 11, firstChoice: 2, avgRank: 4 / 3 },
      { optionId: 'sep12', points: 9, firstChoice: 1, avgRank: 2 },
      { optionId: 'sep20', points: 6, firstChoice: 0, avgRank: 3 },
      { optionId: 'sep13', points: 4, firstChoice: 0, avgRank: 11 / 3 },
    ];
    const archived = await history(
      votes.flatMap(([user, choices]) => choices.map((id, i) => vote(user, id, i + 1))),
      { rows, respondents: 3 },
    );
    expect(archived.outcome).toMatchObject({ respondents: 3, rows });
    expect(archived.votes.map((v) => [v.user_id, v.option_id, v.rank]).sort()).toEqual(
      votes.flatMap(([user, choices]) => choices.map((id, i) => [user, id, i + 1])).sort(),
    );
  });
  it('retains both tied choices and their saved order', async () => {
    const saved = {
      outcome: 'awaiting_tie_break',
      tiedOptionIds: ['b', 'a'],
      rows: [
        { optionId: 'b', points: 3 },
        { optionId: 'a', points: 3 },
      ],
    };
    const archive = await history([vote('x', 'a', 1), vote('x', 'b', 2), vote('y', 'b', 1), vote('y', 'a', 2)], saved);
    expect(archive.outcome).toMatchObject(saved);
    expect(archive.decision).toBeNull();
  });
  it('keeps the recorded tie despite different first-choice counts', async () => {
    const saved = {
      outcome: 'awaiting_tie_break',
      tiedOptionIds: ['sep12', 'sep19'],
      rows: [
        { optionId: 'sep12', firstChoice: 1 },
        { optionId: 'sep19', firstChoice: 0 },
      ],
    };
    const archive = await history([vote('x', 'sep12', 1), vote('y', 'sep19', 3), vote('z', 'sep19', 3)], saved);
    expect(archive.outcome).toMatchObject(saved);
  });
  it('does not invent points, average ranks or a result when no report exists', async () => {
    const archive = await history([]);
    expect(archive.outcome).toBeNull();
    expect(archive.votes).toEqual([]);
    expect(archive.ballots).toEqual([]);
  });
});
describe('both generations of archived ballots', () => {
  it('preserves a superseded vote alongside the complete all-unavailable ballot and saved outcome', async () => {
    const outcome = {
      outcome: 'scheduled',
      respondents: 2,
      rows: [
        { optionId: 'a', points: 0, available: 0, unavailable: 1, unanswered: 1 },
        { optionId: 'b', points: 2, available: 1, unavailable: 1, unanswered: 0 },
      ],
    };
    const ballot = { poll_id: 'p', user_id: 'x', available_option_ids: [], unavailable_option_ids: ['a', 'b'] };
    const archive = await history([vote('x', 'a', 1), vote('y', 'b', 1)], outcome, { 'meeting_poll_ballots/new': ballot });
    expect(archive.votes).toMatchObject([vote('x', 'a', 1), vote('y', 'b', 1)]);
    expect(archive.ballots).toEqual([{ id: 'new', ...ballot }]);
    expect(archive.outcome).toMatchObject(outcome);
  });
  it('preserves unavailable and invalid ranks without adding points', async () => {
    const votes = [vote('x', 'a', 1, false), vote('y', 'a', 0), vote('z', 'b', 1.5)];
    const archive = await history(votes);
    expect(archive.votes).toMatchObject(votes);
    expect(archive.outcome).toBeNull();
  });
  it('retains a malformed available response without choosing a winner', async () => {
    const archive = await history([vote('x', 'a', null)]);
    expect(archive.votes[0]).toMatchObject({ rank: null, available: true });
    expect(archive.outcome).toBeNull();
    expect(archive.poll.selected_option_id).toBeUndefined();
  });
  it('distinguishes no respondents from an explicit absence of availability', async () => {
    const empty = await history([], { outcome: 'no_responses', respondents: 0 });
    const absent = await history([vote('x', 'a', 1, false)], { outcome: 'no_available_dates', respondents: 1 });
    expect(empty.outcome).toMatchObject({ outcome: 'no_responses', respondents: 0 });
    expect(absent.outcome).toMatchObject({ outcome: 'no_available_dates', respondents: 1 });
    expect(absent.votes[0].available).toBe(false);
  });
});
