#!/bin/zsh
# Step 5: Firestore rules from the reviewed export, then read the release back and compare its text.
set -u
W=/Volumes/Projects/BuildArtifacts/gayiclub-show-and-tell-release-2026-12-17
cd $W/scratch/rules-6c2c312 || exit 1
CFG=$(mktemp -d /tmp/fbcfg-firestore-XXXX)
echo "start $(date -u +%FT%TZ)"
XDG_CONFIG_HOME=$CFG GOOGLE_APPLICATION_CREDENTIALS=$HOME/.config/gcloud/application_default_credentials.json firebase deploy --only firestore:rules --project gayiclub --non-interactive
echo "exit $? end $(date -u +%FT%TZ)"
rm -rf "$CFG"
TOKEN=$(gcloud auth application-default print-access-token 2>/dev/null)
curl -sS -H "Authorization: Bearer $TOKEN" -H "x-goog-user-project: gayiclub" "https://firebaserules.googleapis.com/v1/projects/gayiclub/releases" > $W/reads/rules-releases-after-firestore.json
RS=$(python3 -I -c "import json; print([r['rulesetName'] for r in json.load(open('$W/reads/rules-releases-after-firestore.json'))['releases'] if r['name'].endswith('/cloud.firestore')][0])")
curl -sS -H "Authorization: Bearer $TOKEN" -H "x-goog-user-project: gayiclub" "https://firebaserules.googleapis.com/v1/$RS" > $W/reads/ruleset-firestore-after.json
python3 -I - <<PY
import json, hashlib
for r in json.load(open('$W/reads/rules-releases-after-firestore.json'))['releases']: print(r['name'].split('/releases/')[-1], r['rulesetName'].split('/')[-1], r['updateTime'])
rs=json.load(open('$W/reads/ruleset-firestore-after.json'))
live=hashlib.sha256(rs['source']['files'][0]['content'].encode()).hexdigest()
repo=hashlib.sha256(open('$W/scratch/release-6c2c312/firestore.rules','rb').read()).hexdigest()
print('live cloud.firestore ruleset', rs['name'].split('/')[-1], 'sha256', live)
print('6c2c312 firestore.rules sha256', repo, 'SAME' if live == repo else 'DIFFERENT')
PY
