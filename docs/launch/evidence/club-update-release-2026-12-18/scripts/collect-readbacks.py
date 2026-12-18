"""Gather the release's saved API read-backs into one JSON file for the repository.

Reads only what was saved during the release: the raw API responses and logs in the private work
folder, the clean export of db78f30, the repository's history, and the fingerprints in this
evidence folder. It keeps the facts the release record cites. It records no token and no member,
and names no account other than the project's own service agents. The full IAM policy names
people, so only whether its bindings changed and the Storage service agent's roles are kept, and
audit log entries made by a person say "user account" instead of the address.

Usage: python3 -I collect-readbacks.py <work reads folder> <export folder> <repo> <evidence folder> <output json>
"""
import base64
import collections
import fnmatch
import hashlib
import json
import os
import subprocess
import sys

reads, export, repo, evidence, target = sys.argv[1:6]
OLD, NEW = '6c2c312', 'db78f30'
STORAGE_AGENT = 'serviceAccount:service-692568338842@gcp-sa-firebasestorage.iam.gserviceaccount.com'
INFRA_PATHS = ['firestore.rules', 'firestore.indexes.json', 'storage.rules', 'storage.cors.json', 'functions',
               'apphosting.yaml', 'firebase.json', '.firebaserc']
BUILD_FILES = ['package.json', 'package-lock.json', 'next.config.ts', 'tsconfig.json']


def load(*parts):
    with open(os.path.join(reads, *parts), encoding='utf-8') as handle:
        return json.load(handle)


def text(*parts):
    with open(os.path.join(reads, *parts), encoding='utf-8') as handle:
        return handle.read().strip()


def load_evidence(name):
    with open(os.path.join(evidence, 'reads', name), encoding='utf-8') as handle:
        return json.load(handle)


def sha256_text(value):
    return hashlib.sha256(value.encode('utf-8')).hexdigest()


def sha256_file(path):
    with open(path, 'rb') as handle:
        return hashlib.sha256(handle.read()).hexdigest()


def git(*args):
    return subprocess.run(['git', '-C', repo, *args], check=True, capture_output=True).stdout


def short(name):
    return name.rsplit('/', 1)[-1]


def files_under(root):
    out = set()
    for base, _dirs, names in os.walk(root):
        for name in names:
            out.add(os.path.relpath(os.path.join(base, name), root))
    return out


# --- What was uploaded, and why ---------------------------------------------------------------
firebase_json = json.load(open(os.path.join(export, 'firebase.json'), encoding='utf-8'))
ignore = firebase_json['apphosting']['ignore']


def ignored(path):
    # None of the patterns has a slash, so like a .gitignore line each one matches a file or
    # folder name at any depth.
    return any(fnmatch.fnmatchcase(part, pattern) for part in path.split('/') for pattern in ignore)


export_files = files_under(export)
export_vs_preview = load('compare-export-vs-upload-preview.json')
serving_vs_preview = load('compare-serving-vs-upload-preview.json')
preview_vs_uploaded = load('compare-upload-preview-vs-uploaded.json')
removed = set(export_vs_preview['removed'])
diff_status = [line.split('\t') for line in git('diff', '--name-status', OLD, NEW).decode().splitlines()]
diff_uploaded = sorted(path for _status, path in diff_status if not ignored(path))
tar = git('archive', '--format=tar', NEW)

source = {
    'commit': git('rev-parse', NEW).decode().strip(),
    'export_tar_sha256': hashlib.sha256(tar).hexdigest(),
    'export_files': len(export_files),
    'apphosting_ignore': ignore,
    'export_vs_upload_preview': {
        'files_in_export': export_vs_preview['old_files'], 'files_uploaded': export_vs_preview['new_files'],
        'left_out': len(removed), 'left_out_by_top_folder_or_file': dict(sorted(collections.Counter(
            p.split('/')[0] if '/' in p else '(top-level file) ' + p for p in removed).items())),
        'left_out_equals_the_ignore_list': removed == {p for p in export_files if ignored(p)},
        'added': len(export_vs_preview['added']), 'changed': len(export_vs_preview['changed']),
    },
    'serving_build_2026_12_18_001_vs_upload_preview': {
        'files_before': serving_vs_preview['old_files'], 'files_now': serving_vs_preview['new_files'],
        'added': serving_vs_preview['added'], 'changed': serving_vs_preview['changed'],
        'removed': serving_vs_preview['removed'], 'unchanged_count': serving_vs_preview['unchanged_count'],
        'git_diff_6c2c312_db78f30': dict(collections.Counter(status for status, _path in diff_status)),
        'git_diff_files_outside_the_ignore_list': len(diff_uploaded),
        'added_and_changed_equal_those_files': sorted(serving_vs_preview['added'] + serving_vs_preview['changed']) == diff_uploaded,
    },
    'upload_preview_vs_uploaded_archive': {k: (len(v) if isinstance(v, list) else v)
                                           for k, v in preview_vs_uploaded.items() if k not in ('old_root', 'new_root')},
    'unchanged_since_6c2c312': {
        'paths': INFRA_PATHS + BUILD_FILES,
        'git_diff_stat_output': git('diff', '--stat', OLD, NEW, '--', *INFRA_PATHS, *BUILD_FILES).decode(),
    },
    'file_sha256_at_db78f30': {name: sha256_file(os.path.join(export, name))
                               for name in ('firestore.rules', 'storage.rules', 'storage.cors.json', 'firestore.indexes.json')},
}

