"use client";

import { useEffect, useMemo, useState } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import { CalendarDays } from 'lucide-react';
import { useCurrentUser } from '@/hooks/useCurrentUser';
import { useDatePickingSchedule } from '@/hooks/useDatePickingSchedule';
import { calendarOptions, getFinalCalendarOptions, getMyDates, PENDING_DEADLINE, saveMyDates } from '@/lib/date-picking-client';
import {
  DAY_STATE_CYCLE, DAY_STATE_LABEL, ROOM_BOOKING_LEAD_DAYS, ballotFromStates, datePickingPath, dayStates,
  isMonth, monthLabel, monthName, nextDayState, type DateBallotInput, type DayState,
} from '@/lib/date-picking-days';
import { formatPollDeadline, isPollOpen, newYorkDate } from '@/lib/poll-scheduling';
import type { MeetingPoll } from '@/types/supabase';
import DatePickingCalendar, { DayStateIcon } from '@/components/DatePickingCalendar';
import { Alert, Button, LoadingSpinner } from '@/components/ui';

export default function DatePickingPage() {
  const params = useParams();
  const raw = Array.isArray(params?.month) ? params?.month[0] : (params?.month as string | undefined);
  const month = isMonth(raw) ? raw : null;

  const { userId, loading } = useCurrentUser();
  const { schedule, error } = useDatePickingSchedule(userId);
  if (!month) {
    return (
      <div className="card p-8 text-center max-w-md mx-auto animate-fade-in">
        <p className="font-semibold text-foreground mb-1">That calendar link is not valid</p>
        <p className="text-sm text-foreground-muted mb-4">Open the link from your club email again.</p>
        <Link href="/" className="btn-brand inline-flex text-sm">Home</Link>
      </div>
    );
  }
  if (loading) return <LoadingSpinner text="Loading the calendar…" className="mt-8" />;
  if (!userId) {
    return (
      <div className="card p-8 text-center max-w-md mx-auto animate-fade-in">
        <CalendarDays className="w-8 h-8 mx-auto text-primary mb-3" aria-hidden="true" />
        <p className="font-semibold text-foreground mb-1">Sign in to pick your dates</p>
        <p className="text-sm text-foreground-muted mb-4">You will come straight back to the {monthName(month)} calendar.</p>
        <Link href={`/auth/sign-in?next=${encodeURIComponent(datePickingPath(month))}`} className="btn-brand inline-flex text-sm">Sign in</Link>
      </div>
    );
  }
  if (error) return <Alert variant="error">{error}</Alert>;
  if (!schedule) return <LoadingSpinner text="Checking the meeting schedule…" className="mt-8" />;
  const poll = schedule.cycles.find(cycle => cycle.target_month === month);
  if (!poll) {
    return (
      <div className="card p-8 text-center max-w-md mx-auto animate-fade-in">
        <p className="font-semibold text-foreground mb-1">No date picking for {monthLabel(month)}</p>
        <p className="text-sm text-foreground-muted mb-4">The calendar opens when the preceding meeting is scheduled.</p>
        <Link href="/events" className="btn-brand inline-flex text-sm">Meetings</Link>
      </div>
    );
  }

  return <MemberCalendar key={`${userId}/${poll.id}`} poll={poll} month={month} userId={userId} />;
}

