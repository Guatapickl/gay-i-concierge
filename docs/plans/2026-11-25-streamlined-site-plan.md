# Gay I Club: a streamlined site built around what members asked for

## 1. Decisions for you

Nothing below happens until you answer. A plain "go with your recommendations" works too, and you can overrule any single line. M1 to M9 are the nine member answers from your email, numbered in the table right after these decisions.

### Date picking

**D1. What starts the date-picking email at the end of a meeting?**
Recommendation: it goes out by itself when the meeting's scheduled end passes (two hours after the start, so 8:30 pm for a 6:30 pm meeting), with a "Send it now" button and a "Hold this month" switch for you on the organizer page.
What it changes: you never have to remember to start it. The alternative is button only, which is simpler to build but depends on you pressing it that night.

**D2. How should the result rank the days?**
Recommendation: fewest "unavailable" first (the day the most people can come), then most "I prefer this day" as the tie-breaker. The report shows your top five days with counts and who cannot make each one, and the full month underneath.
What it changes: the result favors turnout over enthusiasm. The alternative is most preferred first, which can pick a day several people cannot attend.

**D3. Do you fill in the same calendar, and do your unavailable days rule a day out?**
Recommendation: yes to both. You get the same email, and any day you mark unavailable is dropped from the ranking.
What it changes: it replaces today's separate step where Praxis asks you first which weekend days work. One calendar for everyone, you included.

**D4. Which days does the calendar offer?**
Recommendation: every day of the calendar month after the meeting (December 13 meeting, so all of January), except days that fall too soon to reserve a room. I need one fact from you: how many days of notice does the Center need for a room request? Until you say, I would hide days that fall less than seven days after voting closes.
What it changes: stops the club from picking a day the room cannot be requested for.

**D5. Should date picking be the first thing built, so it runs after the December 13 meeting? And may I pause the old weekend-only automation now?**
Recommendation: yes to both. Build date picking first. Pause the old automation (one switch in saved settings, `meeting_automation_config/default.enabled`) before December 14.
What it changes: if the old automation stays on, then on December 14 Praxis will ask you about January Saturdays and Sundays only, which contradicts "any day of the month". Related: there is an open Praxis questionnaire asking you about December weekend days. Please do not answer it. If you mark days available, a December date poll opens for members (and is emailed to subscribers) even though December 13 is set. It expires on November 30 by itself.

**D6. What happens after the results reach you?**
Recommendation: nothing is booked automatically. You request the room, and once the Center confirms you press "Book this date" on the results page. That creates the meeting at 6:30 pm in room 304 and emails members the date.
What it changes: today a clear winner is booked the moment voting closes. That no longer fits, because the room has to be confirmed first and you may need the second or third choice.

### Sharing work

**D7. One "Show and tell" stream for member posts, replacing the Communication Hub channels, the Community Feed and Announcements?**
Recommendation: yes. One stream, two kinds of post: a link to something made elsewhere, or a write-up written on the site. Details in section 5.
What it changes: three empty places become one. No post has ever been written in the hub or the feed, and there are no announcements, so nothing is lost.

**D8. A demo slot on every meeting?**
Recommendation: yes. Each meeting page shows "This month's demo". Any member can offer one of their posts as the demo, and you confirm it.
What it changes: gives M8 a fixed home and makes the stream feed the meeting.

**D9. Photos and screenshots in posts?**
Recommendation: not in the first version. Links and text first, images as a later stage.
What it changes: images need file storage the site does not use yet, plus size limits and moderation. Leaving them out gets posts to members sooner.

### What goes (each is your call)

**D10. Remove the Robot Showcase?**
Recommendation: remove from the site, keep the artwork files in the repository.
What it changes: it is a gallery of robots drawn by AI models, with 3 votes from 1 member. None of M1 to M9 asks for it. If you want it kept as club lore, it can live as a single link in the footer.

**D11. Shrink the News Feed to "five stories for this meeting"?**
Recommendation: yes. Take News out of the menu. Keep collecting stories in the background and show the five most relevant on the meeting page, where members can still tap "I want to talk about this".
What it changes: the feed holds 3,014 stories, 2 saves and 3 discussion votes, all from one member. A firehose does not help people who fear being left behind (M6); a short list tied to the meeting does.

