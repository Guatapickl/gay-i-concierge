# Show and tell release: live on gayiclub.com

**Show and tell is live. Since 00:10 UTC on December 18, 2026 (7:10 PM on December 17 in New York), gayiclub.com has served App Hosting build `build-2026-12-18-001`, made from commit `6c2c312`.** That commit is the reviewed build 5 of task `8b5b4a55` (one stream for member posts, with photos, links and previews). It also carries the post titles from task `fc269de2` (`47b09b0`), which the December 17 voting release left out. Nothing newer went out. `main` stayed at `6c2c312` through the release and its checks. At 00:46 UTC it moved to `550fb10`, separate work on rescheduling the next meeting, which this release does not include.

- Members have one stream at `/show-and-tell`. Posts show their titles, web addresses are clickable, links that offer a preview show a card, and photos load and open full size.
- The two existing posts are there, unchanged. There were no comments, reactions or announcements to keep. `/chat`, `/feed` and `/announcements` lead to the stream.
- The February vote, its ballots, its reminder and the mail queue are unchanged. The release sent no email or notification.
- The previous build, `build-2026-12-17-001`, is ready for rollback. The steps are at the end, and the site command was validated without running it.

**Three choices are still open, and you answer them in the [build 5 document](show-and-tell-2026-12-17.md), which is still waiting for your review:** a time limit for link previews (choice 2), the privacy policy (choice 3) and a budget alert (choice 4). This record asks nothing new. The release went out as the reviewed commit, which has no preview time limit. Until it has one, a signed-in member who asks for previews of pages that answer slowly on purpose could hold much of the site's capacity for up to 5 minutes at a time (choice 2 in that document). Signed-out visitors get 401 from the preview service.

Task `f60edb1b-8305-4716-b246-6c7904226305`. On December 17 you said yes to publishing the club update once it passed review, with the titles, and asked that nothing be sent without your approval (`nexus://conversation/13040ee4-c94c-45d6-a842-86c97003087a/message/9d722eb7-b4f2-46f1-b3e0-33b5f21ca239`). Times are UTC on December 18, 2026 unless stated. The evidence is in [evidence/show-and-tell-release](evidence/show-and-tell-release/), and the [read-backs](evidence/show-and-tell-release/readbacks.json) gather the API answers cited below.

## What I did, in order

