# Club update release: names, simpler profiles, the 15-second preview limit and rescheduling, live on gayiclub.com

**Everything reviewed on `main` is live. Since 01:58 UTC on December 18, 2026 (8:58 PM on December 17 in New York), gayiclub.com has served App Hosting build `build-2026-12-18-002`. It was made from `main` at `db78f30` in a single rollout.** The previous build, `build-2026-12-18-001` (Show and tell, from `6c2c312`), is still READY for rollback. The rollback steps are at the end; I checked the rollback request with App Hosting without running it.

What members will notice:

- **A display name.** A new member chooses a display name before their first member page; the name can't be left empty. An existing member whose profile has no name is asked once, with a "Skip for now" button. Members who already have a name are not asked. Before the release, 3 of the 15 profiles had a name stored. When a signed-in member opens the site, a short "Loading your profile…" message shows in place of the page while the site checks for a name (`components/DisplayNameStep.tsx:86`).
- **A simpler profile:** "What I am working on", "Tools I use" and "Links". Other signed-in members see the display name and these three fields. Experience and interests saved earlier are kept and still show in the directory.
- **Link previews stop after 15 seconds.** If a linked page has not answered within 15 seconds, the post shows a plain link instead of a card, and the site does not remember that page.
- **The News page shows its heading at once.** While the stories load, a short "Loading news..." line appears under the heading, where a full-page spinner used to be (`app/news/page.tsx:202`). It came with the sign-in fix (`36780fb`). That fix mainly undid a build 4 problem that never reached the live site: build 4 had covered whole pages, the public News page included, with a "Signing you in…" spinner while sign-in was checked. The signed-out checks found the header and content on every page they opened, and no such spinner (section 2).
- **Organizers can reschedule the next meeting** from the RSVP page (`/events/rsvps`). Before the meeting moves, they see a preview of the notice and how many members it will go to. Members see "Organizers only".
- **The privacy policy** now reads "Effective 2026-12-17" and describes what profiles show.
- **Show and tell works as before.** The two existing posts are unchanged.

Nothing was sent: no email, notification or reschedule notice. No reschedule was confirmed. The next meeting is still Saturday, January 9, 2027 at 6:30 PM in New York. No real member account was used.

**Two items are still open, and this release did not do either:**

- The privacy wording for photos and link previews is a separate draft waiting for your approval (task `50c92580-426d-4567-86f8-5cf3276c14d0`). The live policy says nothing about photos or link previews yet.
- The budget alert still needs the amount from you.

Task `e88d6570-d6ae-4539-8bb6-4d97c213be56`. On December 17 you asked to "push the latest gayiclub changes live" (`nexus://conversation/13040ee4-c94c-45d6-a842-86c97003087a/message/8e0d45e8-31e0-4c1d-a09a-d331995fe8a1`). Earlier that day you asked that nothing be sent without your approval (`nexus://conversation/13040ee4-c94c-45d6-a842-86c97003087a/message/9d722eb7-b4f2-46f1-b3e0-33b5f21ca239`).

Times are UTC on December 18, 2026 unless stated. The evidence is in [evidence/club-update-release-2026-12-18](evidence/club-update-release-2026-12-18/). The [read-backs](evidence/club-update-release-2026-12-18/readbacks.json) gather the API answers cited below.

## What I did, in order

