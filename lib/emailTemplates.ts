/**
 * HTML/text email templates for Gay I Club. Keep inline styles only — many
 * email clients strip <style> blocks. Build via these helpers, then enqueue
 * into `email_reminders`.
 */

import type { Event } from '@/types/supabase';
import { describeRecurrence } from './recurrence';
import { articleHost } from './agendaArticles';
import { datePickingPath, monthLabel, monthName } from './date-picking-days';
import { CURRENT_RSVP, type MeetingReminderDraft } from './meetingReminderDraft';
import { RSVP_LABELS, RSVP_STATUSES, rsvpAnswerUrl, type RsvpStatus } from './rsvpStatus';

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL || 'https://gayiclub.com';

const PALETTE = {
  bg: '#0a0a0a',
  card: '#141414',
  border: '#262626',
  text: '#ededed',
  muted: '#a3a3a3',
  primary: '#ff6b9d',
  primaryText: '#0a0a0a',
};

const OPT_IN_FOOTER = `You're receiving this because you opted in to club emails.`;

function shell(opts: { title: string; preheader: string; body: string; footer?: string }) {
  const footer = opts.footer ?? OPT_IN_FOOTER;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escapeHtml(opts.title)}</title>
</head>
<body style="margin:0;padding:0;background:${PALETTE.bg};font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:${PALETTE.text};">
<div style="display:none;max-height:0;overflow:hidden;color:${PALETTE.bg};">${escapeHtml(opts.preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${PALETTE.bg};padding:32px 16px;">
<tr><td align="center">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;background:${PALETTE.card};border:1px solid ${PALETTE.border};border-radius:12px;overflow:hidden;">
<tr><td style="padding:24px 28px;border-bottom:1px solid ${PALETTE.border};">
<a href="${SITE_URL}" style="text-decoration:none;color:${PALETTE.text};font-weight:700;font-size:18px;letter-spacing:-0.01em;">Gay I Club</a>
</td></tr>
<tr><td style="padding:28px;">
${opts.body}
</td></tr>
<tr><td style="padding:20px 28px;border-top:1px solid ${PALETTE.border};color:${PALETTE.muted};font-size:12px;">
${footer}<br>
<a href="${SITE_URL}/alerts/unsubscribe" style="color:${PALETTE.muted};">Unsubscribe</a>
</td></tr>
</table>
</td></tr>
</table>
</body>
</html>`;
}

function button(label: string, href: string) {
  return `<a href="${href}" style="display:inline-block;background:${PALETTE.primary};color:${PALETTE.primaryText};padding:12px 20px;border-radius:8px;text-decoration:none;font-weight:600;">${escapeHtml(label)}</a>`;
}

export function eventReminderEmail(event: Event, hoursUntil: number) {
  const when = formatMeetingWhen(event.event_datetime);
  const recurrenceLabel = describeRecurrence(event.recurrence_rule);
  const subject =
    hoursUntil >= 24
      ? `Tomorrow: ${event.title}`
      : `Starting soon: ${event.title}`;
  const preheader =
    hoursUntil >= 24
      ? `${event.title} on ${when}`
      : `${event.title} starts in about ${hoursUntil} hour${hoursUntil === 1 ? '' : 's'}`;

  const agendaHtml =
    Array.isArray(event.agenda) && event.agenda.length > 0
      ? `<h3 style="margin:24px 0 8px;font-size:16px;color:${PALETTE.text};">Agenda</h3>
<ul style="padding-left:18px;color:${PALETTE.muted};margin:0;">
${event.agenda
  .map(
    item =>
      `<li style="margin-bottom:6px;"><strong style="color:${PALETTE.text};">${escapeHtml(item.title)}</strong>${item.time ? ` <span style="color:${PALETTE.muted};">· ${escapeHtml(item.time)}</span>` : ''}${item.speaker ? ` <em style="color:${PALETTE.muted};">— ${escapeHtml(item.speaker)}</em>` : ''}${item.link && articleHost(item.link) ? ` <a href="${escapeHtml(item.link)}" style="color:${PALETTE.primary};">Read the article (${escapeHtml(articleHost(item.link) || '')})</a>` : ''}</li>`
  )
  .join('')}
</ul>`
      : '';

  const body = `
<h2 style="margin:0 0 8px;font-size:22px;color:${PALETTE.text};">${escapeHtml(event.title)}</h2>
<p style="margin:0 0 4px;color:${PALETTE.muted};">${escapeHtml(when)}</p>
${event.location ? `<p style="margin:0 0 4px;color:${PALETTE.muted};">📍 ${escapeHtml(event.location)}</p>` : ''}
${recurrenceLabel ? `<p style="margin:0 0 16px;color:${PALETTE.muted};">🔁 ${escapeHtml(recurrenceLabel)}</p>` : ''}
${event.description ? `<p style="margin:16px 0;line-height:1.55;">${escapeHtml(event.description)}</p>` : ''}
${agendaHtml}
<div style="margin:28px 0 0;">
${button('View event', `${SITE_URL}/events/${event.id}`)}
</div>`;

  const text = `${event.title}
${when}${event.location ? `\nLocation: ${event.location}` : ''}${recurrenceLabel ? `\nRepeats: ${recurrenceLabel}` : ''}

${event.description || ''}

View event: ${SITE_URL}/events/${event.id}`;

  return { subject, html: shell({ title: subject, preheader, body }), text };
}

export function rsvpConfirmationEmail(event: Event, status: RsvpStatus = 'yes') {
  const when = formatMeetingWhen(event.event_datetime);
  const maybe = status === 'maybe';
  const subject = maybe ? `Marked as maybe: ${event.title}` : `You're in: ${event.title}`;
  const preheader = maybe ? `You might come to ${event.title} on ${when}` : `RSVP confirmed for ${event.title} on ${when}`;
  const changeUrl = `${SITE_URL}/events/${event.id}`;
  const body = `
<h2 style="margin:0 0 8px;font-size:22px;color:${PALETTE.text};">${maybe ? "We've got you down as a maybe" : "You're on the list"}</h2>
<p style="margin:0 0 16px;color:${PALETTE.muted};">${maybe
    ? `Thanks for letting us know. If your plans firm up, <a href="${changeUrl}" style="color:${PALETTE.primary};">update your answer</a> so we can plan for you.`
    : `Thanks for RSVPing — see you on ${escapeHtml(when)}.`}</p>
<table role="presentation" cellpadding="0" cellspacing="0" style="width:100%;background:${PALETTE.bg};border:1px solid ${PALETTE.border};border-radius:8px;margin:16px 0;">
<tr><td style="padding:16px;">
<strong style="color:${PALETTE.text};">${escapeHtml(event.title)}</strong><br>
<span style="color:${PALETTE.muted};">${escapeHtml(when)}</span>
${event.location ? `<br><span style="color:${PALETTE.muted};">📍 ${escapeHtml(event.location)}</span>` : ''}
</td></tr>
</table>
<div style="margin:8px 0 0;">
${button('View details', `${SITE_URL}/events/${event.id}`)}
</div>
<p style="margin:24px 0 0;color:${PALETTE.muted};font-size:13px;">We'll send a reminder the day before and a heads-up an hour before the meeting starts.${maybe ? '' : ' Plans changed? You can update your answer on the event page.'}</p>`;

  const text = `${maybe ? `You're down as a maybe for ${event.title}` : `You're on the list for ${event.title}`}
${when}${event.location ? `\nLocation: ${event.location}` : ''}

We'll send a reminder before the meeting.${maybe ? ' If your plans firm up, update your answer on the event page.' : ''}

View details: ${SITE_URL}/events/${event.id}`;

  return { subject, html: shell({ title: subject, preheader, body }), text };
}

export function weeklyDigestEmail(events: Event[], postCount: number) {
  const subject = `This week at Gay I Club`;
  const preheader = `${events.length} upcoming meeting${events.length === 1 ? '' : 's'}, ${postCount} new feed post${postCount === 1 ? '' : 's'}`;
  const eventList =
    events.length === 0
      ? `<p style="color:${PALETTE.muted};">No meetings scheduled — propose one in the feed!</p>`
      : `<ul style="padding-left:18px;color:${PALETTE.muted};margin:0;">
${events
  .map(e => {
    const when = new Date(e.event_datetime).toLocaleString(undefined, {
      weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit',
    });
    return `<li style="margin-bottom:8px;"><a href="${SITE_URL}/events/${e.id}" style="color:${PALETTE.text};font-weight:600;text-decoration:none;">${escapeHtml(e.title)}</a><br><span style="color:${PALETTE.muted};">${escapeHtml(when)}${e.location ? ` · ${escapeHtml(e.location)}` : ''}</span></li>`;
  })
  .join('')}
</ul>`;

  const body = `
<h2 style="margin:0 0 16px;font-size:22px;color:${PALETTE.text};">Your week at the club</h2>
<h3 style="margin:0 0 12px;font-size:16px;color:${PALETTE.text};">Upcoming meetings</h3>
${eventList}
<div style="margin:28px 0 0;">
${button('Open the hub', `${SITE_URL}/hub`)}
</div>`;

  const text = `Your week at Gay I Club

${events.map(e => `- ${e.title} (${new Date(e.event_datetime).toLocaleString()})`).join('\n') || 'No meetings scheduled.'}

Open the hub: ${SITE_URL}/hub`;

  return { subject, html: shell({ title: subject, preheader, body }), text };
}

/** Where and when a meeting happens, in the club's local time zone. */
export function formatMeetingWhen(iso: string): string {
  return new Date(iso).toLocaleString('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZone: 'America/New_York',
    timeZoneName: 'short',
  });
}