**D12. Turn Resources into "Tools we use"?**
Recommendation: yes. Same page, re-pointed: each entry is a tool, what it is good for, and which members use it.
What it changes: answers M4 directly. The 4 existing resources (last one added December 2025) are kept and re-labeled.

**D13. Merge Meeting Calendar and Events into one "Meetings" page?**
Recommendation: yes. One page: the next meeting on top, date picking when it is open, past meetings below.
What it changes: with one meeting a month, a month grid plus a separate list is two pages for one fact. The grid is reused for date picking.

**D14. Move the Agenda Maker behind the meeting page, for organizers only?**
Recommendation: yes. Members see the agenda on the meeting page and can still suggest topics there. The builder is reached from the meeting page by organizers.
What it changes: one less menu item for a tool only you use.

**D15. Delete code that is switched off or unused?**
Recommendation: yes: AIlex chat (paused since September 6), recurring meeting series, the old ranked date polls and weekend questionnaire (once date picking replaces them), and the old alert subscription pages (`/alerts` already just redirects to the profile). The unsubscribe page that sent emails link to (`/alerts/unsubscribe`) stays.
What it changes: nothing a member can see. Less to maintain and review.

**D16. Simplify the profile?**
Recommendation: replace the "experience level" meter and the interests list with three plain fields: what I am working on, tools I use, links. Ask for a display name at first sign-in.
What it changes: 9 of 12 members appear as "New member" today, and 1 of 12 has any interest set. Members cannot see what people are doing (M3) if they cannot see who people are.

### Other

**D17. Should the meeting address stay visible to signed-in members only?**
Recommendation: yes, keep it as it is today: the address shows on the meeting page after sign-in, and the public front page says only "New York City".
What it changes: nothing. I ask because the old address was private by your instruction and the Center is a public building. If you would rather show the place on the front page, say so and it is a one-line change.

**D18. Rewrite the front page around the new purpose?**
Recommendation: yes. Proposed headline idea: a club for gay people who want to put AI to work in their own lives, with a monthly demo and members who show their work. Final words are yours.
What it changes: today's line is "Monthly meetups to chat about the latest AI news and our latest builds". M7 says the club is for applying AI, not following news.

**D19. Change the name club emails come from?**
Recommendation: "Gay I Club" in place of "VibeShift AI Support".
What it changes: members currently receive meeting mail from a name they may not recognize. Matters more once the monthly date-picking email starts.

## Background: the short version and the member answers

The site today has twelve items in its menu and members use almost none of them. The one thing members have really used is picking meeting dates. So the plan is a site with four places (Home, Meetings, Show and tell, Members), a date picker that works the way you described, and one stream where members share what they are making.

This is a plan only: nothing in it has been built, removed or emailed. The meeting facts from the same email (new place, December 13, 6:30 pm, no fixed meeting day) are already live and are recorded in `docs/launch/meeting-details-2026-11-25.md`.

The nine member answers, numbered so the decisions and the sections that follow can point at them:

| # | What members said |
|---|---|
| M1 | Show and tell |
| M2 | Get advice on projects |
| M3 | See what people are doing: what workflows they use |
| M4 | What tools are people using for different needs |
| M5 | When do you go beyond just a chatbot, and how do you take that leap |
| M6 | They do not want to get left behind by people using AI |
| M7 | The club should be for people interested in applying AI to their lives |
| M8 | A monthly demonstration of something someone is working on |
| M9 | Better ways to share the stuff they are working on |

## 2. What exists today: keep, simplify or remove

