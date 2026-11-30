/**
 * Date picking: which days of a month members are offered, and the three
 * states a member can give a day. Pure date arithmetic on `YYYY-MM-DD`
 * strings, no SDK imports, so the page, the server and the tests share it.
 *
 * One cycle is one `meeting_polls` document of kind `date_picking` with one
 * `meeting_poll_options` document per offered day.
 */
import { followingMonth } from './meeting-workflow-dates';
import { newYorkDate, newYorkMeetingTime } from './poll-scheduling';

/**
 * Days of notice the Center needs to reserve a room. A day is offered only
 * when it falls at least this many days after voting closes.
 * Source: Robert's answer to decision D4 on 2026-11-25, "Hide days within 7
 * days of closing" (docs/plans/2026-11-25-streamlined-site-plan.md). The
 * Center's real notice period is still unknown; this is his chosen default
 * until he supplies it. Change it here and nowhere else.
 */
export const ROOM_BOOKING_LEAD_DAYS = 7;

/**
 * The reminder goes on day four of voting, counting the day the
 * invitation went out as day one, at 10 am New York time.
 * Source: the plan's section 4, "One email at 10 am on day four, only to
 * members who have not saved their dates. Never a second one."
 */
export const REMINDER_DAY = 4;
export const REMINDER_TIME = '10:00';

/** When the reminder for a cycle opened at `openedAt` is due. */
export function reminderDueAt(openedAt: string): string {
  return newYorkMeetingTime(addDays(newYorkDate(openedAt), REMINDER_DAY - 1), REMINDER_TIME);
}

export const DATE_PICKING_KIND = 'date_picking';

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const DAY = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const DAY_MS = 86_400_000;

export function isMonth(value: unknown): value is string {
  return typeof value === 'string' && MONTH.test(value);
}

/** One cycle per month: the document ID is the month, so a second start cannot create a second cycle. */
export function datePickingPollId(month: string): string {
  if (!isMonth(month)) throw new Error('Invalid month');
  return `date-picking-${month}`;
}

export function datePickingOptionId(pollId: string, date: string): string {
  if (!DAY.test(date)) throw new Error('Invalid date');
  return `${pollId}-${date}`;
}

export function datePickingPath(month: string): string {
  if (!isMonth(month)) throw new Error('Invalid month');
  return `/dates/${month}`;
}

export function addDays(date: string, days: number): string {
  if (!DAY.test(date)) throw new Error('Invalid date');
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
}

