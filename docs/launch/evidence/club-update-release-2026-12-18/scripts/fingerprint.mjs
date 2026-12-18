// Read-only fingerprint of the live gayiclub Firestore database, Auth and Storage.
// Every call is a read (.get(), listCollections(), listUsers(), exists()).
// Output: collection names, document counts and SHA-256 digests of the sorted
// documents, plus schedule fields of the February poll and mail counts by
// status. It never prints document content, names or addresses.
//
// Copied from docs/launch/evidence/show-and-tell-release/scripts/fingerprint.mjs for the
// club update release of 2026-12-18 (Nexus task e88d6570). Added: the upcoming events
// (ids, titles and times only, plus a digest of each document), profile counts by
// name_step (never the names), and the meeting_reschedules receipts by count.
//
// Usage: node fingerprint.mjs <label>   (writes ../reads/fingerprint-<label>.json)
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const require = createRequire('/Volumes/Projects/gay-i-concierge/package.json');
const { initializeApp, cert } = require('firebase-admin/app');
const { getFirestore, Timestamp, GeoPoint, DocumentReference } = require('firebase-admin/firestore');
const { getAuth } = require('firebase-admin/auth');
const { getStorage } = require('firebase-admin/storage');

const label = process.argv[2];
if (!label) { console.error('usage: node fingerprint.mjs <label>'); process.exit(2); }
const here = path.dirname(new URL(import.meta.url).pathname);
const outFile = path.join(here, '..', 'reads', `fingerprint-${label}.json`);
if (fs.existsSync(outFile)) { console.error(`refusing to overwrite ${outFile}`); process.exit(2); }

const sa = JSON.parse(fs.readFileSync('/Volumes/Projects/gay-i-concierge/service-account.json', 'utf8'));
initializeApp({ credential: cert(sa), projectId: 'gayiclub' });
const db = getFirestore();

// Canonical form: object keys sorted, Firestore types tagged, so equal data gives equal bytes.
function canon(v) {
  if (v === null || v === undefined) return null;
  if (v instanceof Timestamp) return { __ts: `${v.seconds}.${String(v.nanoseconds).padStart(9, '0')}` };
  if (v instanceof GeoPoint) return { __geo: [v.latitude, v.longitude] };
  if (v instanceof DocumentReference) return { __ref: v.path };
  if (Buffer.isBuffer(v) || v instanceof Uint8Array) return { __bytes: Buffer.from(v).toString('base64') };
  if (Array.isArray(v)) return v.map(canon);
  if (typeof v === 'object') {
    if (typeof v.toBase64 === 'function' && typeof v.toUint8Array === 'function') return { __bytes: v.toBase64() };
    const out = {};
    for (const k of Object.keys(v).sort()) out[k] = canon(v[k]);
    return out;
  }
  return v;
}

async function digestCollection(colRef) {
  const snap = await colRef.get();
  const docs = snap.docs.map(d => [d.id, canon(d.data())]).sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  const h = createHash('sha256');
  for (const [id, data] of docs) h.update(JSON.stringify([id, data]) + '\n');
  // Subcollections of each document, one level down. news_items (thousands of
  // daily headlines, written only by the 08:00 news job) is skipped: one
  // listCollections() call per headline made the first read take five minutes.
  const sub = {};
  if (colRef.id !== 'news_items') {
    for (const d of snap.docs) {
      const cols = await d.ref.listCollections();
      for (const c of cols) {
        const key = `${colRef.id}/*/${c.id}`;
        const subSnap = await c.get();
        const sh = createHash('sha256');
        subSnap.docs.map(x => [`${d.id}/${x.id}`, canon(x.data())]).sort((a, b) => (a[0] < b[0] ? -1 : 1)).forEach(e => sh.update(JSON.stringify(e) + '\n'));
        sub[key] = sub[key] || { parents: 0, docs: 0, sha256_parts: [] };
        sub[key].parents++;
        sub[key].docs += subSnap.size;
        sub[key].sha256_parts.push(`${d.id}:${sh.digest('hex')}`);
      }
    }
    for (const v of Object.values(sub)) {
      v.sha256 = createHash('sha256').update(v.sha256_parts.sort().join('\n')).digest('hex');
      delete v.sha256_parts;
    }
  }
  return { snap, count: snap.size, sha256: h.digest('hex'), subcollections: sub };
}

const readAt = new Date().toISOString();
const cols = (await db.listCollections()).map(c => c.id).sort();
const collections = {};
const snaps = {};
for (const name of cols) {
  const r = await digestCollection(db.collection(name));
  collections[name] = { count: r.count, sha256: r.sha256, ...(Object.keys(r.subcollections).length ? { subcollections: r.subcollections } : {}) };
  snaps[name] = r.snap;
}

// Posts, comments, reactions: shape only.
const posts = snaps.posts?.docs ?? [];
const postIds = new Set(posts.map(d => d.id));
const byChannel = {};
let untitled = 0, announcements = 0, pinned = 0, withImages = 0, withKind = 0;
for (const d of posts) {
  const p = d.data();
  const ch = p.channel === undefined ? '(absent)' : p.channel === null ? '(null)' : String(p.channel);
  byChannel[ch] = (byChannel[ch] || 0) + 1;
  if (!(typeof p.title === 'string' && p.title.trim())) untitled++;
  if (p.is_announcement) announcements++;
  if (p.is_pinned) pinned++;
  if (Array.isArray(p.images) && p.images.length) withImages++;
  if (p.kind) withKind++;
}
const orphan = name => (snaps[name]?.docs ?? []).filter(d => !postIds.has(d.data().post_id)).length;

