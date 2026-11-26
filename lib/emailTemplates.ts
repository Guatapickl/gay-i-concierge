/**
 * HTML/text email templates for Gay I Club. Keep inline styles only — many
 * email clients strip <style> blocks. Build via these helpers, then enqueue
 * into `email_reminders`.
 */

import type { Event } from '@/types/supabase';
import { describeRecurrence } from './recurrence';
import { articleHost } from './agendaArticles';
import { datePickingPath, monthLabel, monthName } from './date-picking-days';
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
  const when = new Date(event.event_datetime).toLocaleString(undefined, {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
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
  const when = new Date(event.event_datetime).toLocaleString(undefined, {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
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

/**
 * Organizer-sent reminder about an upcoming meeting, addressed to every
 * member with a club account (not only RSVPed or opted-in members), so the
 * footer explains the account relationship instead of an opt-in.
 */
export function meetingReminderEmail(event: Event, opts: MeetingReminderOptions = {}) {
  const when = formatMeetingWhen(event.event_datetime);
  const eventUrl = `${SITE_URL}/events/${event.id}`;
  const subject = `Reminder: ${event.title} on ${new Date(event.event_datetime).toLocaleDateString('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    timeZone: 'America/New_York',
  })}`;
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

  const text = [
    `Reminder: ${event.title}`,
    when,
    event.location ? `Location: ${event.location}` : null,
    '',
    note || null,
    note ? '' : null,
    event.description || null,
    event.description ? '' : null,
    ...(Array.isArray(event.agenda) && event.agenda.length > 0
      ? ['Agenda:', ...event.agenda.map(item => `- ${item.title}${item.time ? ` (${item.time})` : ''}`), '']
      : []),
    current ? `Your answer so far: ${RSVP_LABELS[current].short}. Plans changed? Pick a different answer:` : 'Can you make it? Let us know:',
    ...RSVP_STATUSES.map(status => `- ${RSVP_LABELS[status].action}: ${rsvpAnswerUrl(SITE_URL, event.id, status)}`),
    '',
    `Event page: ${eventUrl}`,
  ]
    .filter((line): line is string => line !== null)
    .join('\n');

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
// Meeting date polls
// ---------------------------------------------------------------------

type PollForEmail = { id: string; title: string; description: string | null; closes_at: string | null };
type PollOptionForEmail = { option_datetime: string; label: string | null };

function formatOptionForEmail(o: PollOptionForEmail) {
  return (
    o.label ||
    new Date(o.option_datetime).toLocaleString('en-US', {
      weekday: 'long',
      month: 'long',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
      timeZone: 'America/New_York',
    })
  );
}

/** Ask members to rank candidate meeting dates. */
export function pollInviteEmail(poll: PollForEmail, options: PollOptionForEmail[]) {
  const voteUrl = `${SITE_URL}/vote/${poll.id}`;
  const subject = `Vote: ${poll.title}`;
  const list = options.map(o => `<li style="margin:4px 0;">${escapeHtml(formatOptionForEmail(o))}</li>`).join('');
  const closes = poll.closes_at
    ? `<p style="margin:0 0 16px;color:${PALETTE.muted};font-size:14px;">Voting closes ${escapeHtml(
        new Date(poll.closes_at).toLocaleString('en-US', { month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'America/New_York', timeZoneName: 'short' })
      )}.</p>`
    : '';
  const body = `
<h1 style="margin:0 0 12px;font-size:22px;">${escapeHtml(poll.title)}</h1>
${poll.description ? `<p style="margin:0 0 16px;line-height:1.5;">${escapeHtml(poll.description)}</p>` : ''}
<p style="margin:0 0 8px;">Candidate dates:</p>
<ul style="margin:0 0 20px;padding-left:20px;line-height:1.6;">${list}</ul>
${closes}
${button('Rank the dates', voteUrl)}
<p style="margin:20px 0 0;color:${PALETTE.muted};font-size:13px;">Rank the dates you can attend from best to worst, and mark any you can’t make. A clear winner is booked automatically; Robert decides ties. You can change your response before voting closes.</p>`;
  const text = [
    poll.title,
    '',
    poll.description || '',
    '',
    'Candidate dates:',
    ...options.map(o => `- ${formatOptionForEmail(o)}`),
    '',
    `Rank the dates you can attend and mark any you can't make: ${voteUrl}`,
    'A clear winner is booked automatically; Robert decides ties.',
    '',
    "You're receiving this because you have a Gay I Club account at gayiclub.com.",
    `Unsubscribe from club email: ${SITE_URL}/alerts/unsubscribe`,
  ].join('\n');
  return { subject, html: shell({ title: subject, preheader: 'Rank the dates for our next meeting', body, footer: `You're receiving this because you have a Gay I Club account at gayiclub.com.` }), text };
}

/** The reader has an account, not an email opt-in. Same wording as the poll invitation footer. */
const ACCOUNT_FOOTER = `You're receiving this because you have a Gay I Club account at gayiclub.com.`;

export type DatePickingForEmail = { target_month: string; closes_at: string | null };

/**
 * The date picking invitation. Built from `pollInviteEmail`: same shell, same
 * account footer and unsubscribe link, but one button and no list of dates,
 * because the calendar it opens offers the whole month.
 */
export function datePickingInviteEmail(cycle: DatePickingForEmail) {
  const month = monthName(cycle.target_month);
  const calendarUrl = `${SITE_URL}${datePickingPath(cycle.target_month)}`;
  const subject = `Pick your ${month} dates`;
  const closesText = cycle.closes_at
    ? new Date(cycle.closes_at).toLocaleString('en-US', { weekday: 'long', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'America/New_York', timeZoneName: 'short' })
    : null;
  const body = `
<h1 style="margin:0 0 12px;font-size:22px;">When can you make the ${escapeHtml(month)} meeting?</h1>
<p style="margin:0 0 16px;line-height:1.5;">Open the ${escapeHtml(monthLabel(cycle.target_month))} calendar. Every day starts as available. Tap a day to mark it "I prefer this day" or "unavailable", prefer as many days as you like, then press Save my dates.</p>
${closesText ? `<p style="margin:0 0 20px;color:${PALETTE.muted};font-size:14px;">Open until ${escapeHtml(closesText)}. You can change your answer until then.</p>` : ''}
${button('Pick your dates', calendarUrl)}`;
  const text = [
    `When can you make the ${month} meeting?`,
    '',
    `Open the ${monthLabel(cycle.target_month)} calendar. Every day starts as available. Tap a day to mark it "I prefer this day" or "unavailable", prefer as many days as you like, then press Save my dates.`,
    ...(closesText ? ['', `Open until ${closesText}. You can change your answer until then.`] : []),
    '',
    `Pick your dates: ${calendarUrl}`,
    '',
    ACCOUNT_FOOTER,
    `Unsubscribe from club email: ${SITE_URL}/alerts/unsubscribe`,
  ].join('\n');
  return { subject, html: shell({ title: subject, preheader: `Pick the days that work for you in ${month}`, body, footer: ACCOUNT_FOOTER }), text, calendarUrl };
}

/** Announce the booked meeting after a poll closes. */
export function pollResultEmail(poll: PollForEmail, event: Event) {
  const when = new Date(event.event_datetime).toLocaleString('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZone: 'America/New_York',
  });
  const eventUrl = `${SITE_URL}/events/${event.id}`;
  const subject = `It's booked: ${event.title} — ${when}`;
  const body = `
<h1 style="margin:0 0 12px;font-size:22px;">${escapeHtml(event.title)}</h1>
<p style="margin:0 0 6px;line-height:1.5;">Thanks for voting on “${escapeHtml(poll.title)}”. The winning date is:</p>
<p style="margin:0 0 16px;font-size:18px;font-weight:700;">${escapeHtml(when)}</p>
<p style="margin:0 0 16px;">Sign in to view the meeting location and details.</p>
${button('RSVP & add to calendar', eventUrl)}
<p style="margin:20px 0 0;color:${PALETTE.muted};font-size:13px;">RSVP on the site to get a reminder the day before and an hour before. Have a topic you want covered? Suggest it on the event page.</p>`;
  const text = [
    event.title,
    '',
    `Winning date: ${when}`,
    'Sign in to view the meeting location and details.',
    '',
    `RSVP: ${eventUrl}`,
  ].join('\n');
  return { subject, html: shell({ title: subject, preheader: `Next meeting: ${when}`, body }), text };
}