export type MeetingReminderOptions = {
  /** Organizer's note to members; plain text, line breaks preserved. */
  note?: string | null;
  /** This recipient's current answer for the meeting, if any. */
  rsvpStatus?: RsvpStatus | null;
};

/** Three answer buttons (yes / maybe / no), the current answer highlighted. */
function answerButtons(eventId: string, current: RsvpStatus | null | undefined) {
  return RSVP_STATUSES.map(status => {
    const selected = status === current;
    const href = rsvpAnswerUrl(SITE_URL, eventId, status);
    const style = selected
      ? `display:inline-block;background:${PALETTE.primary};color:${PALETTE.primaryText};padding:12px 18px;border-radius:8px;text-decoration:none;font-weight:600;margin:0 8px 8px 0;`
      : `display:inline-block;background:${PALETTE.bg};color:${PALETTE.text};border:1px solid ${PALETTE.border};padding:11px 18px;border-radius:8px;text-decoration:none;font-weight:600;margin:0 8px 8px 0;`;
    return `<a href="${href}" style="${style}">${escapeHtml(RSVP_LABELS[status].action)}${selected ? ' ✓' : ''}</a>`;
  }).join('');
}

function meetingReminderSubject(event: Event) {
  return `Reminder: ${event.title} on ${new Date(event.event_datetime).toLocaleDateString('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    timeZone: 'America/New_York',
  })}`;
}

