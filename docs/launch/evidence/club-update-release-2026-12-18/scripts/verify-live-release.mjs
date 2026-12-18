// Live check of gayiclub.com after the club update release of 2026-12-18 (Nexus task e88d6570):
// build-2026-12-18-002 from main db78f30. On top of the Show and tell release (task f60edb1b) it
// carries the meeting reschedule control (task a4b47f09), build 4's display names and simpler
// profiles (task 0bd8118b), and the 15-second link preview deadline with the sign-in shell fix
// (task 9b318519).
//
// Method of the earlier live checks (docs/launch/evidence/show-and-tell-release/scripts/
// verify-live-release.mjs): temporary Firebase Auth accounts with no email address, no phone number
// and no display name are made with the Admin SDK. Headless Chrome signs each one in on
// https://gayiclub.com with a custom token through the official Firebase JS SDK 11.10.0 from
// www.gstatic.com (the version the site's lockfile pins; its Content-Security-Policy allows it), then
// posts the ID token to the site's own POST /api/auth/session. From then on every page and every
// write is the live site's own code. Three accounts: a member who goes through the new steps, a
// second member who looks at the first one's profile and at the organizer page, and an organizer
// (a temporary app_admins document) who opens the reschedule preview.
//
// What it checks:
//   1. Signed out: the home page, sign-in, the three legal pages and the news page carry the site
//      header and their content, in the server's HTML (what shows before any script runs, while
//      sign-in is still unknown) and after the page has loaded in the browser; the privacy page's
//      date is the release date in New York; the old addresses (/chat, /feed, /announcements)
//      redirect to Show and tell; the preview service answers 401.
//   2. The member: the display-name step appears for the new account, saves the name, and does not
//      appear again; the three profile fields save.
//   3. Show and tell: a fast link shows its preview card; a deliberately slow address (two public
//      delay services chained, about 20 seconds) falls back to a plain link when the site's
//      15-second deadline ends, and the site remembers nothing for it; a photo post with a comment
//      and a reaction; the photo opens full size and closes with Escape and with Close; the member
//      deletes the three test posts.
//   4. The second member sees the first member's name and three profile fields, sees no reschedule
//      control, and the organizer APIs refuse them (403).
//   5. The organizer sees the reschedule control, and its preview shows the recipient count and the
//      notice's wording. The preview is a dry run. The check never presses "Move meeting and notify":
//      a request filter in the browser lets only dry runs through to the reschedule API and fails
//      anything else. Afterwards the next meeting's document is exactly as it was, and no reschedule
//      receipt and no mail was queued.
// Afterwards, whatever happened, everything the check made is removed with the Admin SDK and the
// counts are compared with the start. It sends no email. No token, cookie or confirmation value is
// saved, and nothing about a real member is written: link addresses of existing posts are recorded
// only as a hash, the organizer page's attendee list is never read, and screenshots show only the
// test accounts' own content and the dry-run notice.
//
// Usage: node verify-live-release.mjs --out <evidence dir> --work <scratch dir> --release-finished <ISO time> [--chrome-port 9391]
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { crc32, deflateSync } from 'node:zlib';

const argv = process.argv.slice(2);
const opt = (name, fallback = null) => { const i = argv.indexOf(`--${name}`); return i >= 0 ? argv[i + 1] : fallback; };
const outDir = opt('out'), workDir = opt('work'), releaseFinished = opt('release-finished'), chromePort = Number(opt('chrome-port', '9391'));
if (!outDir || !workDir || !releaseFinished) throw new Error('--out, --work and --release-finished are required');
const resultFile = join(outDir, 'live-check.json');
if (existsSync(resultFile)) throw new Error(`${resultFile} exists; this check never overwrites evidence`);
mkdirSync(outDir, { recursive: true }); mkdirSync(join(workDir, 'files'), { recursive: true });

const PROJECT = 'gayiclub';
const BUCKET = 'gayiclub.firebasestorage.app'; // lib/firebase/bucket.ts for this project
const require = createRequire('/Volumes/Projects/gay-i-concierge/package.json');
const { initializeApp, cert } = require('firebase-admin/app');
const { getAuth } = require('firebase-admin/auth');
const { getFirestore, Timestamp, GeoPoint, DocumentReference } = require('firebase-admin/firestore');
const { getStorage } = require('firebase-admin/storage');
const admin = initializeApp({ credential: cert(require('/Volumes/Projects/gay-i-concierge/service-account.json')), projectId: PROJECT });
const auth = getAuth(admin), db = getFirestore(admin), bucket = getStorage(admin).bucket(BUCKET);

const origin = 'https://gayiclub.com';
// Public web config, as in apphosting.yaml.
const firebaseConfig = { apiKey: 'AIzaSyBHNWH7BsH3CkLidpkgoojOE-ArDfoOZIU', authDomain: 'gayiclub.firebaseapp.com', projectId: PROJECT, appId: '1:692568338842:web:431417ac41fa188e2a0a23' };
const SDK = 'https://www.gstatic.com/firebasejs/11.10.0';
const NEW_YORK = 'America/New_York'; // the club's time zone (lib/poll-scheduling.ts)

// Public addresses the site's preview service opens during the check.
const FAST_PAGE = 'https://github.com/firebase/firebase-js-sdk'; // answers at once with a title, description and picture
// Two public delay services chained. app.requestly.io waits 5 s, then redirects to postman-echo.com's
// redirect, which leads to a second 5-second Requestly wait, then to postman-echo.com/delay/10, which
// answers (with JSON) after 10 more seconds. curl from this machine took 20.7 s over 5 redirects for
// the whole chain at about 01:50Z on 2026-12-18; the check times it again below, next to the site.
const SLOW_PAGE = 'https://app.requestly.io/delay/5000/https://postman-echo.com/redirect-to?url=https%3A%2F%2Fapp.requestly.io%2Fdelay%2F5000%2Fhttps%3A%2F%2Fpostman-echo.com%2Fdelay%2F10';
const COMMENT_LINK = 'https://firebase.google.com/docs/storage/security';
const PROFILE_LINKS = ['https://firebase.google.com/docs', 'https://nextjs.org/docs'];
const TEST_ADDRESSES = [FAST_PAGE, SLOW_PAGE, COMMENT_LINK, ...PROFILE_LINKS];
// The deadline under test: PREVIEW_TIMEOUT_MS in lib/link-preview.ts at db78f30 (15_000).
const PREVIEW_DEADLINE_MS = 15_000;
// The browser measures the whole round trip: the deadline, plus the trip to the site and back and the
// sign-in check that runs before the deadline starts. The fast link's own round trip is recorded next
// to it, so the margin can be read against a real one.
const ROUND_TRIP_ALLOWANCE_MS = 2_500;
const PUBLIC_PAGES = ['/', '/auth/sign-in', '/privacy-policy', '/terms-of-use', '/accessibility', '/news'];
const OLD_PREFIXES = ['/chat', '/feed', '/announcements'];

const startedMs = Date.now();
const MEMBER = `qa-release-member-${startedMs}`, VIEWER = `qa-release-viewer-${startedMs}`, ORGANIZER = `qa-release-organizer-${startedMs}`;
const TEST_UIDS = [MEMBER, VIEWER, ORGANIZER];
const NAMES = { [MEMBER]: 'Release Check Member', [VIEWER]: 'Release Check Viewer', [ORGANIZER]: 'Release Check Organizer' };
const PROFILE = { workingOn: 'Checking the club site release (a temporary test profile, removed in a few minutes).', tools: 'Firebase, Next.js', links: PROFILE_LINKS.join('\n') };
const FAST_TITLE = 'Release check: a fast link (test post, removed in a few minutes)';
const SLOW_TITLE = 'Release check: a slow link (test post, removed in a few minutes)';
const PHOTO_TITLE = 'Release check: a photo post (test post, removed in a few minutes)';
const createdPostIds = new Set();

