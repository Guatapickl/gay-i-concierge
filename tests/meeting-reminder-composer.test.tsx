// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeAdminAuth, FakeAdminDb } from './_fakeAdminDb';

const fixture = vi.hoisted(() => ({ db: null as unknown as FakeAdminDb, auth: null as unknown as FakeAdminAuth }));
vi.mock('@/lib/firebase/admin', () => ({
  adminDb: () => fixture.db, adminAuth: () => fixture.auth,
  userFromRequest: async (req: Request) => {
    const uid = req.headers.get('authorization')?.split(' ')[1];
    return uid ? { uid } : null;
  },
  isAdminUid: async (uid: string) => uid === 'organizer',
}));
vi.mock('@/lib/firebase/authClient', () => ({ authHeader: async () => ({ Authorization: 'Bearer organizer' }) }));

import MeetingReminderPanel from '@/components/MeetingReminderPanel';
import { POST } from '@/app/api/events/remind/route';
import { POST as requestUnsubscribe } from '@/app/api/alerts/unsubscribe/route';
import { GET as confirmUnsubscribe } from '@/app/api/alerts/unsubscribe/confirm/route';

const member = 'member@example.test', removed = 'removed@example.test', guest = 'guest@example.test';
const optedOut = 'quiet@example.test', disabled = 'disabled@example.test';
const subject = 'Dinner moved <up>';
const body = 'Hello & welcome!\n\n  New room <B>.\nYour reply: {{current_rsvp}}\n';
const address = 'https://example.test/api/events/remind';
const request = (data: unknown, uid = 'organizer') => POST(new NextRequest(address, {
  method: 'POST', headers: uid ? { authorization: 'Bearer ' + uid } : {}, body: JSON.stringify(data),
}));
let root: Root;
const captures: { to: string[]; subject: string; html: string; text: string; headers: Record<string, string> }[] = [];
const rows = () => fixture.db.rows('email_reminders');
function field(label: string) {
  const control = [...document.querySelectorAll('label')].find(l => l.textContent?.trim() === label)?.control;
  if (!(control instanceof HTMLTextAreaElement || control instanceof HTMLInputElement)) throw new Error('Missing editable ' + label);
  return control;
}
async function fill(label: string, value: string) {
  const el = field(label);
  // Bypass React's value tracker as a native keystroke does.
  Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value')!.set!.call(el, value);
  await act(() => { el.dispatchEvent(new Event('input', { bubbles: true })); });
}
function button(pattern: RegExp) {
  const el = [...document.querySelectorAll('button')].find(b => pattern.test(b.textContent ?? ''));
  if (!el) throw new Error('Missing button ' + pattern);
  return el;
}
const click = (el: HTMLElement) => act(async () => { el.click(); });

