# Show and tell: one stream for member posts, with photos (build 5)

## Recommendation and your choices

**Release it once you have answered the preview time limit question, following "What the release must include" below in order.** Show and tell replaces the Hub channels, the Community Feed and Announcements with one stream at `gayiclub.com/show-and-tell`, where members post links with a preview card, or write-ups with up to 10 photos or screenshots. It has been built and checked against the Firebase emulators only: nothing is live, no live data or rules were changed, and no email was sent.

Four choices wait for you:

1. **Release build 5?** Recommended: yes, with the nine release steps below. One App Hosting rollout from main carries it, together with the title change `47b09b0`, which is on main but not live yet.
2. **A time limit for link previews, and how long?** Recommended: yes, before the release. There is none today, so a member who asks for previews of pages that answer slowly on purpose could hold much of the site's capacity for up to 5 minutes at a time (see "Link previews and safety"). I found no figure to base the length on, so the number is yours.
3. **The privacy policy.** Recommended: before or with the release, say that members can post photos and that the club's server opens the web addresses members post. The wording is yours; I did not edit the legal text.
4. **A budget alert, and its amount.** Recommended: yes. A post's folder holds at most 10 pictures of at most 5 MB each, but a signed-in member could still start any number of post folders by hand, and an alert shows unusual Storage growth early. The amount is yours.

The live readings this relies on, every check, the code review and the commits are in the [build record](evidence/show-and-tell/build-record.md).

## What members get

