// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import NextMeetingRsvps from '@/components/NextMeetingRsvps';
import { POST } from '@/app/api/events/reschedule/route';
import { FakeAdminDb, FakeAdminAuth } from './_fakeAdminDb';
import { sendEmail } from '@/lib/email';

const state = vi.hoisted(() => ({ db: null as unknown as FakeAdminDb }));
const users = new FakeAdminAuth([{ uid: 'reader', email: 'reader@example.test' }]);
vi.mock('@/lib/firebase/admin', () => ({
  adminDb: () => state.db,
  adminAuth: () => ({ listUsers: users.listUsers.bind(users), getUser: async () => users.users[0] }),
  userFromRequest: async (req: Request) => req.headers.get('authorization') === 'Bearer organizer' ? { uid: 'org' } : null,
  isAdminUid: async (uid: string) => uid === 'org',
}));
vi.mock('@/lib/firebase/authClient', () => ({ authHeader: async () => ({ Authorization: 'Bearer organizer' }) }));
vi.mock('@/lib/email', () => ({ sendEmail: vi.fn().mockResolvedValue({ ok: true }) }));
vi.mock('@/lib/meetingReminderClient', () => ({
  requestMeetingReminder: async () => ({ draft: { to: [], subject: '', body: '' } }),
}));
const event = { id: 'meeting', title: 'Meetup', location: 'Hall A', event_datetime: '2099-06-01T22:30:00.000Z' };
const refresh = vi.fn();
let root: Root;
function render(isNext = true) {
  return act(async () => root.render(<NextMeetingRsvps onRefresh={refresh} state={{ status: 'ready', data: {
    event, is_next_meeting: isNext, upcoming_events: [event], count: 1, counts: { yes: 1, maybe: 0, no: 0 },
    attendees: [{ id: 'first', profile_id: 'quiet', email: null, name: 'Lee', status: 'yes', before_move: true, rsvped_at: null }],
    generated_at: new Date().toISOString(),
  } }} />));
}
function button(text: RegExp) {
  const el = [...document.querySelectorAll('button')].find(b => text.test(b.textContent ?? ''));
  if (!el) throw new Error('Missing button ' + text);
  return el;
}
const click = (text: RegExp) => act(async () => { button(text).click(); });
function control(name: string) {
  return document.querySelector<HTMLInputElement | HTMLTextAreaElement>('[name="' + name + '"]')!;
}
async function fill(name: string, value: string) {
  const el = control(name);
  Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value')!.set!.call(el, value);
  await act(async () => { el.dispatchEvent(new Event('input', { bubbles: true })); });
}

beforeEach(() => {
  vi.clearAllMocks();
  state.db = new FakeAdminDb().seed('events', [{ id: event.id, data: { ...event } }])
    .seed('app_settings', [{ id: 'reminders', data: { event_reminders_enabled: false } }])
    .seed('rsvps', [{ id: 'first', data: { event_id: event.id, profile_id: 'quiet', status: 'yes' } }]);
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    if (url !== '/api/events/reschedule') throw new Error('Unexpected network request');
    return POST(new Request('https://example.test' + url, init));
  });
  document.body.innerHTML = '<main></main>';
  root = createRoot(document.querySelector('main')!);
});
afterEach(async () => { await act(async () => root.unmount()); vi.unstubAllGlobals(); });

it('shows the control only for the next meeting and marks older answers', async () => {
  await render(false);
  expect(document.body.textContent).not.toContain('Reschedule meeting');
  await render();
  expect(document.body.textContent).toContain('Before the move');
  await click(/Reschedule meeting/);
  expect(control('date').value).toBe('2099-06-01');
  expect(control('time').value).toBe('18:30');
  expect(control('location').value).toBe('Hall A');
  await click(/Preview notice/);
  expect(document.body.textContent).toMatch(/already scheduled/);
  expect(sendEmail).not.toHaveBeenCalled();
});

it('previews the real notice, permits edits and submits only the reviewed version once', async () => {
  await render();
  await click(/Reschedule meeting/);
  await fill('date', '2099-07-02');
  await fill('time', '19:00');
  await fill('location', 'Hall B');
  await fill('note', 'See you there');
  await click(/Preview notice/);
  expect(document.body.textContent).toMatch(/1 .*yes.*will not receive/i);
  for (const text of ['June 1', 'July 2', '7:00 PM EDT', 'Hall B', 'See you there', '/events/meeting']) {
    expect(document.body.textContent).toContain(text);
  }
  expect(document.body.textContent).not.toContain('@example.test');
  await click(/Back to editing/);
  expect(control('location').value).toBe('Hall B');
  await fill('note', 'New note');
  await click(/Preview notice/);
  expect(state.db.rows('email_reminders')).toHaveLength(0);
  expect(state.db.rows('events')[0].data.event_datetime).toBe(event.event_datetime);
  await click(/Move meeting and notify 1 member/);
  expect(sendEmail).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ text: expect.stringContaining('New note') }));
  expect(document.body.textContent).toContain('Meeting moved');
  expect(refresh).toHaveBeenCalledOnce();
});