| Area (where) | Use so far | Verdict | Why, tied to member answers |
|---|---|---|---|
| Public front page (`/`, signed out) | n/a | Simplify | Rewrite around M7 and M8 (D18). Its menu offers guests Events and Resources, which both bounce to sign-in. |
| Dashboard (`/`, signed in) | n/a | Simplify | Becomes Home: next meeting, date picking when open, newest member work, open requests for advice (M2, M3, M8). Drops the news, channel and feed panels. |
| Communication Hub (`/chat`, 5 channels) | 0 posts | Remove as channels; its post, comment and reaction code becomes Show and tell | Five empty rooms split a small club. One stream serves M1, M3, M9 (D7). |
| Community Feed (`/feed`) | 0 posts | Remove | A second, older home for the same posts (D7). |
| Announcements (`/announcements`) | 0 announcements | Remove | Organizer news becomes a pinned post or part of the monthly email (D7). |
| Member directory (`/community`, `/community/[id]`) | 12 accounts, 9 unnamed | Keep, simplify | Becomes Members: who is here, what they are working on, their posts, their tools (M3, M4, D16). |
| Profile (`/profile`) | 1 of 12 with interests | Simplify | New fields for work, tools and links; name asked at sign-in (D16). Email preferences stay. |
| Meeting Calendar (`/calendar`) | n/a | Remove as a page | Folded into Meetings (D13). Grid reused by date picking. |
| Events (`/events`, meeting page, RSVP) | 4 meetings, 5 RSVPs from 4 members | Keep | The club is its meetings. Becomes Meetings, gains the demo slot (M8). |
| Organizer RSVP view and reminder email (`/events/rsvps`) | 19 reminders sent | Keep | It works, and you use it. |
| Date votes (`/vote`, ranked polls) | 3 polls, 10 ballots from 7 members | Replace | The most used feature on the site. Replaced by date picking as you described it (section 4). |
| Weekend availability questionnaire (Praxis asks you first) | 3 cycles | Remove | Tied to Saturdays and Sundays; you opened the whole calendar (D3, D5). |
| Agenda Maker (`/agenda`) and topic suggestions | 1 suggestion | Simplify | Organizer tool behind the meeting page (D14). Agenda carries the demo (M8). |
| News Feed (`/news`) and "I want to talk about this" | 3,014 stories; 2 saves and 3 votes from 1 member | Simplify | Five stories on the meeting page (M6, D11). |
| Resources (`/resources`) | 4 entries, newest December 2025 | Simplify | Becomes Tools we use (M4, D12). |
| Robot Showcase (`/robot`) | 3 votes from 1 member | Remove | No member answer asks for it (D10). |
| AIlex chat (code only, paused) | off since September 6 | Remove | Already invisible (D15). |
| Alerts pages (`/alerts`) | redirects to profile | Remove the subscribe pages, keep `/alerts/unsubscribe` | Email choices already live in the profile (D15). |
| Recurring meeting series (code only) | unused | Remove | Meetings are picked one at a time now (D15). |
| Invite card (on the directory page) | n/a | Keep | Small, and growth by invitation fits M7. |
| Feedback button | n/a | Keep | The way members reach you about the site. |
| Sign-in, sign-up, password reset | 12 accounts | Keep | Add the display name step (D16). |
| Privacy, terms, accessibility pages | n/a | Keep | Update the privacy text when features change. |
| Automatic 24 hour and 1 hour reminders | switched off since October 17 | Keep off | You turned them off; the reminder you send by hand covers it. |

## 3. The resulting site, page by page

The menu drops from twelve items to four: **Home, Meetings, Show and tell, Members**. Tools sits inside Show and tell. Profile and sign out stay under the avatar.

**Home: what a member sees first.** Top: the next meeting (date, 6:30 pm, place, your RSVP answer in one tap). If date picking is open, a banner above it: "Pick your January dates, closes Sunday". Below: the three newest Show and tell posts, then any open "I'd like advice" posts. Nothing else.

**Meetings: how they get to the next meeting.** One tap from Home or the menu. The next meeting with RSVP, calendar export, the agenda, "This month's demo", and five stories to talk about. When date picking is open, the calendar is here. Below: past meetings, each with a short recap and the demo that was shown, so someone who missed a month can catch up (M6).

**Show and tell: how they get to other members' work.** One stream, newest first. A "Share something" button with two choices: paste a link, or write it here. Filters: All, Asking for advice, Demos, and by tool. A "Tools we use" tab lists tools, what they are good for and who uses them (M4). A pinned "Beyond the chatbot" collection gathers write-ups that show a first real workflow (M5).