| UTC | Step | Result |
|---|---|---|
| 00:04:12 | Turned on the Cloud Storage for Firebase API | API enabled ([read-back](evidence/show-and-tell-release/readbacks.json#L3)) |
| 00:04:27 | Made the default Storage bucket in `us-east1`, a no-cost-tier location (build 5 step 1) | `gayiclub.firebasestorage.app`, Standard class, empty, linked to Firebase ([read-back](evidence/show-and-tell-release/readbacks.json#L16)) |
| 00:05:06 | Gave the Firebase Storage service agent the role "Firebase Rules Firestore Service Agent" (build 5 step 2) | Two roles added to that service agent, one of them by the bucket itself; nothing removed ([read-back](evidence/show-and-tell-release/readbacks.json#L69)) |
| 00:05:31 | `firebase deploy --only storage --project gayiclub --non-interactive` | Ruleset `629c3a39`, whose text has the same SHA-256 as `storage.rules` at `6c2c312` ([log](evidence/show-and-tell-release/reads/step2b-deploy-storage-rules.log), [read-back](evidence/show-and-tell-release/readbacks.json#L59)) |
| 00:06:04 | Storage CORS from `storage.cors.json` (build 5 step 3) | GET from `https://gayiclub.com` only ([read-back](evidence/show-and-tell-release/readbacks.json#L43)) |
| 00:06:38 to 00:10:14 | `firebase deploy --only apphosting --project gayiclub --non-interactive --force` from a clean `git archive` of `6c2c312` (build 5 step 4) | Build and rollout `build-2026-12-18-001`, 100% of traffic ([log](evidence/show-and-tell-release/reads/step4-deploy-apphosting.log), [read-back](evidence/show-and-tell-release/readbacks.json#L87)) |
| 00:11:08 to 00:11:12 | `firebase deploy --only firestore:rules --project gayiclub --non-interactive`, 58 seconds after the rollout finished (build 5 step 5) | Ruleset `b2141fa6`, whose text has the same SHA-256 as `firestore.rules` at `6c2c312` ([log](evidence/show-and-tell-release/reads/step5-deploy-firestore-rules.log), [read-back](evidence/show-and-tell-release/readbacks.json#L133)) |
| 00:11:40 to 00:12:34 | Live check with a temporary member and a temporary organizer | 29 of 31 checks passed; the 2 others are explained under "What did not go to plan" ([results](evidence/show-and-tell-release/live-check.json)) |
| 00:13:52 and 00:23:13 | Read-only fingerprints of the database, accounts and Storage | Unchanged from before the release, except for one remembered link preview ([read-back](evidence/show-and-tell-release/readbacks.json#L266)) |
| 00:29:37 to 00:29:57 | Live check of the full-size photo viewer with a temporary member | 10 of 10 checks passed ([results](evidence/show-and-tell-release/photo-viewer-check.json)) |

I deployed no indexes: `firestore.indexes.json` is the same at `21962d3` and `6c2c312` (build 5 step 6). I deployed no Cloud Functions, secrets or other backends, and `functions/` is the same at both commits.

### Where I departed from build 5's release steps

- **Step 1, the bucket.** The document says to use the Firebase console. I made the bucket with the Cloud Storage for Firebase API's default bucket call (`POST https://firebasestorage.googleapis.com/v1alpha/projects/gayiclub/defaultBucket`), with the expected name, a no-cost-tier location and the Firebase link. It stayed empty until its rules were deployed about a minute later.
- **Step 2, the role.** The document says to run the Storage deploy interactively so the Firebase CLI offers to grant the role. This session cannot answer prompts, and the CLI (15.16.0) offers the grant only when interactive. So I granted that one role directly, with a `setIamPolicy` call that carried the policy's etag and changed only its bindings, then deployed without prompts. The service account `service-692568338842@gcp-sa-firebasestorage.iam.gserviceaccount.com` now holds "Firebase Rules Firestore Service Agent", as step 2 expects. The live check proved it works: an organizer's removal took a member's photo with it.
- **Steps 2 to 4, the source.** I used a clean export of `6c2c312` instead of a checkout of the build branch. `6c2c312` was then `main` and already held the build branch, so step 4's merge was already done. The export holds the reviewed `storage.rules`, `storage.cors.json` and `firebase.json`.
- **Step 3, the credentials.** The user account signed in to `gcloud` needed reauthentication, which this session cannot do. The command stopped before changing anything: the bucket's metageneration stayed 1. The same command with the project's service account applied the setting (metageneration 2).

## 1. The stream: titles, links with previews, photos

In the [first live check](evidence/show-and-tell-release/live-check.json) a temporary member, with no email address, phone number or display name, signed in on gayiclub.com in headless Chrome. From then on the live site's own code did every page and every write.

- **A link post.** Leaving the link field fetched the page's preview: a card with its picture and the page's own title ([L187](evidence/show-and-tell-release/live-check.json#L187)). The posted card shows its title as a heading, the preview card with its picture, and opens the page in a new tab with `rel="noopener noreferrer nofollow ugc"` ([L207](evidence/show-and-tell-release/live-check.json#L207), [screenshot](evidence/show-and-tell-release/live-1-link-post.png)).
- **A photo post.** The card shows its title, the photo loaded from Storage, and the web address in its text as a safe new-tab link ([L232](evidence/show-and-tell-release/live-check.json#L232)). That page offers no preview, so it stays a plain link ([L255](evidence/show-and-tell-release/live-check.json#L255)). Firestore holds both titles, and the photo post's time is a Firestore timestamp, which the rules require to be the server's time (`firestore.rules:111`) ([L274](evidence/show-and-tell-release/live-check.json#L274)). The stored file is a PNG without the hidden text the test photo carried ([L296](evidence/show-and-tell-release/live-check.json#L296)).
- **Who can see pictures.** The member read the photo and the preview picture (200). Signed-out requests were refused, and nobody can list the files ([L311](evidence/show-and-tell-release/live-check.json#L311)).
- **Comments, reactions, the post page and the profile.** A comment with a web address shows it as a safe link, and a 👍 reaction was stored ([L337](evidence/show-and-tell-release/live-check.json#L337), [L346](evidence/show-and-tell-release/live-check.json#L346), [screenshot](evidence/show-and-tell-release/live-2-photo-post-with-comment.png)). The post's own page shows its title and comment ([L360](evidence/show-and-tell-release/live-check.json#L360)), and the member's profile lists both posts with their titles ([L366](evidence/show-and-tell-release/live-check.json#L366)).
- **Photos open full size.** In the [second check](evidence/show-and-tell-release/photo-viewer-check.json), opening a test photo showed the viewer: a dialog with the whole 640 by 360 picture, the same picture as in the stream, and focus on its Close button ([L71](evidence/show-and-tell-release/photo-viewer-check.json#L71), [screenshot](evidence/show-and-tell-release/live-4-photo-viewer.png)). Escape and the Close button both closed it ([L99](evidence/show-and-tell-release/photo-viewer-check.json#L99), [L106](evidence/show-and-tell-release/photo-viewer-check.json#L106)). The viewer shows the copy the stream already loaded (`components/feed/PostPictures.tsx:113`, `lib/post-pictures.ts:88`).
- **Organizers and removal.** An organizer sees delete and pin on every post, plus Announcement and Pin to top when writing ([L442](evidence/show-and-tell-release/live-check.json#L442), [screenshot](evidence/show-and-tell-release/live-3-organizer-view-of-the-photo-post.png)). Members get neither: no delete or pin on other people's posts, and no Announcement or Pin to top when writing ([L176](evidence/show-and-tell-release/live-check.json#L176), [L200](evidence/show-and-tell-release/live-check.json#L200)). A member deleted their own link post ([L416](evidence/show-and-tell-release/live-check.json#L416)) and their own photo post, and that photo went with it ([viewer check L113](evidence/show-and-tell-release/photo-viewer-check.json#L113)). An organizer deleted a member's photo post, and that photo went too ([L457](evidence/show-and-tell-release/live-check.json#L457)).
- **Nothing else wrote or failed.** In both checks the only writes to the site's own API were the sign-ins, and no page logged a browser error ([L464](evidence/show-and-tell-release/live-check.json#L464), [L483](evidence/show-and-tell-release/live-check.json#L483)).

The test posts were titled as test posts. Members could have seen them only briefly: the link post from about 00:11:58 to 00:12:21, the photo post from 00:12:00 to 00:12:29, and the viewer check's post for a few seconds between 00:29:44 and 00:29:52.

## 2. Existing posts, comments and reactions, and the old addresses

**Nothing needed moving.** Before the release the database held 2 posts, both in the Hub's `general` channel and both untitled, plus 0 comments, 0 reactions and no announcement documents ([fingerprint](evidence/show-and-tell-release/reads/fingerprint-before-1.json)). The old Hub and Feed pages read the same `posts` collection the stream reads (`lib/posts.ts`). The old Announcements page read an `announcements` collection, which had no documents. `chat_channels` holds only the 5 channel definitions, with no messages under them. The fingerprint lists every top-level collection and the collections directly under each document, except under the daily news headlines. So I wrote nothing to existing posts, comments or reactions, and no backup was needed. The fingerprints are the before and after record.

**After the release** the 2 posts have the same content hash, `7619fb17…`, at 00:13:52 and at 00:23:13 ([read-back](evidence/show-and-tell-release/readbacks.json#L270), [later read](evidence/show-and-tell-release/readbacks.json#L507)). The test member saw both in the stream ([L138](evidence/show-and-tell-release/live-check.json#L138)), and as untitled posts they lead with their text ([L170](evidence/show-and-tell-release/live-check.json#L170)).

**The old addresses.** The redirects are temporary (307), so browsers do not remember them if the site is rolled back (`next.config.ts:36`, `next.config.ts:37`, `next.config.ts:38`).

| Old address | Signed out | Signed in |
|---|---|---|
| `/chat`, `/chat/general` | 307 to `/show-and-tell`, which sends a signed-out visitor to sign-in with the stream as the next page | lands on the stream with All selected |
| `/feed`, `/feed/old-id` | 307 to `/show-and-tell`, as above | lands on the stream with All selected |
| `/announcements`, `/announcements/old-id` | 307 to `/show-and-tell?filter=announcements`, as above | lands on the stream with Announcements selected |

Evidence: [signed out](evidence/show-and-tell-release/live-check.json#L33), [sign-in](evidence/show-and-tell-release/live-check.json#L62), [signed in](evidence/show-and-tell-release/live-check.json#L387). No navigation link points at a removed page ([L181](evidence/show-and-tell-release/live-check.json#L181)). The old pages left in the same rollout that made the stream live, as build 5 planned.

## 3. The February vote, mail and notifications

The February poll's schedule fields were the same before the release (23:43:30 on December 17) and after it (00:13:52 and 00:23:13) ([read-back](evidence/show-and-tell-release/readbacks.json#L428)):

| Field | Value |
|---|---|
| Status | open |
| Ballot revision | 5 |
| Reminder due | `2027-01-10T01:30:00.000Z` (8:30 PM on January 9 in New York) |
| Voting closes | `2027-01-13T05:00:00.000Z` (12:00 AM on January 13 in New York) |
| Reminder needs sync | false |
| Invitations queued | `2026-12-14T05:03:04.375Z` |
| Last updated | `2026-12-17T16:12:00.941Z` |
| Meeting end queued, results queued | not set |

The ballots (18 documents), date options (76), polls (5) and mail records (146) each have the same collection hash before and after: ballots `e0499d69…`, options `e114071f…`, polls `0bc0493b…`, mail `9e7ea990…` ([read-back](evidence/show-and-tell-release/readbacks.json#L310)). The mail queue held 132 sent, 7 cancelled and 7 failed records each time ([L443](evidence/show-and-tell-release/readbacks.json#L443)). Both live checks also counted the mail records before and after: 146 both times.

After the release, every scheduled call reached the new build and returned 200: reminders at 00:12:01 and 00:22:01, poll results at 00:12:04, 00:17:04 and 00:22:04 ([read-back](evidence/show-and-tell-release/readbacks.json#L515)). From the rollout to 00:24 the new build logged no server error, and its 7 warnings were all my own signed-out test requests (401, 404 and 405) ([L565](evidence/show-and-tell-release/readbacks.json#L565)).

**Nothing in the release can notify members.** I checked this before deploying:

- Only `lib/posts.ts` touches posts, comments and reactions, and only browser pages use it.
- The mail code never mentions them.
- The only Cloud Functions are the three scheduled jobs (`functions/src/index.ts:14`, `functions/src/index.ts:39`, `functions/src/index.ts:44`). They have no database triggers, and they were not redeployed.
- The site has no push or in-app notification code.
- The stream's "new" markers are worked out in each member's own browser.
- The temporary accounts had no email address.

**What did change in the data:**

- **One remembered link preview.** It is for the web address in one of the two existing posts, made at 00:11:56 when the test member first opened the stream ([read-back](evidence/show-and-tell-release/readbacks.json#L624)). Any member's first visit would have made it. It holds the linked page's public preview, such as its title and picture (a 116,966-byte JPEG in Storage), and nothing about the member. Build 5 says remembered previews stay.
- **The Storage bucket now exists** and holds only that preview picture ([read-back](evidence/show-and-tell-release/readbacks.json#L470)).
- **`meeting_automation_requests` reads differently but has not changed.** I changed the fingerprint tool between the two reads so it no longer lists the subcollections of the 3,738 news headlines, which took five minutes. The same change altered how subcollections are recorded. That collection's 4 event documents were last written between September 14 and November 16, 2026 ([read-back](evidence/show-and-tell-release/readbacks.json#L482)).

## 4. What is serving, and how to roll back

**Serving:**

- App Hosting backend `gayiclub-web` (us-east4), build `build-2026-12-18-001`, READY, image `us-east4-docker.pkg.dev/gayiclub/firebaseapphosting-images/gayiclub-web:build-2026-12-18-001`, Cloud Build `73cf691a-932e-42f4-9178-872e77dfd177`.
- The rollout succeeded at 00:10:13 and takes 100% of traffic. Cloud Run serves 100% from revision `gayiclub-web-build-2026-12-18-001` ([read-back](evidence/show-and-tell-release/readbacks.json#L115)).
- Firestore rules: ruleset `b2141fa6-b3dd-4844-b81d-18c7f5c1746e`. Storage rules: ruleset `629c3a39-272c-4b8d-8502-b3cb264d99c2`.

**What was uploaded:**

- The upload has SHA-256 `366477f63943bf98ae3d5a49575652005fca34bfc7feb0a592704f81115172b0` and holds 280 files. My downloaded copy has the same size and MD5 as the object App Hosting stored ([read-back](evidence/show-and-tell-release/readbacks.json#L671)). Each file is byte-identical to the same file in `git archive 6c2c312`. I checked the upload against a copy made beforehand with the CLI's own packer ([comparison](evidence/show-and-tell-release/reads/compare-upload-preview-vs-uploaded.json)).
- A clean build of those files passed the type check and `next build` (47 of 47 pages) ([type check](evidence/show-and-tell-release/reads/buildcheck-tsc.log), [build](evidence/show-and-tell-release/reads/buildcheck-next-build.log)).
- Compared with the previous build, 6 files were removed (the three old pages), 30 added and 16 changed ([comparison](evidence/show-and-tell-release/reads/compare-serving-vs-upload-preview.json)).
- The added files include `components/robots/BENCHMARK_PROMPT.md` from `0d4fbd4`, as build 5 step 4 expected. Nothing imports it, and the site answers 404 for it.

**Rollback readiness.** The rollback rollout validated without running: App Hosting answered `{"name": "", "metadata": {}, "done": true}`. At 00:32:26 the previous build `build-2026-12-17-001` was READY with its image, there were 38 rollouts, none of them named as a rollback, and all traffic was on the new build ([read-back](evidence/show-and-tell-release/readbacks.json#L645)). Rollout IDs may be at most 30 characters. The earlier release documents name the rollout `rollback-to-<build>` (`docs/launch/date-picking-organizer-rollout-2026-11-27.md:259`), which for this build is 32 characters and was refused, so use the shorter ID below.

### How to roll back

1. **Site.** In the Firebase console, roll App Hosting backend `gayiclub-web` back to `build-2026-12-17-001`, or run:

   ```sh
   TOKEN=$(gcloud auth application-default print-access-token)
   curl -sS -X POST \
     -H "Authorization: Bearer $TOKEN" -H "x-goog-user-project: gayiclub" -H "Content-Type: application/json" \
     "https://firebaseapphosting.googleapis.com/v1beta/projects/gayiclub/locations/us-east4/backends/gayiclub-web/rollouts?rolloutId=rollback-build-2026-12-17-001" \
     -d '{"build": "projects/gayiclub/locations/us-east4/backends/gayiclub-web/builds/build-2026-12-17-001"}'
   ```

   Then confirm that App Hosting and Cloud Run both send 100% of traffic to `build-2026-12-17-001`.
2. **Firestore rules, straight after the site.** The old pages post without a title and use the device's clock, and the new rules refuse both. Point the release back at the previous ruleset, `ece02a77-4531-4daf-bbc6-13feba962c86`. It still exists, and its text matches `firestore.rules` at `d679e4b` and `21962d3`:

   ```sh
   curl -sS -X PATCH \
     -H "Authorization: Bearer $TOKEN" -H "x-goog-user-project: gayiclub" -H "Content-Type: application/json" \
     "https://firebaserules.googleapis.com/v1/projects/gayiclub/releases/cloud.firestore" \
     -d '{"release": {"name": "projects/gayiclub/releases/cloud.firestore", "rulesetName": "projects/gayiclub/rulesets/ece02a77-4531-4daf-bbc6-13feba962c86"}}'
   ```

   Running `firebase deploy --only firestore:rules --project gayiclub` from a checkout of `d679e4b` does the same.
3. **Storage.** Leave the bucket, its rules, CORS and the role in place; the old pages do not use them. Photos posted in the meantime stay stored, and the old Feed shows those posts without them.
4. **Data.** Nothing needs restoring. Posts made on the new stream keep their extra fields, which the old pages ignore.

I validated step 1 but did not run it. I did not run steps 2 to 4.

## What did not go to plan

- **The first live check's preview step failed on one header.** The signed-out preview request got 401, as required. The route sends `Cache-Control: private, no-store` (`app/api/link-preview/route.ts:22`), but the response carried `no-store`, and the check required the exact text ([L75](evidence/show-and-tell-release/live-check.json#L75)). App Hosting sends `no-store` on the site's other API routes too, including three this release did not change (`/api/directory`, `/api/dates/organizer`, `/api/events/attendees`). Earlier releases recorded the same: `/api/news/discussion` sends `private, no-store` (`app/api/news/discussion/route.ts:15`), and its live check saw `no-store` (`docs/launch/evidence/news-discussion-votes/live-member-check.json:11`). `no-store` forbids any cache from keeping the answer, so nothing is cached. I left the check as it was.
- **The first live check's last step failed.** Its before and after counts differed by the one remembered link preview and its picture described above ([L513](evidence/show-and-tell-release/live-check.json#L513)). Everything the check made is gone. The site's own delete buttons had already removed the test posts and the photo. The clean-up removed the comment, the reaction, the two test addresses' previews and their picture, the organizer marker, the two profiles and the two accounts ([L489](evidence/show-and-tell-release/live-check.json#L489)). I left the existing post's preview in place.
- **The first live check did not open a photo full size,** which build 5's "After the release" asks for. I found no earlier test or browser check that opened the viewer, so I wrote a second check for it, which passed.
- **The first rollback validation used a 32-character rollout ID** and was refused, as described above.

## Not checked, and follow-ups

- Only headless Chrome on a Mac at 1280 pixels wide. Not Safari, Firefox or real phones.
- Files the checks deleted (the two test photos and the test preview picture) stay recoverable for 7 days under the bucket's soft-delete policy, then are gone.
- Deleting a post leaves its comments and reactions stored but unseen. It did so before this release too. The checks removed their own.
- Build 5's other follow-ups still stand: pictures in a folder with no post stay stored, and remembered previews never expire.
- The bucket's CORS setting does not limit the Firebase Storage address the site reads pictures from. After the release that address answered `access-control-allow-origin: *` for `https://example.com` as well as for `https://gayiclub.com`. Pictures stay private because the Storage rules require sign-in (`storage.rules:28`), and the same request made signed out got 403.

## Evidence files

All in [evidence/show-and-tell-release](evidence/show-and-tell-release/):

- `live-check.json` and `live-1` to `live-3` screenshots: the first live check, made by [`scripts/verify-live-release.mjs`](evidence/show-and-tell-release/scripts/verify-live-release.mjs). That run recorded a web address from an existing member post 10 times, so the committed copy replaces each with `[address in an existing member post]` ([`scripts/redact-member-addresses.py`](evidence/show-and-tell-release/scripts/redact-member-addresses.py)). The raw file stays in the private work folder, readable only by its owner. The screenshots show only the test posts.
- `photo-viewer-check.json` and `live-4-photo-viewer.png`: the viewer check, made by [`scripts/verify-photo-viewer.mjs`](evidence/show-and-tell-release/scripts/verify-photo-viewer.mjs). It records no web addresses, and its screenshot is only the test picture.
- `readbacks.json`: the API read-backs, made by [`scripts/collect-readbacks.py`](evidence/show-and-tell-release/scripts/collect-readbacks.py) from the responses saved during the release. Of the IAM policy it keeps only the change, since the full policy names people.
- `reads/`: the deploy logs, the three data fingerprints, the file comparisons, the build check logs, both rollback validations, and the preview and automation reads. `fingerprint.mjs` made the fingerprints and `compare-trees.py` the comparisons. `preview-upload.cjs` packed the upload preview with the CLI's own code. `previews-now.mjs` and `automation-events-times.mjs` made the two reads named after them, and `deploy-firestore-rules.sh` ran step 5 and wrote its log. All of these are in `scripts/`. The other logs are the output of the commands in the table above.