deploy_log = text('deploy-apphosting.log').splitlines()
deploy = {
    'command': 'firebase deploy --only apphosting --project gayiclub --non-interactive --force',
    'started': deploy_log[0].split()[-1],
    'ended': deploy_log[-1].split()[-1],
    'exit': deploy_log[-1].split()[1],
    'uploaded_to': next(line.split('Uploaded at ')[-1] for line in deploy_log if 'Uploaded at ' in line),
}

# --- App Hosting and Cloud Run -----------------------------------------------------------------


def splits(traffic):
    return [{'build': short(s['build']), 'percent': s['percent']} for s in traffic['current']['splits']]


def serving(service):
    return {'latest_ready_revision': short(service['latestReadyRevision']),
            'serving': [{'revision': t.get('revision'), 'percent': t['percent']} for t in service.get('trafficStatuses', []) if t.get('percent')]}


def build_row(build):
    return {'name': short(build['name']), 'state': build['state'], 'created': build['createTime'], 'image': build['image']}


build = load('final', 'build-2026-12-18-002.json')
final_rollouts = load('final', 'rollouts.json')
rollout = [r for r in final_rollouts['rollouts'] if short(r['name']) == 'build-2026-12-18-002'][0]
source_object = load('final', 'uploaded-source-object.json')
with open(os.path.join(os.path.dirname(reads), 'scratch', 'uploaded', 'uploaded.zip'), 'rb') as handle:
    uploaded_zip = handle.read()
copy_md5 = base64.b64encode(hashlib.md5(uploaded_zip).digest()).decode()

app_hosting = {
    'read_at': {'before': text('before', 'read-at.txt'), 'after': text('after', 'read-at.txt'), 'final': text('final', 'read-at.txt')},
    'traffic': {'before': splits(load('before', 'traffic.json')), 'after': splits(load('after', 'traffic.json')),
                'final': splits(load('final', 'traffic.json'))},
    'cloud_run': {'before': serving(load('before', 'cloudrun-service.json')), 'after': serving(load('after', 'cloudrun-service.json')),
                  'final': serving(load('final', 'cloudrun-service.json'))},
    'rollouts_count': {'before': len(load('before', 'rollouts.json')['rollouts']), 'after': len(load('after', 'rollouts.json')['rollouts']),
                       'final': len(final_rollouts['rollouts']), 'more_pages_final': bool(final_rollouts.get('nextPageToken'))},
    'new_build': dict(build_row(build), source=build['source'], cloud_build=build.get('buildLogsUri', '').split('?')[0].rsplit('/', 1)[-1]),
    'new_rollout': {'name': short(rollout['name']), 'build': short(rollout['build']), 'state': rollout['state'],
                    'created': rollout['createTime'], 'updated': rollout['updateTime']},
    'uploaded_source': {
        'object': {k: source_object.get(k) for k in ('bucket', 'name', 'size', 'md5Hash', 'timeCreated', 'contentType')},
        'downloaded_copy': {'bytes': len(uploaded_zip), 'md5_base64': copy_md5, 'sha256': hashlib.sha256(uploaded_zip).hexdigest()},
        'copy_matches_object': copy_md5 == source_object['md5Hash'] and str(len(uploaded_zip)) == source_object['size'],
        'build_source_is_this_object': build['source']['archive']['userStorageUri'] == 'gs://%s/%s' % (source_object['bucket'], source_object['name']),
    },
}

# --- Rules, bucket, IAM and indexes --------------------------------------------------------------


