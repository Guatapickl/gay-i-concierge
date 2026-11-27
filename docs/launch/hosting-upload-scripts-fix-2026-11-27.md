# Leave `scripts/` out of the App Hosting upload (2026-11-27)

Task: a8b719b3-c0c6-4c96-908e-f82c54189b5a. This unblocks the build 2 rollout (task 8cb5ae9a), which reruns after this change is on main.

## The failure

The build 2 rollout tried to release main `24aae96`. Firebase App Hosting's build failed (`build-2026-11-27-002`) and traffic stayed on `build-2026-11-27-001`; nothing on the live site changed.

Cause: `next build` type-checks every TypeScript file in the upload. `firebase.json` `apphosting.ignore` already leaves `tests/` and `docs/` out of the upload, but not `scripts/`. `scripts/date-picking-test-mail.ts` imports `../tests/_memoryFirestore` and `../tests/_fakeAdminDb`, so in the uploaded copy those modules do not exist and the type check stops. Local builds pass because `tests/` is present locally.

## The fix

One line in `firebase.json`: `"scripts"` added to `apphosting.ignore` (commit `92761a4`). Nothing else changed: no site code, script, test or other configuration. No site code imports from `scripts/` (searched `app`, `components`, `hooks`, `lib`, `middleware.ts`, `types`), and the hosting build command (`npm run build`, which is `next build --webpack`) does not use `scripts/`. The `npm run` helpers that do use `scripts/` (`test:smoke`, `profiles:backfill`, `dates:test-invite`, `dates:test-mail`) are local tools and keep working in the repository.

## Proof without deploying

Both runs used a clean copy of a commit (`git archive`), with every path matching that commit's own `apphosting.ignore` removed, as the hosting upload does. Dependencies were linked the way the build 2 rollout notes reproduce the hosting build: `node_modules` symlinked to the shared checkout, plus the five build-time `NEXT_PUBLIC_*` values from `apphosting.yaml` and `NEXT_TELEMETRY_DISABLED=1`. Both runs went through the storage helper (`storage.py run --project gayiclub-scripts-ignore-fix`). The copies, tools and full logs are outside the repository at `/Volumes/Projects/BuildArtifacts/gayiclub-scripts-ignore-fix-2026-11-27/`:

- `tools/prepare-upload-copy.py`: makes the trimmed copy and prints the ignore list and what it removed.
- `tools/run-hosting-checks.sh`: runs `tsc --noEmit` then `next build --webpack` and prints both exit codes.

### After the fix: commit `92761a4`, new ignore list applied (`scripts` removed)

| Command | Exit | Result |
|---|---|---|
| `tsc --noEmit` | 0 | no output (`after-tsc.log` is empty) |
| `next build --webpack` | 0 | compiled, type-checked and listed every route (`after-next-build.log`) |

Run log: `after-run.log` (ends `RESULT tsc=0 next_build=0`).

### Before the fix: commit `24aae96`, old ignore list applied (`scripts/` kept)

| Command | Exit | Result |
|---|---|---|
| `tsc --noEmit` | 2 | 8 errors, all in `scripts/date-picking-test-mail.ts`, first: `scripts/date-picking-test-mail.ts(66,44): error TS2307: Cannot find module '../tests/_memoryFirestore'` |
| `next build --webpack` | 1 | `Failed to compile. ./scripts/date-picking-test-mail.ts:66:44 Type error: Cannot find module '../tests/_memoryFirestore'` |

Run log: `before-run.log` (ends `RESULT tsc=2 next_build=1`). This is the same failure App Hosting reported for `build-2026-11-27-002`.

## Repository checks

- `npm run lint` in the task worktree: exit 0 (0 errors, 36 warnings, all pre-existing).
- `git diff --stat HEAD~1 HEAD -- app components hooks lib public scripts tests functions`: no output.

## Nothing deployed

Nothing was deployed, no rollout was started, and the live Firebase project `gayiclub` was not touched: no Firebase, gcloud or App Hosting command ran in this task. The build 2 rollout reruns from main once this change lands there.
