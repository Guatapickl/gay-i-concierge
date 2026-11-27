"use client";

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useCurrentUser } from '@/hooks/useCurrentUser';
import { OrganizerRequestError, getDatePickingResults } from '@/lib/date-picking-organizer-client';
import type { DatePickingResults, ResultsDay } from '@/lib/date-picking-organizer';
import { isMonth } from '@/lib/date-picking-days';
import { formatPollDeadline } from '@/lib/poll-scheduling';
import { Alert, LoadingSpinner } from '@/components/ui';

/**
 * /dates/YYYY-MM/results: the organizer's results page (plan section 4, "How
 * the result reaches you"). Days are ranked fewest unavailable, then most
 * preferred (D2); days Robert marked unavailable are listed apart (D3); the
 * top day is booked automatically when voting closes (D6). Organizers only:
 * the API answers 401/403 for anyone else.
 */
type View =
  | { kind: 'loading' }
  | { kind: 'signed-out' }
  | { kind: 'forbidden' }
  | { kind: 'error'; text: string }
  | { kind: 'ready'; data: DatePickingResults };

function DayRow({ day, rank }: { day: ResultsDay; rank?: number }) {
  return (
    <li className="py-3">
      <p className="font-semibold">{rank ? `${rank}. ` : ''}{day.label}</p>
      <p className="text-sm text-foreground-muted">{day.available} can come · {day.preferred} prefer it · {day.unavailable} cannot make it</p>
      {day.cannotMake.length > 0 && <p className="text-sm">Cannot make it: {day.cannotMake.join(', ')}</p>}
    </li>
  );
}

export default function DatePickingResultsPage() {
  const params = useParams();
  const raw = Array.isArray(params?.month) ? params?.month[0] : (params?.month as string | undefined);
  const month = isMonth(raw) ? raw : null;
  const { userId, loading: authLoading } = useCurrentUser();
  const [view, setView] = useState<View>({ kind: 'loading' });

  useEffect(() => {
    if (authLoading || !month || !userId) return undefined;
    let cancelled = false;
    getDatePickingResults(month).then(
      data => { if (!cancelled) setView({ kind: 'ready', data }); },
      error => {
        if (cancelled) return;
        const status = error instanceof OrganizerRequestError ? error.status : null;
        if (status === 401) setView({ kind: 'signed-out' });
        else if (status === 403) setView({ kind: 'forbidden' });
        else setView({ kind: 'error', text: error instanceof Error ? error.message : String(error) });
      },
    );
    return () => { cancelled = true; };
  }, [authLoading, userId, month]);

  if (!month) return <Alert variant="error">That results link is not valid.</Alert>;
  if (!authLoading && !userId) return <Alert variant="info">Sign in as an organizer to see the results.</Alert>;
  if (view.kind === 'loading') return <LoadingSpinner text="Loading the results…" className="mt-8" />;
  if (view.kind === 'signed-out') return <Alert variant="info">Sign in as an organizer to see the results.</Alert>;
  if (view.kind === 'forbidden') return <Alert variant="error">Date picking results are for organizers only.</Alert>;
  if (view.kind === 'error') return <Alert variant="error">{view.text}</Alert>;

  const { data } = view;
  const rest = data.ranked.slice(data.top.length);
  return (
    <div className="max-w-2xl mx-auto space-y-6 animate-fade-in">
      <header>
        <p className="eyebrow mb-2">{data.open ? 'Voting open: standings so far' : 'Voting closed'}</p>
        <h1 className="page-heading">{data.label} meeting dates</h1>
        {data.closesAt && <p className="text-[11px] font-mono text-foreground-faint mt-3">{data.open ? 'Closes' : 'Closed'} {formatPollDeadline(data.closesAt)}</p>}
      </header>

      <section className="card p-5" data-testid="booking-status">
        {data.booking.kind === 'booked' && (
          <p>Booked automatically: <strong>{data.booking.when}</strong>, {data.booking.location}. <Link href={`/events/${encodeURIComponent(data.booking.eventId)}`} className="text-primary">Open the meeting</Link></p>
        )}
        {data.booking.kind === 'not_booked' && <p><strong>Nothing was booked.</strong> {data.booking.reason}</p>}
        {data.booking.kind === 'pending' && <p>When voting closes the top day below is booked at the saved time and place, and members are emailed the date.</p>}
      </section>

      <section className="card p-5" aria-labelledby="top-days">
        <h2 id="top-days" className="section-heading">Top {data.top.length} days</h2>
        <p className="text-xs text-foreground-muted">Fewest unavailable first, then most preferred.</p>
        {data.top.length ? <ol className="divide-y divide-border">{data.top.map((d, i) => <DayRow key={d.date} day={d} rank={i + 1} />)}</ol> : <p className="text-sm mt-2">No day is left to rank.</p>}
      </section>

      <section className="card p-5" aria-labelledby="answers">
        <h2 id="answers" className="section-heading">Who answered</h2>
        <p className="text-sm">{data.answered} of {data.members} members saved their dates.</p>
        <p className="text-sm text-foreground-muted">{data.noAnswer.length ? `Did not answer: ${data.noAnswer.join(', ')}` : 'Everyone answered.'}</p>
      </section>

      {data.droppedByOrganizer.length > 0 && (
        <section className="card p-5" aria-labelledby="dropped">
          <h2 id="dropped" className="section-heading">Left out: you marked these unavailable</h2>
          <ul className="divide-y divide-border">{data.droppedByOrganizer.map(d => <DayRow key={d.date} day={d} />)}</ul>
        </section>
      )}

      {rest.length > 0 && (
        <section className="card p-5" aria-labelledby="rest">
          <h2 id="rest" className="section-heading">The rest of the month</h2>
          <ol className="divide-y divide-border" start={data.top.length + 1}>{rest.map((d, i) => <DayRow key={d.date} day={d} rank={data.top.length + i + 1} />)}</ol>
        </section>
      )}

      <Link href="/dates/manage" className="btn-secondary inline-flex text-sm">Date picking controls</Link>
    </div>
  );
}
