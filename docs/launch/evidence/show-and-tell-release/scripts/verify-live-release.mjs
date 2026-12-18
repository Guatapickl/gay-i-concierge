// Live check of gayiclub.com after the Show and tell release (Nexus task f60edb1b).
//
// Method of the earlier live checks (docs/launch/evidence/date-picking-organizer-rollout/scripts/
// verify-live-member.mjs): temporary Firebase Auth accounts with no email address, no phone number
// and no display name are made with the Admin SDK. Headless Chrome signs each one in on
// https://gayiclub.com with a custom token, using the official Firebase JS SDK at the version the
// site's lockfile pins (11.10.0, from www.gstatic.com, which the site's Content-Security-Policy
// allows), then posts the ID token to the site's own POST /api/auth/session. From then on every page
// and every write is the live site's own code. One account is a member; the other is made an
// organizer for the check with a temporary app_admins document.
//
// What it checks:
//   1. Signed out: the old addresses (/chat, /feed, /announcements) redirect to Show and tell, the
//      stream asks for sign-in, the preview service answers 401, and the posts, comments, reactions,
//      previews and pictures refuse direct reads.
//   2. The member sees every existing post in the stream, untitled ones leading with their text.
//   3. The member shares a link: the preview card with its picture fills in, the post shows its
//      title and a safe new-tab preview card.
//   4. The member writes a post with a photo (a PNG made here, carrying a text marker) and a web
//      address: the post shows its title, the photo, and the address as a safe new-tab link; the
//      stored file is a PNG with the marker removed; members can read it, nobody signed out can.
//   5. A comment with a web address and a reaction on that post; the post's own page; the member's
//      profile; the old addresses while signed in; no navigation link to a removed page.
//   6. The member deletes their link post; the organizer deletes the photo post, and its picture
//      goes with it (storage.rules asks Firestore whether the deleter is an organizer).
// Afterwards, whatever happened, everything the check made is removed with the Admin SDK (posts,
// comments, reactions, pictures, the previews of the test addresses and their picture copies, the
// app_admins document, the profiles the session route made, the accounts), and the counts are
// compared with the start. It sends no email. No token or cookie value is saved, and nothing about a
// real member is written: existing posts are recorded by count, a hash of their ids and the shape
// of their cards, never their text or authors; screenshots show only the test posts' cards.
//
// Usage: node verify-live-release.mjs --out <evidence dir> --work <scratch dir> [--chrome-port 9381]
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { crc32, deflateSync } from 'node:zlib';

const argv = process.argv.slice(2);
const opt = (name, fallback = null) => { const i = argv.indexOf(`--${name}`); return i >= 0 ? argv[i + 1] : fallback; };
const outDir = opt('out'), workDir = opt('work'), chromePort = Number(opt('chrome-port', '9381'));
if (!outDir || !workDir) throw new Error('--out and --work are required');
const resultFile = join(outDir, 'live-check.json');
if (existsSync(resultFile)) throw new Error(`${resultFile} exists; this check never overwrites evidence`);
mkdirSync(outDir, { recursive: true }); mkdirSync(join(workDir, 'files'), { recursive: true });

const PROJECT = 'gayiclub';
const BUCKET = 'gayiclub.firebasestorage.app'; // lib/firebase/bucket.ts for this project
const require = createRequire('/Volumes/Projects/gay-i-concierge/package.json');
const { initializeApp, cert } = require('firebase-admin/app');
const { getAuth } = require('firebase-admin/auth');
const { getFirestore, Timestamp } = require('firebase-admin/firestore');
const { getStorage } = require('firebase-admin/storage');
const admin = initializeApp({ credential: cert(require('/Volumes/Projects/gay-i-concierge/service-account.json')), projectId: PROJECT });
const auth = getAuth(admin), db = getFirestore(admin), bucket = getStorage(admin).bucket(BUCKET);

const origin = 'https://gayiclub.com';
// Public web config, as in apphosting.yaml.
const firebaseConfig = { apiKey: 'AIzaSyBHNWH7BsH3CkLidpkgoojOE-ArDfoOZIU', authDomain: 'gayiclub.firebaseapp.com', projectId: PROJECT, appId: '1:692568338842:web:431417ac41fa188e2a0a23' };
const SDK = 'https://www.gstatic.com/firebasejs/11.10.0';
const FIRESTORE_REST = `https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/documents`;
const STORAGE_REST = `https://firebasestorage.googleapis.com/v0/b/${BUCKET}/o`;