const summary = {
  origin, release: { build: 'build-2026-12-18-002', commit: 'db78f30', rolloutFinishedAt: releaseFinished },
  accounts: { member: MEMBER, viewer: VIEWER, organizer: ORGANIZER }, startedAt: new Date(startedMs).toISOString(),
  steps: [], console: [], apiRequests: [], rescheduleFilter: [],
};
let ok = true;
const redact = value => { if (typeof value === 'string') return value.replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '[email]'); if (Array.isArray(value)) return value.map(redact); if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, redact(v)])); return value; };
const note = (step, data = {}) => { const clean = redact({ step, at: new Date().toISOString(), ...data }); summary.steps.push(clean); console.log(step, JSON.stringify(clean).slice(0, 700)); };
const expect = (step, pass, data = {}) => { if (!pass) ok = false; note(step, { pass: !!pass, ...data }); return !!pass; };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const sha256 = text => createHash('sha256').update(text).digest('hex');
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
// Addresses of existing members' posts are not test content: recorded only as a hash.
const addressLabel = address => (address === null ? null : TEST_ADDRESSES.includes(address) ? address : `existing post link, sha256 ${sha256(address).slice(0, 12)}`);
const newYorkDate = instant => new Intl.DateTimeFormat('en-CA', { timeZone: NEW_YORK, year: 'numeric', month: '2-digit', day: '2-digit' }).format(instant);

// Canonical form (as in fingerprint.mjs): object keys sorted, Firestore types tagged.
function canon(v) {
  if (v === null || v === undefined) return null;
  if (v instanceof Timestamp) return { __ts: `${v.seconds}.${String(v.nanoseconds).padStart(9, '0')}` };
  if (v instanceof GeoPoint) return { __geo: [v.latitude, v.longitude] };
  if (v instanceof DocumentReference) return { __ref: v.path };
  if (Buffer.isBuffer(v) || v instanceof Uint8Array) return { __bytes: Buffer.from(v).toString('base64') };
  if (Array.isArray(v)) return v.map(canon);
  if (typeof v === 'object') { const out = {}; for (const k of Object.keys(v).sort()) out[k] = canon(v[k]); return out; }
  return v;
}
const millisOf = v => (v instanceof Timestamp ? v.toMillis() : typeof v === 'string' && Number.isFinite(Date.parse(v)) ? Date.parse(v) : null);

// ---- Counts, read with the Admin SDK before and after ----
async function nextMeeting() {
  const now = Date.now();
  const upcoming = (await db.collection('events').get()).docs
    .map(d => ({ id: d.id, at: millisOf(d.get('event_datetime')), data: d.data() }))
    .filter(e => e.at !== null && e.at >= now).sort((a, b) => a.at - b.at || (a.id < b.id ? -1 : 1));
  const next = upcoming[0];
  return next ? { id: next.id, title: next.data.title ?? null, startsAt: new Date(next.at).toISOString(), location: next.data.location ?? null, documentSha256: sha256(JSON.stringify(canon(next.data))) } : null;
}
async function counts() {
  let accounts = 0, pageToken; const qaAccounts = [];
  do { const page = await auth.listUsers(1000, pageToken); accounts += page.users.length; qaAccounts.push(...page.users.filter(u => u.uid.startsWith('qa-')).map(u => u.uid)); pageToken = page.pageToken; } while (pageToken);
  const count = async name => (await db.collection(name).count().get()).data().count;
  const postIds = (await db.collection('posts').select().get()).docs.map(d => d.id).sort();
  const files = async prefix => (await bucket.getFiles({ prefix }))[0].length;
  const mail = await db.collection('email_reminders').select('status', 'kind').get();
  const mailByStatus = {}; let meetingRescheduled = 0;
  for (const d of mail.docs) { const s = String(d.get('status')); mailByStatus[s] = (mailByStatus[s] || 0) + 1; if (d.get('kind') === 'meeting_rescheduled') meetingRescheduled++; }
  const next = await nextMeeting();
  return {
    accounts, qaAccounts, profiles: await count('user_profiles'), organizers: await count('app_admins'),
    posts: postIds.length, postIdsSha256: sha256(postIds.join('\n')), comments: await count('post_comments'), reactions: await count('post_reactions'),
    linkPreviews: await count('link_previews'), pictureFiles: await files('post-images/'), previewPictureFiles: await files('link-previews/'),
    rsvps: await count('rsvps'), meetingReschedules: await count('meeting_reschedules'),
    mail: { total: mail.size, byStatus: Object.fromEntries(Object.entries(mailByStatus).sort()), meetingRescheduled },
    nextMeeting: next && { id: next.id, startsAt: next.startsAt, documentSha256: next.documentSha256 },
  };
}

// ---- A test photo, made here: a PNG with a text chunk that the site must remove ----
function pngChunk(type, data) {
  const head = Buffer.alloc(4); head.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(body));
  return Buffer.concat([head, body, crc]);
}
function png(width, height, pixel, extra = []) {
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4); ihdr[8] = 8; ihdr[9] = 2; // 8-bit RGB
  const stride = width * 3 + 1, rows = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) rows.set(pixel(x, y), y * stride + 1 + x * 3);
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), pngChunk('IHDR', ihdr), ...extra, pngChunk('IDAT', deflateSync(rows, { level: 6 })), pngChunk('IEND', Buffer.alloc(0))]);
}
const PHOTO_SIZE = [640, 360];
const MARKER = `RELEASE-CHECK-MARKER ${startedMs}`;
const photo = png(PHOTO_SIZE[0], PHOTO_SIZE[1], (x, y) => [40 + Math.round(150 * x / 640), 30 + Math.round(90 * y / 360), (x >> 5) % 2 === (y >> 5) % 2 ? 200 : 120],
  [pngChunk('tEXt', Buffer.from(`Comment\0${MARKER}`, 'latin1'))]);
const photoFile = join(workDir, 'files', 'release-check.png');
writeFileSync(photoFile, photo);

// ---- Removal of everything the check made; safe to run more than once ----
async function cleanup() {
  const removed = { posts: [], comments: 0, reactions: 0, pictureFiles: [], previews: [], previewPictureFiles: [], organizer: false, profiles: 0, accounts: 0 };
  const posts = await db.collection('posts').where('author_user_id', 'in', TEST_UIDS).get();
  for (const d of posts.docs) createdPostIds.add(d.id);
  for (const d of posts.docs) { await d.ref.delete(); removed.posts.push(d.id); }
  const postIds = [...createdPostIds];
  const gather = async (name, field) => {
    const refs = new Map();
    const queries = [db.collection(name).where(field, 'in', TEST_UIDS)];
    if (postIds.length) queries.push(db.collection(name).where('post_id', 'in', postIds));
    for (const q of queries) for (const d of (await q.get()).docs) refs.set(d.ref.path, d.ref);
    for (const ref of refs.values()) await ref.delete();
    return refs.size;
  };
  removed.comments = await gather('post_comments', 'author_user_id');
  removed.reactions = await gather('post_reactions', 'user_id');
  for (const uid of TEST_UIDS) {
    const [files] = await bucket.getFiles({ prefix: `post-images/${uid}/` });
    for (const f of files) { await f.delete({ ignoreNotFound: true }); removed.pictureFiles.push(f.name); }
  }
  // Previews of the test addresses written since the check started, and their picture copies.
  const previews = await db.collection('link_previews').where('created_at', '>=', Timestamp.fromMillis(startedMs)).get();
  for (const d of previews.docs) {
    if (!TEST_ADDRESSES.includes(d.get('url'))) continue;
    const path = d.get('image_path');
    if (typeof path === 'string' && /^link-previews\/[0-9a-f]{64}\.(png|jpg|gif|webp)$/.test(path)) { await bucket.file(path).delete({ ignoreNotFound: true }); removed.previewPictureFiles.push(path); }
    await d.ref.delete(); removed.previews.push({ key: d.id, url: d.get('url'), status: d.get('status') });
  }
  const organizer = db.collection('app_admins').doc(ORGANIZER);
  if ((await organizer.get()).exists) { await organizer.delete(); removed.organizer = true; }
  for (const uid of TEST_UIDS) {
    const profile = db.collection('user_profiles').doc(uid);
    if ((await profile.get()).exists) { await profile.delete(); removed.profiles += 1; }
    if (await auth.getUser(uid).then(() => true, e => { if (e.code === 'auth/user-not-found') return false; throw e; })) { await auth.deleteUser(uid); removed.accounts += 1; }
  }
  return removed;
}

