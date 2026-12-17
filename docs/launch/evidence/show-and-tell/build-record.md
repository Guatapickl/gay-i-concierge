# Show and tell build 5: build record

The evidence behind the [release document](../../show-and-tell-2026-12-17.md): the branch, what the live project looked like, the QA repair, every check, the code review, the commits, and how to repeat them.

## Branch

Task `8b5b4a55-9abd-45da-a4ef-f08c24a3775f`, branch `praxis/run/8b5b4a55-9abd-45da-a4ef-f08c24a3775f`, started from main at `d679e4b`. Nothing was merged into main or pushed.

## The live project, read only

Every reading below was a read. Nothing was deployed, no live data or rules were written, and no email was sent. All times are UTC on December 17, 2026.

| Read at | What | Result |
|---|---|---|
| 20:04, 22:38, 23:10 | Storage bucket | Neither `gayiclub.firebasestorage.app` nor `gayiclub.appspot.com` exists. |
| 19:58, 21:46, 22:38, 23:10 | Posts, comments, reactions, announcements | 2 posts, both in the Hub's `general` channel and both without a title; 0 comments, 0 reactions, 0 announcements. |
| 21:46 | The stream's own queries on the live database and its deployed indexes | The stream query returned both posts; the next-page, new-post count, active-members, comments and profile queries ran without errors. |
| 21:50, 22:38, 23:10 | App Hosting traffic | 100% on `build-2026-12-17-001`. |
| 21:51 | The site's server account | Holds `roles/firebase.sdkAdminServiceAgent`, which includes `storage.objects.create`. |
| 21:52 | Firestore rules text | The released ruleset `ece02a77-4531-4daf-bbc6-13feba962c86` has the same text as `firestore.rules` on main at `d679e4b`. |
| 22:38, 23:10 | Rules releases | Only `cloud.firestore`, ruleset `ece02a77-4531-4daf-bbc6-13feba962c86`, released 2026-11-30 at 15:08. No Storage rules release. A released ruleset cannot be edited, so the 21:52 comparison still holds. |

## QA repair

QA passed criteria 1 to 8 and found two problems under criterion 9.

1. **A post's folder could hold 40 files, not 10.** The Storage rules accepted file names matching `(10|[1-9])[.](jpg|png|gif|webp)`, so `1.jpg`, `1.png`, `1.gif` and `1.webp` were four separate files, 40 names in all, and `resource == null` only stopped the same name being stored twice. Reproduced before any change: counting the names the pattern accepts gave 40, and a new emulator test stored 40 files under the old rules (`gates/qa-repair-1/repro-slot-test-on-old-rules.log`: "expected [ '1', '1', '1', '1', '2', '2', …(34) ] to deeply equal [ '1', '2', '3', '4', '5', '6', …(4) ]"). Fixed in `d6091f7`: a picture's name is now its number alone, `1` to `10`, and its format lives in the file's type and bytes (`lib/picture-files.ts:43`). Those ten names are the only ones the rules accept, so a folder holds at most 10 files whatever their formats (`storage.rules:32`); separately, `resource == null` stops a stored picture being overwritten in place (`storage.rules:31`). The test sends every number from 1 to 10 as each of the four formats, with and without an extension, and finds exactly the files `1` to `10`, each still the first format sent (`tests/show-and-tell.rules.test.ts:268`). It fails on the old rules (40 files), without the overwrite check (a later format replaced the first) and when names may also carry an extension (50 files). No stored pictures needed renaming: the live project has no bucket yet.
2. **An unsourced CORS cache time.** `storage.cors.json` set `maxAgeSeconds` to 3600 with no source. Fixed in `204ca95`: the field is gone, so Cloud Storage uses its own default. Its documentation says the field sets "the number of seconds the browser is allowed to make requests before it must repeat the preflight request", and "If you omit this field, Cloud Storage returns the default value of 3600" (docs.cloud.google.com/storage/docs/cross-origin, read at 23:09).

QA also asked for the release document to open with the recommendation and the choices, and for the traffic share, ruleset, branch, commits and checks to move here. They are here now.

## Review of the QA repair

An independent review of `d6091f7`, `204ca95` and these documents found no code bug: the name check and the rules accept the same ten names, nothing still builds or shows a name with an extension, and every citation and evidence anchor in the two documents supports its sentence. It raised four points, fixed in `66f7d78` and in these documents:

| Point | Fix |
|---|---|
| The comments credited "never replaced" for the 10-file cap, yet an author can replace a picture by deleting it first. | The comments and documents now say the ten names set the cap, and `resource == null` only stops overwriting in place (`66f7d78`). |
| The folder test compared numbers with any extension stripped, so it proved less than this record said. | It compares the stored names exactly and checks that each file kept its first type (`66f7d78`). |
| Release steps 2 and 3 did not say which checkout to deploy from, and main has none of the Storage files. | The steps name this branch at `66f7d78` or later. |
| Two Firestore test rows still used names like `1.png`. | They use the new names (`66f7d78`); Firestore rules check only the list's size. |

