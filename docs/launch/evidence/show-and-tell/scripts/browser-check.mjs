// Signed-in browser check of Show and tell on a production build pointed at
// the loopback Firebase emulators (Firestore, Auth and Storage). Drives
// headless Chrome over the DevTools protocol through the real sign-in page.
// Every expectation is asserted; a mismatch or timeout exits non-zero and the
// JSON names the step.
//
// Run from the repository root, inside the emulators:
//   firebase emulators:exec --project demo-gayiclub --only firestore,auth,storage \
//     "node docs/launch/evidence/show-and-tell/scripts/browser-check.mjs --out <dir> --work <scratch dir>"
// The build must have been made with NEXT_PUBLIC_FIREBASE_USE_EMULATOR=1,
// NEXT_PUBLIC_FIREBASE_PROJECT_ID=demo-gayiclub and NEXT_DIST_DIR=<dist>.
//
// The preview service really opens a few public pages (github.com,
// rfc-editor.org, and postman-echo.com's redirect test); nothing about a
// member is sent to them. A canary web server on this machine's port 80
// counts every connection, to show that addresses leading back to this
// machine are refused before anything is sent.
import { execFileSync, spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { mkdirSync, writeFileSync } from 'node:fs';
import { crc32, deflateSync } from 'node:zlib';

const argv = process.argv.slice(2);
const opt = (name, fallback = null) => { const i = argv.indexOf(`--${name}`); return i >= 0 ? argv[i + 1] : fallback; };
const outDir = opt('out'), workDir = opt('work'), appPort = Number(opt('app-port', '4193')), chromePort = Number(opt('chrome-port', '9354'));
const distDir = opt('dist', '.next-audit');
if (!outDir || !workDir) throw new Error('--out and --work are required');
if (process.env.FIRESTORE_EMULATOR_HOST !== '127.0.0.1:8080' || process.env.FIREBASE_AUTH_EMULATOR_HOST !== '127.0.0.1:9099'
  || process.env.FIREBASE_STORAGE_EMULATOR_HOST !== '127.0.0.1:9199' || process.env.GCLOUD_PROJECT !== 'demo-gayiclub') {
  throw new Error('run inside firebase emulators:exec --project demo-gayiclub (firestore 8080, auth 9099, storage 9199)');
}
mkdirSync(outDir, { recursive: true }); mkdirSync(join(workDir, 'files'), { recursive: true });

// The origin must be localhost: the session route's same-origin check rejects 127.0.0.1.
const base = `http://localhost:${appPort}`;
const BUCKET = 'demo-gayiclub.firebasestorage.app'; // lib/firebase/bucket.ts for the demo project
const FIRESTORE = 'http://127.0.0.1:8080/v1/projects/demo-gayiclub/databases/(default)/documents';
const STORAGE = `http://127.0.0.1:9199/v0/b/${BUCKET}/o`;
const here = dirname(fileURLToPath(import.meta.url));
const password = randomBytes(12).toString('base64url'); // never written to disk
const fixture = (...args) => JSON.parse(execFileSync('npx', ['vite-node', '--config', 'vitest.config.ts', join(here, 'fixtures.ts'), ...args], { env: process.env, encoding: 'utf8' }).trim().split('\n').pop());
const sleep = ms => new Promise(r => setTimeout(r, ms));

// Public pages the preview service opens during the check.
const LINK_PAGE = 'https://github.com/firebase/firebase-js-sdk'; // gives a title, description, site name and picture
const PLAIN_PAGE = 'https://www.rfc-editor.org/rfc/rfc9110.txt'; // plain text: nothing to preview
const COMMENT_LINK = 'https://firebase.google.com/docs/storage/security';
const REDIRECTOR = target => `https://postman-echo.com/redirect-to?url=${encodeURIComponent(target)}`;
const MEMBERS = { author: 'show-author@example.test', member: 'show-member@example.test', organizer: 'show-organizer@example.test' };

const summary = { base, startedAt: new Date().toISOString(), previewResponses: [], console: [], steps: [] };
const redact = value => { if (typeof value === 'string') return value.replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '[test email]'); if (Array.isArray(value)) return value.map(redact); if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, redact(v)])); return value; };
class CheckFailure extends Error { constructor(step, message) { super(`${step}: ${message}`); this.name = 'CheckFailure'; } }
const assert = (step, condition, message) => { if (!condition) throw new CheckFailure(step, message); };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const note = (step, data) => { const clean = redact({ step, ...data }); summary.steps.push(clean); console.log(step, JSON.stringify(clean).slice(0, 600)); };

// ---- Test pictures and files, made here ----
function pngChunk(type, data) {
  const head = Buffer.alloc(4); head.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(body));
  return Buffer.concat([head, body, crc]);
}
function png(width, height, pixel, extra = []) {
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4); ihdr[8] = 8; ihdr[9] = 2; // 8-bit RGB
  const stride = width * 3 + 1, rows = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) { const [r, g, b] = pixel(x, y); rows.set([r, g, b], y * stride + 1 + x * 3); }
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), pngChunk('IHDR', ihdr), ...extra, pngChunk('IDAT', deflateSync(rows, { level: 6 })), pngChunk('IEND', Buffer.alloc(0))]);
}
const MARKER = 'B5-TEST-MARKER GPS 40.7128 -74.0060';
const photo = png(640, 360, (x, y) => [40 + Math.round(150 * x / 640), 30 + Math.round(90 * y / 360), (x >> 5) % 2 === (y >> 5) % 2 ? 200 : 120],
  [pngChunk('tEXt', Buffer.from(`Comment\0${MARKER}`, 'latin1'))]);
const noise = randomBytes(1800 * 1200 * 3);
const huge = png(1800, 1200, (x, y) => { const i = (y * 1800 + x) * 3; return [noise[i], noise[i + 1], noise[i + 2]]; }); // a real picture, too large
const files = {
  photo: join(workDir, 'files', 'shelf.png'), huge: join(workDir, 'files', 'huge.png'),
  notes: join(workDir, 'files', 'notes.txt'), svg: join(workDir, 'files', 'drawing.svg'),
};
writeFileSync(files.photo, photo); writeFileSync(files.huge, huge);
writeFileSync(files.notes, 'Shopping list\n- lemons x12\n');
writeFileSync(files.svg, '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><script>alert(1)</script></svg>');