const before = await counts();
note('counts-before', before);
const meetingBefore = await nextMeeting();
note('next-meeting-before', meetingBefore ?? { none: true });

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const profileDir = join(workDir, `chrome-profile-${startedMs}`);
let chrome = null, ws = null;

try {
  // ---- 1. Signed out, over plain HTTPS: the server's HTML, the old addresses, the preview service ----
  const text = html => html.replace(/<[^>]+>/g, ' ').replace(/&[a-z0-9#]+;/gi, ' ').replace(/\s+/g, ' ').trim();
  const serverHtml = {};
  for (const path of PUBLIC_PAGES) {
    const r = await fetch(origin + path, { redirect: 'manual' });
    const html = await r.text();
    const header = /<header class="site-header"[^>]*>([\s\S]*?)<\/header>/.exec(html);
    const mainTag = /<main id="main-content"[^>]*>/.exec(html);
    const main = /<main id="main-content"[^>]*>([\s\S]*?)<\/main>/.exec(html);
    const h1 = main && /<h1[^>]*>([\s\S]*?)<\/h1>/.exec(main[1]);
    serverHtml[path] = { status: r.status, headerWithWordmark: !!header && text(header[1]).includes('Gay I Club'), h1: h1 ? text(h1[1]) : null,
      mainTextChars: main ? text(main[1]).length : 0, mainBusy: !!mainTag && /aria-busy="true"/.test(mainTag[0]), signingInSpinner: html.includes('Signing you in') };
  }
  expect('signed-out-server-html-has-header-and-content', Object.values(serverHtml).every(p => p.status === 200 && p.headerWithWordmark && p.h1 && p.mainTextChars > 100 && !p.mainBusy && !p.signingInSpinner), serverHtml);
  const where = async (path, init = {}) => {
    const r = await fetch(origin + path, { redirect: 'manual', ...init });
    const location = r.headers.get('location');
    const to = location ? new URL(location, origin) : null;
    return { status: r.status, location: to ? `${to.origin === origin ? '' : to.origin}${to.pathname}${to.search}` : null };
  };
  const oldPages = {};
  for (const path of ['/chat', '/chat/general', '/feed', '/feed/old-id', '/announcements', '/announcements/old-id']) oldPages[path] = await where(path);
  expect('signed-out-old-addresses-redirect-to-show-and-tell', Object.entries(oldPages).every(([path, r]) => r.status === 307
    && r.location === (path.startsWith('/announcements') ? '/show-and-tell?filter=announcements' : '/show-and-tell')), oldPages);
  const previewSignedOut = await fetch(`${origin}/api/link-preview?url=${encodeURIComponent(FAST_PAGE)}`);
  expect('signed-out-preview-service-401', previewSignedOut.status === 401, { status: previewSignedOut.status, cacheControl: previewSignedOut.headers.get('cache-control') });

  // ---- Temporary accounts ----
  for (const uid of TEST_UIDS) {
    const user = await auth.createUser({ uid });
    expect('temp-account-created-without-email', !user.email && !user.phoneNumber && !user.displayName && user.providerData.length === 0,
      { uid, hasEmail: !!user.email, hasPhone: !!user.phoneNumber, hasDisplayName: !!user.displayName, signInProviders: user.providerData.length });
  }
  await db.collection('app_admins').doc(ORGANIZER).set({ user_id: ORGANIZER, created_at: Timestamp.now() });
  note('temp-organizer-marker-created', { doc: `app_admins/${ORGANIZER}` });

  // ---- Browser ----
  chrome = spawn(CHROME, ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run', '--no-default-browser-check',
    `--remote-debugging-port=${chromePort}`, `--user-data-dir=${profileDir}`, '--window-size=1280,2000', 'about:blank'], { stdio: 'ignore' });
  let targets = [];
  for (let i = 0; i < 60 && !targets.length; i++) { try { targets = (await (await fetch(`http://127.0.0.1:${chromePort}/json`)).json()).filter(t => t.type === 'page'); } catch { /* not ready */ } if (!targets.length) await sleep(250); }
  if (!targets.length) throw new Error('headless Chrome did not start');
  ws = new WebSocket(targets[0].webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
  let counter = 0; const pending = new Map(); const requests = new Map();
  const send = (method, params = {}) => new Promise((resolve, reject) => { const id = ++counter; pending.set(id, { resolve, reject }); ws.send(JSON.stringify({ id, method, params })); });
  // Response bodies kept: the preview service's answers for the test addresses (public page metadata)
  // and the reschedule dry run without its confirmation value. Nothing else is read.
  const keepBody = entry => (entry.path === '/api/link-preview' && TEST_ADDRESSES.includes(entry.rawAddress)) || entry.path === '/api/events/reschedule';
  const finish = async (requestId, entry) => {
    if (keepBody(entry) && entry.status) {
      try {
        const r = await send('Network.getResponseBody', { requestId });
        const body = JSON.parse(r.base64Encoded ? Buffer.from(r.body, 'base64').toString('utf8') : r.body);
        if (body && typeof body === 'object' && 'confirmation' in body) body.confirmation = body.confirmation ? `(omitted: a ${String(body.confirmation).length}-character confirmation value)` : body.confirmation;
        entry.body = body;
      } catch (e) { entry.bodyError = String(e.message).slice(0, 200); }
    }
    delete entry.rawAddress;
    summary.apiRequests.push(entry);
  };
  ws.onmessage = event => {
    const m = JSON.parse(event.data);
    if (m.id && pending.has(m.id)) { const { resolve, reject } = pending.get(m.id); pending.delete(m.id); if (m.error) reject(new Error(JSON.stringify(m.error))); else resolve(m.result); }
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') summary.console.push(redact({ type: 'console.error', page: summary.currentPage, text: m.params.args.map(a => a.value ?? a.description ?? '').join(' ').slice(0, 300) }));
    if (m.method === 'Runtime.exceptionThrown') summary.console.push(redact({ type: 'exception', page: summary.currentPage, text: String(m.params.exceptionDetails?.exception?.description ?? m.params.exceptionDetails?.text ?? '').slice(0, 300) }));
    // The reschedule filter: only a dry run without a confirmation value may reach the reschedule API.
    if (m.method === 'Fetch.requestPaused') {
      const { requestId, request } = m.params;
      let body = null; try { body = JSON.parse(request.postData ?? 'null'); } catch { body = null; }
      const dryRun = request.method === 'POST' && !!body && typeof body === 'object' && body.dry_run === true && !('confirmation' in body);
      summary.rescheduleFilter.push({ at: new Date().toISOString(), page: summary.currentPage, method: request.method, dryRun, fields: body && typeof body === 'object' ? Object.keys(body).sort() : null, action: dryRun ? 'let through' : 'failed in the browser' });
      if (dryRun) send('Fetch.continueRequest', { requestId }).catch(() => {});
      else { ok = false; send('Fetch.failRequest', { requestId, errorReason: 'BlockedByClient' }).catch(() => {}); }
    }
    if (m.method === 'Network.requestWillBeSent') {
      const url = new URL(m.params.request.url);
      if (url.origin === origin && url.pathname.startsWith('/api/')) {
        const raw = url.pathname === '/api/link-preview' ? url.searchParams.get('url') : null;
        requests.set(m.params.requestId, { method: m.params.request.method, path: url.pathname, page: summary.currentPage, sentAt: new Date().toISOString(), startedTs: m.params.timestamp,
          ...(url.pathname === '/api/link-preview' ? { address: addressLabel(raw), rawAddress: raw } : {}) });
      }
    }
    if (m.method === 'Network.responseReceived' && requests.has(m.params.requestId)) requests.get(m.params.requestId).status = m.params.response.status;
    if (m.method === 'Network.loadingFinished' && requests.has(m.params.requestId)) {
      const entry = requests.get(m.params.requestId); requests.delete(m.params.requestId);
      entry.durationMs = Math.round((m.params.timestamp - entry.startedTs) * 1000); delete entry.startedTs;
      finish(m.params.requestId, entry);
    }
    if (m.method === 'Network.loadingFailed' && requests.has(m.params.requestId)) {
      const entry = requests.get(m.params.requestId); requests.delete(m.params.requestId);
      entry.failed = m.params.errorText; entry.durationMs = Math.round((m.params.timestamp - entry.startedTs) * 1000); delete entry.startedTs; delete entry.rawAddress;
      summary.apiRequests.push(entry);
    }
  };
  const evaluate = async expression => { const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 300)); return r.result.value; };
  const waitFor = async (expression, timeoutMs) => { const t0 = Date.now(); while (Date.now() - t0 < timeoutMs) { try { if (await evaluate(expression)) return true; } catch { /* navigation in flight */ } await sleep(300); } return false; };
  const must = async (step, expression, timeoutMs) => { if (!(await waitFor(expression, timeoutMs))) throw new Error(`${step}: timed out after ${timeoutMs} ms`); };
  const navigate = async path => { summary.currentPage = path; await send('Page.navigate', { url: origin + path }); await sleep(500); };
  // The Firestore client can stall a stream in headless Chrome; one reload gives it a fresh connection (the earlier checks do the same).
  const open = async (path, ready, timeoutMs = 45000) => {
    await navigate(path);
    if (await waitFor(ready, timeoutMs)) { await sleep(800); return true; }
    note('reload', { path });
    await navigate(path);
    const arrived = await waitFor(ready, timeoutMs);
    await sleep(800);
    return arrived;
  };
  // Opens a page and watches for something that must not appear while it loads and for 2 s after.
  const openWatching = async (path, ready, unwanted, timeoutMs = 45000) => {
    await navigate(path);
    let seen = false, arrived = false; const t0 = Date.now();
    while (Date.now() - t0 < timeoutMs) { try { if (await evaluate(unwanted)) seen = true; if (await evaluate(ready)) { arrived = true; break; } } catch { /* navigation in flight */ } await sleep(150); }
    const t1 = Date.now(); while (Date.now() - t1 < 2000) { try { if (await evaluate(unwanted)) seen = true; } catch { /* navigation in flight */ } await sleep(150); }
    return { arrived, unwantedSeen: seen };
  };
  const q = JSON.stringify;
  const article = id => `document.querySelector('article[data-post-id=${q(id)}]')`;
  const articleWithTitle = title => `[...document.querySelectorAll('article[data-post-id]')].find(a => a.querySelector('h1, h2, h3')?.textContent.trim() === ${q(title)})`;
  const labelled = (label, scope = 'document') => `(l => l ? (document.getElementById(l.htmlFor) || l.querySelector('input, textarea')) : null)([...${scope}.querySelectorAll('label')].find(l => l.textContent.replace(/\\s+/g, ' ').trim() === ${q(label)}))`;
  const fillEl = (expression, value) => evaluate(`(() => { const el = ${expression}; if (!el) throw new Error('no such field'); el.focus(); Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value').set.call(el, ${q(value)}); el.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
  const fill = (selector, value, scope = 'document') => fillEl(`${scope}.querySelector(${q(selector)})`, value);
  const buttonByText = (label, scope = 'document') => `[...${scope}.querySelectorAll('button')].find(b => b.textContent.replace(/\\s+/g, ' ').trim() === ${q(label)})`;
  const click = async (expression, what) => { if (!(await evaluate(`(() => { const el = ${expression}; if (!el || el.disabled) return false; el.click(); return true; })()`))) throw new Error(`nothing to click for ${what}`); await sleep(200); };
  const cardOf = expression => evaluate(`(p => p ? { kind: p.getAttribute('data-link-preview'), href: p.getAttribute('href'), target: p.getAttribute('target'), rel: p.getAttribute('rel'), picture: !!p.querySelector('img[src^="blob:"]') } : null)(${expression})`);
  // Only the test accounts' own content and the dry-run notice are captured, never a real member's post, name or answer.
  const shotOf = async (name, expression) => {
    const box = await evaluate(`(() => { const el = ${expression}; el.scrollIntoView({ block: 'center', behavior: 'instant' }); const r = el.getBoundingClientRect(); return { x: Math.max(0, r.left + window.scrollX - 8), y: Math.max(0, r.top + window.scrollY - 8), width: r.width + 16, height: r.height + 16 }; })()`);
    await sleep(900);
    const r = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true, clip: { ...box, scale: 1 } });
    writeFileSync(join(outDir, `${name}.png`), Buffer.from(r.data, 'base64'));
    note('screenshot', { name: `${name}.png` });
  };
  const sessionCookie = async () => (await send('Network.getCookies', { urls: [origin] })).cookies.find(c => c.name === '__session') ?? null;
  // Runs code with the page's own signed-in Firebase Auth user (persisted by the sign-in below) as `user`.
  const asUser = async (key, body) => {
    const code = `
      import { initializeApp, getApps, getApp } from '${SDK}/firebase-app.js';
      import { getAuth } from '${SDK}/firebase-auth.js';
      try {
        const auth = getAuth(getApps().length ? getApp() : initializeApp(${q(firebaseConfig)}));
        await auth.authStateReady();
        const user = auth.currentUser;
        if (!user) throw new Error('no signed-in user in this page');
        window.__check[${q(key)}] = { ok: true, value: await (async () => { ${body} })() };
      } catch (e) { window.__check[${q(key)}] = { ok: false, error: String((e && e.message) || e) }; }`;
    await evaluate(`(() => { window.__check = window.__check || {}; delete window.__check[${q(key)}]; const s = document.createElement('script'); s.type = 'module'; s.textContent = ${q(code)}; document.head.appendChild(s); return true; })()`);
    await must(`page script ${key}`, `!!(window.__check && window.__check[${q(key)}])`, 30000);
    return evaluate(`window.__check[${q(key)}]`);
  };
  const signIn = async uid => {
    const customToken = await auth.createCustomToken(uid);
    await open('/', `document.readyState === 'complete'`);
    const code = `
      import { initializeApp } from '${SDK}/firebase-app.js';
      import { getAuth, signInWithCustomToken } from '${SDK}/firebase-auth.js';
      try {
        const auth = getAuth(initializeApp(${q(firebaseConfig)}));
        const cred = await signInWithCustomToken(auth, ${q(customToken)});
        const r = await fetch('/api/auth/session', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ idToken: await cred.user.getIdToken() }) });
        window.__signIn = { ok: true, uid: cred.user.uid, hasEmail: !!cred.user.email, sessionStatus: r.status, sessionBody: await r.json().catch(() => null) };
      } catch (e) { window.__signIn = { ok: false, error: String((e && e.message) || e) }; }`;
    await evaluate(`(() => { window.__signIn = null; const s = document.createElement('script'); s.type = 'module'; s.textContent = ${q(code)}; document.head.appendChild(s); return true; })()`);
    await must('sign-in', 'window.__signIn !== null', 30000);
    const result = await evaluate('window.__signIn');
    const cookie = await sessionCookie();
    let profile = null;
    for (let i = 0; i < 20 && !profile; i++) { const snap = await db.collection('user_profiles').doc(uid).get(); if (snap.exists) profile = snap.data(); else await sleep(500); }
    expect('signed-in-with-session-cookie-and-a-new-profile-that-needs-a-name', result?.ok && result.uid === uid && !result.hasEmail && result.sessionStatus === 200 && result.sessionBody?.ok === true && !!cookie
      && profile?.name_step === 'required' && !profile?.full_name,
      { uid, signIn: result, sessionCookie: cookie ? { present: true, httpOnly: cookie.httpOnly, secure: cookie.secure } : { present: false }, profile: profile && { name_step: profile.name_step ?? null, hasName: !!profile.full_name, hasEmail: !!profile.email } });
  };
  // Leave the site first, so no open page writes its signed-in user back after the clear.
  const signOut = async () => { summary.currentPage = null; await send('Page.navigate', { url: 'about:blank' }); await sleep(800); await send('Network.clearBrowserCookies'); await send('Storage.clearDataForOrigin', { origin, storageTypes: 'all' }); };
  const streamReady = `!document.body.innerText.includes('Loading Show and tell') && !!document.querySelector('button[aria-label="Write it here"], input[aria-label="Post title"]')`;
  const nameStepShown = `[...document.querySelectorAll('h1')].some(h => h.textContent.trim() === 'What should we call you?')`;
  const nameForm = `[...document.querySelectorAll('form')].find(f => [...f.querySelectorAll('h1')].some(h => h.textContent.trim() === 'What should we call you?'))`;
  // The display-name step on `path`: it must show, offer no skip for a new account, save, and give way to the page.
  const completeNameStep = async (uid, path, readyAfter, shot) => {
    const shown = await open(path, nameStepShown);
    const form = shown ? await evaluate(`(f => f ? { field: !!${labelled('Display name', 'f')}, prefilled: ${labelled('Display name', 'f')}?.value ?? null, save: !!${buttonByText('Save and continue', 'f')}, skip: !!${buttonByText('Skip for now', 'f')} } : null)(${nameForm})`) : null;
    if (!form?.field) throw new Error(`display-name step did not show on ${path} for ${uid}`);
    await fillEl(labelled('Display name', nameForm), NAMES[uid]);
    if (shot) await shotOf(shot, `document.querySelector('main .card-elevated')`);
    await click(buttonByText('Save and continue', nameForm), 'Save and continue');
    let gone = await waitFor(`!(${nameStepShown}) && (${readyAfter})`, 45000);
    // A stalled Firestore stream in headless Chrome gets one reload, as in open(); recorded when used.
    const reloadNeeded = !gone;
    if (reloadNeeded) { note('reload', { path, after: 'display-name step' }); gone = await open(path, `!(${nameStepShown}) && (${readyAfter})`); }
    const saved = (await db.collection('user_profiles').doc(uid).get()).data() ?? {};
    expect('display-name-step-appears-and-saves', shown && form.save && !form.skip && form.prefilled === '' && gone && saved.full_name === NAMES[uid] && saved.name_step === 'complete',
      { uid, path, form, pageShownAfterSaving: gone, reloadNeeded, stored: { full_name: saved.full_name ?? null, name_step: saved.name_step ?? null } });
  };

  await send('Page.enable'); await send('Runtime.enable'); await send('Network.enable'); await send('DOM.enable');
  await send('Fetch.enable', { patterns: [{ urlPattern: `${origin}/api/events/reschedule*`, requestStage: 'Request' }] });
  await send('Emulation.setFocusEmulationEnabled', { enabled: true });
  await send('Emulation.setTimezoneOverride', { timezoneId: NEW_YORK });
  await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 2000, deviceScaleFactor: 1, mobile: false });

  // ---- 1b. Signed out, in the browser: header and content after loading; the privacy date ----
  const loaded = {};
  for (const path of PUBLIC_PAGES) {
    const arrived = await open(path, `document.readyState === 'complete' && !!document.querySelector('main#main-content h1')`);
    await sleep(1500); // let sign-in settle as signed out
    loaded[path] = { arrived, ...(await evaluate(`(() => { const h = document.querySelector('header.site-header'); const main = document.querySelector('main#main-content');
      return { headerWithWordmark: !!h && h.textContent.includes('Gay I Club'), nav: h ? [...h.querySelectorAll('nav a')].map(a => a.textContent.trim()).filter(Boolean) : [],
        h1: main?.querySelector('h1')?.textContent.trim() ?? null, mainTextChars: (main?.textContent ?? '').replace(/\\s+/g, ' ').trim().length,
        mainBusy: main?.getAttribute('aria-busy') ?? null, signingInSpinner: document.body.textContent.includes('Signing you in'),
        effective: [...document.querySelectorAll('.eyebrow')].map(e => (e.textContent.match(/Effective (\\d{4}-\\d{2}-\\d{2})/) || [])[1]).filter(Boolean) }; })()`)) };
  }
  expect('signed-out-pages-show-header-and-content', Object.values(loaded).every(p => p.arrived && p.headerWithWordmark && p.h1 && p.mainTextChars > 100 && p.mainBusy !== 'true' && !p.signingInSpinner), loaded);
  const releaseDayInNewYork = newYorkDate(new Date(releaseFinished));
  expect('privacy-page-date-is-the-release-date-in-new-york', same(loaded['/privacy-policy'].effective, [releaseDayInNewYork]),
    { privacyEffective: loaded['/privacy-policy'].effective, rolloutFinishedAt: releaseFinished, releaseDayInNewYork });

  // ---- 2. The member: the display-name step, once; the three profile fields ----
  await signIn(MEMBER);
  await completeNameStep(MEMBER, '/show-and-tell', streamReady, 'live-1-display-name-step');
  const streamAgain = await openWatching('/show-and-tell', streamReady, nameStepShown);
  const profileReady = `!!document.getElementById('working-on') && !!document.getElementById('links') && (${labelled('Display name')})?.value === ${q(NAMES[MEMBER])}`;
  const profilePage = await openWatching('/profile', profileReady, nameStepShown);
  expect('display-name-step-does-not-appear-again', streamAgain.arrived && !streamAgain.unwantedSeen && profilePage.arrived && !profilePage.unwantedSeen, { showAndTell: streamAgain, profile: profilePage });
  await fillEl(`document.getElementById('working-on')`, PROFILE.workingOn);
  await fillEl(labelled('Tools I use'), PROFILE.tools);
  await fillEl(`document.getElementById('links')`, PROFILE.links);
  await click(buttonByText('Save Profile'), 'Save Profile');
  const profileSaved = await waitFor(`document.body.textContent.includes('Profile saved.')`, 20000);
  const storedProfile = (await db.collection('user_profiles').doc(MEMBER).get()).data() ?? {};
  expect('profile-fields-save', profileSaved && storedProfile.working_on === PROFILE.workingOn && storedProfile.tools === PROFILE.tools && storedProfile.links === PROFILE.links
    && storedProfile.full_name === NAMES[MEMBER] && storedProfile.name_step === 'complete' && !storedProfile.email,
    { savedMessage: profileSaved, stored: { working_on: storedProfile.working_on ?? null, tools: storedProfile.tools ?? null, links: storedProfile.links ?? null, full_name: storedProfile.full_name ?? null, name_step: storedProfile.name_step ?? null, email: storedProfile.email ?? null } });

  // ---- 3. Show and tell ----
  const existing = (await db.collection('posts').select().get()).docs.map(d => d.id);
  const streamArrived = await open('/show-and-tell', `${streamReady} && document.querySelectorAll('article[data-post-id]').length >= ${existing.length}`);
  const shownIds = await evaluate(`[...document.querySelectorAll('article[data-post-id]')].map(a => a.getAttribute('data-post-id'))`);
  expect('member-sees-every-existing-post', streamArrived && existing.every(id => shownIds.includes(id)) && shownIds.length === existing.length,
    { existingPosts: existing.length, cardsShown: shownIds.length, existingIdsSha256: sha256([...existing].sort().join('\n')) });
  const composer = `document.querySelector('input[aria-label="Post title"]').closest('.card')`;
  const previewRequests = address => summary.apiRequests.filter(r => r.path === '/api/link-preview' && r.address === address);
  const waitForRequests = async (address, n, timeoutMs) => { const t0 = Date.now(); while (previewRequests(address).length < n && Date.now() - t0 < timeoutMs) await sleep(250); return previewRequests(address).length >= n; };

  // 3a. A fast link: its preview card fills in.
  await click(`document.querySelector('button[aria-label="Share a link"]')`, 'Share a link');
  await must('link-field', `!!document.querySelector('input[aria-label="Link"]')`, 10000);
  await fill('input[aria-label="Link"]', FAST_PAGE);
  await evaluate(`document.querySelector('input[aria-label="Post title"]').focus(); true`); // leaving the link field asks for its preview
  const fastComposerCard = await waitFor(`!!${composer}.querySelector('[data-link-preview="card"]') && document.querySelector('input[aria-label="Post title"]').value.trim().length > 0`, 30000);
  await waitFor(`!!${composer}.querySelector('[data-link-preview="card"] img[src^="blob:"]')`, 10000);
  const fastComposer = await cardOf(`${composer}.querySelector('[data-link-preview]')`);
  await waitForRequests(FAST_PAGE, 1, 10000);
  await fill('input[aria-label="Post title"]', FAST_TITLE);
  await fill('textarea[aria-label="Post text"]', 'A temporary post from the release check: a link that answers quickly. It will be removed in a few minutes.');
  await click(buttonByText('Post', composer), 'Post');
  await must('fast-link-post', `!document.querySelector('input[aria-label="Link"]') && !!${articleWithTitle(FAST_TITLE)}`, 30000);
  const fastId = await evaluate(`${articleWithTitle(FAST_TITLE)}.getAttribute('data-post-id')`);
  createdPostIds.add(fastId);
  await waitFor(`${article(fastId)}.querySelector('[data-link-preview]')?.getAttribute('data-link-preview') === 'card'`, 30000);
  const fastPosted = await cardOf(`${article(fastId)}.querySelector('[data-link-preview]')`);
  const fastRequest = previewRequests(FAST_PAGE)[0] ?? null;
  expect('fast-link-shows-its-preview-card', fastComposerCard && fastComposer?.kind === 'card' && fastPosted?.kind === 'card' && fastPosted.href === FAST_PAGE
    && fastPosted.target === '_blank' && /noopener/.test(fastPosted.rel) && /noreferrer/.test(fastPosted.rel) && fastRequest?.status === 200 && !!fastRequest.body?.preview,
    { composer: fastComposer, posted: fastPosted, request: fastRequest && { status: fastRequest.status, durationMs: fastRequest.durationMs, title: fastRequest.body?.preview?.title ?? null, picture: !!fastRequest.body?.preview?.imagePath } });
  await shotOf('live-2-fast-link-post', article(fastId));

  // 3b. A deliberately slow address: the composer waits for the deadline, then keeps a plain link.
  summary.slowFirstAskedAtMs = Date.now();
  const control = (async () => { // the same address, opened directly from this machine, for comparison
    const t0 = Date.now();
    try { const r = await fetch(SLOW_PAGE, { redirect: 'follow', signal: AbortSignal.timeout(60000) }); await r.arrayBuffer(); return { status: r.status, ms: Date.now() - t0, finalHost: new URL(r.url).host }; }
    catch (e) { return { error: String(e.message).slice(0, 120), ms: Date.now() - t0 }; }
  })();
  await click(`document.querySelector('button[aria-label="Share a link"]')`, 'Share a link (slow)');
  await must('link-field-again', `!!document.querySelector('input[aria-label="Link"]')`, 10000);
  await fill('input[aria-label="Link"]', SLOW_PAGE);
  await evaluate(`document.querySelector('input[aria-label="Post title"]').focus(); true`);
  const spinnerSeen = await waitFor(`!!document.querySelector('[aria-label="Loading preview"]')`, 5000);
  const plainWhileWaiting = await cardOf(`${composer}.querySelector('[data-link-preview]')`);
  const waitStarted = Date.now();
  const spinnerGone = await waitFor(`!document.querySelector('[aria-label="Loading preview"]')`, 40000);
  const spinnerVisibleMs = Date.now() - waitStarted;
  const slowComposer = await cardOf(`${composer}.querySelector('[data-link-preview]')`);
  await waitForRequests(SLOW_PAGE, 1, 10000);
  const slowComposerRequest = previewRequests(SLOW_PAGE)[0] ?? null;
  const titleAfterSlowPreview = await evaluate(`document.querySelector('input[aria-label="Post title"]').value`);
  await fill('input[aria-label="Post title"]', SLOW_TITLE);
  await fill('textarea[aria-label="Post text"]', 'A temporary post from the release check: this address answers slowly on purpose, so it shows as a plain link. It will be removed in a few minutes.');
  await click(buttonByText('Post', composer), 'Post (slow)');
  await must('slow-link-post', `!document.querySelector('input[aria-label="Link"]') && !!${articleWithTitle(SLOW_TITLE)}`, 30000);
  const slowId = await evaluate(`${articleWithTitle(SLOW_TITLE)}.getAttribute('data-post-id')`);
  createdPostIds.add(slowId);
  const slowPostedWhileWaiting = await cardOf(`${article(slowId)}.querySelector('[data-link-preview]')`);
  const streamRequestArrived = await waitForRequests(SLOW_PAGE, 2, 40000); // the posted card asks for its own preview
  await sleep(500);
  const slowPosted = await cardOf(`${article(slowId)}.querySelector('[data-link-preview]')`);
  const slowStreamRequest = previewRequests(SLOW_PAGE)[1] ?? null;
  const controlResult = await control;
  const withinDeadline = r => !!r && r.status === 200 && same(r.body, { preview: null }) && r.durationMs >= PREVIEW_DEADLINE_MS && r.durationMs < PREVIEW_DEADLINE_MS + ROUND_TRIP_ALLOWANCE_MS;
  expect('slow-link-falls-back-to-a-plain-link-at-the-15-second-deadline', spinnerSeen && plainWhileWaiting?.kind === 'plain' && spinnerGone && slowComposer?.kind === 'plain' && slowComposer.href === SLOW_PAGE
    && withinDeadline(slowComposerRequest) && streamRequestArrived && withinDeadline(slowStreamRequest)
    && slowPosted?.kind === 'plain' && slowPosted.href === SLOW_PAGE && slowPosted.target === '_blank' && /noopener/.test(slowPosted.rel) && /noreferrer/.test(slowPosted.rel)
    && controlResult.ms > PREVIEW_DEADLINE_MS + ROUND_TRIP_ALLOWANCE_MS,
    { deadlineMs: PREVIEW_DEADLINE_MS, allowanceMs: ROUND_TRIP_ALLOWANCE_MS, fastLinkRoundTripMs: fastRequest?.durationMs ?? null,
      composer: { spinnerSeen, plainWhileWaiting, spinnerVisibleMs, after: slowComposer, titleFilledFromPreview: titleAfterSlowPreview !== '', request: slowComposerRequest },
      posted: { whileWaiting: slowPostedWhileWaiting, after: slowPosted, request: slowStreamRequest },
      sameAddressOpenedDirectly: controlResult });
  await shotOf('live-3-slow-link-post', article(slowId));

  // 3c. A photo post, a comment with a link, a reaction, and the photo viewer.
  await click(`document.querySelector('button[aria-label="Write it here"]')`, 'Write it here');
  await must('write-composer', `!!document.querySelector('textarea[aria-label="Post text"]') && !document.querySelector('input[aria-label="Link"]')`, 10000);
  await fill('input[aria-label="Post title"]', PHOTO_TITLE);
  await fill('textarea[aria-label="Post text"]', 'A temporary post from the release check, with a **test picture**. It will be removed in a few minutes.');
  const { root } = await send('DOM.getDocument', { depth: 1 });
  const { nodeId } = await send('DOM.querySelector', { nodeId: root.nodeId, selector: 'input[type=file]' });
  if (!nodeId) throw new Error('no file input in the composer');
  await send('DOM.setFileInputFiles', { nodeId, files: [photoFile] });
  await must('photo-thumbnail', `!!document.querySelector('ul[aria-label="Pictures"] img[alt="Picture 1: release-check.png"]')`, 20000);
  await click(buttonByText('Post', composer), 'Post (photo)');
  await must('photo-post', `!document.querySelector('textarea[aria-label="Post text"]') && !!${articleWithTitle(PHOTO_TITLE)}`, 45000);
  const photoId = await evaluate(`${articleWithTitle(PHOTO_TITLE)}.getAttribute('data-post-id')`);
  createdPostIds.add(photoId);
  const photoShown = await waitFor(`!!${article(photoId)}.querySelector('button[aria-label^="Open picture"] img[src^="blob:"]')`, 30000);
  const [files] = await bucket.getFiles({ prefix: `post-images/${MEMBER}/` });
  const stored = await Promise.all(files.map(async f => { const [bytes] = await f.download(); return { name: f.name, contentType: f.metadata.contentType, size: Number(f.metadata.size), containsMarker: bytes.includes(Buffer.from(MARKER, 'latin1')) }; }));
  expect('photo-post-shows-its-photo', photoShown && stored.length === 1 && stored[0].name === `post-images/${MEMBER}/${photoId}/1` && stored[0].contentType === 'image/png' && !stored[0].containsMarker,
    { id: photoId, files: stored, uploadedBytes: photo.length });

  await click(buttonByText('0 comments', article(photoId)), '0 comments');
  await must('comment-box', `!!${article(photoId)}.querySelector('textarea[aria-label="Write a comment"]')`, 15000);
  await fill('textarea[aria-label="Write a comment"]', `A test comment from the release check: ${COMMENT_LINK}`, article(photoId));
  await click(buttonByText('Reply', article(photoId)), 'Reply');
  const commentShown = await waitFor(`!!${article(photoId)}.querySelector('.rich-text a[href=${q(COMMENT_LINK)}]')`, 20000);
  await click(`${article(photoId)}.querySelector('button[aria-label="Add reaction"]')`, 'Add reaction');
  await click(`${article(photoId)}.querySelector('button[aria-label="React with thumbs up"]')`, 'React with thumbs up');
  const reacted = await waitFor(`[...${article(photoId)}.querySelectorAll('button[aria-pressed="true"]')].some(b => b.textContent.replace(/\\s+/g, ' ').trim() === '👍 1')`, 10000);
  await sleep(1500);
  const storedComments = (await db.collection('post_comments').where('post_id', '==', photoId).get()).docs.map(d => d.data());
  const storedReactions = (await db.collection('post_reactions').where('post_id', '==', photoId).get()).docs.map(d => d.id);
  expect('comment-and-reaction-saved', commentShown && reacted && storedComments.length === 1 && storedComments[0].author_user_id === MEMBER && storedReactions.length === 1 && storedReactions[0] === `${photoId}_${MEMBER}_👍`,
    { commentShown, reacted, comments: storedComments.length, reactions: storedReactions });
  await shotOf('live-4-photo-post-with-comment', article(photoId));

  const openButton = `${article(photoId)}.querySelector('button[aria-label^="Open picture"]')`;
  const dialog = `document.querySelector('[role="dialog"][aria-modal="true"]')`;
  const viewerLoaded = `(d => !!d && !!d.querySelector('img') && d.querySelector('img').complete && d.querySelector('img').naturalWidth > 0)(${dialog})`;
  await click(openButton, 'Open picture');
  const viewerShown = await waitFor(viewerLoaded, 15000);
  const viewer = viewerShown ? await evaluate(`(d => ({ label: d.getAttribute('aria-label'), natural: [d.querySelector('img').naturalWidth, d.querySelector('img').naturalHeight], focus: document.activeElement?.getAttribute('aria-label') ?? null }))(${dialog})`) : null;
  if (viewerShown) await shotOf('live-5-photo-viewer', `${dialog}.querySelector('img')`);
  const key = type => send('Input.dispatchKeyEvent', { type, key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27, nativeVirtualKeyCode: 27 });
  await key('keyDown'); await key('keyUp');
  const closedByEscape = await waitFor(`!${dialog}`, 5000);
  await click(openButton, 'Open picture again');
  const reopened = await waitFor(viewerLoaded, 15000);
  if (reopened) await click(`${dialog}.querySelector('button[aria-label="Close"]')`, 'Close');
  const closedByButton = reopened && await waitFor(`!${dialog}`, 5000);
  expect('photo-opens-full-size-and-closes', viewerShown && same(viewer?.natural, PHOTO_SIZE) && viewer?.focus === 'Close' && closedByEscape && reopened && closedByButton,
    { viewer, closedByEscape, reopened, closedByButton });

  // 3d. The member deletes the three test posts.
  await evaluate('window.confirm = () => true; true');
  const deleted = {};
  for (const id of [fastId, slowId, photoId]) {
    await click(`${article(id)}.querySelector('button[aria-label="Delete post"]')`, 'Delete post');
    deleted[id] = await waitFor(`!${article(id)}`, 20000) && !(await db.collection('posts').doc(id).get()).exists;
  }
  let pictureGone = false;
  for (let i = 0; i < 20 && !pictureGone; i++) { pictureGone = !(await bucket.file(`post-images/${MEMBER}/${photoId}/1`).exists())[0]; if (!pictureGone) await sleep(500); }
  expect('member-deletes-the-test-posts', Object.values(deleted).every(Boolean) && pictureGone, { deleted, pictureGone });

  // ---- 4. A second member: the first member's profile; no reschedule control; the organizer APIs refuse ----
  if (!meetingBefore) throw new Error('there is no upcoming meeting to preview a reschedule for');
  // The finished states of the RSVP page (components/NextMeetingRsvps.tsx); loading has none.
  const rsvpStates = ['attendees', 'zero-rsvps', 'no-upcoming-meeting', 'error', 'forbidden'].map(s => `[data-state="${s}"]`).join(', ');
  const rsvpsReady = `!!document.querySelector(${q(rsvpStates)})`;
  await signOut();
  await signIn(VIEWER);
  const memberPageReady = `[...document.querySelectorAll('h1')].some(h => h.textContent.trim() === ${q(NAMES[MEMBER])}) && [...document.querySelectorAll('h2')].some(h => h.textContent.trim() === 'Links')`;
  await completeNameStep(VIEWER, `/community/${MEMBER}`, memberPageReady, null);
  const memberPage = await openWatching(`/community/${MEMBER}`, memberPageReady, nameStepShown);
  const shownProfile = memberPage.arrived ? await evaluate(`(() => { const section = title => [...document.querySelectorAll('section')].find(s => s.querySelector('h2')?.textContent.trim() === title);
    const w = section('What I am working on'), t = section('Tools I use'), l = section('Links');
    return { name: [...document.querySelectorAll('h1')].map(h => h.textContent.trim()).find(x => x === ${q(NAMES[MEMBER])}) ?? null,
      workingOn: w?.querySelector('p')?.textContent ?? null, tools: t?.querySelector('p')?.textContent ?? null,
      links: l ? [...l.querySelectorAll('li a')].map(a => ({ href: a.getAttribute('href'), text: a.textContent, target: a.getAttribute('target'), rel: a.getAttribute('rel') })) : null }; })()`) : null;
  expect('another-member-sees-the-name-and-profile-fields', memberPage.arrived && !memberPage.unwantedSeen && shownProfile?.name === NAMES[MEMBER] && shownProfile.workingOn === PROFILE.workingOn && shownProfile.tools === PROFILE.tools
    && same(shownProfile.links?.map(a => a.href), PROFILE_LINKS) && shownProfile.links.every(a => a.target === '_blank' && /noopener/.test(a.rel)),
    { nameStepAgain: memberPage.unwantedSeen, shown: shownProfile });
  if (memberPage.arrived) await shotOf('live-6-profile-seen-by-another-member', `[...document.querySelectorAll('section')].find(s => s.querySelector('h2')?.textContent.trim() === 'What I am working on').parentElement`);

  const viewerRsvps = await open('/events/rsvps', rsvpsReady);
  await sleep(1500);
  const viewerView = await evaluate(`({ state: document.querySelector(${q(rsvpStates)})?.getAttribute('data-state') ?? null, organizersOnly: document.querySelector('[data-state="forbidden"]')?.textContent.includes('Organizers only') ?? false, rescheduleControl: !!${buttonByText('Reschedule meeting')} || !!document.getElementById('reschedule-title') })`);
  const dryRunBody = (() => {
    const at = new Date(Date.parse(meetingBefore.startsAt) + 7 * 24 * 3600 * 1000);
    const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: NEW_YORK, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(at).map(p => [p.type, p.value]));
    return { event_id: meetingBefore.id, date: `${parts.year}-${parts.month}-${parts.day}`, time: `${parts.hour}:${parts.minute}`, location: meetingBefore.location, note: '', dry_run: true };
  })();
  const viewerApi = await asUser('viewer-api', `
    const headers = { Authorization: 'Bearer ' + await user.getIdToken() };
    const attendees = await fetch('/api/events/attendees', { headers, cache: 'no-store' });
    const reschedule = await fetch('/api/events/reschedule', { method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, cache: 'no-store', body: ${q(JSON.stringify(dryRunBody))} });
    return { attendees: attendees.status, reschedule: reschedule.status, rescheduleError: (await reschedule.json().catch(() => ({}))).error ?? null };`);
  expect('member-sees-no-reschedule-control-and-is-refused', viewerRsvps && viewerView.state === 'forbidden' && viewerView.organizersOnly && !viewerView.rescheduleControl
    && viewerApi.ok && viewerApi.value.attendees === 403 && viewerApi.value.reschedule === 403, { page: viewerView, api: viewerApi });

  // ---- 5. The organizer: the reschedule control and its dry-run preview, never confirmed ----
  await signOut();
  await signIn(ORGANIZER);
  await completeNameStep(ORGANIZER, '/events/rsvps', rsvpsReady, null);
  const organizerState = await evaluate(`document.querySelector(${q(rsvpStates)})?.getAttribute('data-state') ?? null`);
  const rescheduleButton = buttonByText('Reschedule meeting');
  const organizerSeesControl = await waitFor(`!!${rescheduleButton}`, 10000);
  expect('organizer-sees-the-reschedule-control', ['attendees', 'zero-rsvps'].includes(organizerState) && organizerSeesControl, { state: organizerState, control: organizerSeesControl });
  const panel = `document.querySelector('section[aria-labelledby="reschedule-title"]')`;
  await click(rescheduleButton, 'Reschedule meeting');
  await must('reschedule-form', `!!${panel} && !!${panel}.querySelector('input[name="date"]')`, 10000);
  const prefilled = await evaluate(`({ date: ${panel}.querySelector('input[name="date"]').value, time: ${panel}.querySelector('input[name="time"]').value, location: ${panel}.querySelector('input[name="location"]').value })`);
  await fillEl(`${panel}.querySelector('input[name="date"]')`, dryRunBody.date);
  await click(buttonByText('Preview notice', panel), 'Preview notice');
  const previewShown = await waitFor(`${panel}?.querySelector('#reschedule-title')?.textContent.trim() === 'Review the reschedule notice'`, 30000);
  const preview = previewShown ? await evaluate(`(p => ({ heading: p.querySelector('#reschedule-title').textContent.trim(), count: p.querySelector('strong')?.textContent.trim() ?? null,
    subject: p.querySelector('h3')?.textContent ?? null, text: p.querySelector('p.whitespace-pre-wrap')?.textContent ?? null,
    confirmButton: (b => b ? { label: b.textContent.replace(/\\s+/g, ' ').trim(), disabled: b.disabled } : null)([...p.querySelectorAll('button')].find(b => b.textContent.includes('Move meeting'))) }))(${panel})`) : null;
  await sleep(1000);
  const dryRun = summary.apiRequests.find(r => r.path === '/api/events/reschedule' && r.status === 200) ?? null;
  if (previewShown) await shotOf('live-7-reschedule-preview', panel);
  await click(buttonByText('Back to editing', panel), 'Back to editing');
  await must('back-to-editing', `${panel}?.querySelector('#reschedule-title')?.textContent.trim() === 'Reschedule meeting'`, 10000);
  await click(buttonByText('Cancel', panel), 'Cancel');
  const panelClosed = await waitFor(`!${panel} && !!${rescheduleButton}`, 10000);
  const n = dryRun?.body?.recipient_count;
  expect('reschedule-preview-shows-the-recipient-count-and-wording', previewShown && prefilled.date === new Intl.DateTimeFormat('en-CA', { timeZone: NEW_YORK, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(meetingBefore.startsAt))
    && Number.isInteger(n) && preview.count === `${n} eligible ${n === 1 ? 'member' : 'members'}` && dryRun.body.dry_run === true && dryRun.body.moved === false && dryRun.body.queued === 0
    && preview.subject === dryRun.body.subject && preview.text === dryRun.body.text && preview.subject === `Rescheduled: ${meetingBefore.title}`
    && preview.text.includes('has been rescheduled.') && preview.text.includes('Previously scheduled for') && preview.text.includes('Now meeting on')
    && preview.confirmButton?.label === `Move meeting and notify ${n} ${n === 1 ? 'member' : 'members'}` && panelClosed,
    { prefilled, previewedDate: dryRunBody.date, preview, response: dryRun && { status: dryRun.status, durationMs: dryRun.durationMs, body: dryRun.body }, confirmButtonPressed: false, panelClosedWithCancel: panelClosed });
  const meetingAfterPreview = await nextMeeting();
  const afterPreview = await counts();
  expect('next-meeting-kept-its-date-and-nothing-was-queued', same(meetingAfterPreview, meetingBefore) && afterPreview.meetingReschedules === before.meetingReschedules && same(afterPreview.mail, before.mail),
    { meetingBefore, meetingAfterPreview, reschedulesBefore: before.meetingReschedules, reschedulesAfter: afterPreview.meetingReschedules, mailBefore: before.mail, mailAfter: afterPreview.mail });

  summary.currentPage = null;
  const nonGet = summary.apiRequests.filter(r => r.method !== 'GET').map(r => ({ method: r.method, path: r.path, status: r.status ?? null, page: r.page }));
  const sessions = nonGet.filter(r => r.path === '/api/auth/session'), reschedules = nonGet.filter(r => r.path === '/api/events/reschedule');
  expect('only-site-writes-were-three-sign-ins-and-two-dry-runs', nonGet.length === 5 && sessions.length === 3 && sessions.every(r => r.status === 200)
    && same(reschedules.map(r => r.status).sort(), [200, 403]) && summary.rescheduleFilter.length === 2 && summary.rescheduleFilter.every(r => r.dryRun),
    { nonGetApiRequests: nonGet, rescheduleFilter: summary.rescheduleFilter });
  expect('no-page-logged-an-error', summary.console.length === 0, { errors: summary.console.length });
} catch (error) {
  ok = false;
  note('error', { message: String(error?.stack || error).slice(0, 800) });
} finally {
  try { ws?.close(); } catch { /* already closed */ }
  if (chrome) { chrome.kill('SIGTERM'); await sleep(1500); }
  rmSync(profileDir, { recursive: true, force: true }); // held the temporary accounts' tokens; scratch only
  // Nothing may be remembered for the slow address. Its own answer would have come about 21 s after it was
  // first asked for, so this looks at least 30 s after that.
  try {
    const wait = 30000 - (Date.now() - (summary.slowFirstAskedAtMs ?? 0));
    if (wait > 0 && summary.slowFirstAskedAtMs) await sleep(wait);
    const since = (await db.collection('link_previews').where('created_at', '>=', Timestamp.fromMillis(startedMs)).get()).docs
      .map(d => ({ key: d.id, address: addressLabel(d.get('url')), status: d.get('status') ?? null, picture: !!d.get('image_path') }));
    const slowKey = sha256(new URL(SLOW_PAGE).href);
    const slowDoc = (await db.collection('link_previews').doc(slowKey).get()).exists;
    if (summary.slowFirstAskedAtMs) expect('nothing-remembered-for-the-slow-address', !slowDoc && !since.some(p => p.address === SLOW_PAGE), { slowAddressCacheKey: slowKey, slowAddressCacheDocumentExists: slowDoc, secondsSinceFirstAsked: Math.round((Date.now() - summary.slowFirstAskedAtMs) / 1000), previewsWrittenSinceStart: since });
    else note('previews-written-since-start', { previewsWrittenSinceStart: since });
  } catch (error) { ok = false; note('previews-read-error', { message: String(error?.stack || error).slice(0, 600) }); }
  let removed = null;
  try { removed = await cleanup(); } catch (error) { ok = false; note('cleanup-error', { message: String(error?.stack || error).slice(0, 600) }); }
  note('removed', removed ?? {});
  try {
    const after = await counts();
    const accountsGone = (await Promise.all(TEST_UIDS.map(uid => auth.getUser(uid).then(() => false, e => e.code === 'auth/user-not-found')))).every(Boolean);
    expect('everything-the-check-made-is-gone-and-counts-match-the-start', accountsGone && same(after, before), { before, after, accountsGone, chromeProfileDeleted: !existsSync(profileDir) });
  } catch (error) { ok = false; note('after-counts-error', { message: String(error?.stack || error).slice(0, 600) }); }
  summary.finishedAt = new Date().toISOString();
  summary.ok = ok;
  delete summary.currentPage; delete summary.slowFirstAskedAtMs;
  writeFileSync(resultFile, JSON.stringify(redact(summary), null, 2) + '\n', 'utf8');
  console.log(ok ? 'ALL PASS' : 'FAILED');
  process.exit(ok ? 0 : 1);
}