function meetingReminderText(event: Event, note: string, answerPrompt: string) {
  const when = formatMeetingWhen(event.event_datetime);
  const eventUrl = `${SITE_URL}/events/${encodeURIComponent(event.id)}`;
  const agenda = (Array.isArray(event.agenda) ? event.agenda : []).map(item => {
    const time = item.time ? ` (${item.time})` : '';
    const speaker = item.speaker ? ` — ${item.speaker}` : '';
    const details = [item.notes, articleHost(item.link) && item.link].filter(Boolean);
    return [`- ${item.title}${time}${speaker}`, ...details.map(line => `  ${line}`)].join('\n');
  });
  return [
    `Reminder: ${event.title}`,
    when,
    event.location ? `Location: ${event.location}` : null,
    '',
    note || null,
    note ? '' : null,
    event.description || null,
    event.description ? '' : null,
    ...(agenda.length ? ['Agenda:', ...agenda, ''] : []),
    answerPrompt,
    ...RSVP_STATUSES.map(status => `- ${RSVP_LABELS[status].action}: ${rsvpAnswerUrl(SITE_URL, event.id, status)}`),
    '',
    `Event page: ${eventUrl}`,
  ]
    .filter((line): line is string => line !== null)
    .join('\n');
}

export const clubUnsubscribeUrl = `${SITE_URL}/alerts/unsubscribe`;