beforeEach(() => {
  fixture.auth = new FakeAdminAuth([
    { uid: 'member-id', email: member }, { uid: 'removed-id', email: removed },
    { uid: 'quiet-id', email: optedOut }, { uid: 'disabled-id', email: disabled, disabled: true },
  ]);
  fixture.db = new FakeAdminDb()
    .seed('events', [{ id: 'dinner', data: { title: 'Dinner', event_datetime: '2036-06-01T22:30:00Z',
      location: 'Room A', description: 'Dinner and demos', agenda: [{ title: 'Show and tell', speaker: 'Alex' }] } }])
    .seed('rsvps', [{ id: 'answer', data: { event_id: 'dinner', profile_id: 'member-id', status: 'maybe' } }])
    .seed('alerts_subscribers', [{ id: 'off', data: { email: optedOut.toUpperCase(), email_opt_in: false } }]);
  captures.length = 0;
  vi.stubEnv('RESEND_API_KEY', 'capture-only');
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    if (url === '/api/events/remind') return POST(new NextRequest(address, init as ConstructorParameters<typeof NextRequest>[1]));
    if (url !== 'https://api.resend.com/emails') throw new Error('Unexpected network request');
    const mail = JSON.parse(String(init.body));
    expect(mail.to.every((to: string) => to.endsWith('@example.test'))).toBe(true);
    captures.push(mail);
    return Response.json({ id: 'capture-' + captures.length });
  });
  document.body.innerHTML = '<main></main>';
  root = createRoot(document.querySelector('main')!);
});
afterEach(async () => {
  await act(() => root.unmount());
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('organizer meeting reminder composer', () => {
  it('opens a full draft, preserves edits through preview and cancel, and delivers just the confirmed copies', async () => {
    await act(async () => root.render(<MeetingReminderPanel eventId="dinner" eventTitle="Dinner" />));
    expect(field('To').value).toContain(member);
    expect(field('To').value).toContain(removed);
    expect(field('To').value).not.toContain(optedOut);
    expect(field('Subject').value).toMatch(/Reminder: Dinner/);
    const original = field('Message').value;
    for (const detail of ['Sunday, June 1', '6:30 PM EDT', 'Room A', 'Dinner and demos', 'Show and tell', 'Alex', "I'm coming", 'Maybe', "Can\'t make it", 'unsubscribe']) {
      expect(original).toContain(detail);
    }
    const links = original.split('\n').filter(line => /rsvp=|\/alerts\/unsubscribe/.test(line)).join('\n');
    expect(links).toMatch(/rsvp=yes/);
    expect(links).toMatch(/rsvp=maybe/);
    expect(links).toMatch(/rsvp=no/);
    const edited = body + links + '\n';
    await fill('To', member + ', ' + guest);
    await fill('Subject', subject);
    await fill('Message', edited);
    await click(document.querySelector('input[type=checkbox]')!);
    await click(button(/preview/i));
    for (const value of [member, guest, subject, edited.trimEnd()]) expect(document.body.textContent).toContain(value);
    expect(document.body.textContent).not.toContain(removed);
    expect(button(/send reminder to 2/i).disabled).toBe(false);
    await click(button(/back to edit|cancel/i));
    expect(field('To').value).toBe(member + ', ' + guest);
    expect(field('Subject').value).toBe(subject);
    expect(field('Message').value).toBe(edited);
    expect(rows()).toHaveLength(0);
    expect(captures).toHaveLength(0);
    await click(button(/preview/i));
    // An older pending row must not be delivered by this organizer action.
    fixture.db.seed('email_reminders', [{ id: 'unrelated', data: { kind: 'custom', status: 'pending',
      recipient_email: removed, send_at: '2000-01-01T00:00:00Z', subject: 'Unrelated', body_html: 'Unrelated' } }]);
    await click(button(/send reminder to 2/i));
    expect(document.body.textContent).toMatch(/Sent to 2/);
    expect(rows().find(r => r.id === 'unrelated')?.data.status).toBe('pending');
    expect(captures.map(m => m.to).sort()).toEqual([[guest], [member]]);
    for (const mail of captures) {
      const answer = mail.to[0] === member ? 'Maybe' : 'No reply yet';
      expect(mail.subject).toBe(subject);
      expect(mail.text).toBe(edited.replace('{{current_rsvp}}', answer));
      expect(mail.html).toContain('Hello &amp; welcome!');
      expect(mail.html).toContain('New room &lt;B&gt;');
      expect(mail.html).toContain('Your reply: ' + answer);
      const rendered = new DOMParser().parseFromString(mail.html, 'text/html');
      rendered.querySelectorAll('br').forEach(br => br.replaceWith('\n'));
      expect(rendered.body.textContent).toBe(mail.text);
      expect(mail.html).toMatch(/href="https?:\/\/[^"]+\/events\/dinner\?rsvp=yes"/);
      expect(mail.html).toMatch(/href="https?:\/\/[^"]+\/alerts\/unsubscribe"/);
      expect(mail.headers['List-Unsubscribe']).toContain('/alerts/unsubscribe');
      expect(mail.html + mail.text).not.toMatch(/@example\.test|removed-id|member-id|Show and tell/);
    }
    expect(rows().find(r => r.data.recipient_email === guest)?.data.recipient_user_id).toBeNull();
    expect(rows().find(r => r.data.recipient_email === member)?.data.recipient_user_id).toBe('member-id');
    const payload = { event_id: 'dinner', draft: { to: [guest], subject, body: 'Exact rewrite\n\n  plain text\n' } };
    expect((await request(payload)).status).toBe(409);
    expect(captures).toHaveLength(2);
    expect((await request({ ...payload, resend: true })).status).toBe(200);
    expect(captures[2].text).toBe(payload.draft.body);
  });

  it('a new recipient can confirm an opt-out privately and block even an explicit resend', async () => {
    const payload = { event_id: 'dinner', draft: { to: [guest], subject, body } };
    expect((await request(payload)).status).toBe(200);
    const response = await requestUnsubscribe(new Request('https://example.test/api/alerts/unsubscribe', {
      method: 'POST', body: JSON.stringify({ email: guest, channels: ['email'] }),
    }));
    expect(response.status).toBe(200);
    expect(captures[1].to).toEqual([guest]);
    const url = captures[1].text.match(/https?:\/\/\S+/)![0];
    expect(new URL(url).pathname).toBe('/alerts/unsubscribe/confirm');
    expect((await confirmUnsubscribe(new Request(url))).status).toBe(200);
    expect((await request({ ...payload, resend: true })).status).toBe(409);
    expect(rows()).toHaveLength(1);
    expect(captures).toHaveLength(2);
  });

  it('rejects a pasted personal confirmation or sign-in link before it can be copied to another inbox', async () => {
    for (const privateLink of [
      'https://example.test/alerts/unsubscribe/confirm?token=recipient-secret',
      'https://example.test/__/auth/action?mode=signIn&oobCode=recipient-code',
    ]) {
      for (const dry_run of [true, false]) {
        const draft = { to: [guest, member], subject, body: 'Follow ' + privateLink };
        expect((await request({ event_id: 'dinner', draft, dry_run })).status).toBe(400);
      }
    }
    expect(rows()).toHaveLength(0);
    expect(captures).toHaveLength(0);
  });

  it('keeps sentence punctuation outside RSVP links without changing the message', async () => {
    const link = 'https://example.test/events/dinner?rsvp=maybe';
    const edited = 'Please RSVP at ' + link + '. Or use this link (' + link + ').';
    expect((await request({ event_id: 'dinner', draft: { to: [member], subject, body: edited } })).status).toBe(200);
    const html = new DOMParser().parseFromString(captures[0].html, 'text/html');
    expect(html.body.textContent).toBe(edited);
    expect([...html.querySelectorAll('a')].map(a => a.href)).toEqual([link, link]);
  });

  it('clearing To survives a roster refresh and disables preview', async () => {
    await act(async () => root.render(<MeetingReminderPanel eventId="dinner" eventTitle="Dinner" />));
    await fill('To', '');
    await click(document.querySelector('input[type=checkbox]')!);
    expect(field('To').value).toBe('');
    expect(button(/preview/i).disabled).toBe(true);
    expect(rows()).toHaveLength(0);
    expect(captures).toHaveLength(0);
  });

  it('rechecks eligibility after preview and refuses a stale selection as a whole', async () => {
    const payload = { event_id: 'dinner', draft: { to: [member, guest], subject, body } };
    expect((await request({ ...payload, dry_run: true })).status).toBe(200);
    fixture.db.seed('alerts_subscribers', [{ id: 'late', data: { email: guest.toUpperCase(), email_opt_in: false } }]);
    expect((await request(payload)).status).toBe(409);
    expect(captures).toHaveLength(0);
    expect(rows()).toHaveLength(0);
  });

  it('simultaneous first sends produce one message for each selected address', async () => {
    const payload = { event_id: 'dinner', draft: { to: [guest, member], subject, body } };
    const results = await Promise.all([request(payload), request(payload)]);
    expect(results.map(r => r.status).sort()).toEqual([200, 409]);
    expect(captures.map(m => m.to).sort()).toEqual([[guest], [member]]);
    expect(rows()).toHaveLength(2);
  });

  it('rejects misplaced draft fields so a malformed To can never trigger a legacy group send', async () => {
    expect((await request({ event_id: 'dinner', to: [], subject, body })).status).toBe(400);
    expect(captures).toHaveLength(0);
    expect(rows()).toHaveLength(0);
  });

  it('rejects empty, invalid, disabled and opted-out selections and unauthorized requests before writing', async () => {
    const draft = { to: [member], subject, body };
    for (const to of [[], [''], null, [member, 'not an address'], [member, disabled], [member, optedOut], ['a@example.test,b@example.test']]) {
      const result = await request({ event_id: 'dinner', draft: { ...draft, to } });
      expect(result.status).toBeGreaterThanOrEqual(400);
    }
    for (const invalid of [null, { subject, body }, { ...draft, subject: 'Hi\nBcc: elsewhere' }, { ...draft, body: ' ' }]) {
      expect((await request({ event_id: 'dinner', draft: invalid })).status).toBe(400);
    }
    expect((await request({ event_id: 'dinner', composer: true })).status).toBe(400);
    for (const [uid, status] of [['', 401], ['member-id', 403]] as const) {
      expect((await request({ event_id: 'dinner', dry_run: true, composer: true }, uid)).status).toBe(status);
      expect((await request({ event_id: 'dinner', draft }, uid)).status).toBe(status);
    }
    expect(rows()).toHaveLength(0);
    expect(captures).toHaveLength(0);
  });
});
