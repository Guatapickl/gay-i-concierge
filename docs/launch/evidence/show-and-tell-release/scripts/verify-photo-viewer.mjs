// Live check of the full-size photo viewer on gayiclub.com after the Show and tell release
// (Nexus task f60edb1b). The release's first live check (verify-live-release.mjs) showed a member's
// photo in the stream but did not open it full size, which build 5's release steps ask for ("open the
// photo", docs/launch/show-and-tell-2026-12-17.md:82); no earlier test or browser check opened the
// viewer either.
//
// Same method as verify-live-release.mjs: one temporary Firebase Auth account with no email address,
// no phone number and no display name, made with the Admin SDK and signed in on https://gayiclub.com in
// headless Chrome with a custom token and the site's own POST /api/auth/session. From then on every
// page and every write is the live site's own code.
//
// What it checks:
//   1. The member writes a post with a photo (a PNG made here); the stream shows the photo.
//   2. Opening the photo shows the viewer: a modal dialog with the whole picture at its own size, the
//      same picture the stream shows, focus on its Close button and the page behind it held still.
//   3. Escape closes the viewer and gives focus back to the photo; the Close button closes it too.
//   4. The member deletes the post and its picture goes with it (the author's own removal; the first
//      check proved an organizer's).
// Afterwards, whatever happened, everything the check made is removed with the Admin SDK (the post,
// any comment or reaction on it, its picture, the profile the session route made, the account), and
// the counts are compared with the start. The post carries no web address, so no preview is fetched
// for it. It sends no email. No token, cookie value or web address is saved; the one screenshot is
// clipped to the test picture inside the viewer.
//
// Usage: node verify-photo-viewer.mjs --out <evidence dir> --work <scratch dir> [--chrome-port 9382]
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { crc32, deflateSync } from 'node:zlib';

const argv = process.argv.slice(2);
const opt = (name, fallback = null) => { const i = argv.indexOf(`--${name}`); return i >= 0 ? argv[i + 1] : fallback; };
const outDir = opt('out'), workDir = opt('work'), chromePort = Number(opt('chrome-port', '9382'));
if (!outDir || !workDir) throw new Error('--out and --work are required');
const resultFile = join(outDir, 'photo-viewer-check.json');
const shotName = 'live-4-photo-viewer.png';
for (const file of [resultFile, join(outDir, shotName)]) if (existsSync(file)) throw new Error(`${file} exists; this check never overwrites evidence`);
mkdirSync(outDir, { recursive: true }); mkdirSync(join(workDir, 'files'), { recursive: true });

const PROJECT = 'gayiclub';
const BUCKET = 'gayiclub.firebasestorage.app'; // lib/firebase/bucket.ts for this project
const require = createRequire('/Volumes/Projects/gay-i-concierge/package.json');
const { initializeApp, cert } = require('firebase-admin/app');
const { getAuth } = require('firebase-admin/auth');
const { getFirestore } = require('firebase-admin/firestore');
const { getStorage } = require('firebase-admin/storage');
const admin = initializeApp({ credential: cert(require('/Volumes/Projects/gay-i-concierge/service-account.json')), projectId: PROJECT });
const auth = getAuth(admin), db = getFirestore(admin), bucket = getStorage(admin).bucket(BUCKET);

const origin = 'https://gayiclub.com';
// Public web config, as in apphosting.yaml.
const firebaseConfig = { apiKey: 'AIzaSyBHNWH7BsH3CkLidpkgoojOE-ArDfoOZIU', authDomain: 'gayiclub.firebaseapp.com', projectId: PROJECT, appId: '1:692568338842:web:431417ac41fa188e2a0a23' };
const SDK = 'https://www.gstatic.com/firebasejs/11.10.0';

const startedMs = Date.now();
const MEMBER = `qa-release-viewer-${startedMs}`;
const TITLE = 'Release check: opening a photo (test post, removed in a minute)';
const createdPostIds = new Set();

const summary = { origin, account: MEMBER, startedAt: new Date(startedMs).toISOString(), steps: [], console: [], apiRequests: [] };
let ok = true;
const redact = value => { if (typeof value === 'string') return value.replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '[email]'); if (Array.isArray(value)) return value.map(redact); if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, redact(v)])); return value; };
const note = (step, data = {}) => { const clean = redact({ step, at: new Date().toISOString(), ...data }); summary.steps.push(clean); console.log(step, JSON.stringify(clean).slice(0, 600)); };
const expect = (step, pass, data = {}) => { if (!pass) ok = false; note(step, { pass: !!pass, ...data }); return !!pass; };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const sha256 = text => createHash('sha256').update(text).digest('hex');
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// ---- Counts, read with the Admin SDK before and after (as in verify-live-release.mjs) ----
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