/** Use the same plain text for preview and delivery, with just the two club links in HTML. */
export function rescheduledMeetingEmail(event: Event, previous: string, note: string) {
  const when = (iso: string) => new Date(iso).toLocaleString('en-US', { ...NEW_YORK_WHEN, year: 'numeric' });
  const subject = `Rescheduled: ${event.title}`;
  const url = `${SITE_URL}/events/${encodeURIComponent(event.id)}`;
  const lines = [
    `${event.title} has been rescheduled.`,
    '',
    `Previously scheduled for ${when(previous)}`,
    `Now meeting on ${when(event.event_datetime)}`,
    `Place: ${event.location}`,
    ...(note ? ['', note] : []),
    '',
    'If you already replied, we kept your answer. If the new date does not work for you, please update your RSVP.',
    'If you saved the meeting to your calendar, please update it there too.',
  ];
  const text = [...lines, url, '', ACCOUNT_FOOTER, `Unsubscribe from club email: ${clubUnsubscribeUrl}`].join('\n');
  const body = `<p>${escapeHtml(lines.join('\n')).replace(/\n/g, '<br>')}</p>${button('View meeting and update RSVP', escapeHtml(url))}`;
  return { subject, text, html: shell({ title: subject, preheader: lines[0], body, footer: ACCOUNT_FOOTER }) };
}

export function defaultMeetingDraft(event: Event, to: string[]): MeetingReminderDraft {
  const message = meetingReminderText(event, '', `Your answer so far: ${CURRENT_RSVP}. Can you make it? Let us know:`);
  return { to, subject: meetingReminderSubject(event), body: `${message}\n\nUnsubscribe from club email: ${clubUnsubscribeUrl}` };
}

/** RSVP URLs act as the signed-in reader. Only the saved answer varies per address. */
export function editedMeetingReminderEmail(draft: MeetingReminderDraft, current: RsvpStatus | null) {
  const text = draft.body.split(CURRENT_RSVP).join(current ? RSVP_LABELS[current].short : 'No reply yet');
  const content = text.split(/(https?:\/\/[^\s<>"']+)/gi).map((part, i) => {
    if (i % 2 === 0) return escapeHtml(part).replace(/\r\n|\r|\n/g, '<br>');
    let url = part.replace(/[.,;:!?]+$/, '');
    const extraClosing = (url.match(/\)/g)?.length ?? 0) - (url.match(/\(/g)?.length ?? 0);
    if (extraClosing > 0) url = url.replace(/\)+$/, suffix => suffix.slice(Math.min(extraClosing, suffix.length)));
    const escaped = escapeHtml(url);
    return `<a href="${escaped}">${escaped}</a>${escapeHtml(part.slice(url.length))}`;
  }).join('');
  return { text, html: `<div style="white-space:pre-wrap;overflow-wrap:anywhere">${content}</div>` };
}

/**
 * Organizer-sent reminder about an upcoming meeting, addressed to every
 * member with a club account (not only RSVPed or opted-in members), so the
 * footer explains the account relationship instead of an opt-in.
 */