- **One stream.** A post is either a link or a write-up written on the site. A link post fetches the page's title, description and picture and shows a preview card. Every post has a title, and can carry up to 10 photos or screenshots, tool tags, "I'd like advice" and "I could demo this". [Composer and new posts](evidence/show-and-tell/desktop-3-new-posts.png) · [Link post on a phone](evidence/show-and-tell/mobile-5-link-post-dark.png) · [Photo post on a phone](evidence/show-and-tell/mobile-4-photo-post-dark.png)
- **Nothing the Feed or the Hub offered is lost.** Required titles, formatted text, a linked event, organizer announcements and pins, comments, reactions, delete by the author or an organizer, the All, Announcements and Recaps filters, the "new" markers and "Active this week" all carry over. New filters show posts asking for advice, posts someone could demo, and posts by tool. [Filters](evidence/show-and-tell/browser-check.json#L317) · [Organizer announcement](evidence/show-and-tell/desktop-5-organizer-announcement.png)
- **Filters are honest about older posts.** They look at the posts loaded so far, 50 at a time as before. When older posts remain and none of the loaded ones match, the stream says "Nothing here in the newest posts." above "Show older posts" (`app/show-and-tell/page.tsx:254`).
- **The server's clock dates every new post and comment**, so no one can keep a post at the top of the stream, or themselves at the top of "Active this week", by dating it ahead (`lib/posts.ts:279`, `lib/posts.ts:355`, `firestore.rules:111`, `firestore.rules:133`).
- **Web addresses are clickable.** Addresses in posts and comments become links that open in a new tab with `rel="noopener noreferrer nofollow ugc"` (`components/feed/RichText.tsx:5`). A page that offers no preview shows a clean link instead of a card. [Old comment link](evidence/show-and-tell/browser-check.json#L204) · [New comment link](evidence/show-and-tell/browser-check.json#L307)
- **A preview belongs to the link it was fetched for.** If the member changes the link or closes the draft while a preview is on its way, the late answer is dropped, and changing the link clears a title the old preview filled in (`components/feed/PostComposer.tsx:56`).
- **Every post shows on its author's profile**, under "Show and tell", newest first (`app/community/[id]/page.tsx:336`). [Profile](evidence/show-and-tell/desktop-4-profile.png) · [Profile on a phone](evidence/show-and-tell/mobile-2-profile.png)
- **Only signed-in members** can see posts, comments, reactions, photos and previews (`firestore.rules:117`, `storage.rules:28`, `middleware.ts:10`).

## Where the old pages go

| Old address | Goes to | Evidence |
|---|---|---|
| `/chat`, `/chat/<channel>` | `/show-and-tell` | [Signed out](evidence/show-and-tell/browser-check.json#L99) · [Signed in](evidence/show-and-tell/browser-check.json#L336) |
| `/feed` | `/show-and-tell` | same |
| `/announcements`, `/announcements/<id>` | `/show-and-tell?filter=announcements`, with Announcements selected | same |

The redirects are temporary (307), so browsers do not remember them if the release is ever rolled back (`next.config.ts:35`). The three old pages are deleted from the code, so the one release that adds the stream also retires them. `/hub` stays: it is the dashboard's old address, not the Hub channels, and emails still link to it.

## Existing posts

Read-only checks of the live database on December 17, the last at 23:10 UTC, found 2 posts, both in the Hub's `general` channel and both without a title, 0 comments, 0 reactions and 0 announcements. The stream's exact query ran against the live database and its deployed indexes and returned both posts. The next-page, new-post count, active-members, comments and profile queries also ran without errors. Old posts without a title lead with their text. In the emulator check, four old-style posts (two Hub posts, a Feed recap and a pinned announcement) all appeared with their comment, reaction, event and pin. [Existing posts](evidence/show-and-tell/browser-check.json#L144) · [Screenshot](evidence/show-and-tell/desktop-1-existing-posts.png)

## Photos and screenshots

- JPEG, PNG, GIF and WebP only, up to 5 MB each and 10 per post (`lib/picture-files.ts:28`, `lib/picture-files.ts:35`). The 5 MB figure is the image limit in Firebase's own Storage rules guide. Ten per post caps a post at 50 MB, about 1% of the no-cost 5 GB.
- **What the rules enforce.** A post's pictures are named by their number alone, `1` to `10`; the format is kept in the file's type, not its name (`lib/picture-files.ts:43`). Storage rules accept only those ten names, each file at most 5 MB (`storage.rules:32`, `storage.rules:33`), so one post's folder holds at most 10 files at a time, 50 MB in all. A stored picture cannot be overwritten in place (`storage.rules:31`); its author can still delete it and upload again, as they can edit the post. Firestore rules hold a post's picture list to 10 (`firestore.rules:95`). An emulator test sends every number from 1 to 10 as each of the four formats, with and without an extension, and finds exactly the files `1` to `10`, each still the first format sent (`tests/show-and-tell.rules.test.ts:268`). Adding pictures twice in quick succession (a paste, then a drop) still stops at 10 (`components/feed/PostComposer.tsx:116`). The rules cannot limit how many folders a member starts: someone signed in could start new post folders by hand (choice 4).
- Other files are refused with a plain message, for example "“notes.txt” is not a photo or screenshot. Choose a JPEG, PNG, GIF or WebP picture." and "“huge.png” is 6.2 MB. Pictures can be up to 5 MB each." SVG is refused because it can carry script. [Refusals](evidence/show-and-tell/browser-check.json#L249) · [Screenshot](evidence/show-and-tell/mobile-1-picture-refusals.png)
- Location and other hidden data are removed before upload (`lib/picture-files.ts:103`): EXIF, XMP, comments and text chunks from JPEG, PNG and WebP, and comment and metadata blocks from GIF, which keeps its frames, timing and looping (`lib/picture-files.ts:246`). In the browser check the uploaded PNG lost its test marker. [Stored file](evidence/show-and-tell/browser-check.json#L485)
- Signed-out requests for a photo get 403; members get the picture; nobody can list the folder. [Picture access](evidence/show-and-tell/browser-check.json#L530)
- Deleting a post deletes its photos, whether the author or an organizer deletes it (`lib/posts.ts:300`, `storage.rules:35`). In the browser check an organizer deleted a member's photo post and both the post and its file were gone. [Organizer removal](evidence/show-and-tell/browser-check.json#L727)

## Link previews and safety

The club's server opens the address a member typed, so it is guarded (`lib/link-safety.ts`, `app/api/link-preview/route.ts`):

- Only signed-in members can ask, by ID token. Signed-out requests and requests carrying only the session cookie get 401 (`app/api/link-preview/route.ts:26`). [Evidence](evidence/show-and-tell/browser-check.json#L543)
- Private, local and cloud-internal addresses are refused before anything is sent, including names that resolve to them and redirects that lead to them. Every redirect is checked again, and the connection goes to the address that was checked (`lib/link-safety.ts:146`, `lib/link-safety.ts:170`). In the check, a web server on this Mac counted 0 connections while 13 such addresses were refused, and 1 for a direct test request. [Refused addresses](evidence/show-and-tell/browser-check.json#L561) · [Connection count](evidence/show-and-tell/browser-check.json#L667)
- Nothing that identifies the member is sent: no cookies, no Authorization header, only a generic User-Agent naming the club (`lib/link-safety.ts:13`, `lib/link-safety.ts:203`).
- Page text and pictures are treated as untrusted. Text is shown as plain text. A picture is kept only if its bytes really are a JPEG, PNG, GIF or WebP of at most 5 MB, with its metadata removed, and members load the club's copy, not the other site (`lib/link-preview.ts:1`). Only the first 2 MB of a page is read (`lib/link-preview.ts:34`).
- Posting never waits for a preview and never fails because of one (`lib/link-preview-client.ts:1`). A preview is fetched once per address and remembered in `link_previews`, which members cannot read or write directly (`firestore.rules:130`).
- **There is no time limit on a preview yet (choice 2).** A slow page holds a preview request until the member's browser leaves or the host ends the request (Cloud Run's default request timeout is 300 seconds; `apphosting.yaml` sets none). Posting never waits for it, but the server does: `apphosting.yaml` allows at most 4 instances taking 80 requests each, so a member who asked for previews of many pages that answer slowly on purpose could hold much of the site's capacity for up to 5 minutes at a time and slow it for everyone. A time limit closes that.

## What the release must include

In this order. Commands assume the Firebase CLI and `gcloud` signed in to the `gayiclub` project.

1. **Create the default Storage bucket.** The project has none: the read-only checks, the last at 23:10 UTC on December 17, found neither `gayiclub.firebasestorage.app` nor `gayiclub.appspot.com`. In the Firebase console, open Storage, choose "Get started", pick `us-central1`, `us-east1` or `us-west1` (the locations with the no-cost tier) and production mode. The project is already on the Blaze plan, which App Hosting requires. The bucket should be named `gayiclub.firebasestorage.app`, which the site expects with no setting (`lib/firebase/bucket.ts:12`). If the console gives another name, add `NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET` with that name to `apphosting.yaml`, available at BUILD and RUNTIME, before step 4.
2. **Storage rules, run interactively from a checkout of this build's branch**, `praxis/run/8b5b4a55-9abd-45da-a4ef-f08c24a3775f`, at `66f7d78` or later. Main has no `storage.rules`, `storage.cors.json` or Storage entry in `firebase.json` until step 4, and a checkout from before `d6091f7` holds rules that refuse the new picture names. Run `firebase deploy --only storage --project gayiclub`, without `--non-interactive`. These rules look up `app_admins` in Firestore to recognise organizers (`storage.rules:9`), and that needs Cloud Storage to be allowed to read Firestore. Firebase's documentation says the CLI or the console asks for this the first time such rules are saved ("you'll be prompted in the Firebase console or Firebase CLI to enable permissions to connect the two products", firebase.google.com/docs/storage/security/rules-conditions); accept it. Afterwards the project's IAM page should show the Firebase Storage service account, whose ID ends in `@gcp-sa-firebasestorage.iam.gserviceaccount.com`, with the role "Firebase Rules Firestore Service Agent" (firebase.google.com/docs/rules/manage-deploy). Without it, an organizer who deletes someone else's post removes the post but not its photos, and the browser console logs "Failed to remove picture". Each such check reads one Firestore document, which counts as a normal Firestore read.
3. **Storage CORS**, from the same checkout, so members' browsers can load photos: `gcloud storage buckets update gs://gayiclub.firebasestorage.app --cors-file=storage.cors.json`. It allows GET from `https://gayiclub.com` only; `www` already redirects there. It sets no cache time (`maxAgeSeconds`), so it relies on Cloud Storage's default, which its documentation states: "If you omit this field, Cloud Storage returns the default value of 3600" seconds, the time a browser may reuse a CORS check before asking again (docs.cloud.google.com/storage/docs/cross-origin).
4. **Merge this branch into main, then one App Hosting rollout from main**, as in earlier releases: `firebase deploy --only apphosting --project gayiclub --non-interactive --force` from a clean export of the merged commit. This single rollout carries:
   - the title change `47b09b0` (task fc269de2), which is on main but not live: the December 17 voting release was built from an overlay that left it out;
   - this build, so the new stream and the redirects go live together;
   - `components/robots/BENCHMARK_PROMPT.md` from `0d4fbd4`, which nothing imports.
   The voting schedule files on main are already live. The site's server account already holds `storage.objects.create` through `roles/firebase.sdkAdminServiceAgent`, so it can save preview pictures once the bucket exists.
5. **Firestore rules, right after the rollout succeeds:** `firebase deploy --only firestore:rules --project gayiclub`. Not before: the live pages post without a title and date posts and comments by the member's own device, and the new rules refuse both. Not much later: until then, the old rules still let a member set the announce and pin flags on their own post, as they do today. A member who kept a page open from before the rollout will have their next post or comment refused until they reload.
6. **Indexes: no change.** `firestore.indexes.json` is unchanged, and every query the stream makes ran on the deployed indexes.
7. **Check the live site** (next section).
8. **Privacy policy, your call (choice 3).** It does not mention photos or that the club's server opens addresses members post. I did not edit the legal text.
9. **A budget alert, recommended, your call (choice 4).** Storage rules hold each post's folder to 10 files of at most 5 MB, one per picture number, but a signed-in member could still start any number of folders by hand. A Google Cloud budget alert on the project (Billing, then Budgets and alerts) would show unusual Storage growth early. The amount is yours to pick; I did not invent one.

## After the release

- Signed out: `/chat`, `/feed` and `/announcements` answer 307 to the stream; `/show-and-tell` answers 307 to sign-in; `/api/link-preview?url=https://github.com` answers 401.
- Signed in: the 2 existing posts appear. Publish a link post to a public page and a written post with a photo, see both on the profile, open the photo, then delete both. The remembered preview and its picture stay, and are harmless.
- To prove step 2's permission, an organizer deletes a test member's post that has a photo; the photo should be gone from Storage, with nothing logged in the browser console.
- Read again: the post count, the new Firestore ruleset, and the Storage rules release.

## Going back

- **Site:** roll out `build-2026-12-17-001`, the build serving all traffic today ([build record](evidence/show-and-tell/build-record.md)), with the App Hosting command in `docs/launch/date-picking-organizer-rollout-2026-11-27.md` under "To return to the previous version", using that build's name.
- **Firestore rules:** deploy `firestore.rules` from `d679e4b`, whose text matches the rules live today (build record). Do this with the site rollback, because the old pages post without a title and with the device's time.
- **Storage:** leave the bucket, rules and CORS in place; the old pages do not use them. Photos posted in the meantime stay stored, and the old Feed shows those posts without them.
- No data needs restoring. Posts made on the new stream keep their extra fields, which the old pages ignore.

## How it was checked

On this Mac against the Firebase emulators, after the last code change: all 812 tests in 81 files pass inside the emulators, the project's full `npm test` passes (lint, type check, smoke tests, production build), and a signed-in browser check in headless Chrome passed all 38 of its steps at desktop and phone widths, in dark and light themes, with no browser console errors. Each check, its time and its log are in the [build record](evidence/show-and-tell/build-record.md).

## Not done or not proven

- **Nothing ran against the live site** except read-only queries (posts, comments, reactions, channels, the stream's queries, hosting traffic, the rules releases, the project's roles and whether a bucket exists).
- **Photo loading on the real bucket** depends on step 3's CORS setting, which the Storage emulator does not enforce. The first signed-in photo view after release proves it.
- **The permission in step 2** is not needed on the emulators, where organizers' photo removal works; only the live check after release proves it.
- **Browsers:** Chrome only, headless, at two widths. Not Safari, Firefox or real phones.
- **Public sites contacted by the check:** github.com and GitHub's picture server, www.rfc-editor.org, postman-echo.com (its redirect test), and the public names localtest.me and 169.254.169.254.nip.io, which were refused after their names resolved. Nothing about a member was sent.

## Follow-ups

- Pictures in a folder with no post (an upload whose post was never saved, or a folder started by hand) stay stored. A scheduled clean-up of such folders, with the budget alert in release step 9, would cover it.
- Remembered previews never expire. A page that changes keeps its first preview.
- `lib/announcements.ts` is now used only by its own test.
- `jsdom` is missing from the shared checkout's `node_modules`, so `npm run test:unit` fails there without the loader. It needs an `npm install` in the shared checkout, which this task may not do.