// ---- A test photo, made here: a 640 x 360 PNG ----
function pngChunk(type, data) {
  const head = Buffer.alloc(4); head.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(body));
  return Buffer.concat([head, body, crc]);
}
function png(width, height, pixel) {
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4); ihdr[8] = 8; ihdr[9] = 2; // 8-bit RGB
  const stride = width * 3 + 1, rows = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) rows.set(pixel(x, y), y * stride + 1 + x * 3);
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), pngChunk('IHDR', ihdr), pngChunk('IDAT', deflateSync(rows, { level: 6 })), pngChunk('IEND', Buffer.alloc(0))]);
}
const WIDTH = 640, HEIGHT = 360;
const photo = png(WIDTH, HEIGHT, (x, y) => [30 + Math.round(60 * y / HEIGHT), 90 + Math.round(120 * x / WIDTH), (x >> 4) % 2 === (y >> 4) % 2 ? 210 : 140]);
const photoFile = join(workDir, 'files', 'viewer-check.png');
writeFileSync(photoFile, photo);

// ---- Removal of everything the check made; safe to run more than once ----
async function cleanup() {
  const removed = { posts: [], comments: 0, reactions: 0, pictureFiles: [], profiles: 0, accounts: 0 };
  const posts = await db.collection('posts').where('author_user_id', '==', MEMBER).get();
  for (const d of posts.docs) createdPostIds.add(d.id);
  for (const d of posts.docs) { await d.ref.delete(); removed.posts.push(d.id); }
  const postIds = [...createdPostIds];
  const gather = async (name, field) => {
    const refs = new Map();
    const queries = [db.collection(name).where(field, '==', MEMBER)];
    if (postIds.length) queries.push(db.collection(name).where('post_id', 'in', postIds));
    for (const q of queries) for (const d of (await q.get()).docs) refs.set(d.ref.path, d.ref);
    for (const ref of refs.values()) await ref.delete();
    return refs.size;
  };
  removed.comments = await gather('post_comments', 'author_user_id');
  removed.reactions = await gather('post_reactions', 'user_id');
  const [files] = await bucket.getFiles({ prefix: `post-images/${MEMBER}/` });
  for (const f of files) { await f.delete({ ignoreNotFound: true }); removed.pictureFiles.push(f.name); }
  const profile = db.collection('user_profiles').doc(MEMBER);
  if ((await profile.get()).exists) { await profile.delete(); removed.profiles += 1; }
  if (await auth.getUser(MEMBER).then(() => true, e => { if (e.code === 'auth/user-not-found') return false; throw e; })) { await auth.deleteUser(MEMBER); removed.accounts += 1; }
  return removed;
}

const before = await counts();
note('counts-before', before);

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const profileDir = join(workDir, `chrome-profile-viewer-${startedMs}`);
let chrome = null, ws = null;

