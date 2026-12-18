"use client";

import { useEffect, useRef, useState } from 'react';
import { CalendarClock } from 'lucide-react';
import { Alert, Button, FormInput, FormTextarea } from '@/components/ui';
import { NOTE_MAX } from '@/lib/meetingReminderDraft';
import { localParts } from '@/lib/poll-scheduling';
import type { rescheduleMeeting } from '@/lib/rescheduleMeeting';

type Result = Awaited<ReturnType<typeof rescheduleMeeting>>;
type Preview = Extract<Result, { confirmation: string }>;
type Props = {
  eventId: string;
  startsAt: string;
  location: string | null;
  onComplete: (message: string) => void;
};

/** The host refreshes its meeting and keys this panel by the saved schedule. */
export default function RescheduleMeetingPanel({ eventId, startsAt, location, onComplete }: Props) {
  const [open, setOpen] = useState(false);
  const [fields, setFields] = useState(() => ({
    ...localParts(new Date(startsAt)), location: location ?? '', note: '',
  }));
  const [preview, setPreview] = useState<Preview | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (open) heading.current?.focus();
  }, [open, preview]);

  async function submit() {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const { authHeader } = await import('@/lib/firebase/authClient');
      const headers = await authHeader();
      if (!headers.Authorization) {
        setError('Sign in as an organizer to move a meeting.');
        return;
      }
      const response = await fetch('/api/events/reschedule', {
        method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, cache: 'no-store',
        body: JSON.stringify({ ...fields, event_id: eventId, dry_run: !preview, confirmation: preview?.confirmation }),
      });
      const data = await response.json();
      if (!response.ok) {
        setError(data.error || 'Could not verify the meeting and mail queue.');
        if (response.status === 409) setPreview(null);
        return;
      }
      if (data.unchanged) {
        setPreview(null);
        setError('The meeting is already scheduled for that time. Nothing changed or sent.');
        return;
      }
      if (data.dry_run) {
        setPreview(data);
        return;
      }
      setOpen(false);
      setPreview(null);
      if (data.replayed) {
        onComplete(`This change was already saved with ${data.previously_queued} notices queued. No new notices were sent.`);
      } else {
        const sent = data.delivery?.sent ?? 0;
        const unconfirmed = data.queued - sent;
        onComplete(`Meeting moved. The mail service confirmed ${sent} of ${data.queued} queued notices.` +
          (unconfirmed ? ` Delivery unconfirmed for ${unconfirmed}. Check the mail queue before following up.` : ''));
      }
    } catch {
      setError(preview
        ? 'Could not verify the move and notices. Retry this confirmation safely or refresh to check the date.'
        : 'Could not load the preview. Nothing changed or sent.');
    } finally {
      setBusy(false);
    }
  }

  if (!open) return (
    <Button variant="secondary" onClick={() => setOpen(true)}>
      <CalendarClock className="w-4 h-4" aria-hidden="true" />Reschedule meeting
    </Button>
  );

  return (
    <section className="card p-6 space-y-4" aria-labelledby="reschedule-title">
      <h2 ref={heading} tabIndex={-1} className="text-lg font-display font-semibold" id="reschedule-title">
        {preview ? 'Review the reschedule notice' : 'Reschedule meeting'}
      </h2>
      {preview ? (
        <>
          <p className="text-sm">
            <strong>{preview.recipient_count} eligible {preview.recipient_count === 1 ? 'member' : 'members'}</strong>
            {' '}with an active account and email, including members who haven’t replied. Unsubscribed members are excluded.
          </p>
          {preview.excluded_yes > 0 && (
            <Alert variant="warning">{preview.excluded_yes} {preview.excluded_yes === 1 ? 'member' : 'members'} who said yes will not receive this email.</Alert>
          )}
          <div className="rounded-lg border border-border p-4 space-y-3 break-words">
            <h3 className="font-medium">{preview.subject}</h3>
            <p className="whitespace-pre-wrap text-sm">{preview.text}</p>
          </div>
          {preview.recipient_count === 0 && <Alert variant="warning">Nobody can receive this notice. The meeting cannot move.</Alert>}
          <div className="flex flex-wrap gap-3">
            <Button variant="secondary" disabled={busy} onClick={() => { setError(''); setPreview(null); }}>Back to editing</Button>
            <Button disabled={busy || !preview.recipient_count} onClick={submit}>
              {busy ? 'Moving meeting…' : `Move meeting and notify ${preview.recipient_count} ${preview.recipient_count === 1 ? 'member' : 'members'}`}
            </Button>
          </div>
        </>
      ) : (
        <form onSubmit={e => { e.preventDefault(); void submit(); }}>
          <fieldset disabled={busy} className="min-w-0 space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <FormInput required type="date" name="date" label="New date" value={fields.date}
                onChange={e => setFields({ ...fields, date: e.target.value })} />
              <FormInput required type="time" name="time" label="New time in New York" value={fields.time}
                onChange={e => setFields({ ...fields, time: e.target.value })} />
            </div>
            <FormInput required name="location" label="Meeting place" value={fields.location}
              onChange={e => setFields({ ...fields, location: e.target.value })} />
            <label className="block text-sm text-foreground-muted">Note to members (optional)
              <FormTextarea name="note" value={fields.note} maxLength={NOTE_MAX} className="mt-1 md:max-w-none lg:max-w-none"
                onChange={e => setFields({ ...fields, note: e.target.value })} />
            </label>
            <p className="text-sm text-foreground-muted">RSVPs stay in place. Nothing changes until you confirm the notice.</p>
            <div className="flex flex-wrap gap-3">
              <Button type="submit">{busy ? 'Checking recipients…' : 'Preview notice'}</Button>
              <Button type="button" variant="ghost" onClick={() => { setOpen(false); setError(''); }}>Cancel</Button>
            </div>
          </fieldset>
        </form>
      )}
      {error && <Alert variant="error">{error}</Alert>}
    </section>
  );
}
