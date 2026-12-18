# Gay I Club build 4 | Display names and simpler profiles

**Verified locally on December 17, 2026. Nothing was published to gayiclub.com. No member received email, a push notification or a message.** The only production operation was a read of profile names for a count. All sign-ins and writes used test accounts in the local Firebase emulators.

## What members will see

- **First sign-in.** Choose a display name or confirm the suggestion from the sign-in provider. A nickname works. The directory shows the chosen name after saving. A link to a member page still opens the original destination, including its query.
- **Already a member.** If your profile has no name, the next visit offers the same screen with **Skip for now**. Skipping or leaving the page uses up that one prompt. You can add a name later in **Your profile**. A member who already has a name goes straight through.
- **Your profile.** Fill in any of **What I am working on**, **Tools I use** and **Links**. Other signed-in members see those entries when they open your profile. The experience meter and interests list are gone from the individual profile. Saving preserves your old data and leaves email settings alone unless you explicitly change them.

The November plan counted 9 unnamed profiles out of 12 (`docs/plans/2026-11-25-streamlined-site-plan.md:225`). On December 17 a read-only `user_profiles.select('full_name')` count returned `{ profiles: 15, unnamed: 12, named: 3 }`, counting null, missing or blank names as unnamed. The prompt follows each profile, with no fixed list or batch update.

## Verification

The [Chrome run](evidence/profile-names/browser-check.log#L10) used the production build with local Auth and Firestore. The same first-sign-in check on the original code failed with `Display name must precede the directory`.

| Test account or check | Observed result |
| --- | --- |
| New account with a suggested name | [Line 10](evidence/profile-names/browser-check.log#L10) shows the prompt survived a refresh. The form rejected spaces and the account email. Saving “River Stone” opened the requested directory and showed that name. |
| New account without a suggestion | [Line 15](evidence/profile-names/browser-check.log#L15) shows a required choice. “Ash” appeared in the directory. |
| Returning member | [Lines 11 and 14](evidence/profile-names/browser-check.log#L11) cover skipping the prompt and choosing a name. [Line 16](evidence/profile-names/browser-check.log#L16) covers opening home with an existing session and leaving without answering. The prompt did not repeat. |
| Saving and viewing a profile | [Lines 12 and 13](evidence/profile-names/browser-check.log#L12) cover all three fields after reloading, the stored join date, old experience and interests, private contact data, beta setting and email preference. A second account saw the work, tools and web link. A script address stayed plain text. |
| Member contact | [Lines 17 and 18](evidence/profile-names/browser-check.log#L17) show the loopback check passed with empty mail and confirmation queues and no Auth email codes. The browser allowed only the session and directory APIs. |
| `npm run lint` | Exit 0. `32 problems (0 errors, 32 warnings)`, the same count as the baseline. |
| `npm test` | Exit 0. `Smoke tests passed (0 failure(s)).` The build printed `Compiled successfully in 3.0s` and `Generating static pages using 15 workers (47/47) in 544.1ms`. |
| Full Vitest suite with emulators | Exit 0. `Test Files  87 passed (87)` and `Tests  834 passed (834)`. The shared installation lacked the locked jsdom dependency. I used a temporary copy with `npm ci --ignore-scripts --no-audit --no-fund --prefer-offline` and left the shared installation alone. |

The browser used password sign-in with local Auth records, including one with a provider display name. Live Google sign-in and magic-link delivery were outside this check. The network guard initially blocked the site's external feedback widget. Intercepting whole document responses to isolate scripts interfered with Chrome's access to the emulators. The final test keeps native navigation and adds a local-only script policy in Chrome. The guard still fails on any external request. The site configuration is unchanged.

## Implementation and scope

The existing sign-in transaction marks only newly created profiles for confirmation (`lib/firebase/userProfiles.ts:91`). The directory withholds the suggested name while confirmation is pending (`app/api/directory/route.ts:13`). The shared layout checks the signed-in account before showing member pages (`components/AppLayout.tsx:93`). The one-time prompt is recorded on that account in a Firestore transaction (`components/DisplayNameStep.tsx:25`).

The profile still uses a merge write (`app/profile/page.tsx:91`). The authenticated detail endpoint returns only the allowed fields (`app/api/directory/route.ts:33`). The individual page uses the existing link safety check (`app/community/[id]/page.tsx:220`). The directory list still has its previous filters and badges (`app/community/page.tsx:163` and `app/community/page.tsx:281`). Changes to that list belong to stage 6 (`docs/plans/2026-11-25-streamlined-site-plan.md:249`).

This record covers D16, task `0bd8118b-89a3-4253-b733-ceec62554176`, starting from `3885ee00cc18`. Release is separate. There was no deployment, data migration or change to Firestore rules. The privacy addendum describes the updated fields. Its effective date stays at the existing date until release.

## Repeating the checks

Run from the project root with Chrome and Playwright available. The first command group creates the separate local build used by the [browser check](evidence/profile-names/browser-check.mjs). The second group runs all Vitest tests against fresh emulators with the lockfile dependencies installed.

```sh
export NEXT_TELEMETRY_DISABLED=1 NEXT_DIST_DIR=.next-audit NEXT_PUBLIC_FIREBASE_USE_EMULATOR=1 NEXT_PUBLIC_FIREBASE_API_KEY=demo-key NEXT_PUBLIC_FIREBASE_PROJECT_ID=demo-gayiclub NEXT_PUBLIC_FIREBASE_APP_ID=demo-app NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN=demo-gayiclub.firebaseapp.com NEXT_PUBLIC_SITE_URL=http://localhost FIREBASE_SERVICE_ACCOUNT_JSON='' GOOGLE_CLOUD_PROJECT=demo-gayiclub
npm run build
export NODE_PATH="$HOME/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules"
XDG_CONFIG_HOME=$(mktemp -d) firebase emulators:exec --project demo-gayiclub --only firestore,auth "node docs/launch/evidence/profile-names/browser-check.mjs"
```

```sh
XDG_CONFIG_HOME=$(mktemp -d) firebase emulators:exec --project demo-gayiclub --only firestore,auth,storage "RUN_FIREBASE_RULES_TESTS=1 npm run test:unit -- --no-file-parallelism"
```
