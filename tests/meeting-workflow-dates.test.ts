import { describe, it, expect } from 'vitest';
import { followingMonth } from '../lib/meeting-workflow-dates';
import { newYorkDate } from '../lib/poll-scheduling';
import { monthDays } from '../lib/date-picking-days';
import { validateDateBallot } from '../lib/poll-ballots';

describe('meeting availability dates', () => {
  it('uses New York meeting day and rolls December into the next year', () => {
    expect(newYorkDate('2026-10-01T01:00:00Z')).toBe('2026-09-30');
    expect(followingMonth('2026-12-31')).toBe('2027-01');
  });
  it('includes every Saturday and Sunday and every weekday in the month', () => {
    const dates = monthDays('2026-10');
    expect(dates).toEqual(Array.from({ length: 31 }, (_, i) => `2026-10-${String(i + 1).padStart(2, '0')}`));
    expect(dates.filter((date) => [0, 6].includes(new Date(date).getUTCDay()))).toEqual([
      '2026-10-03',
      '2026-10-04',
      '2026-10-10',
      '2026-10-11',
      '2026-10-17',
      '2026-10-18',
      '2026-10-24',
      '2026-10-25',
      '2026-10-31',
    ]);
  });
  it('requires explicit saved choices and rejects the old weekend answer format', () => {
    const dates = ['2026-10-03', '2026-10-04'];
    expect(() => validateDateBallot(dates, {})).toThrow();
    expect(() => validateDateBallot(dates, { date_2026_10_03: 'Available', date_2026_10_04: 'Unavailable' })).toThrow();
    expect(
      validateDateBallot(dates, { unavailableOptionIds: [dates[1]], preferredOptionIds: [] }).availableOptionIds,
    ).toEqual([dates[0]]);
    expect(validateDateBallot(dates, { unavailableOptionIds: dates, preferredOptionIds: [] }).availableOptionIds).toEqual(
      [],
    );
  });
});