// ---- Canary on port 80: any connection here means a refused address was contacted ----
const canary = { connections: 0, requests: [] };
const canaryServer = createServer((req, res) => {
  canary.requests.push({ method: req.method, url: req.url, host: req.headers.host, userAgent: req.headers['user-agent'] ?? null });
  res.setHeader('content-type', 'text/html; charset=utf-8');
  res.end('<html><head><title>Canary</title><meta property="og:title" content="Canary page"></head><body></body></html>');
});
canaryServer.on('connection', () => { canary.connections += 1; });
await new Promise((resolve, reject) => { canaryServer.once('error', reject); canaryServer.listen(80, '::', resolve); });

const server = spawn('npx', ['next', 'start', '-p', String(appPort)], {
  env: { ...process.env, NEXT_DIST_DIR: distDir, NEXT_PUBLIC_FIREBASE_USE_EMULATOR: '1', NEXT_PUBLIC_FIREBASE_PROJECT_ID: 'demo-gayiclub', NEXT_PUBLIC_FIREBASE_API_KEY: 'demo-key', NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET: '', FIREBASE_SERVICE_ACCOUNT_JSON: '', GOOGLE_CLOUD_PROJECT: 'demo-gayiclub' },
  stdio: ['ignore', 'pipe', 'pipe'],
});
let serverLog = ''; server.stdout.on('data', d => { serverLog += d; }); server.stderr.on('data', d => { serverLog += d; });
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const chrome = spawn(CHROME, ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run', '--no-default-browser-check', `--remote-debugging-port=${chromePort}`,
  `--user-data-dir=${join(workDir, `chrome-profile-${Date.now()}`)}`, '--window-size=1440,1400', 'about:blank'], { stdio: 'ignore' });
let diagnose = null;

