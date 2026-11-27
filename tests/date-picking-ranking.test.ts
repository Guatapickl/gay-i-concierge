import { describe, expect, it } from 'vitest';
import { RESULTS_TOP_DAYS, chooseBooking, rankDatePickingDays, type DayTally, type MemberDays } from '@/lib/date-picking-ranking';

const tally = (date: string, unavailable: number, preferred: number, available = 5 - unavailable): DayTally => ({ date, optionId: `opt-${date}`, unavailable, preferred, available });
const member = (userId: string, preferredDates: string[], unavailableDates: string[]): MemberDays => ({ userId, answer: 'saved', preferredDates, unavailableDates });

describe('ranking: fewest unavailable, then most preferred (D2)', () => {
  it('puts fewer unavailable ahead of more preferred', () => {
    const { ranked } = rankDatePickingDays([tally('2027-01-05', 1, 5), tally('2027-01-06', 0, 0)], [], null);
    expect(ranked.map(d => d.date)).toEqual(['2027-01-06', '2027-01-05']);
  });

  it('breaks a tie on unavailable by the most preferred', () => {
    const { ranked } = rankDatePickingDays([tally('2027-01-05', 1, 1), tally('2027-01-06', 1, 3), tally('2027-01-07', 1, 2)], [], null);
    expect(ranked.map(d => d.date)).toEqual(['2027-01-06', '2027-01-07', '2027-01-05']);
  });

  it('breaks a full tie by the earlier day, whatever order the days arrive in', () => {
    const days = [tally('2027-01-09', 0, 2), tally('2027-01-03', 0, 2), tally('2027-01-06', 0, 2)];
    expect(rankDatePickingDays(days, [], null).ranked.map(d => d.date)).toEqual(['2027-01-03', '2027-01-06', '2027-01-09']);
    expect(rankDatePickingDays([...days].reverse(), [], null).ranked.map(d => d.date)).toEqual(['2027-01-03', '2027-01-06', '2027-01-09']);
  });

  it('names who cannot make each day, from saved answers only', () => {
    const members = [member('b', [], ['2027-01-05']), member('a', [], ['2027-01-05']), { ...member('c', [], ['2027-01-05']), answer: 'no_answer' as const }];
    expect(rankDatePickingDays([tally('2027-01-05', 2, 0)], members, null).ranked[0].unavailableUserIds).toEqual(['a', 'b']);
  });

  it('lists five days in the results email', () => {
    expect(RESULTS_TOP_DAYS).toBe(5);
  });
});

describe("Robert's unavailable days are dropped (D3)", () => {
  const days = [tally('2027-01-05', 1, 4), tally('2027-01-06', 1, 1), tally('2027-01-07', 2, 0)];
  const members = [member('robert', ['2027-01-06'], ['2027-01-05']), member('ana', ['2027-01-05'], ['2027-01-06', '2027-01-07'])];

  it('removes a day Robert marked unavailable, even when it would rank first', () => {
    const { ranked, droppedByOrganizer } = rankDatePickingDays(days, members, 'robert');
    expect(ranked.map(d => d.date)).toEqual(['2027-01-06', '2027-01-07']);
    expect(droppedByOrganizer.map(d => d.date)).toEqual(['2027-01-05']);
  });

  it("drops nothing for someone else's unavailable days, or when Robert has not answered", () => {
    expect(rankDatePickingDays(days, members, null).ranked.map(d => d.date)).toEqual(['2027-01-05', '2027-01-06', '2027-01-07']);
    expect(rankDatePickingDays(days, members.slice(1), 'robert').droppedByOrganizer).toEqual([]);
  });

  it("drops Robert's day before ties are broken", () => {
    const tied = [tally('2027-01-02', 0, 2), tally('2027-01-03', 0, 2)];
    const { ranked } = rankDatePickingDays(tied, [member('robert', [], ['2027-01-02'])], 'robert');
    expect(ranked.map(d => d.date)).toEqual(['2027-01-03']);
  });
});

describe('the automatic booking choice (D6)', () => {
  it('books the top-ranked day', () => {
    const ranking = rankDatePickingDays([tally('2027-01-05', 1, 0), tally('2027-01-06', 0, 1)], [], null);
    expect(chooseBooking(ranking, 3)).toEqual({ kind: 'book', day: expect.objectContaining({ date: '2027-01-06' }) });
  });
  it('books nothing with no answers, no day left, or nobody available', () => {
    expect(chooseBooking(rankDatePickingDays([tally('2027-01-05', 0, 0, 0)], [], null), 0)).toEqual({ kind: 'no_answers' });
    expect(chooseBooking({ ranked: [], droppedByOrganizer: [] }, 2)).toEqual({ kind: 'no_day_left' });
    expect(chooseBooking(rankDatePickingDays([tally('2027-01-05', 2, 0, 0)], [], null), 2)).toEqual({ kind: 'nobody_available' });
  });
});
