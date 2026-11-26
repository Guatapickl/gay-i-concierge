import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { NextRequest } from 'next/server';
import DatePickingCalendar from '@/components/DatePickingCalendar';
import { datePickingOptionId, dayStates, monthDays, nextDayState, offeredDays } from '@/lib/date-picking-days';
import { middleware } from '../middleware';

const MONTH = '2027-01';
const POLL = 'date-picking-2027-01';
const optionsFor = (days: string[]) => Object.fromEntries(days.map(date => [date, datePickingOptionId(POLL, date)]));
const cells = (html: string, attribute: string) => [...html.matchAll(new RegExp(`${attribute}="([^"]*)"`, 'g'))].map(m => m[1]);

describe('the month calendar', () => {
  it('shows every offered day as available when nothing is saved', () => {
    const optionByDate = optionsFor(monthDays(MONTH));
    const html = renderToStaticMarkup(<DatePickingCalendar month={MONTH} optionByDate={optionByDate} states={dayStates(Object.values(optionByDate), null)} />);
    expect(cells(html, 'data-date')).toEqual(monthDays(MONTH));
    expect(cells(html, 'data-offered')).toEqual(Array(31).fill('true'));
    expect(cells(html, 'data-state')).toEqual(Array(31).fill('available'));
    expect(html).toContain('aria-label="Friday, January 1: Available"');
    expect(html.match(/<button /g)).toHaveLength(31);
  });

  it('shows each state in words, so a tap is visible without color', () => {
    const optionByDate = optionsFor(monthDays(MONTH));
    const id = optionByDate['2027-01-16'];
    let state = dayStates(Object.values(optionByDate), null)[id];
    const labels: string[] = [];
    for (let tap = 0; tap < 3; tap++) {
      state = nextDayState(state);
      const html = renderToStaticMarkup(<DatePickingCalendar month={MONTH} optionByDate={optionByDate} states={{ [id]: state }} />);
      labels.push(html.match(/aria-label="Saturday, January 16: ([^"]+)"/)![1]);
      expect(html).toContain(`data-date="2027-01-16" data-offered="true" data-state="${state}"`);
    }
    expect(labels).toEqual(['I prefer this day', 'Unavailable', 'Available']);
  });

  it('shows days inside the lead time as not offered, with no button to tap', () => {
    const days = offeredDays(MONTH, '2027-01-04T17:00:00Z');
    const html = renderToStaticMarkup(<DatePickingCalendar month={MONTH} optionByDate={optionsFor(days)} states={{}} />);
    expect(html.match(/<button /g)).toHaveLength(21);
    expect(html.match(/data-offered="false"/g)).toHaveLength(10);
    expect(html).toContain('aria-label="Sunday, January 10: not offered, too soon to reserve a room"');
    expect(html).toContain('aria-label="Monday, January 11: Available"');
  });

  it('locks every day when voting has closed', () => {
    const html = renderToStaticMarkup(<DatePickingCalendar month={MONTH} optionByDate={optionsFor(monthDays(MONTH))} states={{}} readOnly />);
    expect(html.match(/<button [^>]*disabled=""/g)).toHaveLength(31);
  });
});

describe('the email link', () => {
  it('sends a signed-out member to sign-in and back to the same calendar', () => {
    const response = middleware(new NextRequest('https://gayiclub.com/dates/2027-01'));
    expect(response.headers.get('location')).toBe('https://gayiclub.com/auth/sign-in?next=%2Fdates%2F2027-01');
  });
});
