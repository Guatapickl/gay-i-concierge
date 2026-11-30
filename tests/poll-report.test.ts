import { describe, expect, it } from 'vitest';
import type { Firestore } from 'firebase-admin/firestore';
import { readPollHistory } from '@/lib/poll-history';
import { MemoryFirestore } from './_memoryFirestore';
import { GET as listQuestions } from '@/app/api/automation/owner-questions/route';
import { buildPollReport, type PollReportInput } from '../lib/poll-report';

const base: PollReportInput = {
  pollId: 'september', title: 'September meeting', deadline: 'September 13, 2026 at 6 PM ET',
  respondents: 3, totalMembers: 5, outcome: 'scheduled',
  rows: [
    { optionId: 'a', label: 'September 19', points: 5, available: 2, unavailable: 1, unanswered: 0, firstChoice: 2, avgRank: 1 },
    { optionId: 'b', label: 'September 26', points: 2, available: 1, unavailable: 1, unanswered: 1, firstChoice: 0, avgRank: 2 },
  ],
};

describe('buildPollReport', () => {
  it('reports explicit unavailability separately from unanswered dates and member nonresponses', () => {
    const report = buildPollReport(base);
    expect(report.text).toContain('Responses: 3 of 5 members; 2 did not respond.');
    expect(report.text).toContain('September 26: 2 points; 1 available; 1 can\'t make this date; 1 unanswered; 0 first-choice; average rank 2.00');
    expect(report.html).toContain('Can&#039;t make this date');
    expect(report.text).toContain('With 2 original options, rank 1 earns 2 points');
    expect(report.text).toContain('Unavailable and unanswered dates earn zero points.');
  });
  it('includes booking details and the archived poll ID', () => {
    const report = buildPollReport({ ...base, eventUrl: 'https://gayiclub.com/events/meeting-september', eventWhen: 'September 19 at 3 PM ET', location: 'Community room' });
    expect(report.text).toContain('Meeting booked');
    expect(report.text).toContain('September 19 at 3 PM ET');
    expect(report.text).toContain('Location: Community room');
    expect(report.html).toContain('href="https://gayiclub.com/events/meeting-september"');
    expect(report.text).toContain('Archived poll: september');
    expect(report.text).not.toContain('/vote/');
  });
  it.each([
    ['no_responses', 'No members responded'],
    ['no_available_dates', 'No future date has any available responses'],
    ['needs_schedule', 'Meeting time or location needs your decision'],
    ['past_dates', 'The candidate dates have passed'],
  ] as const)('explains %s without inventing a booking', (outcome, message) => {
    const report = buildPollReport({ ...base, outcome });
    expect(report.text).toContain(message);
    expect(report.text).toContain('No meeting has been booked.');
  });
  it('shows all-unavailable ballots as responses without awarding points', () => {
    const report = buildPollReport({ ...base, outcome: 'no_available_dates', respondents: 3, rows: base.rows.map(row => ({ ...row, points: 0, available: 0, unavailable: 3, unanswered: 0, firstChoice: 0, avgRank: null })) });
    expect(report.text).toContain('Responses: 3 of 5 members; 2 did not respond.');
    expect(report.text).toContain("0 points; 0 available; 3 can't make this date; 0 unanswered; 0 first-choice; average rank —");
    expect(report.text).toContain('No meeting has been booked.');
  });
  it('reports zero respondents without converting nonresponses into explicit unavailability', () => {
    const report = buildPollReport({ ...base, outcome: 'no_responses', respondents: 0, rows: base.rows.map(row => ({ ...row, points: 0, available: 0, unavailable: 0, unanswered: 0, firstChoice: 0, avgRank: null })) });
    expect(report.text).toContain('Responses: 0 of 5 members; 5 did not respond.');
    expect(report.text).toContain("0 available; 0 can't make this date; 0 unanswered");
  });
  it('shows the saved tied options and historical decision status', () => {
    const report = buildPollReport({ ...base, outcome: 'awaiting_tie_break', tiedOptionIds: ['a', 'b'] });
    expect(report.text).toContain('Tied dates: September 19; September 26.');
    expect(report.text).toContain('The recorded outcome was awaiting an owner decision.');
    expect(report.text).toContain('No meeting has been booked.');
    expect(report.text).toContain('Ties are decided by Robert, never by the earliest date or first-choice count.');
  });
  it('escapes hostile display values and the archived poll ID', () => {
    const report = buildPollReport({ ...base, pollId: 'x"/<script>', title: '<script>alert("x")</script>\r\nBcc: evil', rows: [{ ...base.rows[0], label: '<img src=x onerror="x">' }], eventWhen: '<b>today</b>', location: '<iframe>' });
    expect(report.html).not.toContain('<script>');
    expect(report.html).not.toContain('<img');
    expect(report.html).toContain('&lt;img src=x onerror=&quot;x&quot;&gt;');
    expect(report.html).toContain('Archived poll: x&quot;/&lt;script&gt;');
    expect(report.subject).not.toMatch(/[\r\n]/);
  });
  it.each(['javascript:alert(1)', 'https://evil.example/events/x', 'https://gayiclub.com@evil.example/events/x', 'https://gayiclub.com/events/x?redirect=evil', 'https://gayiclub.com/events/x#evil'])('omits unsafe event URL %s', eventUrl => {
    const report = buildPollReport({ ...base, eventUrl });
    expect(report.html).not.toContain(eventUrl);
    expect(report.text).not.toContain('View event:');
  });
});

describe('archived owner choices', () => {
  async function readDecision(choices: typeof base.rows) {
    const db = new MemoryFirestore({
      'meeting_polls/september': { title: 'September meeting' },
      'poll_owner_decisions/tie-september': { pollId: 'september', state: 'pending', choices, reportText: 'Poll report', expiresAt: '2026-09-18T22:00:00Z' },
    });
    const response = listQuestions(new Request('https://gayiclub.com/api/automation/owner-questions'));
    expect(response.status).toBe(410);
    expect(await response.json()).not.toHaveProperty('requests');
    return (await readPollHistory(db as unknown as Firestore, 'september'))!.decision;
  }
  it('preserves only the recorded tied choices and report without reissuing the question', async () => {
    expect(await readDecision(base.rows)).toEqual({ pollId:'september', state:'pending', choices:base.rows, reportText:'Poll report', expiresAt:'2026-09-18T22:00:00Z' });
  });
  it('does not issue a choice for duplicate labels or a single stored option', async () => {
    for (const choices of [[base.rows[0], {...base.rows[1],label:base.rows[0].label}], [base.rows[0]]]) {
      expect(await readDecision(choices)).toMatchObject({ choices, state:'pending' });
    }
  });
});
