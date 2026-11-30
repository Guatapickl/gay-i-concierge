"use client";

import { useEffect, useMemo, useState } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import { CalendarDays } from 'lucide-react';
import { currentUser } from '@/lib/firebase/authClient';
import { getDatePicking, getMyDates, saveMyDates } from '@/lib/date-picking-client';
import {
  DAY_STATE_CYCLE, DAY_STATE_LABEL, ROOM_BOOKING_LEAD_DAYS, ballotFromStates, datePickingPath, dayStates,
  isMonth, monthLabel, monthName, nextDayState, type DayState,
} from '@/lib/date-picking-days';
import { formatPollDeadline, isPollOpen, newYorkDate } from '@/lib/poll-scheduling';
import type { PollWithOptions } from '@/lib/polls';
import DatePickingCalendar, { DayStateIcon } from '@/components/DatePickingCalendar';
import { Alert, Button, LoadingSpinner } from '@/components/ui';

type View =
  | { kind: 'loading' }
  | { kind: 'signed-out' }
  | { kind: 'missing' }
  | { kind: 'error'; text: string }
  | { kind: 'ready'; poll: PollWithOptions };

export default function DatePickingPage() {
  const params = useParams();
  const raw = Array.isArray(params?.month) ? params?.month[0] : (params?.month as string | undefined);
  const month = isMonth(raw) ? raw : null;

  const [view, setView] = useState<View>({ kind: 'loading' });
  const [states, setStates] = useState<Record<string, DayState>>({});
  /** True once this member has a saved ballot: they count as having answered. */
  const [saved, setSaved] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [clockNow, setClockNow] = useState(() => Date.now());
  const [message, setMessage] = useState<{ text: string; variant: 'success' | 'error' | 'info' } | null>(null);

  useEffect(() => {
    if (!month) return undefined;
    let cancelled = false;
    (async () => {
      try {
        const user = await currentUser();
        if (cancelled) return;
        if (!user) { setView({ kind: 'signed-out' }); return; }
        const poll = await getDatePicking(month);
        if (cancelled) return;
        if (!poll) { setView({ kind: 'missing' }); return; }
        const mine = await getMyDates(poll.id, user.uid);
        if (cancelled) return;
        // A member with nothing saved sees every offered day as available.
        setStates(dayStates(poll.options.map(o => o.id), mine));
        setSaved(mine !== null);
        setView({ kind: 'ready', poll });
      } catch (error) {
        if (!cancelled) setView({ kind: 'error', text: error instanceof Error ? error.message : 'Could not load the calendar.' });
      }
    })();
    return () => { cancelled = true; };
  }, [month]);

  const poll = view.kind === 'ready' ? view.poll : null;
  const deadline = poll?.closes_at;
  useEffect(() => {
    if (!deadline) return;
    const cutoff = Date.parse(deadline);
    // Browser timers take a signed 32-bit millisecond delay. An early-opened
    // calendar can stay on screen longer than that before its meeting day.
    const maxDelay = 2 ** 31 - 1;
    let timer: ReturnType<typeof setTimeout>;
    function schedule() {
      const remaining = cutoff - Date.now();
      timer = setTimeout(() => {
        setClockNow(Date.now());
        if (Date.now() < cutoff) schedule();
      }, Math.min(Math.max(remaining, 0), maxDelay));
    }
    schedule();
    return () => clearTimeout(timer);
  }, [deadline]);
  const optionByDate = useMemo(
    () => Object.fromEntries((poll?.options ?? []).map(o => [newYorkDate(o.option_datetime), o.id])),
    [poll],
  );

  if (!month) {
    return (
      <div className="card p-8 text-center max-w-md mx-auto animate-fade-in">
        <p className="font-semibold text-foreground mb-1">That calendar link is not valid</p>
        <p className="text-sm text-foreground-muted mb-4">Open the link from your club email again.</p>
        <Link href="/" className="btn-brand inline-flex text-sm">Home</Link>
      </div>
    );
  }
  if (view.kind === 'loading') return <LoadingSpinner text="Loading the calendar…" className="mt-8" />;
  if (view.kind === 'signed-out') {
    return (
      <div className="card p-8 text-center max-w-md mx-auto animate-fade-in">
        <CalendarDays className="w-8 h-8 mx-auto text-primary mb-3" aria-hidden="true" />
        <p className="font-semibold text-foreground mb-1">Sign in to pick your dates</p>
        <p className="text-sm text-foreground-muted mb-4">You will come straight back to the {monthName(month)} calendar.</p>
        <Link href={`/auth/sign-in?next=${encodeURIComponent(datePickingPath(month))}`} className="btn-brand inline-flex text-sm">Sign in</Link>
      </div>
    );
  }
  if (view.kind === 'error') return <Alert variant="error">{view.text}</Alert>;
  if (view.kind === 'missing' || !poll) {
    return (
      <div className="card p-8 text-center max-w-md mx-auto animate-fade-in">
        <p className="font-semibold text-foreground mb-1">No date picking for {monthLabel(month)}</p>
        <p className="text-sm text-foreground-muted mb-4">The calendar opens when the preceding meeting is scheduled.</p>
        <Link href="/events" className="btn-brand inline-flex text-sm">Meetings</Link>
      </div>
    );
  }

  const open = isPollOpen(poll, clockNow);
  const counts = Object.fromEntries(DAY_STATE_CYCLE.map(state => [state, Object.values(states).filter(s => s === state).length])) as Record<DayState, number>;
  const hiddenDays = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)), 0)).getUTCDate() - poll.options.length;

  const tapDay = (optionId: string) => {
    if (!open || saving) return;
    setStates(previous => ({ ...previous, [optionId]: nextDayState(previous[optionId] ?? 'available') }));
    setDirty(true);
    setMessage(null);
  };

  const save = async () => {
    if (!isPollOpen(poll)) {
      setClockNow(Date.now());
      setMessage({ text: 'Voting has closed. Your last saved dates were kept.', variant: 'info' });
      return;
    }
    setSaving(true);
    setMessage(null);
    try {
      await saveMyDates(poll.id, ballotFromStates(states));
      setSaved(true);
      setDirty(false);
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
        {poll.closes_at && (
          <p className="text-[11px] font-mono text-foreground-faint mt-3">
            {open ? 'Open until' : 'Closed'} {formatPollDeadline(poll.closes_at)}
          </p>
        )}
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
          <Button variant="primary" onClick={save} disabled={saving}>
            {saving ? 'Saving…' : 'Save my dates'}
          </Button>
        )}
      </div>

      {message && <Alert variant={message.variant} onClose={() => setMessage(null)}>{message.text}</Alert>}
    </div>
  );
}