// Public pages the site's preview service opens during the check (as in build 5's emulator check).
const LINK_PAGE = 'https://github.com/firebase/firebase-js-sdk'; // offers a title, description and picture
const PLAIN_PAGE = 'https://www.rfc-editor.org/rfc/rfc9110.txt'; // plain text: nothing to preview
const COMMENT_LINK = 'https://firebase.google.com/docs/storage/security';
const TEST_ADDRESSES = [LINK_PAGE, PLAIN_PAGE, COMMENT_LINK];
const OLD_PREFIXES = ['/chat', '/feed', '/announcements'];

const startedMs = Date.now();
const MEMBER = `qa-release-member-${startedMs}`, ORGANIZER = `qa-release-organizer-${startedMs}`;
const TEST_UIDS = [MEMBER, ORGANIZER];
const LINK_TITLE = 'Release check: a shared link (test post, removed in a few minutes)';
const PHOTO_TITLE = 'Release check: a photo post (test post, removed in a few minutes)';
const createdPostIds = new Set();

const summary = { origin, accounts: { member: MEMBER, organizer: ORGANIZER }, startedAt: new Date(startedMs).toISOString(), steps: [], console: [], apiRequests: [], previewResponses: [] };
let ok = true;
const redact = value => { if (typeof value === 'string') return value.replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '[email]'); if (Array.isArray(value)) return value.map(redact); if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, redact(v)])); return value; };
const note = (step, data = {}) => { const clean = redact({ step, at: new Date().toISOString(), ...data }); summary.steps.push(clean); console.log(step, JSON.stringify(clean).slice(0, 600)); };
const expect = (step, pass, data = {}) => { if (!pass) ok = false; note(step, { pass: !!pass, ...data }); return !!pass; };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const sha256 = text => createHash('sha256').update(text).digest('hex');
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// ---- Counts, read with the Admin SDK before and after ----
async function counts() {
  let accounts = 0, pageToken; const qaAccounts = [];
  do { const page = await auth.listUsers(1000, pageToken); accounts += page.users.length; qaAccounts.push(...page.users.filter(u => u.uid.startsWith('qa-')).map(u => u.uid)); pageToken = page.pageToken; } while (pageToken);
  const count = async name => (await db.collection(name).count().get()).data().count;
  const postIds = (await db.collection('posts').select().get()).docs.map(d => d.id).sort();
  const files = async prefix => (await bucket.getFiles({ prefix }))[0].length;
  const mail = await db.collection('email_reminders').select('status').get();
  const mailByStatus = {};
  for (const d of mail.docs) { const s = String(d.get('status')); mailByStatus[s] = (mailByStatus[s] || 0) + 1; }
  return {
    accounts, qaAccounts, profiles: await count('user_profiles'), organizers: await count('app_admins'),
    posts: postIds.length, postIdsSha256: sha256(postIds.join('\n')), comments: await count('post_comments'), reactions: await count('post_reactions'),
    linkPreviews: await count('link_previews'), pictureFiles: await files('post-images/'), previewPictureFiles: await files('link-previews/'),
    mail: { total: mail.size, byStatus: Object.fromEntries(Object.entries(mailByStatus).sort()) },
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
const MARKER = `RELEASE-CHECK-MARKER ${startedMs}`;
const photo = png(640, 360, (x, y) => [40 + Math.round(150 * x / 640), 30 + Math.round(90 * y / 360), (x >> 5) % 2 === (y >> 5) % 2 ? 200 : 120],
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
    await d.ref.delete(); removed.previews.push({ key: d.id, url: d.get('url') });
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

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const profileDir = join(workDir, `chrome-profile-${startedMs}`);
let chrome = null, ws = null;

try {
  // ---- 1. Signed out, over plain HTTPS ----
  const where = async (path, init = {}) => {
    const r = await fetch(origin + path, { redirect: 'manual', ...init });
    const location = r.headers.get('location');
    const to = location ? new URL(location, origin) : null;
    return { status: r.status, location: to ? `${to.origin === origin ? '' : to.origin}${to.pathname}${to.search}` : null };
  };
  const oldPages = {};
  for (const path of ['/chat', '/chat/general', '/feed', '/feed/old-id', '/announcements', '/announcements/old-id']) oldPages[path] = await where(path);
  expect('signed-out-old-addresses-redirect', Object.entries(oldPages).every(([path, r]) => r.status === 307
    && r.location === (path.startsWith('/announcements') ? '/show-and-tell?filter=announcements' : '/show-and-tell')), oldPages);
  const stream = await where('/show-and-tell'), filtered = await where('/show-and-tell?filter=announcements');
  expect('signed-out-stream-asks-for-sign-in', stream.status === 307 && stream.location === `/auth/sign-in?next=${encodeURIComponent('/show-and-tell')}`
    && filtered.status === 307 && filtered.location === `/auth/sign-in?next=${encodeURIComponent('/show-and-tell?filter=announcements')}`, { stream, filtered });
  const previewSignedOut = await fetch(`${origin}/api/link-preview?url=${encodeURIComponent(LINK_PAGE)}`);
  expect('signed-out-preview-service-401', previewSignedOut.status === 401 && previewSignedOut.headers.get('cache-control') === 'private, no-store',
    { status: previewSignedOut.status, cacheControl: previewSignedOut.headers.get('cache-control') });
  const restSignedOut = {};
  for (const name of ['posts', 'post_comments', 'post_reactions', 'link_previews']) restSignedOut[name] = (await fetch(`${FIRESTORE_REST}/${name}`)).status;
  restSignedOut.storageListPictures = (await fetch(`${STORAGE_REST}?prefix=${encodeURIComponent('post-images/')}`)).status;
  restSignedOut.storageListPreviews = (await fetch(`${STORAGE_REST}?prefix=${encodeURIComponent('link-previews/')}`)).status;
  expect('signed-out-data-refused', Object.values(restSignedOut).every(s => s === 401 || s === 403), restSignedOut);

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
  ws.onmessage = event => {
    const m = JSON.parse(event.data);
    if (m.id && pending.has(m.id)) { const { resolve, reject } = pending.get(m.id); pending.delete(m.id); if (m.error) reject(new Error(JSON.stringify(m.error))); else resolve(m.result); }
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') summary.console.push(redact({ type: 'console.error', page: summary.currentPage, text: m.params.args.map(a => a.value ?? a.description ?? '').join(' ').slice(0, 300) }));
    if (m.method === 'Runtime.exceptionThrown') summary.console.push(redact({ type: 'exception', page: summary.currentPage, text: String(m.params.exceptionDetails?.exception?.description ?? m.params.exceptionDetails?.text ?? '').slice(0, 300) }));
    if (m.method === 'Network.requestWillBeSent') {
      const url = new URL(m.params.request.url);
      if (url.origin === origin && url.pathname.startsWith('/api/')) requests.set(m.params.requestId, { method: m.params.request.method, path: url.pathname, page: summary.currentPage, ...(url.pathname === '/api/link-preview' ? { address: url.searchParams.get('url') } : {}) });
    }
    if (m.method === 'Network.responseReceived' && requests.has(m.params.requestId)) {
      const entry = { ...requests.get(m.params.requestId), status: m.params.response.status };
      summary.apiRequests.push(entry);
      if (entry.path === '/api/link-preview') summary.previewResponses.push({ address: entry.address, status: entry.status, at: new Date().toISOString() });
    }
  };
  const send = (method, params = {}) => new Promise((resolve, reject) => { const id = ++counter; pending.set(id, { resolve, reject }); ws.send(JSON.stringify({ id, method, params })); });
  const evaluate = async expression => { const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 300)); return r.result.value; };
  const waitFor = async (expression, timeoutMs) => { const t0 = Date.now(); while (Date.now() - t0 < timeoutMs) { try { if (await evaluate(expression)) return true; } catch { /* navigation in flight */ } await sleep(300); } return false; };
  const must = async (step, expression, timeoutMs) => { if (!(await waitFor(expression, timeoutMs))) throw new Error(`${step}: timed out after ${timeoutMs} ms`); };
  const navigate = async path => { summary.currentPage = path; await send('Page.navigate', { url: origin + path }); await sleep(500); };
  // The Firestore client can stall a stream in headless Chrome; one reload gives it a fresh connection (build 5's check does the same).
  const open = async (path, ready, timeoutMs = 45000) => {
    await navigate(path);
    if (await waitFor(ready, timeoutMs)) { await sleep(800); return true; }
    note('reload', { path });
    await navigate(path);
    const arrived = await waitFor(ready, timeoutMs);
    await sleep(800);
    return arrived;
  };
  const q = JSON.stringify;
  const article = id => `document.querySelector('article[data-post-id=${q(id)}]')`;
  const articleWithTitle = title => `[...document.querySelectorAll('article[data-post-id]')].find(a => a.querySelector('h1, h2, h3')?.textContent.trim() === ${q(title)})`;
  const fill = (selector, value, scope = 'document') => evaluate(`(() => { const el = ${scope}.querySelector(${q(selector)}); el.focus(); Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value').set.call(el, ${q(value)}); el.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
  const buttonByText = (text, scope = 'document') => `[...${scope}.querySelectorAll('button')].find(b => b.textContent.replace(/\\s+/g, ' ').trim() === ${q(text)})`;
  const click = async (expression, what) => { if (!(await evaluate(`(() => { const el = ${expression}; if (!el || el.disabled) return false; el.click(); return true; })()`))) throw new Error(`nothing to click for ${what}`); await sleep(200); };
  const readStream = () => evaluate(`[...document.querySelectorAll('article[data-post-id]')].map(a => ({
    id: a.getAttribute('data-post-id'),
    heading: (h => h ? { level: h.tagName.toLowerCase(), text: h.textContent.trim() } : null)(a.querySelector('h1, h2, h3')),
    leadingTextLength: (a.querySelector('header .rich-text')?.textContent.trim() ?? '').length,
    badges: [...a.querySelectorAll('.badge')].map(b => b.textContent.trim()),
    preview: (p => p ? { kind: p.getAttribute('data-link-preview'), href: p.getAttribute('href'), target: p.getAttribute('target'), rel: p.getAttribute('rel'), picture: !!p.querySelector('img[src^="blob:"]') } : null)(a.querySelector('[data-link-preview]')),
    bodyLinks: [...a.querySelectorAll('.rich-text a')].map(l => ({ href: l.getAttribute('href'), target: l.getAttribute('target'), rel: l.getAttribute('rel') })),
    pictures: [...a.querySelectorAll('button[aria-label^="Open picture"] img')].map(i => ({ alt: i.getAttribute('alt'), blob: i.src.startsWith('blob:') })),
    commentsButton: [...a.querySelectorAll('button[aria-expanded]')].map(b => b.textContent.replace(/\\s+/g, ' ').trim()).find(t => /comments?$/.test(t)) ?? null,
    reactions: [...a.querySelectorAll('button[aria-pressed]')].map(b => b.textContent.replace(/\\s+/g, ' ').trim()).filter(t => /^\\S+ \\d+$/.test(t)),
    canDelete: !!a.querySelector('button[aria-label="Delete post"]'),
    canPin: !!a.querySelector('button[aria-label="Pin post"], button[aria-label="Unpin post"]'),
  }))`);
  // Only the release's own test cards are captured, never a real member's post or name.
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
    expect('signed-in-with-session-cookie', result?.ok && result.uid === uid && !result.hasEmail && result.sessionStatus === 200 && result.sessionBody?.ok === true && !!cookie,
      { uid, signIn: result, sessionCookie: cookie ? { present: true, httpOnly: cookie.httpOnly, secure: cookie.secure } : { present: false } });
  };
  // Leave the site first, so no open page writes its signed-in user back after the clear.
  const signOut = async () => { summary.currentPage = null; await send('Page.navigate', { url: 'about:blank' }); await sleep(800); await send('Network.clearBrowserCookies'); await send('Storage.clearDataForOrigin', { origin, storageTypes: 'all' }); };
  const streamReady = `!document.body.innerText.includes('Loading Show and tell') && !!document.querySelector('button[aria-label="Write it here"], input[aria-label="Post title"]')`;
  const oldLinks = `[...document.querySelectorAll('a[href]')].map(a => a.getAttribute('href')).filter(h => ${q(OLD_PREFIXES)}.some(p => h === p || h.startsWith(p + '/') || h.startsWith(p + '?')))`;

  await send('Page.enable'); await send('Runtime.enable'); await send('Network.enable'); await send('DOM.enable');
  await send('Emulation.setFocusEmulationEnabled', { enabled: true });
  await send('Emulation.setTimezoneOverride', { timezoneId: 'America/New_York' });
  await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 2000, deviceScaleFactor: 1, mobile: false });

  // ---- 2. The member sees every existing post ----
  const existing = (await db.collection('posts').select('title').get()).docs.map(d => ({ id: d.id, titled: typeof d.get('title') === 'string' && d.get('title').trim().length > 0 }));
  await signIn(MEMBER);
  const streamArrived = await open('/show-and-tell', `${streamReady} && document.querySelectorAll('article[data-post-id]').length >= ${existing.length}`);
  const shown = await readStream();
  const shownExisting = existing.map(e => ({ titledInFirestore: e.titled, card: shown.find(s => s.id === e.id) ?? null }));
  const navOld = await evaluate(oldLinks);
  expect('member-sees-every-existing-post', streamArrived && shown.length === existing.length && shownExisting.every(e => e.card),
    { existingPosts: existing.length, cardsShown: shown.length, existingIdsSha256: sha256(existing.map(e => e.id).sort().join('\n')),
      cards: shownExisting.map(e => e.card && { titledInFirestore: e.titledInFirestore, heading: e.card.heading ? 'title' : null, leadingTextLength: e.card.leadingTextLength, bodyLinks: e.card.bodyLinks.length, pictures: e.card.pictures.length, commentsButton: e.card.commentsButton, reactions: e.card.reactions.length, canDelete: e.card.canDelete, canPin: e.card.canPin }) });
  expect('untitled-posts-lead-with-their-text', shownExisting.filter(e => !e.titledInFirestore).every(e => e.card && e.card.heading === null && e.card.leadingTextLength > 0)
    && shownExisting.filter(e => e.titledInFirestore).every(e => e.card && e.card.heading !== null), { untitled: shownExisting.filter(e => !e.titledInFirestore).length });
  expect('member-cannot-delete-or-pin-others-posts', shownExisting.every(e => e.card && !e.card.canDelete && !e.card.canPin), {});
  expect('no-navigation-link-to-a-removed-page', navOld.length === 0, { linksToRemovedPages: navOld });

  // ---- 3. A shared link: the preview fills in, then the test title replaces the page's own ----
  await click(`document.querySelector('button[aria-label="Share a link"]')`, 'Share a link');
  await must('link-field', `!!document.querySelector('input[aria-label="Link"]')`, 10000);
  const composer = `document.querySelector('input[aria-label="Post title"]').closest('.card')`;
  await fill('input[aria-label="Link"]', LINK_PAGE);
  await evaluate(`document.querySelector('input[aria-label="Post title"]').focus(); true`); // leaving the link field asks for its preview
  const composerCard = await waitFor(`!!${composer}.querySelector('[data-link-preview="card"] img[src^="blob:"]') && document.querySelector('input[aria-label="Post title"]').value.trim().length > 0`, 60000);
  const fetchedTitle = await evaluate(`document.querySelector('input[aria-label="Post title"]').value`);
  expect('composer-preview-card-with-picture-and-fetched-title', composerCard, { fetchedTitle, previewResponses: summary.previewResponses.filter(r => r.address === LINK_PAGE) });
  await fill('input[aria-label="Post title"]', LINK_TITLE);
  await fill('textarea[aria-label="Post text"]', 'A temporary post from the release check of Show and tell. It will be removed in a few minutes.');
  await fill('input[aria-label="Tools"]', 'Firebase,');
  const memberControls = await evaluate(`({ announcement: !!${buttonByText('Announcement', composer)}, pin: !!${buttonByText('Pin to top', composer)} })`);
  expect('member-cannot-announce-or-pin', !memberControls.announcement && !memberControls.pin, memberControls);
  await click(buttonByText('Post', composer), 'Post');
  await must('link-post', `!document.querySelector('input[aria-label="Link"]') && !!${articleWithTitle(LINK_TITLE)}`, 30000);
  const linkId = await evaluate(`${articleWithTitle(LINK_TITLE)}.getAttribute('data-post-id')`);
  createdPostIds.add(linkId);
  const linkPicture = await waitFor(`!!${article(linkId)}.querySelector('[data-link-preview="card"] img[src^="blob:"]')`, 30000);
  const linkCard = (await readStream()).find(p => p.id === linkId);
  expect('link-post-shows-title-and-safe-preview-card', linkPicture && linkCard.heading?.level === 'h2' && linkCard.heading.text === LINK_TITLE && linkCard.preview?.kind === 'card'
    && linkCard.preview.href === LINK_PAGE && linkCard.preview.picture && linkCard.preview.target === '_blank' && /noopener/.test(linkCard.preview.rel) && /noreferrer/.test(linkCard.preview.rel)
    && linkCard.badges.includes('#Firebase') && linkCard.canDelete, { id: linkId, heading: linkCard.heading, preview: linkCard.preview, badges: linkCard.badges });
  await shotOf('live-1-link-post', article(linkId));

  // ---- 4. A written post with a photo and a web address ----
  await click(`document.querySelector('button[aria-label="Write it here"]')`, 'Write it here');
  await must('write-composer', `!!document.querySelector('textarea[aria-label="Post text"]') && !document.querySelector('input[aria-label="Link"]')`, 10000);
  await fill('input[aria-label="Post title"]', PHOTO_TITLE);
  await fill('textarea[aria-label="Post text"]', `A temporary post from the release check, with a **test picture**. It will be removed in a few minutes.\n\nThe HTTP spec: ${PLAIN_PAGE}`);
  const { root } = await send('DOM.getDocument', { depth: 1 });
  const { nodeId } = await send('DOM.querySelector', { nodeId: root.nodeId, selector: 'input[type=file]' });
  if (!nodeId) throw new Error('no file input in the composer');
  await send('DOM.setFileInputFiles', { nodeId, files: [photoFile] });
  await must('photo-thumbnail', `!!document.querySelector('ul[aria-label="Pictures"] img[alt="Picture 1: release-check.png"]')`, 20000);
  await click(buttonByText('Post', composer), 'Post');
  await must('photo-post', `!document.querySelector('textarea[aria-label="Post text"]') && !!${articleWithTitle(PHOTO_TITLE)}`, 45000);
  const photoId = await evaluate(`${articleWithTitle(PHOTO_TITLE)}.getAttribute('data-post-id')`);
  createdPostIds.add(photoId);
  const photoShown = await waitFor(`!!${article(photoId)}.querySelector('button[aria-label^="Open picture"] img[src^="blob:"]')`, 30000);
  const t0 = Date.now(); while (!summary.previewResponses.some(r => r.address === PLAIN_PAGE) && Date.now() - t0 < 30000) await sleep(300);
  await sleep(800);
  const photoCard = (await readStream()).find(p => p.id === photoId);
  expect('photo-post-shows-title-photo-and-safe-link', photoShown && photoCard.heading?.text === PHOTO_TITLE && photoCard.pictures.length === 1 && photoCard.pictures[0].blob
    && photoCard.pictures[0].alt === `Picture from ${PHOTO_TITLE}` && photoCard.bodyLinks.some(l => l.href === PLAIN_PAGE && l.target === '_blank' && /noopener/.test(l.rel) && /noreferrer/.test(l.rel))
    && await evaluate(`${article(photoId)}.querySelector('.rich-text strong')?.textContent === 'test picture'`),
    { id: photoId, heading: photoCard.heading, pictures: photoCard.pictures, bodyLinks: photoCard.bodyLinks });
  expect('page-without-a-preview-stays-a-plain-link', summary.previewResponses.some(r => r.address === PLAIN_PAGE && r.status === 200) && photoCard.preview?.kind === 'plain' && photoCard.preview.href === PLAIN_PAGE,
    { preview: photoCard.preview, previewResponses: summary.previewResponses.filter(r => r.address === PLAIN_PAGE) });

  // The stored post and file, read with the Admin SDK.
  const storedPhoto = (await db.collection('posts').doc(photoId).get()).data() ?? {};
  const storedLink = (await db.collection('posts').doc(linkId).get()).data() ?? {};
  const [files] = await bucket.getFiles({ prefix: `post-images/${MEMBER}/` });
  const stored = await Promise.all(files.map(async f => { const [bytes] = await f.download(); return { name: f.name, contentType: f.metadata.contentType, size: Number(f.metadata.size), containsMarker: bytes.includes(Buffer.from(MARKER, 'latin1')), png: bytes.subarray(0, 8).toString('hex') === '89504e470d0a1a0a' }; }));
  expect('stored-posts-have-titles-and-server-times', storedLink.title === LINK_TITLE && storedLink.kind === 'link' && storedLink.link_url === LINK_PAGE && storedLink.author_user_id === MEMBER
    && storedPhoto.title === PHOTO_TITLE && storedPhoto.kind === 'write' && storedPhoto.images?.length === 1 && storedPhoto.images[0].name === '1'
    && storedPhoto.created_at instanceof Timestamp && Math.abs(storedPhoto.created_at.toMillis() - Date.now()) < 10 * 60 * 1000 && storedPhoto.is_announcement === false && storedPhoto.is_pinned === false,
    { link: { title: storedLink.title, kind: storedLink.kind, link_url: storedLink.link_url }, photo: { title: storedPhoto.title, kind: storedPhoto.kind, images: storedPhoto.images, createdAt: storedPhoto.created_at?.toDate?.().toISOString() ?? null } });
  expect('stored-photo-is-a-png-without-its-text-marker', stored.length === 1 && stored[0].name === `post-images/${MEMBER}/${photoId}/1` && stored[0].contentType === 'image/png' && stored[0].png && !stored[0].containsMarker && stored[0].size < photo.length,
    { files: stored, uploadedBytes: photo.length });

  // Who can read the photo and the preview picture: members yes, signed-out visitors no, listing nobody.
  const photoPath = `post-images/${MEMBER}/${photoId}/1`;
  const previewDoc = (await db.collection('link_previews').where('url', '==', LINK_PAGE).get()).docs[0];
  const previewPath = previewDoc?.get('image_path') ?? null;
  const objectUrl = path => `${STORAGE_REST}/${encodeURIComponent(path)}?alt=media`;
  const memberReads = await asUser('reads', `
    const headers = { Authorization: 'Firebase ' + await user.getIdToken() };
    const read = async url => { const r = await fetch(url, { headers }); const b = new Uint8Array(await r.arrayBuffer()); return { status: r.status, bytes: b.length, pictureBytes: b.length > 8 && [...b.slice(0, 4)].map(x => x.toString(16).padStart(2, '0')).join('') }; };
    return { photo: await read(${q(objectUrl(photoPath))}), previewPicture: ${previewPath ? `await read(${q(objectUrl(previewPath))})` : 'null'},
      list: (await fetch(${q(`${STORAGE_REST}?prefix=${encodeURIComponent('post-images/')}`)}, { headers })).status };`);
  const signedOutReads = { photo: (await fetch(objectUrl(photoPath))).status, previewPicture: previewPath ? (await fetch(objectUrl(previewPath))).status : null };
  expect('pictures-members-only-and-never-listed', memberReads.ok && memberReads.value.photo.status === 200 && memberReads.value.photo.pictureBytes === '89504e47'
    && memberReads.value.previewPicture?.status === 200 && memberReads.value.list === 403 && [401, 403].includes(signedOutReads.photo) && [401, 403].includes(signedOutReads.previewPicture),
    { previewImagePath: previewPath, member: memberReads, signedOut: signedOutReads });

  // ---- 5. A comment with a web address, and a reaction ----
  await click(buttonByText('0 comments', article(photoId)), '0 comments');
  await must('comment-box', `!!${article(photoId)}.querySelector('textarea[aria-label="Write a comment"]')`, 15000);
  await fill('textarea[aria-label="Write a comment"]', `A test comment from the release check: ${COMMENT_LINK}`, article(photoId));
  await click(buttonByText('Reply', article(photoId)), 'Reply');
  const commentShown = await waitFor(`!!${article(photoId)}.querySelector('.rich-text a[href=${q(COMMENT_LINK)}]')`, 20000);
  const commentLink = commentShown ? await evaluate(`(l => ({ target: l.getAttribute('target'), rel: l.getAttribute('rel') }))(${article(photoId)}.querySelector('.rich-text a[href=${q(COMMENT_LINK)}]'))`) : null;
  expect('comment-saved-with-a-safe-link', commentShown && commentLink.target === '_blank' && /noopener/.test(commentLink.rel) && /noreferrer/.test(commentLink.rel), { commentLink });
  await click(`${article(photoId)}.querySelector('button[aria-label="Add reaction"]')`, 'Add reaction');
  await click(`${article(photoId)}.querySelector('button[aria-label="React with thumbs up"]')`, 'React with thumbs up');
  const reacted = await waitFor(`[...${article(photoId)}.querySelectorAll('button[aria-pressed="true"]')].some(b => b.textContent.replace(/\\s+/g, ' ').trim() === '👍 1')`, 10000);
  await sleep(1500);
  const storedComments = (await db.collection('post_comments').where('post_id', '==', photoId).get()).docs.map(d => d.data());
  const storedReactions = (await db.collection('post_reactions').where('post_id', '==', photoId).get()).docs.map(d => ({ id: d.id, ...d.data() }));
  expect('comment-and-reaction-stored', reacted && storedComments.length === 1 && storedComments[0].author_user_id === MEMBER && storedComments[0].created_at instanceof Timestamp
    && storedReactions.length === 1 && storedReactions[0].id === `${photoId}_${MEMBER}_👍`, { comments: storedComments.length, reactions: storedReactions.map(r => r.id) });
  await shotOf('live-2-photo-post-with-comment', article(photoId));

  // The post's own page, the member's profile, and the old addresses while signed in.
  const postPage = await open(`/show-and-tell/${photoId}`, `document.querySelector('article h1')?.textContent.trim() === ${q(PHOTO_TITLE)} && !!document.querySelector('article .rich-text a[href=${q(COMMENT_LINK)}]')`);
  expect('post-page-shows-title-and-comment', postPage, { path: await evaluate('location.pathname') });
  const profileReady = `!!document.getElementById('member-posts') && document.querySelectorAll('section[aria-labelledby="member-posts"] article[data-post-id]').length >= 2`;
  const profileArrived = await open(`/community/${MEMBER}`, profileReady);
  const profile = profileArrived ? await evaluate(`[...document.querySelectorAll('section[aria-labelledby="member-posts"] article[data-post-id]')].map(a => ({ id: a.getAttribute('data-post-id'), heading: (h => h ? { level: h.tagName.toLowerCase(), text: h.textContent.trim() } : null)(a.querySelector('h1, h2, h3')) }))`) : null;
  expect('profile-lists-the-members-posts-with-titles', profileArrived && same(profile.map(p => p.id), [photoId, linkId]) && profile.every(p => p.heading?.level === 'h3'), { posts: profile });
  const signedInOld = {};
  for (const [path, expected, chip] of [['/chat', '/show-and-tell', 'All'], ['/feed', '/show-and-tell', 'All'], ['/announcements', '/show-and-tell?filter=announcements', 'Announcements']]) {
    const arrived = await open(path, `location.pathname === '/show-and-tell' && ${streamReady}`);
    signedInOld[path] = { arrived, landedOn: await evaluate('location.pathname + location.search'), pressed: await evaluate(`[...document.querySelectorAll('button.filter-chip[aria-pressed="true"]')].map(b => b.textContent.trim())`) };
    signedInOld[path].pass = arrived && signedInOld[path].landedOn === expected && signedInOld[path].pressed.includes(chip);
  }
  expect('signed-in-old-addresses-land-on-the-stream', Object.values(signedInOld).every(r => r.pass), signedInOld);

  // ---- 6. The member deletes their link post ----
  await open('/show-and-tell', `${streamReady} && !!${article(linkId)}`);
  await evaluate('window.confirm = () => true; true');
  await click(`${article(linkId)}.querySelector('button[aria-label="Delete post"]')`, 'Delete post (member)');
  const linkGone = await waitFor(`!${article(linkId)}`, 20000);
  expect('member-deletes-own-post', linkGone && !(await db.collection('posts').doc(linkId).get()).exists, { id: linkId });

  // ---- The organizer removes the member's photo post and its picture ----
  await signOut();
  await signIn(ORGANIZER);
  const organizerArrived = await open('/show-and-tell', `${streamReady} && !!${article(photoId)}`);
  const organizerView = await readStream();
  let organizerComposer = null;
  if (organizerArrived) {
    await click(`document.querySelector('button[aria-label="Write it here"]')`, 'Write it here (organizer)');
    await must('organizer-composer', `!!document.querySelector('input[aria-label="Post title"]')`, 10000);
    organizerComposer = await evaluate(`({ announcement: !!${buttonByText('Announcement', composer)}, pin: !!${buttonByText('Pin to top', composer)} })`);
    await click(`${composer}.querySelector('button[aria-label="Close"]')`, 'Close the composer');
  }
  expect('organizer-can-delete-and-pin-every-post', organizerArrived && organizerView.length === existing.length + 1 && organizerView.every(p => p.canDelete && p.canPin)
    && organizerComposer?.announcement === true && organizerComposer?.pin === true, { posts: organizerView.length, composer: organizerComposer });
  await shotOf('live-3-organizer-view-of-the-photo-post', article(photoId));
  await evaluate('window.confirm = () => true; true');
  await click(`${article(photoId)}.querySelector('button[aria-label="Delete post"]')`, 'Delete post (organizer)');
  const photoGone = await waitFor(`!${article(photoId)}`, 20000);
  let fileGone = false;
  for (let i = 0; i < 20 && !fileGone; i++) { fileGone = !(await bucket.file(photoPath).exists())[0]; if (!fileGone) await sleep(500); }
  expect('organizer-removal-takes-the-post-and-its-picture', photoGone && !(await db.collection('posts').doc(photoId).get()).exists && fileGone, { id: photoId, pictureGone: fileGone });

  summary.currentPage = null;
  const nonGet = summary.apiRequests.filter(r => r.method !== 'GET');
  expect('only-site-writes-were-the-two-sign-ins', nonGet.length === 2 && nonGet.every(r => r.path === '/api/auth/session' && r.status === 200), { nonGetApiRequests: nonGet });
  expect('no-page-logged-an-error', summary.console.length === 0, { errors: summary.console.length });
} catch (error) {
  ok = false;
  note('error', { message: String(error?.stack || error).slice(0, 800) });
} finally {
  try { ws?.close(); } catch { /* already closed */ }
  if (chrome) { chrome.kill('SIGTERM'); await sleep(1500); }
  rmSync(profileDir, { recursive: true, force: true }); // held the temporary accounts' tokens; scratch only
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
  delete summary.currentPage;
  writeFileSync(resultFile, JSON.stringify(redact(summary), null, 2) + '\n', 'utf8');
  console.log(ok ? 'ALL PASS' : 'FAILED');
  process.exit(ok ? 0 : 1);
}