**Getting help with their own project.** "Share something" has a checkbox: "I'd like advice on this". Those posts get a badge, appear on Home until the author marks them answered, and can be brought to the next meeting with one tap ("Bring this to the meeting" adds it to the agenda suggestions). This is M2.

**Members.** Everyone in the club with a name, what they are working on, the tools they use and their posts. Tapping a tool shows who else uses it (M3, M4).

**Signed-out front page.** What the club is for (M7), the monthly demo (M8), the next meeting's date without the address, and Sign in or Sign up.

## 4. The date-picking system

Exactly as you described it, element by element:

| Your description | How it works |
|---|---|
| An email to everyone at the end of each meeting | Sent when the meeting's scheduled end passes (D1). "Everyone" is every account with an email address, minus members who unsubscribed from club email. You are included (D3). |
| A link to a calendar of the next month | The email has one button. It opens a month grid for the month after the meeting. Signing in returns the member to the calendar. |
| Every day starts as "available" | Every offered day shows as available when the page opens. |
| Change any day to "unavailable" or "I prefer this day" | Tapping a day cycles available, I prefer this day, unavailable. |
| They can prefer multiple days | No limit on preferred days. |
| A week to vote | Closes seven days after the email goes out. Members can change their answer until then. |
| One reminder mid-week to everyone who had not voted | One email at 10 am on day four, only to members who have not saved their dates. Never a second one. |
| The results go to you to request the room | An email to you when voting closes, and a results page (D2, D6). |

One detail that needs stating: a member has "voted" once they press **Save my dates**, even if they changed nothing. A member who never opens the calendar is counted as "no answer", not as available on every day. Otherwise silence would look like turnout.

**What it reuses (already in the repository):**

- The poll records and their security rules (`meeting_polls`, `meeting_poll_options`, `meeting_poll_ballots`): one poll per month, one option per day.
- The safe ballot save (`savePollBallot` in `lib/poll-ballots.ts`), which already handles two people saving at once and refuses saves after closing.
- The closing clock: `closes_at`, `isPollOpen` in `lib/poll-scheduling.ts`, and the scheduler that already checks every five minutes for polls that have closed (`pollResultsTick` to `/api/cron/poll-results`, `runPollOutcomes` in `lib/poll-outcomes.ts`).
- The report to you: `buildPollReport` in `lib/poll-report.ts` and the `poll_owner_report` email, re-shaped for the new ranking.
- Booking the chosen day: `bookPoll` in `lib/poll-outcomes.ts`, which creates the meeting from the saved defaults (6:30 pm, and since today the LGBTQ center, 208 W 13th St, room 304).
- Email delivery: the `email_reminders` queue, the ten-minute sender and its retry and no-double-send keys (`lib/reminders.ts`, `lib/email.ts`).
- The recipient list: `listAccountEmails` and `listUnsubscribedEmails` in `lib/meetingReminders.ts`, the same list your meeting reminder uses.
- Email wording and layout: `pollInviteEmail` and `pollResultEmail` in `lib/emailTemplates.ts` as the starting point.
- "Has a meeting just ended, and which month comes next": `runMeetingAutomation` in `lib/meeting-automation.ts` and `followingMonth` in `lib/meeting-workflow-dates.ts`.
- The month grid from `app/calendar/page.tsx`, and the "Date vote open" banner on the dashboard.

**What is new:**

