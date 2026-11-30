"use client";

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useCurrentUser } from '@/hooks/useCurrentUser';
import { OrganizerRequestError, getDatePickingOverview, sendDatePickingNow, setDatePickingHold } from '@/lib/date-picking-organizer-client';
import type { CycleSummary, OrganizerOverview } from '@/lib/date-picking-organizer';
import { datePickingPath } from '@/lib/date-picking-days';
import { formatPollDeadline } from '@/lib/poll-scheduling';
import { Alert, Button, LoadingSpinner } from '@/components/ui';

/**
 * /dates/manage: the organizer's date picking controls (D1). "Send it now"
 * opens next month's calendar and emails everyone straight away; "Hold this
 * month" pauses the automatic start for that month. Access is enforced by
 * the API (401/403); this page only chooses what to show.
 */
type View =
  | { kind: 'loading' }
  | { kind: 'signed-out' }
  | { kind: 'forbidden' }
  | { kind: 'error'; text: string }
  | { kind: 'ready'; data: OrganizerOverview };

function cycleLine(cycle: CycleSummary): string {
  if (cycle.status === 'open') return `Open until ${cycle.closesAt ? formatPollDeadline(cycle.closesAt) : 'further notice'}${cycle.invitesCount !== null ? `, invitations queued for ${cycle.invitesCount}` : ''}${cycle.reminderQueuedAt ? ', reminder queued' : ''}`;
  if (cycle.eventId) return 'Closed, top day booked';
  if (cycle.resultsQueuedAt) return 'Closed, nothing booked';
  return 'Closed, results on the way';
}

export default function DatePickingManagePage() {
  const { userId, loading: authLoading } = useCurrentUser();
  const [view, setView] = useState<View>({ kind: 'loading' });
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; variant: 'success' | 'error' | 'info' } | null>(null);

  const load = useCallback(async () => {
    try {
      setView({ kind: 'ready', data: await getDatePickingOverview() });
    } catch (error) {
      const status = error instanceof OrganizerRequestError ? error.status : null;
      if (status === 401) setView({ kind: 'signed-out' });
      else if (status === 403) setView({ kind: 'forbidden' });
      else setView({ kind: 'error', text: error instanceof Error ? error.message : String(error) });
    }
  }, []);

  useEffect(() => {
    if (authLoading) return;
    if (!userId) { setView({ kind: 'signed-out' }); return; }
    void load();
  }, [authLoading, userId, load]);

  if (view.kind === 'loading') return <LoadingSpinner text="Loading date picking…" className="mt-8" />;
  if (view.kind === 'signed-out') return <Alert variant="info">Sign in as an organizer to manage date picking.</Alert>;
  if (view.kind === 'forbidden') return <Alert variant="error">Date picking controls are for organizers only.</Alert>;
  if (view.kind === 'error') return <Alert variant="error">{view.text}</Alert>;

  const { data } = view;
  const cycle = data.nextMonthCycle;

  const sendNow = async () => {
    if (!window.confirm(`Open the ${data.nextMonthLabel} calendar and email every member now?`)) return;
    setBusy(true); setMessage(null);
    try {
      const result = await sendDatePickingNow(data.nextMonth);
      setMessage(result.created
        ? { text: `${data.nextMonthLabel} is open. ${result.invitesQueued} invitation${result.invitesQueued === 1 ? '' : 's'} queued.`, variant: 'success' }
        : { text: `${data.nextMonthLabel} was already open. Nothing new was sent.`, variant: 'info' });
      await load();
    } catch (error) {
      setMessage({ text: error instanceof Error ? error.message : 'Could not start date picking.', variant: 'error' });
    } finally { setBusy(false); }
  };

  const toggleHold = async () => {
    setBusy(true); setMessage(null);
    try {
      const result = await setDatePickingHold(data.nextMonth, !data.nextMonthHeld);
      setMessage({ text: result.held ? `${data.nextMonthLabel} is on hold: it will not start by itself.` : `Hold removed: ${data.nextMonthLabel} will open on the next scheduled check.`, variant: 'success' });
      await load();
    } catch (error) {
      setMessage({ text: error instanceof Error ? error.message : 'Could not change the hold.', variant: 'error' });
    } finally { setBusy(false); }
  };

  return (
    <div className="max-w-2xl mx-auto space-y-6 animate-fade-in">
      <header>
        <p className="eyebrow mb-2">Organizer</p>
        <h1 className="page-heading">Date picking</h1>
        <p className="text-foreground-muted mt-2">
          Scheduling a meeting opens voting for the following month. Voting closes at midnight ending the meeting day in New York. Members who have not saved get one reminder on day four if voting is still open. At closing, you get the results and the top eligible day is booked.
        </p>
      </header>

      <section className="card p-5 space-y-3" aria-labelledby="next-month">
        <h2 id="next-month" className="section-heading">{data.nextMonthLabel}</h2>
        {cycle ? (
          <>
            <p className="text-sm text-foreground" data-testid="next-month-status">{cycleLine(cycle)}</p>
            <div className="flex flex-wrap gap-3">
              <Link href={datePickingPath(cycle.month)} className="btn-secondary text-sm">Open the calendar</Link>
              <Link href={`${datePickingPath(cycle.month)}/results`} className="btn-brand text-sm">{cycle.status === 'open' ? 'Standings so far' : 'Results'}</Link>
            </div>
          </>
        ) : (
          <>
            <p className="text-sm text-foreground" data-testid="next-month-status">
              {data.nextMonthHeld
                ? 'On hold. It will not start by itself.'
                : data.scheduledCutoff ? `Voting deadline: ${formatPollDeadline(data.scheduledCutoff)}.` : 'Schedule the preceding meeting to open voting.'}
            </p>
            <div className="flex flex-wrap gap-3">
              <Button variant="primary" onClick={sendNow} disabled={busy}>Send it now</Button>
              <Button variant="secondary" onClick={toggleHold} disabled={busy}>{data.nextMonthHeld ? 'Remove the hold' : 'Hold this month'}</Button>
            </div>
          </>
        )}
      </section>

      {message && <Alert variant={message.variant} onClose={() => setMessage(null)}>{message.text}</Alert>}

      {data.cycles.length > 0 && (
        <section className="card p-5" aria-labelledby="past-cycles">
          <h2 id="past-cycles" className="section-heading mb-3">Every month</h2>
          <ul className="divide-y divide-border">
            {data.cycles.map(c => (
              <li key={c.pollId} className="py-3 flex flex-wrap items-center justify-between gap-2">
                <span><span className="font-semibold">{c.label}</span><span className="block text-xs text-foreground-muted">{cycleLine(c)}</span></span>
                <Link href={`${datePickingPath(c.month)}/results`} className="text-sm text-primary">Results</Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