// Mail queue: counts by status and kind only.
const mailByStatus = {};
const mailByKind = {};
for (const d of snaps.email_reminders?.docs ?? []) {
  const m = d.data();
  mailByStatus[String(m.status ?? '(none)')] = (mailByStatus[String(m.status ?? '(none)')] || 0) + 1;
  const kind = String(m.kind ?? m.type ?? m.template ?? '(none)');
  mailByKind[kind] = (mailByKind[kind] || 0) + 1;
}

// The February poll's schedule fields (no member data in these fields).
const feb = await db.collection('meeting_polls').doc('date-picking-2027-02').get();
const f = feb.exists ? feb.data() : null;
const iso = v => (v instanceof Timestamp ? v.toDate().toISOString() : v ?? null);
const february = f && {
  exists: true,
  status: f.status ?? null,
  ballot_revision: f.ballot_revision ?? null,
  reminder_due_at: iso(f.reminder_due_at),
  closes_at: iso(f.closes_at),
  deadline_event_id_set: !!f.deadline_event_id,
  reminder_needs_sync: f.reminder_needs_sync ?? null,
  meeting_end_queued_at: iso(f.meeting_end_queued_at),
  results_queued_at: iso(f.results_queued_at),
  invites_queued_at: iso(f.invites_queued_at),
  updated_at: iso(f.updated_at),
};

// Upcoming events: ids, titles and schedule fields only (no member data in these fields).
const nowTs = Timestamp.now();
const upcoming = (snaps.events?.docs ?? [])
  .filter(d => { const t = d.get('event_datetime'); return t instanceof Timestamp ? t.toMillis() >= nowTs.toMillis() : typeof t === 'string' && Date.parse(t) >= nowTs.toMillis(); })
  .map(d => {
    const e = d.data();
    return {
      id: d.id, title: e.title ?? null, event_datetime: iso(e.event_datetime), end_datetime: iso(e.end_datetime),
      updated_at: iso(e.updated_at), rescheduled_at: iso(e.rescheduled_at), schedule_id_set: !!e.schedule_id,
      sha256: createHash('sha256').update(JSON.stringify(canon(e))).digest('hex'),
    };
  })
  .sort((a, b) => String(a.event_datetime).localeCompare(String(b.event_datetime)));

// Profiles: counts by name_step and named or not; never the names.
const profileSteps = {};
let profilesNamed = 0;
for (const d of snaps.user_profiles?.docs ?? []) {
  const p = d.data();
  const step = p.name_step === undefined ? '(absent)' : String(p.name_step);
  profileSteps[step] = (profileSteps[step] || 0) + 1;
  if (typeof p.full_name === 'string' && p.full_name.trim()) profilesNamed++;
}

// Auth: count only.
let authUsers = 0, authDisabled = 0, qaUsers = 0, token;
do {
  const page = await getAuth().listUsers(1000, token);
  for (const u of page.users) { authUsers++; if (u.disabled) authDisabled++; if (u.uid.startsWith('qa-')) qaUsers++; }
  token = page.pageToken;
} while (token);

// Storage: does the default bucket exist, and what is in it (names counted by top folder).
const storage = {};
for (const name of ['gayiclub.firebasestorage.app', 'gayiclub.appspot.com']) {
  try {
    const b = getStorage().bucket(name);
    const [exists] = await b.exists();
    const entry = { exists };
    if (exists) {
      const [files] = await b.getFiles();
      const byTop = {};
      for (const file of files) { const top = file.name.split('/')[0]; byTop[top] = (byTop[top] || 0) + 1; }
      entry.objects = files.length;
      entry.objects_by_top_folder = byTop;
    }
    storage[name] = entry;
  } catch (e) { storage[name] = { error: String(e.message) }; }
}

const out = {
  label,
  read_at: readAt,
  finished_at: new Date().toISOString(),
  project: 'gayiclub',
  collections,
  posts: { count: posts.length, by_channel: byChannel, untitled, is_announcement: announcements, is_pinned: pinned, with_images: withImages, with_kind: withKind },
  post_comments: { count: snaps.post_comments?.size ?? 0, orphaned: orphan('post_comments') },
  post_reactions: { count: snaps.post_reactions?.size ?? 0, orphaned: orphan('post_reactions') },
  mail: { count: snaps.email_reminders?.size ?? 0, by_status: mailByStatus, by_kind: mailByKind },
  february_poll: february ?? { exists: false },
  upcoming_events: upcoming,
  profiles: { count: snaps.user_profiles?.size ?? 0, by_name_step: profileSteps, named: profilesNamed },
  meeting_reschedules: { count: snaps.meeting_reschedules?.size ?? 0 },
  auth: { users: authUsers, disabled: authDisabled, qa_prefixed: qaUsers },
  storage,
};
fs.writeFileSync(outFile, JSON.stringify(out, null, 2) + '\n', { flag: 'wx' });
console.log(JSON.stringify(out, null, 2));
