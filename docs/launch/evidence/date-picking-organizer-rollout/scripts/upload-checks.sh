#!/bin/sh
# Run App Hosting's build steps locally on an upload copy: tsc --noEmit, then next build --webpack.
# Uses the shared checkout's node_modules through a symlink and the build-time values from apphosting.yaml.
# Usage: upload-checks.sh <upload-copy-dir> <log-prefix>
set -u
DIR="$1"; LOG="$2"
cd "$DIR" || exit 2
test -e node_modules || ln -s /Volumes/Projects/gay-i-concierge/node_modules node_modules
export NEXT_PUBLIC_SITE_URL=https://gayiclub.com
export NEXT_PUBLIC_FIREBASE_API_KEY=AIzaSyBHNWH7BsH3CkLidpkgoojOE-ArDfoOZIU
export NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN=gayiclub.firebaseapp.com
export NEXT_PUBLIC_FIREBASE_PROJECT_ID=gayiclub
export NEXT_PUBLIC_FIREBASE_APP_ID=1:692568338842:web:431417ac41fa188e2a0a23
export NEXT_TELEMETRY_DISABLED=1
export TMPDIR=/Volumes/Projects/BuildArtifacts/gayiclub-build-2-rollout-2026-11-27/repro/tmp
{ echo "# tsc --noEmit -p tsconfig.json --incremental false in $DIR"; echo "# started $(date -u +%Y-%m-%dT%H:%M:%SZ); node $(node --version); scripts/ present: $(test -e scripts && echo yes || echo no); tests/ present: $(test -e tests && echo yes || echo no); docs/ present: $(test -e docs && echo yes || echo no)"; } > "$LOG-tsc.log"
./node_modules/.bin/tsc --noEmit -p tsconfig.json --incremental false >> "$LOG-tsc.log" 2>&1; T=$?
echo "# finished $(date -u +%Y-%m-%dT%H:%M:%SZ); exit code $T" >> "$LOG-tsc.log"
{ echo "# next build --webpack in $DIR, started $(date -u +%Y-%m-%dT%H:%M:%SZ)"; } > "$LOG-next-build.log"
./node_modules/.bin/next build --webpack >> "$LOG-next-build.log" 2>&1; N=$?
echo "# finished $(date -u +%Y-%m-%dT%H:%M:%SZ); exit code $N" >> "$LOG-next-build.log"
echo "RESULT tsc=$T next_build=$N"
test "$T" = 0 && test "$N" = 0