- The calendar voting page with three states per day.
- A ballot that stores "unavailable" and "preferred" days (today's ballot stores a ranked list).
- The ranking in D2. Today's point scoring for ranked ballots is retired.
- The mid-week reminder, sent only to members with no saved ballot.
- The automatic start at the meeting's end, with "Send it now" and "Hold this month".
- The results page for you, with "Book this date".
- Offering every day of the month, not only Saturdays and Sundays.

**What starts the cycle.** The scheduler that already runs every five minutes notices that a meeting's scheduled end has passed and that no date picking exists yet for the following month. It creates the month's calendar and queues the email. It can only happen once per month, so a retry cannot send twice.

**How the result reaches you.** When the week ends the same scheduler closes voting and queues one email to you: the top five days by the D2 rule, for each the number preferring it and the names of anyone who cannot make it, then how many members answered and who did not. The email links to the results page. After the Center confirms a room you press "Book this date" there; the meeting is created and members are emailed the date (D6). If the Center says no to the first choice, the page still has the others.

**Open choices in your description, each listed as a decision:** what starts it (D1), how days rank (D2), whether you vote in the same calendar (D3), which days are offered and the room lead time (D4), when it first runs (D5), and what happens after the results (D6).

## 5. Can members share posts from elsewhere, and write their own here?

**Yes to both, and most of the plumbing already exists.**

**What the hub does today.** A signed-in member can already write a post with an optional title and a body (with formatting), other members can comment and react, the author can delete it, and only signed-in members can read it. That is `lib/posts.ts`, the `posts`, `post_comments` and `post_reactions` records, and the composer and post card in `components/feed/`. What is missing is why nobody has used it: posts are split across five channels plus a separate feed, a pasted link is just text with no preview, nothing connects a post to its author's profile or to a meeting, and nothing tells members a post exists.

**What I recommend.** One stream called Show and tell (D7), with two ways to post:

1. **Share a link.** Paste the address of something you made or wrote elsewhere (a blog post, a video, a repository, a thread). The site fetches the title and preview picture, and you add one line on why it is worth a look.
2. **Write it here.** A title and a body for members who have nowhere else to publish.

Both kinds can carry: the tools used (this builds the Tools page, M4), "I'd like advice" (M2), and "I could demo this" (M8). Every post appears on its author's profile. Posts stay visible to signed-in members only, as they are now. New posts are listed in the monthly date-picking email, so there is one club email a month, not a stream of notifications.

**How it serves the three things you named:**

- **Show and tell (M1).** The stream is the show and tell between meetings, and the place to put the thing you showed in the room.
- **See what people are doing (M3).** Home shows the newest posts, each profile shows that member's work, and the tool filter shows workflows by tool.
- **The monthly demonstration (M8).** A member taps "I could demo this" on their post, you confirm one per meeting, it appears on the meeting page as "This month's demo", and afterwards the post stays linked from that meeting's recap.

## 6. How else can we improve the site?

My recommendations, most valuable first:

1. **Get names onto profiles.** 9 of 12 members show as "New member". Ask for a display name at first sign-in and nudge the existing nine once. Addresses M3: you cannot see what people are doing if you cannot see who they are.
2. **A recap on every past meeting.** What was demoed, links mentioned, tools named. The meeting record already has a notes field for this, and it has never been filled in. Addresses M6 (missing a month no longer means falling behind) and M8.
3. **"I'd like advice" as a first-class request.** Badge, a spot on Home until answered, one tap to bring it to the meeting. Addresses M2.
4. **Tools we use.** Built from post tags and profiles, so it stays current without anyone curating it. Addresses M4.
5. **A "Beyond the chatbot" collection.** A pinned set of member write-ups that each show one first real workflow, in order of difficulty. Addresses M5 with members' own examples, not generic tutorials.
6. **One club email a month.** The date-picking email also carries the recap, the demo and new posts. Addresses M6 without adding mail.
7. **Send club email as "Gay I Club".** It currently arrives from "VibeShift AI Support" (D19). Problem: members may not recognize or trust it, and the date picker depends on that email being opened.
8. **Fix the guest menu.** Signed-out visitors are offered Events and Resources, and both bounce to sign-in. Show them what the club is and how to join. Addresses M7.
9. **One brand spelling.** Live records and emails mix "Gay-I-Club" and "GayIClub" with "Gay I Club". Use "Gay I Club" everywhere.
10. **A four-tab phone bar.** Home, Meetings, Show and tell, Members. Most members will arrive from an email on a phone.
11. **Refresh the README.** It still describes a database and host the site left in September. Problem: it misleads whoever works on the site next.

## 7. Proposed build order

Each stage is small enough to review by itself. Stages 1 and 2 are ordered by the calendar: the next meeting is December 13.

| Stage | What ships | Needs |
|---|---|---|
| 0 | Pause the old weekend automation (settings switch only, no code) | D5 |
| 1 | Date picking, member side: month calendar, three states, Save my dates, the email with its link | D1, D3, D4 |
| 2 | Date picking, organizer side: automatic start, mid-week reminder to non-voters, results email and page, "Book this date" | D2, D6 |
| 3 | Retire the old ranked polls and weekend questionnaire; sender name "Gay I Club" | D15, D19 |
| 4 | Display name at sign-in; new profile fields | D16 |
| 5 | Show and tell stream: written posts and link posts with preview, tool tags, advice flag; hub channels, feed and announcements removed | D7 |
| 6 | Members page shows each member's work and tools; Tools we use page | D12 |
| 7 | Meetings page: calendar and events merged, demo slot, recap, five stories; agenda maker moved behind it | D8, D11, D13, D14 |
| 8 | New Home, four-item menu and phone bar, new front page; Robot Showcase and dead code removed | D10, D15, D18 |
| 9 | Monthly email carries recap and new posts | Stages 2, 5, 7 |
| 10 | Photos in posts, if wanted | D9 |

Removals come late on purpose: nothing disappears until its replacement is live. Every stage that sends email is first proven with test inboxes only, as the repository's launch notes require.

## 8. Evidence

All figures were read on 2026-11-25 from the live site's database (read-only) and from the repository at commit `c304bb8`.

**Use so far (live counts).**

| What | Count |
|---|---|
| Member accounts | 12 |
| Profiles with a display name | 3 of 12 |
| Profiles with any interest set | 1 of 12 |
| Hub and feed posts, comments, reactions | 0 |
| Announcements | 0 |
| Date polls held | 3, with 10 ballots from 7 members |
| Meetings held (September 13, October 18, November 15) | 3, with 5 RSVPs from 4 members |
| Organizer meeting reminders | 19 sent, 2 failed |
| News stories collected | 3,014 |
| News saves | 2, from 1 member |
| "I want to talk about this" votes | 3, from 1 member |
| Agenda topic suggestions | 1 |
| Resources | 4, newest December 2025 |
| Robot Showcase votes | 3, from 1 member |

**Where things are in the repository.**

- Menu with twelve items, and the guest menu: `components/AppLayout.tsx`.
- Signed-in home page: `components/DashboardView.tsx`. Front page: `components/LandingHero.tsx`.
- Routes that require sign-in: `middleware.ts` (`/events`, `/resources`, `/robot`, `/community`, `/calendar`, `/profile`, `/hub`).
- Posts, comments, reactions: `lib/posts.ts`, `components/feed/PostComposer.tsx`, `components/feed/PostCard.tsx`, `app/chat/page.tsx`, `app/feed/page.tsx`.
- Date polls: `app/vote/`, `app/api/polls/`, `lib/polls.ts`, `lib/poll-ballots.ts`, `lib/poll-tally.ts`, `lib/poll-outcomes.ts`, `lib/poll-report.ts`, `lib/poll-scheduling.ts`.
- Weekend-only questionnaire: `lib/meeting-automation.ts` (`weekendDates` from `lib/meeting-workflow-dates.ts`).
- Schedulers (ten-minute mail sender, daily meeting check, five-minute poll results): `functions/src/index.ts`.
- Email queue and templates: `lib/reminders.ts`, `lib/meetingReminders.ts`, `lib/emailTemplates.ts`, `lib/email.ts`. Sender name: `apphosting.yaml`.
- AIlex switched off: `app/api/chat/route.ts`. Alerts redirect: `app/alerts/page.tsx`. Unused series code: `components/RecurrencePicker.tsx`, `lib/recurrence.ts`.
- Who can read what: `firestore.rules` (meetings and posts are readable by signed-in members only).

**State of the old date automation on 2026-11-25.** Switched on. One open questionnaire to you for December weekend days, expiring November 30. No date poll open. No email waiting to be sent.