export function meetingReminderEmail(event: Event, opts: MeetingReminderOptions = {}) {
  const when = formatMeetingWhen(event.event_datetime);
  const eventUrl = `${SITE_URL}/events/${event.id}`;
  const subject = meetingReminderSubject(event);
  const preheader = `${event.title} is coming up: ${when}`;
  const note = (opts.note ?? '').trim();
  const noteHtml = note
    ? `<table role="presentation" cellpadding="0" cellspacing="0" style="width:100%;background:${PALETTE.bg};border:1px solid ${PALETTE.border};border-radius:8px;margin:16px 0;">
<tr><td style="padding:16px;line-height:1.55;color:${PALETTE.text};">${escapeHtml(note).replace(/\r?\n/g, '<br>')}</td></tr>
</table>`
    : '';
  const agendaHtml =
    Array.isArray(event.agenda) && event.agenda.length > 0
      ? `<h3 style="margin:24px 0 8px;font-size:16px;color:${PALETTE.text};">Agenda</h3>
<ul style="padding-left:18px;color:${PALETTE.muted};margin:0;">
${event.agenda
  .map(
    item =>
      `<li style="margin-bottom:6px;"><strong style="color:${PALETTE.text};">${escapeHtml(item.title)}</strong>${item.time ? ` <span style="color:${PALETTE.muted};">· ${escapeHtml(item.time)}</span>` : ''}${item.speaker ? ` <em style="color:${PALETTE.muted};">— ${escapeHtml(item.speaker)}</em>` : ''}</li>`
  )
  .join('')}
</ul>`
      : '';
  const current = opts.rsvpStatus ?? null;
  const rsvpLine = current
    ? `<p style="margin:16px 0 0;color:${PALETTE.muted};">Your answer so far: <strong style="color:${PALETTE.text};">${escapeHtml(RSVP_LABELS[current].short)}</strong>. Plans changed? Pick a different answer below.</p>`
    : `<p style="margin:16px 0 0;color:${PALETTE.muted};">Can you make it? Let us know so we can plan for you.</p>`;

  const body = `
<h2 style="margin:0 0 8px;font-size:22px;color:${PALETTE.text};">${escapeHtml(event.title)}</h2>
<p style="margin:0 0 4px;color:${PALETTE.muted};">🗓 ${escapeHtml(when)}</p>
${event.location ? `<p style="margin:0 0 4px;color:${PALETTE.muted};">📍 ${escapeHtml(event.location)}</p>` : ''}
${noteHtml}
${event.description ? `<p style="margin:16px 0 0;line-height:1.55;">${escapeHtml(event.description)}</p>` : ''}
${agendaHtml}
${rsvpLine}
<div style="margin:16px 0 0;">
${answerButtons(event.id, current)}
</div>
<p style="margin:12px 0 0;color:${PALETTE.muted};font-size:13px;"><a href="${eventUrl}" style="color:${PALETTE.primary};">Open the event page</a> for the full details.</p>`;

  const text = meetingReminderText(event, note, current ? `Your answer so far: ${RSVP_LABELS[current].short}. Plans changed? Pick a different answer:` : 'Can you make it? Let us know:');

  return {
    subject,
    html: shell({
      title: subject,
      preheader,
      body,
      footer: `You're receiving this because you have a Gay I Club account at gayiclub.com.`,
    }),
    text,
  };
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

// ---------------------------------------------------------------------
// Monthly date picking
// ---------------------------------------------------------------------

const ACCOUNT_FOOTER = `You're receiving this because you have a Gay I Club account at gayiclub.com.`;

export type DatePickingForEmail = { target_month: string; closes_at: string | null };

const NEW_YORK_WHEN: Intl.DateTimeFormatOptions = { weekday: 'long', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'America/New_York', timeZoneName: 'short' };

function datePickingDeadlineText(closesAt: string | null) {
  if (!closesAt) return 'The closing date is pending. Voting stays open through the third day after the preceding month’s meeting, New York time.';
  return `Open until ${new Date(closesAt).toLocaleString('en-US', NEW_YORK_WHEN)}.`;
}

/** The invitation links directly to the month calendar. */
export function datePickingInviteEmail(cycle: DatePickingForEmail) {
  const month = monthName(cycle.target_month);
  const calendarUrl = `${SITE_URL}${datePickingPath(cycle.target_month)}`;
  const subject = `Pick your ${month} dates`;
  const deadline = datePickingDeadlineText(cycle.closes_at) + (cycle.closes_at ? ' You can change your answer until then.' : '');
  const body = `
<h1 style="margin:0 0 12px;font-size:22px;">When can you make the ${escapeHtml(month)} meeting?</h1>
<p style="margin:0 0 16px;line-height:1.5;">Open the ${escapeHtml(monthLabel(cycle.target_month))} calendar. Every day starts as available. Tap a day to mark it "I prefer this day" or "unavailable", prefer as many days as you like, then press Save my dates.</p>
<p style="margin:0 0 20px;color:${PALETTE.muted};font-size:14px;">${escapeHtml(deadline)}</p>
${button('Pick your dates', calendarUrl)}`;
  const text = [
    `When can you make the ${month} meeting?`,
    '',
    `Open the ${monthLabel(cycle.target_month)} calendar. Every day starts as available. Tap a day to mark it "I prefer this day" or "unavailable", prefer as many days as you like, then press Save my dates.`,
    '',
    deadline,
    '',
    `Pick your dates: ${calendarUrl}`,
    '',
    ACCOUNT_FOOTER,
    `Unsubscribe from club email: ${SITE_URL}/alerts/unsubscribe`,
  ].join('\n');
  return { subject, html: shell({ title: subject, preheader: `Pick the days that work for you in ${month}`, body, footer: ACCOUNT_FOOTER }), text, calendarUrl };
}

/**
 * The meeting-end reminder, sent only to members with no saved answer.
 * Same shell, footer and single button as the invitation.
 */
export function datePickingReminderEmail(cycle: DatePickingForEmail) {
  const month = monthName(cycle.target_month);
  const calendarUrl = `${SITE_URL}${datePickingPath(cycle.target_month)}`;
  const subject = `Reminder: pick your ${month} dates`;
  const deadline = `${datePickingDeadlineText(cycle.closes_at)} This is the final reminder.`;
  const intro = `You have not saved your days for the ${month} meeting yet. It takes a minute: every day starts as available, so mark only the days you prefer and the days you cannot make, then press Save my dates.`;
  const body = `
<h1 style="margin:0 0 12px;font-size:22px;">Pick your ${escapeHtml(month)} dates</h1>
<p style="margin:0 0 16px;line-height:1.5;">${escapeHtml(intro)}</p>
<p style="margin:0 0 20px;color:${PALETTE.muted};font-size:14px;">${escapeHtml(deadline)}</p>
${button('Pick your dates', calendarUrl)}`;
  const text = [
    `Pick your ${month} dates`,
    '',
    intro,
    '',
    deadline,
    '',
    `Pick your dates: ${calendarUrl}`,
    '',
    ACCOUNT_FOOTER,
    `Unsubscribe from club email: ${SITE_URL}/alerts/unsubscribe`,
  ].join('\n');
  return { subject, html: shell({ title: subject, preheader: `Save the days you can make the ${month} meeting`, body, footer: ACCOUNT_FOOTER }), text, calendarUrl };
}

export type DatePickingResultsDay = {
  label: string;
  available: number;
  preferred: number;
  unavailable: number;
  /** Names of the members who cannot make this day. */
  cannotMake: string[];
};
export type DatePickingResultsForEmail = {
  target_month: string;
  /** Best first; the email lists the first RESULTS_TOP_DAYS given. */
  top: DatePickingResultsDay[];
  answered: number;
  members: number;
  noAnswer: string[];
  droppedByOrganizer: string[];
  /** What happened when voting closed. */
  booking:
    | { kind: 'booked'; when: string; location: string; eventUrl: string; rescheduled?: boolean }
    | { kind: 'not_booked'; reason: string };
};

/** Robert's results email when voting closes (plan section 4, "How the result reaches you"; D2, D3, D6). */
export function datePickingResultsEmail(results: DatePickingResultsForEmail) {
  const month = monthName(results.target_month);
  const resultsUrl = `${SITE_URL}${datePickingPath(results.target_month)}/results`;
  const booked = results.booking.kind === 'booked' ? results.booking : null;
  const subject = booked ? `${month} dates: booked for ${booked.when}` : `${month} dates: results, nothing booked`;
  const countLine = (d: DatePickingResultsDay) => `${d.available} can come, ${d.preferred} prefer it, ${d.unavailable} cannot make it`;
  const cannotLine = (d: DatePickingResultsDay) => (d.cannotMake.length ? `Cannot make it: ${d.cannotMake.join(', ')}` : 'Everyone who answered can make it');
  const bookingLabel = booked?.rescheduled ? 'The meeting has been rescheduled' : 'The top day was booked automatically';
  const bookingHtml = booked
    ? `<p style="margin:0 0 16px;line-height:1.5;">${bookingLabel}: <strong>${escapeHtml(booked.when)}</strong>, ${escapeHtml(booked.location)}. Members are being emailed the date.</p>`
    : `<p style="margin:0 0 16px;line-height:1.5;"><strong>Nothing was booked.</strong> ${escapeHtml(results.booking.kind === 'not_booked' ? results.booking.reason : '')}</p>`;
  const list = results.top.map(d => `<li style="margin:0 0 10px;"><strong>${escapeHtml(d.label)}</strong><br><span style="color:${PALETTE.muted};font-size:14px;">${escapeHtml(countLine(d))}</span><br><span style="font-size:14px;">${escapeHtml(cannotLine(d))}</span></li>`).join('');
  const body = `
<h1 style="margin:0 0 12px;font-size:22px;">${escapeHtml(month)} meeting dates: results</h1>
${bookingHtml}
<p style="margin:0 0 8px;">Top ${results.top.length} day${results.top.length === 1 ? '' : 's'}, fewest unavailable first, then most preferred:</p>
${results.top.length ? `<ol style="margin:0 0 20px;padding-left:20px;line-height:1.5;">${list}</ol>` : `<p style="margin:0 0 20px;color:${PALETTE.muted};">No day is left to rank.</p>`}
<p style="margin:0 0 8px;">${results.answered} of ${results.members} members answered.</p>
<p style="margin:0 0 16px;">${results.noAnswer.length ? `Did not answer: ${escapeHtml(results.noAnswer.join(', '))}` : 'Everyone answered.'}</p>
${results.droppedByOrganizer.length ? `<p style="margin:0 0 16px;color:${PALETTE.muted};font-size:14px;">Left out because you marked them unavailable: ${escapeHtml(results.droppedByOrganizer.join(', '))}</p>` : ''}
${booked ? `<p style="margin:0 0 16px;"><a href="${booked.eventUrl}" style="color:${PALETTE.primary};">Open the meeting</a></p>` : ''}
${button('See the full results', resultsUrl)}`;
  const text = [
    `${month} meeting dates: results`,
    '',
    booked ? `${bookingLabel}: ${booked.when}, ${booked.location}. Members are being emailed the date.` : `Nothing was booked. ${results.booking.kind === 'not_booked' ? results.booking.reason : ''}`,
    '',
    `Top ${results.top.length} days, fewest unavailable first, then most preferred:`,
    ...results.top.flatMap((d, i) => [`${i + 1}. ${d.label}: ${countLine(d)}`, `   ${cannotLine(d)}`]),
    ...(results.top.length ? [] : ['No day is left to rank.']),
    '',
    `${results.answered} of ${results.members} members answered.`,
    results.noAnswer.length ? `Did not answer: ${results.noAnswer.join(', ')}` : 'Everyone answered.',
    ...(results.droppedByOrganizer.length ? ['', `Left out because you marked them unavailable: ${results.droppedByOrganizer.join(', ')}`] : []),
    ...(booked ? ['', `Meeting: ${booked.eventUrl}`] : []),
    '',
    `Full results: ${resultsUrl}`,
  ].join('\n');
  return { subject, html: shell({ title: subject, preheader: `Results for the ${month} meeting dates`, body, footer: 'You are receiving this because you organize Gay I Club meetings.' }), text, resultsUrl };
}

/** The booking email links to meeting details visible to signed-in members. */
export function datePickingBookedEmail(event: Pick<Event, 'id' | 'title' | 'event_datetime'>) {
  const when = new Date(event.event_datetime).toLocaleString('en-US', NEW_YORK_WHEN);
  const eventUrl = `${SITE_URL}/events/${encodeURIComponent(event.id)}`;
  const subject = `Next meeting: ${when}`;
  const body = `
<h1 style="margin:0 0 12px;font-size:22px;">${escapeHtml(event.title)}</h1>
<p style="margin:0 0 6px;line-height:1.5;">Thanks for picking your dates. The day most members can make is:</p>
<p style="margin:0 0 16px;font-size:18px;font-weight:700;">${escapeHtml(when)}</p>
<p style="margin:0 0 16px;">Sign in to see the place and details, and let us know if you are coming.</p>
${button('RSVP & add to calendar', eventUrl)}`;
  const text = [
    event.title,
    '',
    `The day most members can make is: ${when}`,
    'Sign in to see the place and details, and let us know if you are coming.',
    '',
    `RSVP: ${eventUrl}`,
    '',
    ACCOUNT_FOOTER,
    `Unsubscribe from club email: ${SITE_URL}/alerts/unsubscribe`,
  ].join('\n');
  return { subject, html: shell({ title: subject, preheader: `Next meeting: ${when}`, body, footer: ACCOUNT_FOOTER }), text, eventUrl };
}