| UTC | Step | Result |
|---|---|---|
| 01:43 to 01:48 | Checked what would go out. I confirmed every commit since `6c2c312` was reviewed, made a clean `git archive` of `db78f30`, packed it with the Firebase CLI's own packer, and ran a clean type check and build of the packed files | Section 1 |
| 01:44:10 | Read back App Hosting, Cloud Run, both rule sets, the bucket and IAM | `build-2026-12-18-001` had 100% of traffic. The rules, bucket and CORS were as the [Show and tell record](show-and-tell-release-2026-12-18.md) left them (section 6) |
| 01:52:51 | Read-only fingerprint of the database, accounts and Storage | [fingerprint-before.json](evidence/club-update-release-2026-12-18/reads/fingerprint-before.json) |
| 01:53:52 to 01:58:28 | `firebase deploy --only apphosting --project gayiclub --non-interactive --force`, run from the export | Build and rollout `build-2026-12-18-002` took 100% of traffic. Exit code 0 ([log](evidence/club-update-release-2026-12-18/reads/deploy-apphosting.log), [read-back](evidence/club-update-release-2026-12-18/readbacks.json#L142)) |
| 01:58:42 | Read everything back again | Only App Hosting had changed (section 6) |
| 02:08:41 to 02:10:40 | Live check with three temporary accounts that have no email address | 31 of 32 checks passed. The failed one is explained under "What did not go to plan" ([results](evidence/club-update-release-2026-12-18/live-check.json)) |
| 02:11:37 | Fingerprint | Identical to before the release |
| 02:13:29 to 02:13:47 | Follow-up check of the requests the organizer RSVP page sends by itself | 7 of 7 checks passed ([results](evidence/club-update-release-2026-12-18/organizer-page-requests.json)) |
| 02:14:02 | Asked App Hosting to validate two rollback rollouts without running them | Both were accepted, and nothing was created (section 7) |
| 02:14:03 | Fingerprint | Identical to before the release |
| 02:17:41 to 02:19:50 | Final reads: indexes, the project's admin activity log, App Hosting, rules, bucket, IAM and the stored upload | Sections 1, 6 and 7 |

The only release step was the App Hosting deploy. I deployed no rules, indexes, Storage settings, Cloud Functions or secrets, and I did not push to GitHub.

## 1. What went out

- **Every change was reviewed.** `main` pointed at `db78f30` through the release and its checks. Its reflog shows it moved to `db78f30` at 01:39:38, before my export, and not since; after the checks, `git rev-parse main` printed `db78f30780aef4be58306ca80c5af02659c92c80`. The 25 commits from `6c2c312` to `db78f30` belong to four tasks, and each task's commits end in a commit with `Praxis-Review: qa-pass`:
  - The meeting reschedule control (task `a4b47f09`): `b3bc2ec` to `3daf328`, then QA's record `4735931`, landed as `550fb10` (qa-pass). Its note is [reschedule-meeting-2026-12-17.md](reschedule-meeting-2026-12-17.md).
  - The Show and tell release record (task `f60edb1b`): `507462f` to `1c1cab3` (qa-pass), merged as `3885ee0` (qa-pass). These commits change only documents, which are not uploaded.
  - Build 4, names and a simpler profile (task `0bd8118b`): `4d93285` to `355b64e`, landed as `fc91945` (qa-pass). Its note is [profile-names-2026-12-17.md](profile-names-2026-12-17.md).
  - The 15-second preview limit and the sign-in fix (task `9b318519`): `91c8836` and `36780fb`, landed as `db78f30` (qa-pass).

  Nothing else is on `main`, so no unreviewed change stopped the release.
- **No infrastructure or dependency change.** `git diff --stat 6c2c312 db78f30 -- firestore.rules firestore.indexes.json storage.rules storage.cors.json functions apphosting.yaml firebase.json .firebaserc package.json package-lock.json next.config.ts tsconfig.json` printed nothing ([read-back](evidence/club-update-release-2026-12-18/readbacks.json#L111)).
- **The upload is the reviewed commit.**
  - I made a clean `git archive` of `db78f30`: 993 files, tar SHA-256 `a06a6097…`.
  - The CLI's own packer ([`preview-upload.cjs`](evidence/show-and-tell-release/scripts/preview-upload.cjs), unchanged from the last release) left out 707 files. Those are exactly the files matched by `apphosting.ignore` in `firebase.json`, mostly `docs` (561) and `tests` (92). It changed nothing in the other 286 ([read-back](evidence/club-update-release-2026-12-18/readbacks.json#L24)).
  - The archive App Hosting stored has the same size and MD5 as my downloaded copy, and its 286 files are byte-identical to the packer's ([read-back](evidence/club-update-release-2026-12-18/readbacks.json#L223), [comparison](evidence/club-update-release-2026-12-18/reads/compare-upload-preview-vs-uploaded.json)).
- **What changed from the previous build.** Against the files of `build-2026-12-18-001`, 6 files are new, 34 changed and none removed. Those 40 are exactly the files in `git diff 6c2c312 db78f30` outside the ignore list ([read-back](evidence/club-update-release-2026-12-18/readbacks.json#L47), [comparison](evidence/club-update-release-2026-12-18/reads/compare-serving-vs-upload-preview.json)). The new files are the reschedule route, panel and logic, the display-name step, `lib/memberRoutes.ts` and `lib/meetingAuthorization.ts`.
- **A clean build passed.** Building the 286 files on their own: `tsc` exited 0. `next build` exited 0 and built 47 of 47 pages ([type check](evidence/club-update-release-2026-12-18/reads/buildcheck-tsc.log), [build](evidence/club-update-release-2026-12-18/reads/buildcheck-next-build.log)).

## 2. Signed out

- **Pages keep their header and content.** I fetched six pages: `/`, `/auth/sign-in`, `/privacy-policy`, `/terms-of-use`, `/accessibility` and `/news`. Each returned 200, and its server HTML has the header with the wordmark, a heading, main content that is not marked busy, and no "Signing you in" ([L56](evidence/club-update-release-2026-12-18/live-check.json#L56)). In the browser the same pages showed the header, the Events, News and Resources menu, their heading and their content ([L180](evidence/club-update-release-2026-12-18/live-check.json#L180)).
- **The old addresses still lead to Show and tell.** `/chat`, `/chat/general`, `/feed` and `/feed/old-id` answer 307 to `/show-and-tell`. `/announcements` and `/announcements/old-id` answer 307 to `/show-and-tell?filter=announcements` ([L109](evidence/club-update-release-2026-12-18/live-check.json#L109)).
- **The preview service refuses signed-out requests:** 401, with `Cache-Control: no-store` ([L138](evidence/club-update-release-2026-12-18/live-check.json#L138)).
- **The privacy date matches the release.** The privacy page shows "Effective 2026-12-17" (`app/privacy-policy/page.tsx:5`). That is the release day in New York, since the rollout finished at 8:58 PM on December 17 there ([L273](evidence/club-update-release-2026-12-18/live-check.json#L273)). The changed wording covers what profiles show and what members can update. The terms of use keep 2026-09-06 and did not change.

## 3. Signed in, as temporary members without email

I created three temporary accounts, `qa-release-member-…`, `qa-release-viewer-…` and `qa-release-organizer-…`. None had an email address, phone number, display name or sign-in method ([L145](evidence/club-update-release-2026-12-18/live-check.json#L145)). Each signed in on gayiclub.com in headless Chrome. The site then created a profile marked as needing a name, and set an httpOnly, secure session cookie ([L283](evidence/club-update-release-2026-12-18/live-check.json#L283)). From then on, the live site's own pages did all the work.

- **The display-name step.**
  - It appeared before `/show-and-tell`, with an empty name field, a Save button and no Skip.
  - Saving stored "Release Check Member" and showed the page without a reload ([L313](evidence/club-update-release-2026-12-18/live-check.json#L313), [screenshot](evidence/club-update-release-2026-12-18/live-1-display-name-step.png)).
  - It did not come back on `/show-and-tell` or `/profile` ([L332](evidence/club-update-release-2026-12-18/live-check.json#L332)).
  - For the other two accounts it appeared and saved in the same way, on a member's profile page and on `/events/rsvps` ([L562](evidence/club-update-release-2026-12-18/live-check.json#L562), [L654](evidence/club-update-release-2026-12-18/live-check.json#L654)).
- **The profile fields.**
  - The three fields saved, and the stored email stayed empty ([L345](evidence/club-update-release-2026-12-18/live-check.json#L345)).
  - The second account opened the first account's profile. It saw the name and the three fields, and both links open in a new tab with `rel="noopener noreferrer nofollow ugc"` ([L581](evidence/club-update-release-2026-12-18/live-check.json#L581), [screenshot](evidence/club-update-release-2026-12-18/live-6-profile-seen-by-another-member.png)).
- **Show and tell.**
  - The member saw both existing posts ([L359](evidence/club-update-release-2026-12-18/live-check.json#L359)).
  - A photo post showed its photo. The stored file is a PNG without the hidden text the test photo carried ([L474](evidence/club-update-release-2026-12-18/live-check.json#L474)).
  - A comment and a 👍 reaction were saved and shown ([L489](evidence/club-update-release-2026-12-18/live-check.json#L489), [screenshot](evidence/club-update-release-2026-12-18/live-4-photo-post-with-comment.png)).
  - The photo opened full size, 640 by 360, with focus on Close. Both Escape and the Close button closed it ([L510](evidence/club-update-release-2026-12-18/live-check.json#L510), [screenshot](evidence/club-update-release-2026-12-18/live-5-photo-viewer.png)).
  - The member deleted the three test posts with the site's delete button, and the photo went with them ([L526](evidence/club-update-release-2026-12-18/live-check.json#L526)).
- **A fast link shows its card.** The address was `https://github.com/firebase/firebase-js-sdk`. While writing the post and after posting, the link showed a card with a picture, and the preview request took 943 ms ([L367](evidence/club-update-release-2026-12-18/live-check.json#L367), [screenshot](evidence/club-update-release-2026-12-18/live-2-fast-link-post.png)).
- **A slow link falls back to a plain link at 15 seconds.**
  - The test address passes through two public test services and five redirects before it answers. Opened directly, it took 21.1 seconds.
  - While writing the post, the link stayed plain and the preview spinner showed for 15.2 seconds. The preview request then answered 200 with `{"preview": null}` after 15,145 ms.
  - The posted link made its own request, which also ended at the deadline (15,081 ms), and the link stayed plain ([L397](evidence/club-update-release-2026-12-18/live-check.json#L397), [screenshot](evidence/club-update-release-2026-12-18/live-3-slow-link-post.png)).
  - Nothing was remembered. 70 seconds after the first request there was still no stored preview for that address, and the only preview the check caused was the fast link's ([L846](evidence/club-update-release-2026-12-18/live-check.json#L846)).
  - The deadline is `PREVIEW_TIMEOUT_MS = 15_000` (`lib/link-preview.ts:32`).
- **No page logged a browser error** ([L840](evidence/club-update-release-2026-12-18/live-check.json#L840)).

The test posts were visible to members for under a minute, between about 02:09:22 and 02:10:09 (9:09 to 9:10 PM in New York). The test names ("Release Check Member", "Viewer" and "Organizer") were visible for about a minute and a half, between 02:09:12 and 02:10:38. The follow-up check's "Release Check Organizer" was visible for a few seconds around 02:13:40.

## 4. The reschedule control

- **Members cannot use it.** On `/events/rsvps` the viewer account saw "Organizers only" and no control. The attendee API answered 403, and the reschedule API answered 403 "forbidden: organizers only" ([L611](evidence/club-update-release-2026-12-18/live-check.json#L611)).
- **Organizers see it.** I made the third account a temporary organizer. On the same page it saw the attendee list and the control ([L673](evidence/club-update-release-2026-12-18/live-check.json#L673)).
- **The preview is correct.**
  - The form opened with the meeting's current date (January 9), time (6:30 PM) and place. I changed only the date, to January 16, and asked for the preview.
  - The page showed "Review the reschedule notice", "14 eligible members", the subject "Rescheduled: Gay I Club Meeting" and the full text of the notice ([L685](evidence/club-update-release-2026-12-18/live-check.json#L685), [screenshot](evidence/club-update-release-2026-12-18/live-7-reschedule-preview.png)).
  - The notice names the old and new dates and the place, tells members their replies are kept, links to the meeting and has the unsubscribe link.
  - The server's answer matched: 14 recipients, no member who said yes left without the notice, 1 unsubscribed, 3 without an email address, `dry_run: true`, `moved: false`, `queued: 0`, and the same subject and text.
  - The 3 without an email address were the check's own temporary accounts (`lib/meetingReminders.ts:123` counts accounts with no email address or disabled). Auth then held 18 accounts: the 15 real ones (14 recipients and 1 unsubscribed) plus the 3 temporary ones.
- **Nothing was confirmed.**
  - No one pressed "Move meeting and notify 14 members", and the panel was closed with Cancel ([L722](evidence/club-update-release-2026-12-18/live-check.json#L722)).
  - A filter in the browser stopped any request to `/api/events/reschedule` that was not a dry run. It saw two requests, both dry runs: the member's (refused, 403) and the organizer's preview (200) ([L806](evidence/club-update-release-2026-12-18/live-check.json#L806)).
  - In the code, the panel sends a dry run until the preview has been seen (`components/RescheduleMeetingPanel.tsx:47`). Without a confirmation, the server returns the preview before it writes anything (`lib/rescheduleMeeting.ts:141`). Mail goes out only after a move (`app/api/events/reschedule/route.ts:18`).
- **The next meeting kept its date, and no notice was queued.** Afterwards the meeting's document had the same SHA-256 (`68d92567…`) and the same start, 2027-01-09T23:30Z. There were 0 reschedule records, and still 146 mail documents with no reschedule notice among them ([L726](evidence/club-update-release-2026-12-18/live-check.json#L726)).

## 5. Member content, votes and mail are unchanged

- **The data is unchanged.** I took three read-only fingerprints, at 01:52:51 (before), 02:11:37 and 02:14:03 (after). They are identical in every section ([read-back](evidence/club-update-release-2026-12-18/readbacks.json#L559)):
  - all 26 top-level collections, with their counts and content hashes;
  - the 2 posts (`7619fb17…`), with no comments or reactions;
  - the mail queue: 146 messages (132 sent, 7 cancelled, 7 failed), hash `9e7ea990…`;
  - the February vote: still open, ballot revision 5, reminder at 2027-01-10T01:30Z, closing at 2027-01-13T05:00Z, with its 18 ballots and 76 options;
  - the next meeting and the 15 profiles;
  - the 15 Auth accounts, none of them a test account;
  - Storage: one file, the existing post's preview picture.
- **Each check put things back.** The live check's own counts matched at its start and end ([L883](evidence/club-update-release-2026-12-18/live-check.json#L883)). So did the follow-up check's, including one SHA-256 over all mail documents (`52bd7eee…`) ([L155](evidence/club-update-release-2026-12-18/organizer-page-requests.json#L155)).
- **What the checks made, and removed:**
  - 4 temporary accounts, their profiles and 2 organizer markers;
  - 3 posts, which the member deleted through the site;
  - 1 comment and 1 reaction;
  - the fast link's remembered preview and its picture ([L862](evidence/club-update-release-2026-12-18/live-check.json#L862), [L148](evidence/club-update-release-2026-12-18/organizer-page-requests.json#L148)).
- **No real member account was used.** Every account the checks used was created by them with a `qa-` identifier and then deleted.
- **Nothing was sent.** No mail document was added or changed.

## 6. The bucket, rules, CORS, IAM and indexes are as the Show and tell release left them

- **Bucket.** `gayiclub.firebasestorage.app` is in US-EAST1, metageneration 2, last updated at 00:06:05.245. Its CORS allows GET from `https://gayiclub.com` only, the same as `storage.cors.json`. Soft delete keeps files for 7 days. All of this was identical at 01:44, 01:58 and 02:18 ([read-back](evidence/club-update-release-2026-12-18/readbacks.json#L290)).
- **Rules.** `cloud.firestore` uses ruleset `b2141fa6-b3dd-4844-b81d-18c7f5c1746e` (updated 00:11:12). `firebase.storage` uses `629c3a39-272c-4b8d-8502-b3cb264d99c2` (00:05:34). Both were the same at all three reads, and each ruleset's text has the same SHA-256 as the file at `db78f30` ([read-back](evidence/club-update-release-2026-12-18/readbacks.json#L241)).
- **IAM.** The bindings are identical before and after. The Storage service agent still holds `roles/firebaserules.firestoreServiceAgent` and `roles/firebasestorage.serviceAgent` ([read-back](evidence/club-update-release-2026-12-18/readbacks.json#L347)). The policy's etag did change: at 01:53:55, during the deploy, the Firebase CLI wrote the policy back without changing any binding ([audit entry](evidence/club-update-release-2026-12-18/readbacks.json#L402)).
- **Indexes.** There are 16 composite indexes, all READY, and they are the same 16 as in `firestore.indexes.json` at `db78f30` ([read-back](evidence/club-update-release-2026-12-18/readbacks.json#L370)).
- **The admin activity log for 01:40 to 02:20 has 17 entries** ([read-back](evidence/club-update-release-2026-12-18/readbacks.json#L380)):
  - the Firebase CLI's deploy: a service account check, which answered "already exists" and created nothing; the IAM write above; the build; one validation and one real rollout;
  - App Hosting's own service agent running Cloud Build and updating Cloud Run;
  - my two rollback validations at 02:14:02.

  It has no entry for Cloud Functions, Secret Manager, the rules, Storage or Cloud Scheduler.

## 7. What is serving, and how to roll back

**Serving:**

- App Hosting backend `gayiclub-web` (us-east4) serves build `build-2026-12-18-002`, which is READY.
  - Image: `us-east4-docker.pkg.dev/gayiclub/firebaseapphosting-images/gayiclub-web:build-2026-12-18-002`.
  - Cloud Build: `df9caa98-b17c-4570-8f7a-dd720fdad3d7`.
- The rollout succeeded at 01:58:27 and takes 100% of traffic. Cloud Run serves 100% from revision `gayiclub-web-build-2026-12-18-002` ([read-back](evidence/club-update-release-2026-12-18/readbacks.json#L142)).
- The rules are unchanged: Firestore `b2141fa6-b3dd-4844-b81d-18c7f5c1746e`, Storage `629c3a39-272c-4b8d-8502-b3cb264d99c2`.

**Rollback readiness.**

- At 02:14:02 I asked App Hosting to validate two rollouts without running them: one to `build-2026-12-18-001`, one to `build-2026-12-17-001`. Both answered `{"name": "", "metadata": {}, "done": true}` ([read-back](evidence/club-update-release-2026-12-18/readbacks.json#L687)). The audit log records both as validations only ([L538](evidence/club-update-release-2026-12-18/readbacks.json#L538)).
- At 02:18:56 App Hosting still had 39 rollouts, none of them a rollback, and all traffic was on `build-2026-12-18-002`. Builds `build-2026-12-18-002`, `build-2026-12-18-001` and `build-2026-12-17-001` were all READY.
- The older Firestore ruleset `ece02a77-4531-4daf-bbc6-13feba962c86` still exists ([read-back](evidence/club-update-release-2026-12-18/readbacks.json#L284)).

### How to roll back

1. **Site, back to Show and tell without these changes.** In the Firebase console, roll App Hosting backend `gayiclub-web` back to `build-2026-12-18-001`, or run:

   ```sh
   TOKEN=$(gcloud auth application-default print-access-token)
   curl -sS -X POST \
     -H "Authorization: Bearer $TOKEN" -H "x-goog-user-project: gayiclub" -H "Content-Type: application/json" \
     "https://firebaseapphosting.googleapis.com/v1beta/projects/gayiclub/locations/us-east4/backends/gayiclub-web/rollouts?rolloutId=rollback-build-2026-12-18-001" \
     -d '{"build": "projects/gayiclub/locations/us-east4/backends/gayiclub-web/builds/build-2026-12-18-001"}'
   ```

   Then confirm that App Hosting and Cloud Run both send 100% of traffic to `build-2026-12-18-001`. No rules change is needed. This release changed no rules, and `build-2026-12-18-001` ran with the same rule sets.
2. **Further back, to before Show and tell (only if wanted).**
   - Run the same command with `rolloutId=rollback-build-2026-12-17-001` and `builds/build-2026-12-17-001`.
   - Straight after that, point the Firestore rules back at ruleset `ece02a77-4531-4daf-bbc6-13feba962c86`, as the [Show and tell record](show-and-tell-release-2026-12-18.md#how-to-roll-back) describes:

     ```sh
     curl -sS -X PATCH \
       -H "Authorization: Bearer $TOKEN" -H "x-goog-user-project: gayiclub" -H "Content-Type: application/json" \
       "https://firebaserules.googleapis.com/v1/projects/gayiclub/releases/cloud.firestore" \
       -d '{"release": {"name": "projects/gayiclub/releases/cloud.firestore", "rulesetName": "projects/gayiclub/rulesets/ece02a77-4531-4daf-bbc6-13feba962c86"}}'
     ```

   - Leave the bucket, its rules and CORS in place.
3. **Data.** Nothing needs restoring.
   - Names and profile fields saved after the release stay stored.
   - The older profile page saves with `merge: true` (`app/profile/page.tsx:106` at `6c2c312`), so it keeps the new fields.
   - A rollback leaves the next meeting and the mail queue as they are.

Rollout IDs may be at most 30 characters; both IDs above fit. I validated the two site commands without running them. I did not run steps 2 or 3.

## What did not go to plan

- **One live check failed: "only-site-writes-were-three-sign-ins-and-two-dry-runs"** ([L765](evidence/club-update-release-2026-12-18/live-check.json#L765)).
  - **What it expected.** Exactly five requests from the site's pages that were not reads: three sign-ins and two reschedule dry runs.
  - **What it saw.** Six. The RSVP page also sent `POST /api/events/remind` (200) when the organizer opened it.
  - **Why.** That request comes from the meeting reminder panel on that page. When the page loads, the panel asks the server for an editable reminder draft as a dry run (`components/MeetingReminderPanel.tsx:35`; the previous build has the same call at line 35 of that file). Given a dry run, the server answers before it queues anything (`lib/meetingReminders.ts:261`). The expectation was wrong, not the site.
  - **What I did about it.** I left that result as it was, and I did not change or rerun that check. To see the request itself instead of inferring it from the code, I wrote a separate check, [`scripts/verify-organizer-page-requests.mjs`](evidence/club-update-release-2026-12-18/scripts/verify-organizer-page-requests.mjs).
  - **What the follow-up check found.** It opened the page as a new temporary organizer, with a browser filter on `/api/events/remind` and `/api/events/reschedule` that lets through only dry runs. It saw one such request: to `/api/events/remind`, with `dry_run` and `composer` both true. Apart from that and the sign-in, the page sent only reads. All mail documents had the same SHA-256 before and after, and the next meeting was unchanged ([L68](evidence/club-update-release-2026-12-18/organizer-page-requests.json#L68), [L107](evidence/club-update-release-2026-12-18/organizer-page-requests.json#L107)). All 7 of its checks passed.
- **The index read before the release failed.** I had asked for a page size the API refuses ("Invalid page size. Only 0 is supported."). The release did not deploy indexes, and `firestore.indexes.json` is unchanged since `6c2c312`. So I read the indexes once, at 02:17:41, and they match the file ([read-back](evidence/club-update-release-2026-12-18/readbacks.json#L370)).

## Not checked, and follow-ups

- **Browser coverage.** I checked only headless Chrome on a Mac, 1280 pixels wide. I did not test Safari, Firefox or real phones.
- **The one-time prompt for existing members** without a name was not seen live. It needs a real member's profile, and I used none. Build 4's [note](profile-names-2026-12-17.md) records its local check. Existing profiles are marked when the prompt first shows (`components/DisplayNameStep.tsx:25`).
- **The real move and its notice were not run,** as you asked. The reschedule control's [note](reschedule-meeting-2026-12-17.md) records its full test in the emulator.
- **Files the check deleted** (the test photo and the fast link's preview picture) can be recovered for 7 days under the bucket's soft-delete policy. After that they are gone.
- **Comments and reactions stay stored when a post is deleted.** They are not shown. This happened before this release too, and the check removed its own comment and reaction.
- **Earlier review findings that this release does not fix:**
  - A comment's author can still change its time and post (`firestore.rules:134`).
  - Uploaded pictures are not tied to an existing post, and pictures in a folder with no post stay stored.
  - Remembered previews never expire ([build 5 follow-ups](show-and-tell-2026-12-17.md#follow-ups)).

  This release adds the preview time limit that the Show and tell record listed as open.

## Evidence files

All are in [evidence/club-update-release-2026-12-18](evidence/club-update-release-2026-12-18/):

- **The live check.** `live-check.json` and the screenshots `live-1` to `live-7` come from the live check, made by [`scripts/verify-live-release.mjs`](evidence/club-update-release-2026-12-18/scripts/verify-live-release.mjs). It records an existing member post's address only as a short hash. The screenshots show only test content.
- **The follow-up check.** `organizer-page-requests.json` comes from [`scripts/verify-organizer-page-requests.mjs`](evidence/club-update-release-2026-12-18/scripts/verify-organizer-page-requests.mjs). It records request field names and flags, never response bodies.
- **The read-backs.** `readbacks.json` was made by [`scripts/collect-readbacks.py`](evidence/club-update-release-2026-12-18/scripts/collect-readbacks.py) from the API responses saved during the release. From the IAM policy it keeps only whether the bindings changed and the Storage service agent's roles, because the full policy names people. Audit entries made by a person say "user account".
- **`reads/`:**
  - the deploy log;
  - the three fingerprints, made by [`scripts/fingerprint.mjs`](evidence/club-update-release-2026-12-18/scripts/fingerprint.mjs);
  - the file comparisons;
  - the build check logs;
  - both rollback validations;
  - the console output of both live checks.

  `preview-upload.cjs` and `compare-trees.py` are the same files as in the [Show and tell scripts](evidence/show-and-tell-release/scripts/). The raw API responses, the downloaded archives and the export stay in the private work folder, readable only by its owner.
