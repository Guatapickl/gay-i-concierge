/**
 * Date picking results: how the days of a closed month are ranked.
 *
 * Pure functions, no SDK imports, so the server, the results page and the
 * tests share one rule.
 *
 * The rule (Robert's answer to D2 on 2026-11-25, "Fewest unavailable, then
 * most preferred"): the day the fewest members cannot make comes first; among
 * days with the same count, the day more members prefer comes first. When both
 * counts are equal the earlier day comes first, so the ranking, and the day
 * that is booked automatically (D6), never depends on storage order.
 *
 * Robert's own calendar (D3, "Yes. ACTION: Include Robert; drop his
 * unavailable days"): any day he marked unavailable is removed from the
 * ranking altogether and reported separately.
 */

/** Days listed in Robert's results email. Source: the plan's D2, "The report shows your top five days". */
export const RESULTS_TOP_DAYS = 5;

export type DayTally = {
  date: string;
  optionId: string;
  preferred: number;
  unavailable: number;
  available: number;
};

export type MemberDays = {
  userId: string;
  answer: 'saved' | 'no_answer';
  preferredDates: string[];
  unavailableDates: string[];
};

export type RankedDay = DayTally & {
  /** Members who saved and marked this day unavailable, by user ID, sorted. */
  unavailableUserIds: string[];
};

export type DatePickingRanking = {
  /** Every offered day still in the running, best first. */
  ranked: RankedDay[];
  /** Days dropped because the organizer marked them unavailable (D3), in date order. */
  droppedByOrganizer: RankedDay[];
};

/** Fewest unavailable, then most preferred, then the earlier day. */
export function compareDays(a: DayTally, b: DayTally): number {
  return a.unavailable - b.unavailable || b.preferred - a.preferred || a.date.localeCompare(b.date);
}

export function rankDatePickingDays(days: DayTally[], members: MemberDays[], organizerUid: string | null | undefined): DatePickingRanking {
  const saved = members.filter(m => m.answer === 'saved');
  const organizer = organizerUid ? saved.find(m => m.userId === organizerUid) : undefined;
  const organizerOut = new Set(organizer?.unavailableDates ?? []);
  const withNames = days.map(day => ({
    ...day,
    unavailableUserIds: saved.filter(m => m.unavailableDates.includes(day.date)).map(m => m.userId).sort(),
  }));
  return {
    ranked: withNames.filter(day => !organizerOut.has(day.date)).sort(compareDays),
    droppedByOrganizer: withNames.filter(day => organizerOut.has(day.date)).sort((a, b) => a.date.localeCompare(b.date)),
  };
}

export type BookingChoice =
  | { kind: 'book'; day: RankedDay }
  | { kind: 'no_answers' }
  | { kind: 'no_day_left' }
  | { kind: 'nobody_available' };

/**
 * Which day is booked automatically when voting closes (D6, "Book the top
 * day automatically"). Nothing is booked when nobody saved an answer, when
 * every day was dropped, or when not one member who answered can make even
 * the top day, because a booking there would be a meeting nobody attends.
 */
export function chooseBooking(ranking: DatePickingRanking, answered: number): BookingChoice {
  if (answered === 0) return { kind: 'no_answers' };
  const top = ranking.ranked[0];
  if (!top) return { kind: 'no_day_left' };
  if (top.available === 0) return { kind: 'nobody_available' };
  return { kind: 'book', day: top };
}
