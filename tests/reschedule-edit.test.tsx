// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import EditEventPage from '@/app/events/[id]/edit/page';

const fixture = vi.hoisted(() => ({
  event: { id: 'next', title: 'Dinner', event_datetime: '2099-01-12T23:30:00Z', location: 'Hall' },
  update: vi.fn(async () => false),
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({}), useParams: () => ({ id: 'next' }) }));
vi.mock('@/components/AgendaEditor', () => ({ default: () => null }));
vi.mock('@/lib/events', () => ({
  getEventById: async () => fixture.event,
  getUpcomingEvents: async () => [fixture.event],
  updateEvent: fixture.update,
}));
let root: Root;
beforeEach(async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  document.body.innerHTML = '<main></main>';
  root = createRoot(document.querySelector('main')!);
  await act(async () => root.render(<EditEventPage />));
});
afterEach(async () => { await act(async () => root.unmount()); vi.unstubAllGlobals(); });

it('routes the next date change to the organizer panel and never writes stale date or location on a title edit', async () => {
  expect(document.querySelector('input[type=datetime-local]:not([readonly])')).toBeNull();
  expect(document.querySelector('a[href="/events/rsvps?event=next"]')?.textContent).toMatch(/reschedule/i);
  const title = document.querySelector<HTMLInputElement>('input[type=text]')!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(title, 'New title');
    title.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await act(async () => { document.querySelector('form')!.requestSubmit(); });
  expect(fixture.update).toHaveBeenCalledWith('next', expect.objectContaining({ title: 'New title' }));
  const patch = vi.mocked(fixture.update).mock.calls.flat().at(-1);
  expect(patch).not.toHaveProperty('event_datetime');
  expect(patch).not.toHaveProperty('location');
});