def releases(doc):
    return [{'release': r['name'].split('/releases/')[-1], 'ruleset': short(r['rulesetName']), 'updated': r['updateTime']}
            for r in doc.get('releases', [])]


def ruleset_text_sha256(doc):
    (only,) = doc['source']['files']
    return sha256_text(only['content'])


def bucket_row(bucket):
    return {'name': bucket['name'], 'location': bucket['location'], 'metageneration': bucket['metageneration'], 'updated': bucket['updated'],
            'cors': bucket.get('cors'), 'soft_delete_seconds': bucket.get('softDeletePolicy', {}).get('retentionDurationSeconds')}


firestore_ruleset = load('before', 'ruleset-b2141fa6-b3dd-4844-b81d-18c7f5c1746e.json')
storage_ruleset = load('before', 'ruleset-629c3a39-272c-4b8d-8502-b3cb264d99c2.json')
old_ruleset = load('final', 'ruleset-ece02a77-4531-4daf-bbc6-13feba962c86.json')
buckets = {when: bucket_row(load(when, 'bucket.json')) for when in ('before', 'after', 'final')}
with open(os.path.join(export, 'storage.cors.json'), encoding='utf-8') as handle:
    cors_file = json.load(handle)
policies = {when: load(when, 'iam-policy.json') for when in ('before', 'after', 'final')}

rules = {
    'releases': {when: releases(load(when, 'rules-releases.json')) for when in ('before', 'after', 'final')},
    'firestore_ruleset_b2141fa6_text_sha256': ruleset_text_sha256(firestore_ruleset),
    'storage_ruleset_629c3a39_text_sha256': ruleset_text_sha256(storage_ruleset),
    'firestore_rules_at_db78f30_matches': ruleset_text_sha256(firestore_ruleset) == source['file_sha256_at_db78f30']['firestore.rules'],
    'storage_rules_at_db78f30_matches': ruleset_text_sha256(storage_ruleset) == source['file_sha256_at_db78f30']['storage.rules'],
    'rollback_ruleset_ece02a77': {'exists': short(old_ruleset['name']) == 'ece02a77-4531-4daf-bbc6-13feba962c86',
                                  'created': old_ruleset['createTime'], 'text_sha256': ruleset_text_sha256(old_ruleset)},
}
storage = {
    'bucket': buckets,
    'same_before_after_final': buckets['before'] == buckets['after'] == buckets['final'],
    'cors_equals_storage_cors_json_at_db78f30': buckets['final']['cors'] == cors_file,
}
iam = {
    'etag': {when: policies[when].get('etag') for when in policies},
    'bindings_same_before_and_after': policies['before']['bindings'] == policies['after']['bindings'],
    'bindings_same_after_and_final': policies['after']['bindings'] == policies['final']['bindings'],
    'storage_service_agent_roles': {when: sorted(b['role'] for b in policies[when]['bindings'] if STORAGE_AGENT in b.get('members', []))
                                    for when in policies},
}


def index_key(fields, group, scope):
    return (group, scope, tuple((f['fieldPath'], f.get('order') or f.get('arrayConfig')) for f in fields if f['fieldPath'] != '__name__'))


live_indexes = load('after', 'firestore-indexes.json')['indexes']
with open(os.path.join(export, 'firestore.indexes.json'), encoding='utf-8') as handle:
    repo_indexes = json.load(handle)['indexes']
live_keys = sorted(index_key(i['fields'], i['name'].split('/collectionGroups/')[1].split('/')[0], i['queryScope']) for i in live_indexes)
repo_keys = sorted(index_key(i['fields'], i['collectionGroup'], i['queryScope']) for i in repo_indexes)
indexes = {
    'before_read_error': load('before', 'firestore-indexes.json').get('error', {}).get('message'),
    'read_at': text('after', 'firestore-indexes-read-at.txt'),
    'composite_indexes': len(live_indexes),
    'states': dict(collections.Counter(i['state'] for i in live_indexes)),
    'same_as_firestore_indexes_json_at_db78f30': live_keys == repo_keys,
    'in_firestore_indexes_json': len(repo_indexes),
}

# --- Every admin action in the project from 01:40 to 02:20 UTC ------------------------------------