try {
  const user = await auth.createUser({ uid: MEMBER });
  expect('temp-account-created-without-email', !user.email && !user.phoneNumber && !user.displayName && user.providerData.length === 0,
    { uid: MEMBER, hasEmail: !!user.email, hasPhone: !!user.phoneNumber, hasDisplayName: !!user.displayName, signInProviders: user.providerData.length });

  // ---- Browser (as in verify-live-release.mjs) ----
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
    // Site API calls by method, path and status only: never a query string, so no member's web address is kept.
    if (m.method === 'Network.requestWillBeSent') {
      const url = new URL(m.params.request.url);
      if (url.origin === origin && url.pathname.startsWith('/api/')) requests.set(m.params.requestId, { method: m.params.request.method, path: url.pathname, page: summary.currentPage });
    }
    if (m.method === 'Network.responseReceived' && requests.has(m.params.requestId)) summary.apiRequests.push({ ...requests.get(m.params.requestId), status: m.params.response.status });
  };
  const send = (method, params = {}) => new Promise((resolve, reject) => { const id = ++counter; pending.set(id, { resolve, reject }); ws.send(JSON.stringify({ id, method, params })); });
  const evaluate = async expression => { const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 300)); return r.result.value; };
  const waitFor = async (expression, timeoutMs) => { const t0 = Date.now(); while (Date.now() - t0 < timeoutMs) { try { if (await evaluate(expression)) return true; } catch { /* navigation in flight */ } await sleep(300); } return false; };
  const must = async (step, expression, timeoutMs) => { if (!(await waitFor(expression, timeoutMs))) throw new Error(`${step}: timed out after ${timeoutMs} ms`); };
  const navigate = async path => { summary.currentPage = path; await send('Page.navigate', { url: origin + path }); await sleep(500); };
  // The Firestore client can stall a stream in headless Chrome; one reload gives it a fresh connection.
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
  const fill = (selector, value) => evaluate(`(() => { const el = document.querySelector(${q(selector)}); el.focus(); Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value').set.call(el, ${q(value)}); el.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
  const buttonByText = (text, scope = 'document') => `[...${scope}.querySelectorAll('button')].find(b => b.textContent.replace(/\\s+/g, ' ').trim() === ${q(text)})`;
  // Focus first, as a pointer click on a button does, so the viewer has somewhere to give focus back to.
  const click = async (expression, what) => { if (!(await evaluate(`(() => { const el = ${expression}; if (!el || el.disabled) return false; el.focus(); el.click(); return true; })()`))) throw new Error(`nothing to click for ${what}`); await sleep(200); };
  const sessionCookie = async () => (await send('Network.getCookies', { urls: [origin] })).cookies.find(c => c.name === '__session') ?? null;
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
  const streamReady = `!document.body.innerText.includes('Loading Show and tell') && !!document.querySelector('button[aria-label="Write it here"], input[aria-label="Post title"]')`;

  await send('Page.enable'); await send('Runtime.enable'); await send('Network.enable'); await send('DOM.enable');
  await send('Emulation.setFocusEmulationEnabled', { enabled: true });
  await send('Emulation.setTimezoneOverride', { timezoneId: 'America/New_York' });
  await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 2000, deviceScaleFactor: 1, mobile: false });

  // ---- 1. A written post with a photo ----
  await signIn(MEMBER);
  const streamArrived = await open('/show-and-tell', `${streamReady} && document.querySelectorAll('article[data-post-id]').length >= ${before.posts}`);
  if (!streamArrived) throw new Error('the stream did not load');
  await click(`document.querySelector('button[aria-label="Write it here"]')`, 'Write it here');
  await must('write-composer', `!!document.querySelector('textarea[aria-label="Post text"]') && !!document.querySelector('input[aria-label="Post title"]')`, 10000);
  const composer = `document.querySelector('input[aria-label="Post title"]').closest('.card')`;
  await fill('input[aria-label="Post title"]', TITLE);
  await fill('textarea[aria-label="Post text"]', 'A temporary post from the release check, to open its photo full size. It will be removed in a minute.');
  const { root } = await send('DOM.getDocument', { depth: 1 });
  const { nodeId } = await send('DOM.querySelector', { nodeId: root.nodeId, selector: 'input[type=file]' });
  if (!nodeId) throw new Error('no file input in the composer');
  await send('DOM.setFileInputFiles', { nodeId, files: [photoFile] });
  await must('photo-thumbnail', `!!document.querySelector('ul[aria-label="Pictures"] img[alt="Picture 1: viewer-check.png"]')`, 20000);
  await click(buttonByText('Post', composer), 'Post');
  await must('photo-post', `!document.querySelector('textarea[aria-label="Post text"]') && !!${articleWithTitle(TITLE)}`, 45000);
  const postId = await evaluate(`${articleWithTitle(TITLE)}.getAttribute('data-post-id')`);
  createdPostIds.add(postId);
  const openButton = `${article(postId)}.querySelector('button[aria-label^="Open picture"]')`;
  const shownInStream = await waitFor(`!!${openButton}?.querySelector('img[src^="blob:"]')`, 30000);
  const streamPicture = shownInStream ? await evaluate(`(b => ({ src: b.querySelector('img').src, label: b.getAttribute('aria-label') }))(${openButton})`) : null;
  const photoPath = `post-images/${MEMBER}/${postId}/1`;
  const [storedFiles] = await bucket.getFiles({ prefix: `post-images/${MEMBER}/` });
  expect('photo-post-shows-its-photo', shownInStream && streamPicture.label === `Open picture from ${TITLE.toLowerCase()}` && storedFiles.length === 1 && storedFiles[0].name === photoPath,
    { id: postId, openButtonLabel: streamPicture?.label ?? null, pictureIsBlob: !!streamPicture?.src.startsWith('blob:'), storedFiles: storedFiles.map(f => f.name) });

  // ---- 2. Open the photo full size ----
  const dialog = `document.querySelector('[role="dialog"][aria-modal="true"]')`;
  const viewerLoaded = `(d => !!d && !!d.querySelector('img') && d.querySelector('img').complete && d.querySelector('img').naturalWidth > 0)(${dialog})`;
  const readViewer = () => evaluate(`(d => { const i = d.querySelector('img'); const r = i.getBoundingClientRect(); return {
    label: d.getAttribute('aria-label'), pictureAlt: i.getAttribute('alt'), sameAsStream: i.src === ${q(streamPicture?.src ?? '')}, blob: i.src.startsWith('blob:'),
    natural: [i.naturalWidth, i.naturalHeight], shown: [Math.round(r.width), Math.round(r.height)], inView: r.top >= 0 && r.left >= 0 && r.bottom <= innerHeight && r.right <= innerWidth,
    focus: document.activeElement?.getAttribute('aria-label') ?? null, focusInside: d.contains(document.activeElement), pageHeldStill: document.body.style.overflow === 'hidden' }; })(${dialog})`);
  await evaluate('window.scrollTo(0, 0); true');
  await click(openButton, 'Open picture');
  const opened = await waitFor(viewerLoaded, 20000);
  const viewer = opened ? await readViewer() : null;
  expect('photo-opens-full-size-in-the-viewer', opened && viewer.label === `Picture from ${TITLE}` && viewer.pictureAlt === viewer.label && viewer.sameAsStream && viewer.blob
    && same(viewer.natural, [WIDTH, HEIGHT]) && same(viewer.shown, [WIDTH, HEIGHT]) && viewer.inView && viewer.focus === 'Close' && viewer.focusInside && viewer.pageHeldStill, { viewer });
  if (opened) {
    // Only the test picture: the clip is the picture inside the viewer, nothing of the page behind it.
    const box = await evaluate(`(r => ({ x: r.left + window.scrollX, y: r.top + window.scrollY, width: r.width, height: r.height }))(${dialog}.querySelector('img').getBoundingClientRect())`);
    await sleep(600);
    const shot = await send('Page.captureScreenshot', { format: 'png', clip: { ...box, scale: 1 } });
    writeFileSync(join(outDir, shotName), Buffer.from(shot.data, 'base64'));
    note('screenshot', { name: shotName });
  }

  // ---- 3. Escape closes it, and so does the Close button ----
  const key = type => send('Input.dispatchKeyEvent', { type, key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27, nativeVirtualKeyCode: 27 });
  await key('keyDown'); await key('keyUp');
  const closedByEscape = await waitFor(`!${dialog}`, 5000);
  const afterEscape = await evaluate(`({ focusBackOnPhoto: document.activeElement === ${openButton}, pageScrollsAgain: document.body.style.overflow !== 'hidden' })`);
  expect('escape-closes-the-viewer', closedByEscape && afterEscape.focusBackOnPhoto && afterEscape.pageScrollsAgain, afterEscape);
  await click(openButton, 'Open picture (again)');
  const reopened = await waitFor(viewerLoaded, 10000);
  if (reopened) await click(`${dialog}.querySelector('button[aria-label="Close"]')`, 'Close');
  const closedByButton = reopened && await waitFor(`!${dialog}`, 5000);
  expect('close-button-closes-the-viewer', reopened && closedByButton, { reopened, closed: closedByButton });

  // ---- 4. The member deletes the post; its picture goes with it ----
  await evaluate('window.confirm = () => true; true');
  await click(`${article(postId)}.querySelector('button[aria-label="Delete post"]')`, 'Delete post');
  const postGone = await waitFor(`!${article(postId)}`, 20000);
  let fileGone = false;
  for (let i = 0; i < 20 && !fileGone; i++) { fileGone = !(await bucket.file(photoPath).exists())[0]; if (!fileGone) await sleep(500); }
  expect('member-deletes-own-photo-post-and-its-picture', postGone && !(await db.collection('posts').doc(postId).get()).exists && fileGone, { id: postId, pictureGone: fileGone });

  summary.currentPage = null;
  const nonGet = summary.apiRequests.filter(r => r.method !== 'GET');
  expect('only-site-write-was-the-sign-in', nonGet.length === 1 && nonGet[0].path === '/api/auth/session' && nonGet[0].status === 200, { nonGetApiRequests: nonGet });
  expect('no-page-logged-an-error', summary.console.length === 0, { errors: summary.console.length });
} catch (error) {
  ok = false;
  note('error', { message: String(error?.stack || error).slice(0, 800) });
} finally {
  try { ws?.close(); } catch { /* already closed */ }
  if (chrome) { chrome.kill('SIGTERM'); await sleep(1500); }
  rmSync(profileDir, { recursive: true, force: true }); // held the temporary account's tokens; scratch only
  let removed = null;
  try { removed = await cleanup(); } catch (error) { ok = false; note('cleanup-error', { message: String(error?.stack || error).slice(0, 600) }); }
  note('removed', removed ?? {});
  try {
    const after = await counts();
    const accountGone = await auth.getUser(MEMBER).then(() => false, e => e.code === 'auth/user-not-found');
    expect('everything-the-check-made-is-gone-and-counts-match-the-start', accountGone && same(after, before), { before, after, accountGone, chromeProfileDeleted: !existsSync(profileDir) });
  } catch (error) { ok = false; note('after-counts-error', { message: String(error?.stack || error).slice(0, 600) }); }
  summary.finishedAt = new Date().toISOString();
  summary.ok = ok;
  delete summary.currentPage;
  writeFileSync(resultFile, JSON.stringify(redact(summary), null, 2) + '\n', { encoding: 'utf8', flag: 'wx' });
  console.log(ok ? 'ALL PASS' : 'FAILED');
  process.exit(ok ? 0 : 1);
}