/** Every calendar day of a month, in order. */
export function monthDays(month: string): string[] {
  if (!isMonth(month)) throw new Error('Invalid month');
  const [year, m] = month.split('-').map(Number);
  const count = new Date(Date.UTC(year, m, 0)).getUTCDate();
  return Array.from({ length: count }, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`);
}

/** Robert's November 30 decision: midnight ending the next scheduled meeting's New York date. */
export function closesAtFor(meetingAt: string | Date): string {
  return newYorkMeetingTime(addDays(newYorkDate(meetingAt instanceof Date ? meetingAt.toISOString() : meetingAt), 1), '00:00');
}

export type CalendarMeeting = { id: string; event_datetime?: string | null; status?: string | null; source_poll_id?: string | null };
export type DeadlineAnchor = {
  source_event_id?: string | null;
  opened_at?: string | null;
  deadline_from_opening_meeting?: boolean;
};
export type VoteDeadline = { eventId: string | null; closesAt: string | null };

/** Only scheduled events can open a vote or set its deadline. Undated drafts and cancelled meetings cannot. */
export function isScheduledMeeting(event: CalendarMeeting): event is CalendarMeeting & { event_datetime: string } {
  return !!event.event_datetime && Number.isFinite(Date.parse(event.event_datetime))
    && !['cancelled', 'canceled', 'unscheduled', 'draft'].includes(event.status ?? '');
}

export type ScheduledMeeting = CalendarMeeting & { event_datetime: string };

/** One monthly vote. If several meetings share a month, the first can open the vote and a later one can set its cutoff. */
export function scheduledMeetings(events: CalendarMeeting[]): Map<string, ScheduledMeeting> {
  const meetings = new Map<string, ScheduledMeeting>();
  for (const event of events) {
    if (!isScheduledMeeting(event)) continue;
    const month = followingMonth(newYorkDate(event.event_datetime));
    const previous = meetings.get(month);
    if (!previous || Date.parse(event.event_datetime) < Date.parse(previous.event_datetime)
      || (Date.parse(event.event_datetime) === Date.parse(previous.event_datetime) && event.id < previous.id)) {
      meetings.set(month, event);
    }
  }
  return meetings;
}

/** An explicitly designated opener sets its own cycle’s deadline. Otherwise the
 * first distinct meeting after the opener sets it. Without an opener, look forward from
 * the opening instant (legacy cycles without it use their calendar month). */
export function resolveDatePickingDeadline(events: CalendarMeeting[], month: string, anchor: DeadlineAnchor): VoteDeadline {
  const scheduled = events.filter(isScheduledMeeting);
  // An absent field is a pre-migration cycle. An explicit null records a
  // manual opening with no opening meeting, which must stay distinct.
  const { source_event_id: sourceEventId, opened_at: openedAt } = anchor;
  const source = sourceEventId === undefined ? scheduledMeetings(scheduled).get(month)
    : scheduled.find(event => event.id === sourceEventId);
  const pollId = datePickingPollId(month);
  if (anchor.deadline_from_opening_meeting === true && source && source.id === sourceEventId && source.source_poll_id !== pollId) {
    return { eventId: source.id, closesAt: closesAtFor(source.event_datetime) };
  }
  const openingTime = openedAt ? Date.parse(openedAt) : NaN;
  const next = scheduled.filter(event => {
    if (event.id === source?.id || event.source_poll_id === pollId) return false;
    const when = Date.parse(event.event_datetime);
    if (source) return when > Date.parse(source.event_datetime);
    if (Number.isFinite(openingTime)) return when >= openingTime;
    return newYorkDate(event.event_datetime).slice(0, 7) >= month;
  }).sort((a, b) => Date.parse(a.event_datetime) - Date.parse(b.event_datetime) || a.id.localeCompare(b.id))[0];
  return next ? { eventId: next.id, closesAt: closesAtFor(next.event_datetime) } : { eventId: null, closesAt: null };
}

/** The first day that leaves the room lead time after voting closes (New York calendar days). */
export function firstOfferedDate(closesAt: string, leadDays = ROOM_BOOKING_LEAD_DAYS): string {
  if (!Number.isFinite(Date.parse(closesAt))) throw new Error('Invalid closing time');
  return addDays(newYorkDate(closesAt), leadDays);
}

/** Every day of the month except days inside the lead time after closing. */
export function offeredDays(month: string, closesAt: string | null, leadDays = ROOM_BOOKING_LEAD_DAYS): string[] {
  if (closesAt === null) return monthDays(month);
  const first = firstOfferedDate(closesAt, leadDays);
  return monthDays(month).filter(date => date >= first);
}

export function monthLabel(month: string): string {
  if (!isMonth(month)) throw new Error('Invalid month');
  return new Date(`${month}-01T12:00:00Z`).toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
}

export function monthName(month: string): string {
  if (!isMonth(month)) throw new Error('Invalid month');
  return new Date(`${month}-01T12:00:00Z`).toLocaleDateString('en-US', { month: 'long', timeZone: 'UTC' });
}

export function dayLabel(date: string): string {
  if (!DAY.test(date)) throw new Error('Invalid date');
  return new Date(`${date}T12:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'long', month: 'long', day: 'numeric' });
}

/** Sunday-first week rows for a month grid; null pads the first and last week. */
export function monthGrid(month: string): (string | null)[] {
  const days = monthDays(month);
  const lead = new Date(`${days[0]}T12:00:00Z`).getUTCDay();
  const cells: (string | null)[] = [...Array<null>(lead).fill(null), ...days];
  while (cells.length % 7 !== 0) cells.push(null);
  return cells;
}

export type DayState = 'available' | 'preferred' | 'unavailable';

/** Tapping a day moves it one step: available, I prefer this day, unavailable, and back to available. */
export const DAY_STATE_CYCLE: readonly DayState[] = ['available', 'preferred', 'unavailable'];

export const DAY_STATE_LABEL: Record<DayState, string> = {
  available: 'Available',
  preferred: 'I prefer this day',
  unavailable: 'Unavailable',
};

export function nextDayState(state: DayState): DayState {
  return DAY_STATE_CYCLE[(DAY_STATE_CYCLE.indexOf(state) + 1) % DAY_STATE_CYCLE.length];
}

export type DateBallotInput = { unavailableOptionIds: string[]; preferredOptionIds: string[] };

/** A day with no saved mark is available: that is how the calendar opens. */
export function dayStates(optionIds: string[], ballot: DateBallotInput | null): Record<string, DayState> {
  const unavailable = new Set(ballot?.unavailableOptionIds ?? []);
  const preferred = new Set(ballot?.preferredOptionIds ?? []);
  return Object.fromEntries(optionIds.map(id => [id, unavailable.has(id) ? 'unavailable' : preferred.has(id) ? 'preferred' : 'available'] as const));
}

export function ballotFromStates(states: Record<string, DayState>): DateBallotInput {
  const ids = Object.keys(states).sort();
  return {
    unavailableOptionIds: ids.filter(id => states[id] === 'unavailable'),
    preferredOptionIds: ids.filter(id => states[id] === 'preferred'),
  };
}