def audit_row(entry):
    payload = entry.get('protoPayload', {})
    who = payload.get('authenticationInfo', {}).get('principalEmail', '')
    request = payload.get('request') or {}
    row = {
        'at': entry['timestamp'][:23],
        'service': payload.get('serviceName'),
        'method': payload.get('methodName', '').rsplit('.', 1)[-1],
        'resource': payload.get('resourceName'),
        'by': who if who.endswith('.gserviceaccount.com') else ('user account' if who else None),
        'client': (payload.get('requestMetadata', {}).get('callerSuppliedUserAgent') or '').split(' ')[0].split(',')[0] or None,
        'status': payload.get('status', {}).get('code', 0),
    }
    if payload.get('status', {}).get('message'):
        row['status_message'] = payload['status']['message']
    for key in ('buildId', 'rolloutId', 'validateOnly'):
        if key in request:
            row[key] = request[key]
    if entry.get('operation'):
        row['operation'] = 'first' if entry['operation'].get('first') else ('last' if entry['operation'].get('last') else 'middle')
    if row['method'] == 'SetIamPolicy':
        row['binding_changes'] = len(payload.get('serviceData', {}).get('policyDelta', {}).get('bindingDeltas', []))
    return row


audit = load('after', 'admin-activity-raw.json')['entries']
admin_activity = {
    'filter': 'logName="projects/gayiclub/logs/cloudaudit.googleapis.com%2Factivity" AND timestamp>="2026-12-18T01:40:00Z" AND timestamp<="2026-12-18T02:20:00Z"',
    'entries': len(audit),
    'by_service': dict(collections.Counter(e['protoPayload'].get('serviceName') for e in audit)),
    'rows': [audit_row(e) for e in audit],
}

# --- Data fingerprints -------------------------------------------------------------------------------
fingerprints = {label: load_evidence('fingerprint-%s.json' % label) for label in ('before', 'after-1', 'after-2')}
SECTIONS = [k for k in fingerprints['before'] if k not in ('label', 'read_at', 'finished_at', 'project')]
before_fp = fingerprints['before']
data = {
    'read_at': {label: [fp['read_at'], fp['finished_at']] for label, fp in fingerprints.items()},
    'sections_compared': SECTIONS,
    'every_section_same': {label: all(fp.get(s) == before_fp.get(s) for s in SECTIONS) for label, fp in fingerprints.items() if label != 'before'},
    'differences': {label: [s for s in SECTIONS if fp.get(s) != before_fp.get(s)] for label, fp in fingerprints.items() if label != 'before'},
    'before': {
        'posts': before_fp['collections']['posts'], 'comments': before_fp['post_comments'], 'reactions': before_fp['post_reactions'],
        'link_previews': before_fp['collections']['link_previews'],
        'meeting_polls': before_fp['collections']['meeting_polls'], 'meeting_poll_ballots': before_fp['collections']['meeting_poll_ballots'],
        'meeting_poll_options': before_fp['collections']['meeting_poll_options'], 'february_poll': before_fp['february_poll'],
        'mail': dict(before_fp['collections']['email_reminders'], by_status=before_fp['mail']['by_status']),
        'next_meeting': before_fp['upcoming_events'], 'meeting_reschedules': before_fp['meeting_reschedules'],
        'user_profiles': before_fp['profiles'], 'auth': before_fp['auth'], 'storage': before_fp['storage'],
    },
}

# --- Rollback readiness ------------------------------------------------------------------------------
rollback = {
    'validate_only_at': text('rollback-validate-only.at'),
    'validate_only_rollback_build_2026_12_18_001': load('rollback-validate-only.json'),
    'validate_only_rollback_build_2026_12_17_001': load('rollback-validate-only-2.json'),
    'read_at': text('final', 'read-at.txt'),
    'rollouts_named_rollback': [short(r['name']) for r in final_rollouts['rollouts'] if 'rollback' in short(r['name'])],
    'traffic': splits(load('final', 'traffic.json')),
    'builds': [build_row(load('final', name + '.json')) for name in ('build-2026-12-18-002', 'build-2026-12-18-001', 'build-2026-12-17-001')],
}

out = {
    'note': 'Generated by scripts/collect-readbacks.py from what the release saved (times in UTC). No token, member or personal account is recorded.',
    'source': source,
    'deploy': deploy,
    'app_hosting': app_hosting,
    'rules': rules,
    'storage': storage,
    'iam': iam,
    'firestore_indexes': indexes,
    'admin_activity': admin_activity,
    'data_fingerprints': data,
    'rollback_readiness': rollback,
}
with open(target, 'x', encoding='utf-8') as handle:  # never overwrites
    handle.write(json.dumps(out, indent=2, ensure_ascii=False) + '\n')
print('wrote', target)