function MemberCalendar({ poll, month, userId }: { poll: MeetingPoll; month: string; userId: string }) {
  const [mine, setMine] = useState<DateBallotInput | null | undefined>(undefined);
  const [edits, setEdits] = useState<Record<string, DayState>>({});
  const [finalOptions, setFinalOptions] = useState<Record<string, string> | null>(null);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ text: string; variant: 'success' | 'error' | 'info' } | null>(null);

  useEffect(() => {
    let active = true;
    getMyDates(poll.id, userId).then(value => { if (active) setMine(value); }, err => { if (active) setError(err.message); });
    return () => { active = false; };
  }, [poll.id, userId]);
  useEffect(() => {
    if (poll.status !== 'closed') return undefined;
    let active = true;
    getFinalCalendarOptions(poll.id).then(rows => {
      if (active) setFinalOptions(Object.fromEntries(rows.map(o => [newYorkDate(o.option_datetime), o.id])));
    }, err => { if (active) setError(err.message); });
    return () => { active = false; };
  }, [poll.id, poll.status]);
  const optionByDate = useMemo(() => poll.status === 'closed' ? finalOptions : calendarOptions(month, poll.id, poll.closes_at),
    [poll.status, poll.id, poll.closes_at, month, finalOptions]);
  if (error) return <Alert variant="error">{error}</Alert>;
  if (mine === undefined || !optionByDate) return <LoadingSpinner text="Loading the calendar…" className="mt-8" />;

  const open = isPollOpen(poll);
  const saved = mine !== null;
  const states = dayStates(Object.values(optionByDate), mine);
  let dirty = false;
  if (open) for (const [id, state] of Object.entries(edits)) {
    if (id in states && states[id] !== state) { states[id] = state; dirty = true; }
  }
  const counts = Object.fromEntries(DAY_STATE_CYCLE.map(state => [state, Object.values(states).filter(s => s === state).length])) as Record<DayState, number>;
  const hiddenDays = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)), 0)).getUTCDate() - Object.keys(optionByDate).length;

  const tapDay = (optionId: string) => {
    if (!open || saving) return;
    setEdits(previous => ({ ...previous, [optionId]: nextDayState(previous[optionId] ?? states[optionId]) }));
    setMessage(null);
  };

  const save = async () => {
    if (!isPollOpen(poll)) {
      setMessage({ text: 'Voting has closed. Your last saved dates were kept.', variant: 'info' });
      return;
    }
    setSaving(true);
    setMessage(null);
    try {
      const ballot = ballotFromStates(states);
      await saveMyDates(poll.id, ballot);
      setMine(ballot);
      setEdits({});
      setMessage({ text: 'Your dates are saved. You can change them until voting closes.', variant: 'success' });
    } catch (error) {
      setMessage({ text: error instanceof Error ? error.message : 'Could not save your dates. Please try again.', variant: 'error' });
    } finally {
      setSaving(false);
    }
  };

  const status = !open
    ? saved ? 'Voting has closed. These are the dates you saved.' : 'Voting has closed. You did not save any dates.'
    : dirty ? 'You have changes that are not saved yet.'
    : saved ? 'Your dates are saved.'
    : 'Nothing is saved yet. Press Save my dates, even if every day works for you.';

  return (
    <div className="max-w-2xl mx-auto space-y-6 animate-fade-in">
      <header>
        <p className="eyebrow mb-2">{open ? 'Date picking open' : 'Date picking closed'}</p>
        <h1 className="page-heading">Pick your {monthName(month)} dates</h1>
        <p className="text-foreground-muted mt-2">
          Every day starts as available. Tap a day to change it to “I prefer this day”, tap again for “unavailable”, and once more to go back. Prefer as many days as you like.
        </p>
        <p className="text-[11px] font-mono text-foreground-faint mt-3" role="status">
          {poll.closes_at ? `${open ? 'Open until' : 'Closed'} ${formatPollDeadline(poll.closes_at)}` : open ? PENDING_DEADLINE : 'Voting has closed.'}
        </p>
      </header>

      <ul className="flex flex-wrap gap-x-5 gap-y-2 text-sm text-foreground-muted" aria-label="What the marks mean">
        {DAY_STATE_CYCLE.map(state => (
          <li key={state} className="inline-flex items-center gap-1.5">
            <DayStateIcon state={state} className={`w-4 h-4 ${state === 'preferred' ? 'text-primary' : ''}`} />
            {DAY_STATE_LABEL[state]}
          </li>
        ))}
      </ul>

      <section aria-label={`${monthLabel(month)} calendar`} className="card p-3 sm:p-5">
        <h2 className="section-heading mb-3">{monthLabel(month)}</h2>
        <DatePickingCalendar month={month} optionByDate={optionByDate} states={states} readOnly={!open || saving} onTapDay={tapDay} />
        {hiddenDays > 0 && (
          <p className="text-xs text-foreground-faint mt-3">
            Days marked “Too soon” fall less than {ROOM_BOOKING_LEAD_DAYS} days after voting closes, which is too late to request a room.
          </p>
        )}
      </section>

      <div className="card p-5 space-y-3">
        <p className="text-sm text-foreground" data-testid="date-picking-counts">
          {counts.preferred} preferred · {counts.unavailable} unavailable · {counts.available} available
        </p>
        <p className="text-sm text-foreground-muted" role="status" data-testid="date-picking-status">{status}</p>
        {open && (
          <Button variant="primary" onClick={save} disabled={saving || !Object.keys(optionByDate).length}>
            {saving ? 'Saving…' : 'Save my dates'}
          </Button>
        )}
      </div>

      {message && <Alert variant={message.variant} onClose={() => setMessage(null)}>{message.text}</Alert>}
    </div>
  );
}