The reviewer could not check the Cloud Storage quote on CORS without web access; I read it on the page at 23:09.

## Checks run after the QA repair

All on this Mac against the emulators. The first row ran at 22:58 on the old rules, before any change. The next two ran at 23:27 and 23:28 on a scratch copy of the final rules with one condition broken. Every other row ran on the final code (`66f7d78`) between 23:27 and 23:32. The logs of the first four rows are in `gates/qa-repair-1/`, with this round's earlier runs; the rest are in `gates/qa-repair-1/final/`. Both are in the scratch folder named below.

| Check | Result |
|---|---|
| The new folder test against the old rules, before any change | Failed as it should: 40 files stored. |
| The folder test with `resource == null` removed | Failed as it should: "expected 'image/webp' to be 'image/jpeg'". |
| The folder test with names that may also carry an extension | Failed as it should: 50 files stored. |
| Show and tell rules tests on the emulators, final rules | 13 of 13 passed, including the folder test. |
| `npm run lint` | exit 0, 33 warnings, 0 errors, none in a file this repair changed. Baseline at `d679e4b`: 37 warnings. |
| `npx tsc --noEmit` | exit 0. |
| `npm test` (lint, type check, smoke tests, production build) | exit 0. The build lists `/show-and-tell`, `/show-and-tell/[id]` and `/api/link-preview`, and no `/chat`, `/feed` or `/announcements` pages. |
| All tests inside the Firestore, Auth and Storage emulators, `RUN_FIREBASE_RULES_TESTS=1` | 81 of 81 files, 812 of 812 tests, exit 0. |
| `npx vitest run` with the jsdom loader | 72 files and 762 tests passed, 9 emulator-only files (50 tests) skipped, exit 0. |
| `npx vitest run` as it is | exit 1, only because `jsdom` is missing from the shared `node_modules` ("Cannot find package 'jsdom'", 3 files), as at the baseline; the other 724 tests passed. |
| The emulator-mode build used by the browser check | exit 0; its browser code carries the new name check and not the old one. |
| Signed-in browser check, `scripts/browser-check.mjs` | passed, 38 recorded steps, 23:30:33 to 23:31:14, no browser console errors. The photo was stored as `post-images/<member>/<post>/1`, type `image/png`, with its test marker removed ([stored file](browser-check.json#L485)). [Result](browser-check.json#L732) |
| Text scan of every file the build adds or changes | valid UTF-8, no garbled characters, no em dashes added (the one at `firestore.rules:9` predates the build). |

The browser check drives headless Chrome through the real sign-in page against a production build pointed at the emulators, at desktop (1440 px) and phone (390 px) widths, in dark and light themes, and asserts every expectation. [Light theme](desktop-6-stream-light.png) · [Phone, light](mobile-6-photo-post-light.png) · [Phone, top of the stream](mobile-3-stream-top-dark.png) · [Link composer](desktop-2-link-post-composer.png)

## Checks from the first round

On the code before the QA repair. The emulator run ended at 22:32 on `b5fe321` (`gates/vitest-emulators.log`); the other two ran in the scratch copies named below.

| Check | Result |
|---|---|
| All tests inside the emulators | 81 of 81 files, 802 of 802 tests, exit 0. |
| The new tests against the code from before the review fixes (`21109f5`), in a scratch copy | They fail there, so they test the fixes: 7 stream tests (the server's clock 3 times, the picture limit, the late preview, the organizer's delete, the empty filter), the 2 new GIF tests, and 4 rules tests on the emulators (post and comment dates, picture file names, organizers removing pictures). One older stream test also timed out in that run, because a failed test before it kept running; it passes there on its own. |
| Each review fix commit on its own, in a scratch copy | Type check passed and the stream tests passed at `1b5ded1`, `c9561de`, `de85cf9` and `6c1a406` (with the picture tests at `6c1a406`, and the rules tests on the emulators at the first two). |

## Code review

A review pass re-read the whole change from `d679e4b` and found 8 problems; QA found a ninth, the folder limit, which the review's fix had left incomplete.

| Problem | Fix |
|---|---|
| A member could date a post ahead and keep it at the top of the stream. | The server's clock dates posts and comments, and the rules accept no other time (`1b5ded1`). |
| Storage accepted any number of files in a member's folder. | Names 1 to 10 per post, no replacing a stored picture (`c9561de`). That still allowed one file per format for each number, 40 in all; since `d6091f7` a name is the number alone, so a post's folder holds at most 10. A member can still start new folders: choice 4 in the release document, and its follow-ups. |
| An organizer's delete left the member's photos readable. | Organizers may remove them, and every permitted delete does (`c9561de`). |
| No time limit on previews. | Choice 2 in the release document. |
| Two quick picture adds could attach more than 10. | Counted as they happen (`de85cf9`). |
| A late preview filled in the title of a changed link or a closed draft. | Late answers are dropped (`de85cf9`). |
| Filters looked only at loaded posts and said "Nothing here yet." | An honest message above "Show older posts" (`6c1a406`). |
| GIF comments and metadata were kept. | Removed, frames and looping kept (`b5fe321`). |

## Commits

| Commit | What |
|---|---|
| `b2905c4` | Picture checks and safe post text formatting |
| `ff5373d` | The guarded link preview service |
| `b27c3da` | Post photos in Cloud Storage, tighter post rules |
| `21109f5` | One Show and tell stream replaces the Hub channels, Community Feed and Announcements |
| `1b5ded1` | Posts and comments dated by the server's clock |
| `c9561de` | Picture names 1 to 10 per post; organizers remove a post's photos |
| `de85cf9` | The composer stays right when pictures or a preview arrive late |
| `6c1a406` | An honest empty filter when older posts remain |
| `b5fe321` | GIF comments and metadata removed |
| `081ed14` | The first version of the release document and its evidence |
| `d6091f7` | Pictures named by number alone, so a post's folder holds at most 10 files (QA repair) |
| `204ca95` | The CORS cache time left to Cloud Storage's default (QA repair) |
| `66f7d78` | Comments say what the picture rules enforce; the folder test checks that no file is overwritten (review of the QA repair) |

This version of the record, the revised release document and the refreshed browser evidence are committed on top of these.

## How to repeat

- Screenshots and `browser-check.json` are in this folder. Test members are fictional (`@example.test`).
- The check and its emulator fixtures are in `scripts/`. Build with `NEXT_DIST_DIR=.next-audit NEXT_PUBLIC_FIREBASE_USE_EMULATOR=1 NEXT_PUBLIC_FIREBASE_PROJECT_ID=demo-gayiclub NEXT_PUBLIC_FIREBASE_API_KEY=demo-key NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET= npx next build --webpack`, then run `firebase emulators:exec --project demo-gayiclub --only firestore,auth,storage "node docs/launch/evidence/show-and-tell/scripts/browser-check.mjs --out <dir> --work <scratch dir>"` from the repository root.
- Rules tests: `firebase emulators:exec --project demo-gayiclub --only firestore,auth,storage "RUN_FIREBASE_RULES_TESTS=1 npx vitest run tests/show-and-tell.rules.test.ts"`.
- Public sites the browser check contacts: github.com and GitHub's picture server, www.rfc-editor.org, postman-echo.com (its redirect test), and the public names localtest.me and 169.254.169.254.nip.io, which are refused after their names resolve. Nothing about a member is sent.
- Scratch, not in the repository: `/Volumes/Projects/BuildArtifacts/gayiclub-build-5-show-and-tell-2026-12-17/` holds the read-only live scripts and their outputs (`live-counts-2026-12-17-qa-repair.json`, `bucket-check-2026-12-17-qa-repair.json`, `live-stream-query-2026-12-17.json` and the earlier reads), the gate logs (`gates/qa-repair-1/final/` for the final runs of the QA repair, `gates/qa-repair-1/` for its earlier runs, `gates/` for the first round, `gates/before-review-fixes/` before the first round's review fixes), the scratch copy with broken rules (`scratch/qa-repair-mutation/`), the jsdom loader, the browser profiles, and the scratch copies used for the checks against the old code and of each commit.

## Files touched

- Stream and post pages: `app/show-and-tell/`, `components/feed/` (`PostCard`, `PostComposer`, `RichText`, `LinkPreviewCard`, `PostPictures`), `app/community/[id]/page.tsx`, `components/DashboardView.tsx`, `components/AppLayout.tsx`, `components/MobileNav.tsx`, `components/LandingHero.tsx`, `app/globals.css`
- Removed: `app/chat/`, `app/feed/`, `app/announcements/`
- Data, pictures and previews: `lib/posts.ts`, `lib/post-format.ts`, `lib/post-pictures.ts`, `lib/picture-files.ts`, `lib/link-safety.ts`, `lib/link-preview*.ts`, `lib/firebase/bucket.ts`, `lib/firebase/client.ts`, `app/api/link-preview/route.ts`, `types/supabase.ts`
- Rules and configuration: `firestore.rules`, `storage.rules`, `storage.cors.json`, `firebase.json`, `next.config.ts`, `middleware.ts`, `app/robots.ts`
- Tests: `tests/hub-posts.test.tsx`, `tests/member-profile-posts.test.tsx`, `tests/link-safety.test.ts`, `tests/link-preview.test.ts`, `tests/post-format.test.ts`, `tests/picture-files.test.ts`, `tests/show-and-tell.routes.test.ts`, `tests/show-and-tell.rules.test.ts`, `tests/_clientFirestore.ts`
- The release document and this evidence: `docs/launch/show-and-tell-2026-12-17.md`, `docs/launch/evidence/show-and-tell/`

The QA repair changed `lib/picture-files.ts`, `lib/post-pictures.ts`, `lib/posts.ts`, `storage.rules`, `storage.cors.json`, `tests/hub-posts.test.tsx`, `tests/picture-files.test.ts`, `tests/show-and-tell.rules.test.ts`, `scripts/browser-check.mjs`, the browser evidence, the release document, and added this record.