try {
  for (let i = 0; i < 100; i++) { try { if ((await fetch(`${base}/robots.txt`)).ok) break; } catch { /* not listening yet */ } await sleep(300); if (i === 99) throw new CheckFailure('server', 'next start did not answer'); }
  const seeded = fixture('seed', password);
  const legacyIds = Object.values(seeded.legacy);
  note('seed', { legacy: seeded.legacy, upcomingEventId: seeded.upcomingEventId });

  // 1. Signed out, over plain HTTP: old pages redirect, the stream needs sign-in, the data and pictures refuse.
  const head = async (path, headers = {}) => { const r = await fetch(`${base}${path}`, { redirect: 'manual', headers }); const location = r.headers.get('location'); return { status: r.status, location: location ? (u => `${u.pathname}${u.search}`)(new URL(location, base)) : null }; };
  const oldPages = {};
  for (const path of ['/chat', '/chat/general', '/feed', '/announcements', '/announcements/old-id']) oldPages[path] = await head(path);
  note('old-pages-signed-out', oldPages);
  for (const path of ['/chat', '/chat/general', '/feed']) assert('old-pages', oldPages[path].status === 307 && oldPages[path].location === '/show-and-tell', `${path} should redirect to /show-and-tell, got ${JSON.stringify(oldPages[path])}`);
  for (const path of ['/announcements', '/announcements/old-id']) assert('old-pages', oldPages[path].status === 307 && oldPages[path].location === '/show-and-tell?filter=announcements', `${path} should redirect to the announcements filter, got ${JSON.stringify(oldPages[path])}`);
  const streamSignedOut = await head('/show-and-tell'), postSignedOut = await head(`/show-and-tell/${seeded.legacy.hubPlain}`);
  note('stream-signed-out', { stream: streamSignedOut, post: postSignedOut });
  assert('stream-signed-out', streamSignedOut.status === 307 && streamSignedOut.location === `/auth/sign-in?next=${encodeURIComponent('/show-and-tell')}`, `unexpected ${JSON.stringify(streamSignedOut)}`);
  assert('stream-signed-out', postSignedOut.status === 307 && postSignedOut.location === `/auth/sign-in?next=${encodeURIComponent(`/show-and-tell/${seeded.legacy.hubPlain}`)}`, `unexpected ${JSON.stringify(postSignedOut)}`);
  const restSignedOut = {
    posts: (await fetch(`${FIRESTORE}/posts`)).status,
    post: (await fetch(`${FIRESTORE}/posts/${seeded.legacy.hubPlain}`)).status,
    comments: (await fetch(`${FIRESTORE}/post_comments`)).status,
    reactions: (await fetch(`${FIRESTORE}/post_reactions`)).status,
  };
  note('firestore-signed-out', restSignedOut);
  assert('firestore-signed-out', Object.values(restSignedOut).every(s => s === 403), `signed-out reads should be refused: ${JSON.stringify(restSignedOut)}`);

  // ---- Browser ----
  let targets = [];
  for (let i = 0; i < 50 && !targets.length; i++) { try { targets = await (await fetch(`http://127.0.0.1:${chromePort}/json`)).json(); } catch { /* not ready */ } if (!targets.length) await sleep(200); }
  const ws = new WebSocket(targets.find(t => t.type === 'page').webSocketDebuggerUrl);
  await new Promise(r => { ws.onopen = r; });
  let counter = 0; const pending = new Map();
  ws.onmessage = event => {
    const m = JSON.parse(event.data);
    if (m.id && pending.has(m.id)) { const { resolve, reject } = pending.get(m.id); pending.delete(m.id); if (m.error) reject(new Error(JSON.stringify(m.error))); else resolve(m.result); }
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') summary.console.push({ type: 'error', text: redact(m.params.args.map(a => a.value ?? a.description ?? '').join(' ').slice(0, 300)) });
    if (m.method === 'Runtime.exceptionThrown') summary.console.push({ type: 'exception', text: redact(String(m.params.exceptionDetails?.exception?.description ?? m.params.exceptionDetails?.text ?? '').slice(0, 300)) });
    if (m.method === 'Network.responseReceived' && m.params.response.url.startsWith(`${base}/api/link-preview`)) {
      summary.previewResponses.push({ url: new URL(m.params.response.url).searchParams.get('url'), status: m.params.response.status, at: new Date().toISOString() });
    }
  };
  const send = (method, params = {}) => new Promise((resolve, reject) => { const id = ++counter; pending.set(id, { resolve, reject }); ws.send(JSON.stringify({ id, method, params })); });
  const evaluate = async expression => { const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 400)); return r.result.value; };
  const redactDom = () => evaluate(`(() => { const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); const nodes = []; while (walker.nextNode()) nodes.push(walker.currentNode);
    for (const n of nodes) { const t = n.nodeValue.replace(/[\\w.+-]+@[\\w-]+\\.[\\w.]+/g, '[test email]'); if (t !== n.nodeValue) n.nodeValue = t; } return true; })()`);
  // Full-page captures start from the top: fixed bars are drawn where the scrolled screen has them.
  // Full-page captures pass once down the page (pictures load as they come into view), then start
  // from the top, because fixed bars are drawn where the scrolled screen has them. The site scrolls
  // smoothly, so every jump here is instant.
  const shot = async (name, full = true) => {
    await redactDom();
    if (full) {
      await evaluate(`(async () => { for (let y = 0; y < document.documentElement.scrollHeight; y += 500) { window.scrollTo({ top: y, behavior: 'instant' }); await new Promise(r => setTimeout(r, 150)); } window.scrollTo({ top: 0, behavior: 'instant' }); return true; })()`);
      await sleep(1200);
    }
    const r = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: full });
    writeFileSync(join(outDir, `${name}.png`), Buffer.from(r.data, 'base64')); note('screenshot', { name });
  };
  // Bring an element just below the sticky header, for a screen-sized capture.
  const scrollToElement = async expression => { await evaluate(`(() => { const el = ${expression}; window.scrollTo({ top: el.getBoundingClientRect().top + window.scrollY - 84, behavior: 'instant' }); return true; })()`); await sleep(600); };
  const viewport = (width, height, mobile) => send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: mobile ? 2 : 1, mobile });
  const waitFor = async (expression, timeoutMs, what = expression) => { const t0 = Date.now(); let lastError = null; while (Date.now() - t0 < timeoutMs) { try { if (await evaluate(expression)) return true; } catch (error) { lastError = error; } await sleep(300); } throw new CheckFailure('wait', `timed out after ${timeoutMs} ms waiting for ${what}${lastError ? ` (last error ${String(lastError.message).slice(0, 160)})` : ''}`); };
  const navigate = url => send('Page.navigate', { url });
  const where = () => evaluate('location.pathname + location.search');
  diagnose = async () => { const page = { url: await where(), text: await evaluate(`(document.body?.innerText ?? '').replace(/\\s+/g, ' ').slice(0, 600)`) }; await shot('failure'); return page; };
  const q = JSON.stringify;
  const fill = (selector, value, scope = 'document') => evaluate(`(() => { const el = ${scope}.querySelector(${q(selector)}); el.focus(); Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value').set.call(el, ${q(value)}); el.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
  const buttonByText = (text, scope = 'document') => `[...${scope}.querySelectorAll('button')].find(b => b.textContent.replace(/\\s+/g, ' ').trim() === ${q(text)})`;
  const click = async (expression, what) => { assert('click', await evaluate(`(() => { const el = ${expression}; if (!el || el.disabled) return false; el.click(); return true; })()`), `nothing to click for ${what}`); await sleep(150); };
  const clickText = (text, scope) => click(buttonByText(text, scope), `the "${text}" button`);
  const clickLabel = (label, scope = 'document') => click(`${scope}.querySelector('button[aria-label=${q(label)}]')`, `the "${label}" button`);
  const article = id => `document.querySelector('article[data-post-id=${q(id)}]')`;
  const signInFormReady = async () => {
    await waitFor(`!!document.querySelector('input[type=email]') && !!document.querySelector('input[type=password]')`, 20000, 'the sign-in form');
    // Submit only once React has hydrated the form; a native submit would reload the page instead of signing in.
    await waitFor(`(() => { const form = document.querySelector('input[type=password]')?.closest('form'); return !!form && Object.keys(form).some(k => k.startsWith('__reactProps')); })()`, 20000, 'the sign-in form to hydrate');
    await sleep(400);
  };
  const signOut = async () => { await send('Network.clearBrowserCookies'); await send('Storage.clearDataForOrigin', { origin: base, storageTypes: 'all' }); };
  const submitSignIn = async email => {
    await fill('input[type=email]', email); await fill('input[type=password]', password);
    await evaluate(`document.querySelector('input[type=password]').closest('form').querySelector('button[type=submit]').click(); true`);
  };
  const streamReady = minimum => `document.querySelectorAll('article[data-post-id]').length >= ${minimum} && !!document.querySelector('button[aria-label="Write it here"], input[aria-label="Post title"]')`;
  // The Firestore client in headless Chrome occasionally stalls its stream against the emulator; one reload gives it a fresh connection.
  const openPage = async (url, ready, what) => { await navigate(url); try { await waitFor(ready, 30000, what); } catch (error) { note('retry', { what, reason: String(error.message).slice(0, 160) }); await navigate(url); await waitFor(ready, 60000, `${what} (after one reload)`); } await sleep(600); };
  const readStream = () => evaluate(`[...document.querySelectorAll('article[data-post-id]')].map(a => ({
    id: a.getAttribute('data-post-id'),
    heading: (h => h ? { level: h.tagName.toLowerCase(), text: h.textContent.trim() } : null)(a.querySelector('h1, h2, h3')),
    text: a.textContent.replace(/\\s+/g, ' ').trim().slice(0, 160),
    badges: [...a.querySelectorAll('.badge')].map(b => b.textContent.trim()),
    preview: (p => p ? { kind: p.getAttribute('data-link-preview'), href: p.getAttribute('href'), target: p.getAttribute('target'), rel: p.getAttribute('rel'), text: p.textContent.replace(/\\s+/g, ' ').trim().slice(0, 160), picture: !!p.querySelector('img[src^="blob:"]') } : null)(a.querySelector('[data-link-preview]')),
    bodyLinks: [...a.querySelectorAll('.rich-text a')].map(l => ({ href: l.getAttribute('href'), target: l.getAttribute('target'), rel: l.getAttribute('rel'), text: l.textContent })),
    pictures: [...a.querySelectorAll('button[aria-label^="Open picture"] img')].map(i => ({ alt: i.getAttribute('alt'), blob: i.src.startsWith('blob:') })),
    eventLink: a.querySelector('a[href^="/events/"]')?.getAttribute('href') ?? null,
    commentsButton: [...a.querySelectorAll('button[aria-expanded]')].map(b => b.textContent.replace(/\\s+/g, ' ').trim()).find(t => /comments?$/.test(t)) ?? null,
    reactions: [...a.querySelectorAll('button[aria-pressed]')].map(b => b.textContent.replace(/\\s+/g, ' ').trim()).filter(t => /^\\S+ \\d+$/.test(t)),
    canPin: !!a.querySelector('button[aria-label="Pin post"], button[aria-label="Unpin post"]'),
  }))`);
  const noOverflow = async step => { const m = await evaluate(`({ scrollWidth: document.documentElement.scrollWidth, clientWidth: document.documentElement.clientWidth })`); assert(step, m.scrollWidth <= m.clientWidth, `horizontal overflow ${m.scrollWidth} > ${m.clientWidth}`); return m; };
  const setTheme = theme => evaluate(`localStorage.setItem('gayiclub:theme', ${q(theme)}); document.documentElement.dataset.theme = ${q(theme)}; true`);
  const setFiles = async paths => {
    const { root } = await send('DOM.getDocument', { depth: 1 });
    const { nodeId } = await send('DOM.querySelector', { nodeId: root.nodeId, selector: 'input[type=file]' });
    assert('pictures', nodeId, 'no file input in the composer');
    await send('DOM.setFileInputFiles', { nodeId, files: paths });
  };
  const alertsText = () => evaluate(`[...document.querySelectorAll('[role=alert]')].map(a => a.textContent.replace(/\\s+/g, ' ').trim())`);

  await send('Page.enable'); await send('Runtime.enable'); await send('Network.enable'); await send('DOM.enable');
  // A headless page is never the focused window, so focus and blur events would not fire; behave like a focused tab.
  await send('Emulation.setFocusEmulationEnabled', { enabled: true });
  await viewport(1440, 1000, false);

  // 2. In the browser, signed out: an old address leads to sign-in, then into the stream.
  await navigate(`${base}/feed`); await signInFormReady();
  note('old-address-in-browser', { landedOn: await where() });
  assert('old-address-in-browser', await where() === `/auth/sign-in?next=${encodeURIComponent('/show-and-tell')}`, `expected the sign-in page for /show-and-tell, got ${await where()}`);
  await submitSignIn(MEMBERS.author);
  await waitFor(`location.pathname === '/show-and-tell'`, 30000, 'sign-in to return to Show and tell');
  try { await waitFor(streamReady(4), 30000, 'the stream'); } catch { await openPage(`${base}/show-and-tell`, streamReady(4), 'the stream'); }
  await sleep(800);

  // 3. Every post written before Show and tell is in the stream, pinned first.
  const before = await readStream();
  note('existing-posts', { count: before.length, order: before.map(p => p.id), first: before[0], hubWithAddress: before.find(p => p.id === seeded.legacy.hubWithAddress) });
  assert('existing-posts', same([...before.map(p => p.id)].sort(), [...legacyIds].sort()), 'the stream should show exactly the four existing posts');
  assert('existing-posts', before[0].id === seeded.legacy.announcement && before[0].badges.includes('Announcement') && before[0].badges.includes('Pinned'), 'the pinned announcement should come first');
  const hubWithAddress = before.find(p => p.id === seeded.legacy.hubWithAddress), recap = before.find(p => p.id === seeded.legacy.feedRecap);
  assert('existing-posts', hubWithAddress.heading === null && hubWithAddress.text.includes('open-weight coding models'), 'an untitled Hub post should lead with its text');
  assert('existing-posts', hubWithAddress.bodyLinks.some(l => l.href === 'https://github.com/firebase/firebase-js-sdk/releases' && l.target === '_blank' && /noopener/.test(l.rel) && /noreferrer/.test(l.rel)), 'the address in an existing post should be a safe new-tab link');
  assert('existing-posts', hubWithAddress.commentsButton === '1 comment' && hubWithAddress.reactions.includes('👍 1'), `the old comment and reaction should show, got ${hubWithAddress.commentsButton} ${hubWithAddress.reactions}`);
  assert('existing-posts', recap.eventLink === `/events/${seeded.pastEventId}` && recap.heading?.text === 'November meetup recap', 'the old recap should keep its title and event');
  await clickText('1 comment', article(seeded.legacy.hubWithAddress));
  await waitFor(`!!${article(seeded.legacy.hubWithAddress)}.querySelector('.rich-text a[href="https://arxiv.org/abs/1706.03762"]')`, 20000, 'the old comment');
  const oldCommentLink = await evaluate(`(l => ({ target: l.getAttribute('target'), rel: l.getAttribute('rel') }))(${article(seeded.legacy.hubWithAddress)}.querySelector('.rich-text a[href="https://arxiv.org/abs/1706.03762"]'))`);
  note('old-comment-link', oldCommentLink);
  assert('old-comment-link', oldCommentLink.target === '_blank' && /noopener/.test(oldCommentLink.rel), 'the address in an old comment should be a safe new-tab link');
  await shot('desktop-1-existing-posts');

  // 4. A link post: the preview fills the title, with tool tags and the advice flag.
  await clickLabel('Share a link');
  await waitFor(`!!document.querySelector('input[aria-label="Link"]')`, 10000, 'the link field');
  const composer = `document.querySelector('input[aria-label="Post title"]').closest('.card')`;
  await fill('input[aria-label="Link"]', LINK_PAGE);
  await evaluate(`document.querySelector('input[aria-label="Post title"]').focus(); true`); // leaving the link field asks for its preview
  await waitFor(`!!${composer}.querySelector('[data-link-preview="card"]') && document.querySelector('input[aria-label="Post title"]').value.trim().length > 0`, 45000, 'the preview card and fetched title in the composer');
  await waitFor(`!!${composer}.querySelector('[data-link-preview="card"] img[src^="blob:"]')`, 20000, 'the preview picture in the composer');
  const fetchedTitle = await evaluate(`document.querySelector('input[aria-label="Post title"]').value`);
  await fill('textarea[aria-label="Post text"]', 'How they keep offline writes in order is worth a look before we build ours.');
  for (const tool of ['Firebase', 'TypeScript']) await fill('input[aria-label="Tools"]', `${tool},`);
  await clickText("I'd like advice", composer);
  const memberControls = await evaluate(`({ announcement: !!${buttonByText('Announcement', composer)}, pin: !!${buttonByText('Pin to top', composer)}, event: !!${composer}.querySelector('select[aria-label="Linked event"]') })`);
  note('link-composer', { fetchedTitle, memberControls });
  assert('link-composer', !memberControls.announcement && !memberControls.pin && memberControls.event, 'a member can link an event but cannot announce or pin');
  await shot('desktop-2-link-post-composer', false);
  const postedAt = Date.now();
  await clickText('Post', composer);
  await waitFor(`!document.querySelector('input[aria-label="Link"]') && [...document.querySelectorAll('article[data-post-id] h2')].some(h => h.textContent.trim() === ${q(fetchedTitle)})`, 30000, 'the link post in the stream');
  const linkPost = (await readStream()).find(p => p.heading?.text === fetchedTitle);
  await waitFor(`!!${article(linkPost.id)}.querySelector('[data-link-preview="card"] img[src^="blob:"]')`, 30000, 'the preview picture on the posted card');
  const linkCard = (await readStream()).find(p => p.id === linkPost.id);
  note('link-post', { id: linkCard.id, heading: linkCard.heading, badges: linkCard.badges, preview: linkCard.preview, text: linkCard.text, secondsToAppear: (Date.now() - postedAt) / 1000 });
  assert('link-post', linkCard.preview?.kind === 'card' && linkCard.preview.href === LINK_PAGE && linkCard.preview.picture && linkCard.preview.target === '_blank' && /noopener/.test(linkCard.preview.rel) && /noreferrer/.test(linkCard.preview.rel), 'the link post should show a safe preview card with its picture');
  assert('link-post', linkCard.badges.includes('Asking for advice') && linkCard.badges.includes('#Firebase') && linkCard.badges.includes('#TypeScript'), 'the link post should carry its tools and the advice flag');

  // 5. A written post: refused files get plain messages, then a photo goes up with it.
  await clickLabel('Write it here');
  await waitFor(`!!document.querySelector('textarea[aria-label="Post text"]') && !document.querySelector('input[aria-label="Link"]')`, 10000, 'the write composer');
  const writtenTitle = 'Kitchen inventory bot, week two';
  await fill('input[aria-label="Post title"]', writtenTitle);
  await fill('textarea[aria-label="Post text"]', `The camera now reads the **shelf labels**, so the bot stops ordering lemons we already have.\n\nThe HTTP spec helped with retries: ${PLAIN_PAGE}`);
  for (const tool of ['Claude', 'Python']) await fill('input[aria-label="Tools"]', `${tool},`);
  await clickText("I'd like advice", composer); await clickText('I could demo this', composer);
  await setFiles([files.notes, files.svg, files.huge]);
  await waitFor(`[...document.querySelectorAll('[role=alert]')].some(a => a.textContent.includes('huge.png'))`, 20000, 'the picture refusal messages');
  const refusals = await alertsText();
  note('picture-refusals', { messages: refusals });
  const refusal = refusals.find(t => t.includes('notes.txt')) ?? '';
  assert('picture-refusals', refusal.includes('“notes.txt” is not a photo or screenshot. Choose a JPEG, PNG, GIF or WebP picture.'), `unexpected message for a text file: ${refusal}`);
  assert('picture-refusals', refusal.includes('“drawing.svg” is not a photo or screenshot. Choose a JPEG, PNG, GIF or WebP picture.'), 'an SVG should be refused');
  assert('picture-refusals', /“huge\.png” is \d+(\.\d)? MB\. Pictures can be up to 5 MB each\./.test(refusal), 'an oversize picture should be refused with its size');
  assert('picture-refusals', await evaluate(`!document.querySelector('ul[aria-label="Pictures"]')`), 'no refused file may be attached');
  // Chrome shows a suggestion arrow inside a focused input with a list; the tag box hides it.
  // The arrow is a part of Chrome's own shadow tree, so it is read through the DevTools protocol.
  const toolArrow = async () => {
    const { root } = await send('DOM.getDocument', { depth: -1, pierce: true });
    const find = (node, test) => test(node) ? node : [...(node.children ?? []), ...(node.shadowRoots ?? [])].reduce((hit, child) => hit ?? find(child, test), null);
    const attr = (node, name) => { const a = node.attributes ?? []; const i = a.indexOf(name); return i >= 0 && i % 2 === 0 ? a[i + 1] : null; };
    const input = find(root, n => n.nodeName === 'INPUT' && attr(n, 'aria-label') === 'Tools');
    const arrow = input && find(input, n => attr(n, 'pseudo') === '-webkit-calendar-picker-indicator');
    if (!arrow) return null;
    const { computedStyle } = await send('CSS.getComputedStyleForNode', { nodeId: arrow.nodeId });
    return computedStyle.find(p => p.name === 'display')?.value ?? null;
  };
  await send('CSS.enable');
  const toolsFocused = await evaluate(`document.activeElement?.getAttribute('aria-label') === 'Tools'`);
  const toolArrowDisplay = await toolArrow();
  note('tool-box', { focused: toolsFocused, suggestionArrowDisplay: toolArrowDisplay });
  assert('tool-box', toolsFocused && toolArrowDisplay === 'none', 'the focused tool box should not show Chrome\'s suggestion arrow');
  await viewport(390, 844, true); await sleep(500);
  await evaluate(`document.querySelector('[role=alert]').scrollIntoView({ block: 'center', behavior: 'instant' }); true`); await sleep(400);
  await shot('mobile-1-picture-refusals', false);
  await viewport(1440, 1000, false); await sleep(400);
  await setFiles([files.photo]);
  await waitFor(`!!document.querySelector('ul[aria-label="Pictures"] img[alt="Picture 1: shelf.png"]') && ![...document.querySelectorAll('[role=alert]')].some(a => a.textContent.includes('huge.png'))`, 20000, 'the photo thumbnail');
  await clickText('Post', composer);
  await waitFor(`!document.querySelector('textarea[aria-label="Post text"]') && [...document.querySelectorAll('article[data-post-id] h2')].some(h => h.textContent.trim() === ${q(writtenTitle)})`, 30000, 'the written post in the stream');
  const writtenId = (await readStream()).find(p => p.heading?.text === writtenTitle).id;
  await waitFor(`!!${article(writtenId)}.querySelector('button[aria-label^="Open picture"] img[src^="blob:"]')`, 30000, 'the uploaded photo on the card');
  // Wait for the card's preview request to be answered, so "plain" is its final state.
  const t0 = Date.now(); while (!summary.previewResponses.some(r => r.url === PLAIN_PAGE) && Date.now() - t0 < 30000) await sleep(300);
  await sleep(500);
  const written = (await readStream()).find(p => p.id === writtenId);
  note('written-post', { id: writtenId, heading: written.heading, badges: written.badges, pictures: written.pictures, bodyLinks: written.bodyLinks, preview: written.preview, previewAnswer: summary.previewResponses.filter(r => r.url === PLAIN_PAGE) });
  assert('written-post', written.pictures.length === 1 && written.pictures[0].blob && written.pictures[0].alt === `Picture from ${writtenTitle}`, 'the photo should show on the card');
  assert('written-post', written.bodyLinks.some(l => l.href === PLAIN_PAGE && l.target === '_blank' && /noopener/.test(l.rel) && /noreferrer/.test(l.rel)), 'the address in the text should be a safe new-tab link');
  assert('written-post', await evaluate(`${article(writtenId)}.querySelector('.rich-text strong')?.textContent === 'shelf labels'`), 'bold text should render as bold');
  assert('written-post', summary.previewResponses.some(r => r.url === PLAIN_PAGE && r.status === 200) && written.preview?.kind === 'plain' && written.preview.href === PLAIN_PAGE, 'a page with nothing to preview should leave a clean link');
  assert('written-post', written.badges.includes('Asking for advice') && written.badges.includes('Could demo') && written.badges.includes('#Claude') && written.badges.includes('#Python'), 'the written post should carry its tools and flags');

  // 6. A comment with a web address.
  await clickText('0 comments', article(writtenId));
  await waitFor(`!!${article(writtenId)}.querySelector('textarea[aria-label="Write a comment"]')`, 10000, 'the comment box');
  await fill('textarea[aria-label="Write a comment"]', `Storage rules docs: ${COMMENT_LINK}`, article(writtenId));
  await clickText('Reply', article(writtenId));
  await waitFor(`!!${article(writtenId)}.querySelector('.rich-text a[href=${q(COMMENT_LINK)}]')`, 20000, 'the comment link');
  const commentLink = await evaluate(`(l => ({ target: l.getAttribute('target'), rel: l.getAttribute('rel'), text: l.textContent }))(${article(writtenId)}.querySelector('.rich-text a[href=${q(COMMENT_LINK)}]'))`);
  note('comment-link', commentLink);
  assert('comment-link', commentLink.target === '_blank' && /noopener/.test(commentLink.rel) && /noreferrer/.test(commentLink.rel) && commentLink.text === COMMENT_LINK, 'a comment address should be a safe new-tab link');
  await shot('desktop-3-new-posts');

  // 7. Filters, kept in the address.
  const filterIds = {};
  for (const [label, id] of [['Asking for advice', 'advice'], ['Could demo', 'demos'], ['Announcements', 'announcements'], ['Recaps', 'recaps']]) {
    await click(`[...document.querySelectorAll('button.filter-chip')].find(b => b.textContent.trim() === ${q(label)})`, label);
    await waitFor(`location.search === ${q(`?filter=${id}`)}`, 10000, `?filter=${id}`); await sleep(300);
    filterIds[id] = (await readStream()).map(p => p.id);
  }
  await click(`[...document.querySelectorAll('button.filter-chip')].find(b => b.textContent.trim() === 'All')`, 'All');
  await waitFor(`location.search === ''`, 10000, 'no filter');
  await click(`[...document.querySelectorAll('button.filter-chip')].find(b => b.textContent.trim() === '#Firebase')`, '#Firebase');
  await waitFor(`location.search === '?tool=Firebase'`, 10000, '?tool=Firebase'); await sleep(300);
  filterIds.toolFirebase = (await readStream()).map(p => p.id);
  note('filters', filterIds);
  assert('filters', same([...filterIds.advice].sort(), [linkPost.id, writtenId].sort()), 'advice should show the two new posts');
  assert('filters', same(filterIds.demos, [writtenId]), 'demos should show the written post');
  assert('filters', same(filterIds.announcements, [seeded.legacy.announcement]), 'announcements should show the old announcement');
  assert('filters', same(filterIds.recaps, [seeded.legacy.feedRecap]), 'recaps should show the old recap');
  assert('filters', same(filterIds.toolFirebase, [linkPost.id]), 'the Firebase tool should show the link post');

  // 8. Old addresses while signed in.
  const redirectsSignedIn = {};
  for (const [path, expected] of [['/chat', '/show-and-tell'], ['/feed', '/show-and-tell'], ['/announcements', '/show-and-tell?filter=announcements']]) {
    await openPage(`${base}${path}`, streamReady(1), path);
    redirectsSignedIn[path] = { landedOn: await where(), pressed: await evaluate(`[...document.querySelectorAll('button.filter-chip[aria-pressed="true"]')].map(b => b.textContent.trim())`), posts: (await readStream()).length };
    assert('old-addresses-signed-in', redirectsSignedIn[path].landedOn === expected, `${path} should land on ${expected}, got ${redirectsSignedIn[path].landedOn}`);
  }
  note('old-addresses-signed-in', redirectsSignedIn);
  assert('old-addresses-signed-in', same(redirectsSignedIn['/announcements'].pressed, ['Announcements']) && redirectsSignedIn['/announcements'].posts === 1, 'the old Announcements address should open the announcements filter');

  // 9. The author's profile lists their posts, old and new.
  const profileReady = `!!document.getElementById('member-posts') && document.querySelectorAll('section[aria-labelledby="member-posts"] article[data-post-id]').length >= 3`;
  await openPage(`${base}/community/${seeded.authorUid}`, profileReady, 'the profile posts');
  const profile = await evaluate(`(() => { const s = document.querySelector('section[aria-labelledby="member-posts"]'); return { heading: document.getElementById('member-posts').textContent.trim(),
    posts: [...s.querySelectorAll('article[data-post-id]')].map(a => ({ id: a.getAttribute('data-post-id'), heading: (h => h ? { level: h.tagName.toLowerCase(), text: h.textContent.trim() } : null)(a.querySelector('h1, h2, h3')), preview: a.querySelector('[data-link-preview]')?.getAttribute('data-link-preview') ?? null })) }; })()`);
  note('profile', profile);
  assert('profile', same(profile.posts.map(p => p.id), [writtenId, linkPost.id, seeded.legacy.hubPlain]), 'the profile should list the author\'s three posts, newest first, and nobody else\'s');
  assert('profile', profile.posts.slice(0, 2).every(p => p.heading?.level === 'h3'), 'post titles sit under the section heading');
  await shot('desktop-4-profile');
  await viewport(390, 844, true); await sleep(500);
  const profileMobile = await noOverflow('profile-mobile');
  await scrollToElement(`document.getElementById('member-posts')`);
  await shot('mobile-2-profile', false);
  note('profile-mobile', profileMobile);

  // 10. The post's own page.
  await viewport(1440, 1000, false);
  await openPage(`${base}/show-and-tell/${writtenId}`, `document.querySelector('article h1')?.textContent.trim() === ${q(writtenTitle)}`, 'the post page');
  await waitFor(`!!document.querySelector('article .rich-text a[href=${q(COMMENT_LINK)}]')`, 20000, 'comments open on the post page');
  note('post-page', { path: await where(), heading: await evaluate(`document.querySelector('article h1').textContent.trim()`) });

  // 11. Stored data, as written by the browser.
  const stored = fixture('posts');
  const storedLink = stored.find(p => p.id === linkPost.id), storedWritten = stored.find(p => p.id === writtenId);
  note('stored-posts', { count: stored.length, link: storedLink, written: storedWritten });
  assert('stored-posts', storedLink.kind === 'link' && storedLink.link_url === LINK_PAGE && same(storedLink.tools, ['Firebase', 'TypeScript']) && storedLink.wants_advice === true && storedLink.can_demo === false && same(storedLink.images, []) && storedLink.author_user_id === seeded.authorUid, 'the stored link post');
  assert('stored-posts', storedWritten.kind === 'write' && storedWritten.link_url === null && same(storedWritten.tools, ['Claude', 'Python']) && storedWritten.wants_advice === true && storedWritten.can_demo === true && storedWritten.images?.length === 1 && storedWritten.images[0].name === '1.png' && storedWritten.images[0].width === 640 && storedWritten.images[0].height === 360 && storedWritten.is_announcement === false && storedWritten.is_pinned === false, 'the stored written post');
  const storedFiles = fixture('files', `post-images/${seeded.authorUid}/`, MARKER);
  note('stored-files', { files: storedFiles, uploadedFrom: photo.length });
  assert('stored-files', storedFiles.length === 1 && storedFiles[0].name === `post-images/${seeded.authorUid}/${writtenId}/1.png` && storedFiles[0].contentType === 'image/png' && storedFiles[0].containsMarker === false && storedFiles[0].size < photo.length, 'one PNG, with its text metadata removed');
  const previews = fixture('previews');
  note('stored-previews', { previews });
  const githubPreview = previews.find(p => p.url === LINK_PAGE), plainPreview = previews.find(p => p.url === PLAIN_PAGE);
  assert('stored-previews', githubPreview?.status === 'ok' && /^link-previews\/[0-9a-f]{64}\.(png|jpg|gif|webp)$/.test(githubPreview.image_path ?? ''), 'the GitHub preview and its picture copy');
  assert('stored-previews', plainPreview?.status === 'none', 'the text page has nothing to preview');

  // 12. Pictures: signed-out visitors are refused, members can read, nobody can list.
  const memberToken = async email => { const r = await fetch('http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo-key', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password, returnSecureToken: true }) }); const j = await r.json(); assert('token', j.idToken, 'no ID token from the Auth emulator'); return j.idToken; };
  const memberBearer = { Authorization: `Bearer ${await memberToken(MEMBERS.member)}` };
  const objectUrl = path => `${STORAGE}/${encodeURIComponent(path)}?alt=media`;
  const photoPath = storedFiles[0].name;
  const pictureAccess = {
    photoSignedOut: (await fetch(objectUrl(photoPath))).status,
    photoMember: await (async () => { const r = await fetch(objectUrl(photoPath), { headers: memberBearer }); const b = Buffer.from(await r.arrayBuffer()); return { status: r.status, png: b.subarray(0, 8).toString('hex') === '89504e470d0a1a0a' }; })(),
    previewPictureSignedOut: (await fetch(objectUrl(githubPreview.image_path))).status,
    previewPictureMember: (await fetch(objectUrl(githubPreview.image_path), { headers: memberBearer })).status,
    listSignedOut: (await fetch(`${STORAGE}?prefix=${encodeURIComponent('post-images/')}`)).status,
    listMember: (await fetch(`${STORAGE}?prefix=${encodeURIComponent('post-images/')}`, { headers: memberBearer })).status,
  };
  note('picture-access', pictureAccess);
  assert('picture-access', pictureAccess.photoSignedOut === 403 && pictureAccess.previewPictureSignedOut === 403, 'signed-out visitors cannot read pictures');
  assert('picture-access', pictureAccess.photoMember.status === 200 && pictureAccess.photoMember.png && pictureAccess.previewPictureMember === 200, 'members can read pictures');
  assert('picture-access', pictureAccess.listSignedOut === 403 && pictureAccess.listMember === 403, 'nobody can list pictures');

  // 13. The preview service: signed-in members only, never a private, local or cloud-internal address.
  const sessionCookie = (await send('Network.getCookies', { urls: [base] })).cookies.find(c => c.name === '__session');
  assert('preview-service', sessionCookie, 'expected a __session cookie in the browser');
  const askPreview = async (url, headers = {}) => { const r = await fetch(`${base}/api/link-preview?url=${encodeURIComponent(url)}`, { headers }); let body = null; try { body = await r.json(); } catch { /* not JSON */ } return { status: r.status, cacheControl: r.headers.get('cache-control'), reason: body?.reason ?? null, previewTitle: body?.preview?.title ?? null }; };
  const service = {
    signedOut: await askPreview(LINK_PAGE),
    sessionCookieOnly: await askPreview(LINK_PAGE, { cookie: `__session=${sessionCookie.value}` }),
    signedInMember: await askPreview(LINK_PAGE, memberBearer),
  };
  // Control: the canary does catch a request sent to these names from this machine.
  canary.connections = 0; canary.requests.length = 0;
  const control = (await fetch('http://localtest.me/')).status;
  const controlConnections = canary.connections;
  canary.connections = 0; canary.requests.length = 0;
  const refusedAddresses = [
    ['name that resolves to loopback', 'http://localtest.me/'],
    ['loopback', 'http://127.0.0.1/'],
    ['IPv6 loopback', 'http://[::1]/'],
    ['localhost', 'http://localhost/'],
    ['private network', 'http://10.0.0.1/'],
    ['cloud metadata address', 'http://169.254.169.254/latest/meta-data/'],
    ['cloud metadata name', 'http://metadata.google.internal/computeMetadata/v1/'],
    ['name that resolves to the metadata address', 'http://169.254.169.254.nip.io/latest/meta-data/'],
    ['redirect to the metadata address', REDIRECTOR('http://169.254.169.254/latest/meta-data/')],
    ['redirect to a name that resolves to loopback', REDIRECTOR('http://localtest.me/')],
    ['redirect to loopback', REDIRECTOR('http://127.0.0.1/')],
    ['this app on a non-web port', `http://localhost:${appPort}/robots.txt`],
    ['another scheme', 'file:///etc/passwd'],
  ];
  service.refused = [];
  for (const [what, url] of refusedAddresses) service.refused.push({ what, url, ...(await askPreview(url, memberBearer)) });
  service.canary = { control, controlConnections, connectionsDuringRefusals: canary.connections, requests: canary.requests };
  note('preview-service', service);
  assert('preview-service', service.signedOut.status === 401 && service.sessionCookieOnly.status === 401, 'signed-out and cookie-only requests must be refused');
  assert('preview-service', service.signedInMember.status === 200 && !!service.signedInMember.previewTitle && service.signedInMember.cacheControl === 'private, no-store', 'a member gets the preview');
  assert('preview-service', control === 200 && controlConnections >= 1, 'the canary should see a direct request');
  for (const r of service.refused) assert('preview-service', r.status === 422 && !!r.reason, `${r.what} should be refused with 422, got ${r.status}`);
  assert('preview-service', service.refused.filter(r => r.what.startsWith('redirect')).every(r => r.reason === 'blocked_address' || r.reason === 'blocked_name'), 'redirects should be refused for where they lead');
  assert('preview-service', canary.connections === 0, `refused addresses must never be contacted; the canary saw ${canary.connections}`);

  // 14. An organizer announces, pins and links an event.
  await signOut();
  await navigate(`${base}/auth/sign-in?next=${encodeURIComponent('/show-and-tell')}`); await signInFormReady();
  await submitSignIn(MEMBERS.organizer);
  await waitFor(`location.pathname === '/show-and-tell'`, 30000, 'the organizer sign-in');
  try { await waitFor(streamReady(6), 30000, 'the stream for the organizer'); } catch { await openPage(`${base}/show-and-tell`, streamReady(6), 'the stream for the organizer'); }
  await sleep(600);
  await clickLabel('Write it here');
  await waitFor(`!!document.querySelector('textarea[aria-label="Post text"]') && !!${buttonByText('Announcement')}`, 10000, 'the organizer composer');
  const announcementTitle = 'Doors open at 6:30 for the January meetup';
  await fill('input[aria-label="Post title"]', announcementTitle);
  await fill('textarea[aria-label="Post text"]', 'Bring a laptop if you want to demo.');
  await evaluate(`(() => { const s = document.querySelector('select[aria-label="Linked event"]'); Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(s, ${q(seeded.upcomingEventId)}); s.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
  await clickText('Announcement', composer); await clickText('Pin to top', composer);
  await clickText('Post', composer);
  await waitFor(`document.querySelector('article[data-post-id] h2')?.textContent.trim() === ${q(announcementTitle)}`, 30000, 'the announcement at the top');
  const organizerView = await readStream();
  note('organizer', { first: organizerView[0], canPinEverywhere: organizerView.every(p => p.canPin) });
  assert('organizer', organizerView[0].badges.includes('Announcement') && organizerView[0].badges.includes('Pinned') && organizerView[0].eventLink === `/events/${seeded.upcomingEventId}`, 'the organizer announcement should be pinned first with its event');
  assert('organizer', organizerView.every(p => p.canPin) && organizerView.length === 7, 'organizers can pin any post');
  await shot('desktop-5-organizer-announcement');

  // 15. How it looks: phone and desktop, dark and light.
  await viewport(390, 844, true); await sleep(600);
  note('mobile-stream', await noOverflow('mobile-stream'));
  await evaluate(`window.scrollTo({ top: 0, behavior: 'instant' }); true`); await sleep(400);
  await shot('mobile-3-stream-top-dark', false);
  await scrollToElement(article(writtenId)); await shot('mobile-4-photo-post-dark', false);
  await scrollToElement(article(linkPost.id)); await shot('mobile-5-link-post-dark', false);
  await setTheme('light'); await sleep(500);
  await scrollToElement(article(writtenId)); await shot('mobile-6-photo-post-light', false);
  await viewport(1440, 1000, false); await sleep(500);
  await shot('desktop-6-stream-light');
  await setTheme('dark'); await sleep(300);

  // 16. The organizer removes the member's photo post; its picture goes with it (storage.rules lets organizers delete).
  await evaluate(`window.confirm = () => true; true`);
  await clickLabel('Delete post', article(writtenId));
  await waitFor(`!${article(writtenId)}`, 20000, 'the removed post to leave the stream');
  const removal = { postStored: fixture('posts').some(p => p.id === writtenId), files: fixture('files', `post-images/${seeded.authorUid}/`, MARKER) };
  note('organizer-removal', removal);
  assert('organizer-removal', !removal.postStored && removal.files.length === 0, "an organizer's removal should take the post and its picture");

  // 17. No page logged an error or threw along the way.
  assert('console', summary.console.length === 0, `the pages logged ${summary.console.length} errors`);

  summary.result = 'pass';
} catch (error) {
  summary.result = 'fail';
  summary.failure = redact(String(error.message));
  if (diagnose) { try { summary.failurePage = redact(await diagnose()); } catch { /* the page may be gone */ } }
  console.error(summary.failure);
} finally {
  summary.serverLogTail = redact(serverLog.slice(-2500));
  summary.finishedAt = new Date().toISOString();
  writeFileSync(join(outDir, 'browser-check.json'), `${JSON.stringify(summary, null, 2)}\n`);
  chrome.kill(); server.kill(); canaryServer.close();
}
process.exit(summary.result === 'pass' ? 0 : 1);
