"use client";

import { useEffect, useState } from 'react';
import { Mail, Send } from 'lucide-react';
import { Alert, Button, FormInput, FormTextarea } from '@/components/ui';
import { CURRENT_RSVP, parseReminderDraft, type MeetingReminderDraft } from '@/lib/meetingReminderDraft';
import { MeetingReminderClientError, requestMeetingReminder, type MeetingReminderResponse } from '@/lib/meetingReminderClient';

type Props = { eventId: string; eventTitle: string; expectedSchedule?: string | null };

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export function describeDelivery(data: MeetingReminderResponse): string {
  if (data.queued === 0) return 'Nobody was due a reminder.';
  const d = data.delivery;
  if (!d) return `${plural(data.queued, 'reminder', 'reminders')} queued. The reminder cron sends queued mail within about 10 minutes.`;
  const sent = `Sent to ${plural(d.sent, 'recipient', 'recipients')}.`;
  if (d.sent >= data.queued) return sent;
  return `${sent} ${plural(data.queued - d.sent, 'message has', 'messages have')} no confirmed delivery yet.`;
}

export default function MeetingReminderPanel({ eventId, eventTitle, expectedSchedule }: Props) {
  const [resend, setResend] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [defaults, setDefaults] = useState<MeetingReminderDraft | null>(null);
  // An empty string is an intentional edit, including when the To field is cleared.
  const [edits, setEdits] = useState<Partial<Record<keyof MeetingReminderDraft, string>>>({});
  const [review, setReview] = useState<MeetingReminderDraft | null>(null);
  const [busy, setBusy] = useState<'preview' | 'send' | null>(null);
  const [error, setError] = useState('');
  const [delivery, setDelivery] = useState<MeetingReminderResponse | null>(null);

  useEffect(() => {
    let active = true;
    requestMeetingReminder({ eventId, expectedSchedule, resend, dryRun: true, composer: true })
      .then(data => {
        if (!data.draft) throw new Error('Could not load the editable reminder.');
        if (active) setDefaults(data.draft);
      })
      .catch((e: unknown) => {
        if (active) setError(e instanceof MeetingReminderClientError && e.status === 403
          ? 'Only organizers can send reminders.' : e instanceof Error ? e.message : String(e));
      });
    return () => { active = false; };
  }, [eventId, expectedSchedule, resend, refresh]);

  const to = edits.to ?? defaults?.to.join(', ') ?? '';
  const subject = edits.subject ?? defaults?.subject ?? '';
  const body = edits.body ?? defaults?.body ?? '';

  function edit(name: keyof MeetingReminderDraft, value: string) {
    setEdits(prior => ({ ...prior, [name]: value }));
    setError('');
    setDelivery(null);
  }

  async function previewDraft() {
    const parsed = parseReminderDraft({ to: to.split(/[,;\n]/).map(s => s.trim()).filter(Boolean), subject, body });
    if ('error' in parsed) { setError(parsed.error); return; }
    setBusy('preview');
    setError('');
    setDelivery(null);
    try {
      const result = await requestMeetingReminder({ eventId, expectedSchedule, resend, draft: parsed.draft, dryRun: true });
      if (!result.draft) throw new Error('Could not preview this draft.');
      setReview(result.draft);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  }

  async function sendConfirmedDraft() {
    if (!review || busy) return;
    setBusy('send');
    setError('');
    try {
      const result = await requestMeetingReminder({ eventId, expectedSchedule, resend, draft: review });
      setDelivery(result);
      // Keep the organizer's selection explicit after delivery, even if the roster changes.
      setEdits({ to: review.to.join(', '), subject: review.subject, body: review.body });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setReview(null);
      setBusy(null);
    }
  }

  return (
    <section className="card p-6 space-y-4" aria-labelledby="meeting-reminder-heading" data-testid="meeting-reminder-panel">
      <div className="flex items-center gap-3">
        <Mail className="w-5 h-5 text-primary shrink-0" aria-hidden="true" />
        <h2 id="meeting-reminder-heading" className="text-lg font-display font-semibold">Email members a reminder</h2>
      </div>
      {review ? (
        <div className="space-y-4">
          <h3 className="font-medium">Review reminder for {eventTitle}</h3>
          <dl className="space-y-2 break-words">
            <div><dt className="text-sm text-foreground-muted">To ({review.to.length})</dt><dd>{review.to.join(', ')}</dd></div>
            <div><dt className="text-sm text-foreground-muted">Subject</dt><dd>{review.subject}</dd></div>
            <div><dt className="text-sm text-foreground-muted">Message</dt><dd className="whitespace-pre-wrap">{review.body}</dd></div>
          </dl>
          <p className="text-sm text-foreground-muted">Each address receives a separate copy. Sending cannot be recalled.</p>
          <div className="flex flex-wrap gap-3">
            <Button variant="secondary" onClick={() => setReview(null)} disabled={!!busy}>Back to editing</Button>
            <Button onClick={() => void sendConfirmedDraft()} disabled={!!busy} data-testid="send-reminder">
              <Send className="w-4 h-4" />
              {busy === 'send' ? 'Sending…' : `Send reminder to ${plural(review.to.length, 'recipient', 'recipients')}`}
            </Button>
          </div>
        </div>
      ) : (
        <>
          {defaults ? (
            <fieldset disabled={!!busy} className="min-w-0 space-y-4">
              <div>
                <label htmlFor="reminder-to" className="block text-sm font-medium">To</label>
                <FormTextarea id="reminder-to" value={to} onChange={e => edit('to', e.target.value)} rows={2}
                  aria-describedby="reminder-to-help" className="mt-1 md:max-w-none lg:max-w-none" />
                <p id="reminder-to-help" className="text-sm text-foreground-muted">Separate addresses with commas or line breaks. Each recipient gets a private copy.</p>
              </div>
              <FormInput label="Subject" value={subject} onChange={e => edit('subject', e.target.value)} />
              <div>
                <label htmlFor="reminder-body" className="block text-sm font-medium">Message</label>
                <FormTextarea id="reminder-body" value={body} onChange={e => edit('body', e.target.value)} rows={15}
                  aria-describedby="reminder-message-help" className="mt-1 md:max-w-none lg:max-w-none" />
                <p id="reminder-message-help" className="text-sm text-foreground-muted">
                  {CURRENT_RSVP} shows each recipient’s own answer. RSVP links use the signed-in account.
                  Unsubscribing requires confirmation by email.
                </p>
              </div>
            </fieldset>
          ) : !error && <p role="status">Loading reminder…</p>}
          <label className="flex items-center gap-2 text-sm text-foreground-muted">
            <input type="checkbox" checked={resend} disabled={!!busy || !defaults}
              onChange={e => { setResend(e.target.checked); setDefaults(null); setError(''); setDelivery(null); }}
              className="accent-primary" />
            Include members who already received a reminder for this meeting
          </label>
          {defaults && <Button disabled={!!busy || !to.trim() || !subject.trim() || !body.trim()} onClick={() => void previewDraft()}>
            {busy === 'preview' ? 'Checking recipients…' : 'Preview reminder'}
          </Button>}
          {!defaults && error && <Button variant="secondary" onClick={() => { setError(''); setRefresh(n => n + 1); }}>Retry</Button>}
        </>
      )}
      {delivery && <Alert variant={delivery.delivery?.failed ? 'warning' : 'success'}>{describeDelivery(delivery)}</Alert>}
      {error && <Alert variant="error">{error}</Alert>}
    </section>
  );
}
