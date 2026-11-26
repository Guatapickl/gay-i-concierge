import { describe, expect, it } from 'vitest';
import {
  DAY_STATE_CYCLE, DAY_STATE_LABEL, ROOM_BOOKING_LEAD_DAYS, VOTING_DAYS, addDays, ballotFromStates, closesAtFor,
  datePickingOptionId, datePickingPath, datePickingPollId, dayStates, firstOfferedDate, isMonth, monthDays, monthGrid,
  nextDayState, offeredDays,
} from '@/lib/date-picking-days';

describe('which days are offered', () => {
  it('offers the whole month when voting closes well before it', () => {
    // Opened 15 December, closes 22 December, first bookable day 29 December.
    const closesAt = closesAtFor(new Date('2026-12-15T15:00:00Z'));
    expect(closesAt).toBe('2026-12-22T15:00:00.000Z');
    expect(offeredDays('2027-01', closesAt)).toEqual(monthDays('2027-01'));
    expect(monthDays('2027-01')).toHaveLength(31);
  });

  it('hides the days inside the lead time after closing', () => {
    // Closes Monday 4 January (New York), so 4 to 10 January are too soon and 11 January is the first day offered.
    const days = offeredDays('2027-01', '2027-01-04T17:00:00Z');
    expect(days[0]).toBe('2027-01-11');
    expect(days).toHaveLength(21);
    for (const hidden of ['2027-01-01', '2027-01-04', '2027-01-10']) expect(days).not.toContain(hidden);
    expect(days.at(-1)).toBe('2027-01-31');
  });

  it('counts the lead time from the New York calendar day of closing', () => {
    // 03:00 UTC on 5 January is still 4 January in New York.
    expect(firstOfferedDate('2027-01-05T03:00:00Z')).toBe('2027-01-11');
    expect(firstOfferedDate('2027-01-05T06:00:00Z')).toBe('2027-01-12');
  });

  it('takes the lead time from the one named setting', () => {
    const closesAt = '2027-01-04T17:00:00Z';
    expect(offeredDays('2027-01', closesAt)).toEqual(offeredDays('2027-01', closesAt, ROOM_BOOKING_LEAD_DAYS));
    expect(firstOfferedDate(closesAt)).toBe(addDays('2027-01-04', ROOM_BOOKING_LEAD_DAYS));
    // A different notice period moves the first offered day and nothing else.
    expect(offeredDays('2027-01', closesAt, 10)[0]).toBe('2027-01-14');
    expect(offeredDays('2027-01', closesAt, 0)[0]).toBe('2027-01-04');
  });

  it('offers nothing when the month is over before the lead time ends', () => {
    expect(offeredDays('2027-01', '2027-01-27T17:00:00Z')).toEqual([]);
  });

  it('keeps voting open for the planned number of days', () => {
    const opened = new Date('2026-12-15T15:00:00Z');
    expect(Date.parse(closesAtFor(opened)) - opened.getTime()).toBe(VOTING_DAYS * 86_400_000);
  });

  it('handles month lengths and rejects malformed input', () => {
    expect(monthDays('2027-02')).toHaveLength(28);
    expect(monthDays('2028-02')).toHaveLength(29);
    expect(isMonth('2027-13')).toBe(false);
    expect(isMonth('2027-1')).toBe(false);
    expect(isMonth(undefined)).toBe(false);
    expect(() => datePickingPollId('January')).toThrow();
    expect(() => datePickingPath('../admin')).toThrow();
    expect(() => datePickingOptionId('date-picking-2027-01', '2027-01-32')).toThrow();
    expect(() => firstOfferedDate('soon')).toThrow();
  });

  it('names the cycle, its days and its page after the month', () => {
    expect(datePickingPollId('2027-01')).toBe('date-picking-2027-01');
    expect(datePickingOptionId('date-picking-2027-01', '2027-01-11')).toBe('date-picking-2027-01-2027-01-11');
    expect(datePickingPath('2027-01')).toBe('/dates/2027-01');
  });

  it('lays the month out in Sunday-first weeks', () => {
    const grid = monthGrid('2027-01'); // 1 January 2027 is a Friday.
    expect(grid.slice(0, 6)).toEqual([null, null, null, null, null, '2027-01-01']);
    expect(grid).toHaveLength(42);
    expect(grid.filter(Boolean)).toEqual(monthDays('2027-01'));
  });
});

describe('the three states of a day', () => {
  it('cycles available, I prefer this day, unavailable, and back', () => {
    expect(DAY_STATE_CYCLE).toEqual(['available', 'preferred', 'unavailable']);
    expect(nextDayState('available')).toBe('preferred');
    expect(nextDayState('preferred')).toBe('unavailable');
    expect(nextDayState('unavailable')).toBe('available');
    expect(DAY_STATE_LABEL).toEqual({ available: 'Available', preferred: 'I prefer this day', unavailable: 'Unavailable' });
  });

  it('opens every offered day as available when nothing is saved', () => {
    expect(dayStates(['a', 'b', 'c'], null)).toEqual({ a: 'available', b: 'available', c: 'available' });
  });

  it('restores a saved ballot and turns the marks back into the same ballot', () => {
    const ballot = { unavailableOptionIds: ['b'], preferredOptionIds: ['a', 'd'] };
    const states = dayStates(['a', 'b', 'c', 'd'], ballot);
    expect(states).toEqual({ a: 'preferred', b: 'unavailable', c: 'available', d: 'preferred' });
    expect(ballotFromStates(states)).toEqual(ballot);
  });

  it('puts no limit on preferred days', () => {
    const ids = monthDays('2027-01');
    const all = Object.fromEntries(ids.map(id => [id, 'preferred' as const]));
    expect(ballotFromStates(all)).toEqual({ unavailableOptionIds: [], preferredOptionIds: ids });
  });
});
