// Follow-up to verify-live-release.mjs (the same release, the same method), Nexus task e88d6570.
//
// That check's write expectation failed. Besides the three sign-ins and the two reschedule dry runs it
// expected, the organizer's RSVP page (/events/rsvps) sent one POST /api/events/remind by itself when
// it loaded. The code says that request is the reminder composer's dry run
// (components/MeetingReminderPanel.tsx:35, `dryRun: true, composer: true`, unchanged in substance since
// 6c2c312), and the database read after that check was identical to the read before the release. This
// check observes the request itself instead of inferring it.
//
// A temporary organizer with no email address (Admin SDK account plus a temporary app_admins document)
// signs in on https://gayiclub.com as in verify-live-release.mjs, names itself in the display-name step
// and opens the RSVP page. A browser request filter lets a request to /api/events/remind or
// /api/events/reschedule through only when it is a POST whose JSON body has dry_run true (and, for the
// reschedule API, no confirmation value); anything else is failed in the browser before it leaves. The
// check presses nothing on the page. It records each filtered request's field names and its dry_run,
// composer and draft flags, and every site API request's method, path and status; it never reads a
// response body (the reminder draft lists members' addresses) or the attendee list. Afterwards the
// account, its profile and the app_admins document are removed and the counts are compared with the start.
//
// Usage: node verify-organizer-page-requests.mjs --out <evidence dir> --work <scratch dir> [--chrome-port 9392]
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const argv = process.argv.slice(2);
const opt = (name, fallback = null) => { const i = argv.indexOf(`--${name}`); return i >= 0 ? argv[i + 1] : fallback; };
const outDir = opt('out'), workDir = opt('work'), chromePort = Number(opt('chrome-port', '9392'));
if (!outDir || !workDir) throw new Error('--out and --work are required');
const resultFile = join(outDir, 'organizer-page-requests.json');
if (existsSync(resultFile)) throw new Error(`${resultFile} exists; this check never overwrites evidence`);
mkdirSync(outDir, { recursive: true }); mkdirSync(workDir, { recursive: true });

const PROJECT = 'gayiclub';
const require = createRequire('/Volumes/Projects/gay-i-concierge/package.json');
const { initializeApp, cert } = require('firebase-admin/app');
const { getAuth } = require('firebase-admin/auth');
const { getFirestore, Timestamp, GeoPoint, DocumentReference } = require('firebase-admin/firestore');
const admin = initializeApp({ credential: cert(require('/Volumes/Projects/gay-i-concierge/service-account.json')), projectId: PROJECT });
const auth = getAuth(admin), db = getFirestore(admin);

const origin = 'https://gayiclub.com';
// Public web config, as in apphosting.yaml.
const firebaseConfig = { apiKey: 'AIzaSyBHNWH7BsH3CkLidpkgoojOE-ArDfoOZIU', authDomain: 'gayiclub.firebaseapp.com', projectId: PROJECT, appId: '1:692568338842:web:431417ac41fa188e2a0a23' };
const SDK = 'https://www.gstatic.com/firebasejs/11.10.0';
const FILTERED = ['/api/events/remind', '/api/events/reschedule'];

const startedMs = Date.now();
const ORGANIZER = `qa-release-organizer-${startedMs}`;
const NAME = 'Release Check Organizer';
const summary = { origin, release: { build: 'build-2026-12-18-002', commit: 'db78f30' }, account: ORGANIZER, startedAt: new Date(startedMs).toISOString(), steps: [], console: [], apiRequests: [], requestFilter: [] };
let ok = true;
const redact = value => { if (typeof value === 'string') return value.replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '[email]'); if (Array.isArray(value)) return value.map(redact); if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, redact(v)])); return value; };
const note = (step, data = {}) => { const clean = redact({ step, at: new Date().toISOString(), ...data }); summary.steps.push(clean); console.log(step, JSON.stringify(clean).slice(0, 700)); };
const expect = (step, pass, data = {}) => { if (!pass) ok = false; note(step, { pass: !!pass, ...data }); return !!pass; };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const sha256 = text => createHash('sha256').update(text).digest('hex');
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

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

async function counts() {
  let accounts = 0, pageToken; const qaAccounts = [];
  do { const page = await auth.listUsers(1000, pageToken); accounts += page.users.length; qaAccounts.push(...page.users.filter(u => u.uid.startsWith('qa-')).map(u => u.uid)); pageToken = page.pageToken; } while (pageToken);
  const count = async name => (await db.collection(name).count().get()).data().count;
  const mail = await db.collection('email_reminders').get();
  const byStatus = {}; let meetingRescheduled = 0;
  for (const d of mail.docs) { const s = String(d.get('status')); byStatus[s] = (byStatus[s] || 0) + 1; if (d.get('kind') === 'meeting_rescheduled') meetingRescheduled++; }
  const mailSha256 = sha256(mail.docs.map(d => JSON.stringify([d.id, canon(d.data())])).sort().join('\n'));
  const now = Date.now();
  const next = (await db.collection('events').get()).docs.map(d => ({ id: d.id, at: millisOf(d.get('event_datetime')), data: d.data() }))
    .filter(e => e.at !== null && e.at >= now).sort((a, b) => a.at - b.at || (a.id < b.id ? -1 : 1))[0];
  return {
    accounts, qaAccounts, profiles: await count('user_profiles'), organizers: await count('app_admins'), rsvps: await count('rsvps'), meetingReschedules: await count('meeting_reschedules'),
    mail: { total: mail.size, byStatus: Object.fromEntries(Object.entries(byStatus).sort()), meetingRescheduled, documentsSha256: mailSha256 },
    nextMeeting: next ? { id: next.id, startsAt: new Date(next.at).toISOString(), documentSha256: sha256(JSON.stringify(canon(next.data))) } : null,
  };
}

async function cleanup() {
  const removed = { organizer: false, profile: false, account: false };
  const organizer = db.collection('app_admins').doc(ORGANIZER);
  if ((await organizer.get()).exists) { await organizer.delete(); removed.organizer = true; }
  const profile = db.collection('user_profiles').doc(ORGANIZER);
  if ((await profile.get()).exists) { await profile.delete(); removed.profile = true; }
  if (await auth.getUser(ORGANIZER).then(() => true, e => { if (e.code === 'auth/user-not-found') return false; throw e; })) { await auth.deleteUser(ORGANIZER); removed.account = true; }
  return removed;
}

const before = await counts();
note('counts-before', before);
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const profileDir = join(workDir, `chrome-profile-${startedMs}`);
let chrome = null, ws = null;

try {
  const user = await auth.createUser({ uid: ORGANIZER });
  expect('temp-account-created-without-email', !user.email && !user.phoneNumber && !user.displayName && user.providerData.length === 0, { uid: ORGANIZER, hasEmail: !!user.email });
  await db.collection('app_admins').doc(ORGANIZER).set({ user_id: ORGANIZER, created_at: Timestamp.now() });
  note('temp-organizer-marker-created', { doc: `app_admins/${ORGANIZER}` });

  chrome = spawn(CHROME, ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run', '--no-default-browser-check',
    `--remote-debugging-port=${chromePort}`, `--user-data-dir=${profileDir}`, '--window-size=1280,2000', 'about:blank'], { stdio: 'ignore' });
  let targets = [];
  for (let i = 0; i < 60 && !targets.length; i++) { try { targets = (await (await fetch(`http://127.0.0.1:${chromePort}/json`)).json()).filter(t => t.type === 'page'); } catch { /* not ready */ } if (!targets.length) await sleep(250); }
  if (!targets.length) throw new Error('headless Chrome did not start');
  ws = new WebSocket(targets[0].webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
  let counter = 0; const pending = new Map(); const requests = new Map();
  const send = (method, params = {}) => new Promise((resolve, reject) => { const id = ++counter; pending.set(id, { resolve, reject }); ws.send(JSON.stringify({ id, method, params })); });
  ws.onmessage = event => {
    const m = JSON.parse(event.data);
    if (m.id && pending.has(m.id)) { const { resolve, reject } = pending.get(m.id); pending.delete(m.id); if (m.error) reject(new Error(JSON.stringify(m.error))); else resolve(m.result); }
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') summary.console.push(redact({ type: 'console.error', page: summary.currentPage, text: m.params.args.map(a => a.value ?? a.description ?? '').join(' ').slice(0, 300) }));
    if (m.method === 'Runtime.exceptionThrown') summary.console.push(redact({ type: 'exception', page: summary.currentPage, text: String(m.params.exceptionDetails?.exception?.description ?? m.params.exceptionDetails?.text ?? '').slice(0, 300) }));
    if (m.method === 'Fetch.requestPaused') {
      const { requestId, request } = m.params;
      const path = new URL(request.url).pathname;
      let body = null; try { body = JSON.parse(request.postData ?? 'null'); } catch { body = null; }
      const isObject = !!body && typeof body === 'object' && !Array.isArray(body);
      const dryRun = request.method === 'POST' && isObject && body.dry_run === true && !(path === '/api/events/reschedule' && 'confirmation' in body);
      summary.requestFilter.push({ at: new Date().toISOString(), page: summary.currentPage, method: request.method, path, dryRun, composer: isObject ? body.composer === true : null,
        hasDraft: isObject ? 'draft' in body : null, fields: isObject ? Object.keys(body).sort() : null, action: dryRun ? 'let through' : 'failed in the browser' });
      if (dryRun) send('Fetch.continueRequest', { requestId }).catch(() => {});
      else { ok = false; send('Fetch.failRequest', { requestId, errorReason: 'BlockedByClient' }).catch(() => {}); }
    }
    if (m.method === 'Network.requestWillBeSent') {
      const url = new URL(m.params.request.url);
      if (url.origin === origin && url.pathname.startsWith('/api/')) requests.set(m.params.requestId, { method: m.params.request.method, path: url.pathname, page: summary.currentPage, startedTs: m.params.timestamp });
    }
    if (m.method === 'Network.responseReceived' && requests.has(m.params.requestId)) requests.get(m.params.requestId).status = m.params.response.status;
    if ((m.method === 'Network.loadingFinished' || m.method === 'Network.loadingFailed') && requests.has(m.params.requestId)) {
      const entry = requests.get(m.params.requestId); requests.delete(m.params.requestId);
      entry.durationMs = Math.round((m.params.timestamp - entry.startedTs) * 1000); delete entry.startedTs;
      if (m.method === 'Network.loadingFailed') entry.failed = m.params.errorText;
      summary.apiRequests.push(entry);
    }
  };
  const evaluate = async expression => { const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 300)); return r.result.value; };
  const waitFor = async (expression, timeoutMs) => { const t0 = Date.now(); while (Date.now() - t0 < timeoutMs) { try { if (await evaluate(expression)) return true; } catch { /* navigation in flight */ } await sleep(300); } return false; };
  const must = async (step, expression, timeoutMs) => { if (!(await waitFor(expression, timeoutMs))) throw new Error(`${step}: timed out after ${timeoutMs} ms`); };
  const navigate = async path => { summary.currentPage = path; await send('Page.navigate', { url: origin + path }); await sleep(500); };
  const q = JSON.stringify;
  const labelled = (label, scope = 'document') => `(l => l ? (document.getElementById(l.htmlFor) || l.querySelector('input, textarea')) : null)([...${scope}.querySelectorAll('label')].find(l => l.textContent.replace(/\\s+/g, ' ').trim() === ${q(label)}))`;
  const buttonByText = (label, scope = 'document') => `[...${scope}.querySelectorAll('button')].find(b => b.textContent.replace(/\\s+/g, ' ').trim() === ${q(label)})`;

  await send('Page.enable'); await send('Runtime.enable'); await send('Network.enable');
  await send('Fetch.enable', { patterns: FILTERED.map(path => ({ urlPattern: `${origin}${path}*`, requestStage: 'Request' })) });
  await send('Emulation.setFocusEmulationEnabled', { enabled: true });
  await send('Emulation.setTimezoneOverride', { timezoneId: 'America/New_York' });

  // Sign in as in verify-live-release.mjs: custom token in the page, then the site's own session route.
  const customToken = await auth.createCustomToken(ORGANIZER);
  await navigate('/'); await must('home', `document.readyState === 'complete'`, 30000);
  const code = `
    import { initializeApp } from '${SDK}/firebase-app.js';
    import { getAuth, signInWithCustomToken } from '${SDK}/firebase-auth.js';
    try {
      const auth = getAuth(initializeApp(${q(firebaseConfig)}));
      const cred = await signInWithCustomToken(auth, ${q(customToken)});
      const r = await fetch('/api/auth/session', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ idToken: await cred.user.getIdToken() }) });
      window.__signIn = { ok: true, uid: cred.user.uid, hasEmail: !!cred.user.email, sessionStatus: r.status };
    } catch (e) { window.__signIn = { ok: false, error: String((e && e.message) || e) }; }`;
  await evaluate(`(() => { window.__signIn = null; const s = document.createElement('script'); s.type = 'module'; s.textContent = ${q(code)}; document.head.appendChild(s); return true; })()`);
  await must('sign-in', 'window.__signIn !== null', 30000);
  const signedIn = await evaluate('window.__signIn');
  expect('signed-in', signedIn?.ok && signedIn.uid === ORGANIZER && !signedIn.hasEmail && signedIn.sessionStatus === 200, { signIn: signedIn });

  // The RSVP page: the display-name step first (a new account), then the page itself.
  const nameForm = `[...document.querySelectorAll('form')].find(f => [...f.querySelectorAll('h1')].some(h => h.textContent.trim() === 'What should we call you?'))`;
  await navigate('/events/rsvps');
  await must('display-name step', `!!${nameForm}`, 45000);
  await evaluate(`(() => { const el = ${labelled('Display name', nameForm)}; el.focus(); Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value').set.call(el, ${q(NAME)}); el.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
  await evaluate(`${buttonByText('Save and continue', nameForm)}.click(); true`);
  const rsvpStates = ['attendees', 'zero-rsvps', 'no-upcoming-meeting', 'error', 'forbidden'].map(s => `[data-state="${s}"]`).join(', ');
  const pageShown = await waitFor(`!${nameForm} && !!document.querySelector(${q(rsvpStates)})`, 45000);
  const state = pageShown ? await evaluate(`document.querySelector(${q(rsvpStates)}).getAttribute('data-state')`) : null;
  // Wait for the page's own reminder request to finish, then a little longer for anything after it.
  const t0 = Date.now(); while (!summary.apiRequests.some(r => r.path === '/api/events/remind') && Date.now() - t0 < 30000) await sleep(250);
  await sleep(5000);
  const controls = await evaluate(`({ reschedule: !!${buttonByText('Reschedule meeting')} })`);
  expect('organizer-page-loaded', pageShown && ['attendees', 'zero-rsvps'].includes(state) && controls.reschedule, { state, controls });

  summary.currentPage = null;
  const remind = summary.requestFilter.filter(r => r.path === '/api/events/remind');
  const reschedule = summary.requestFilter.filter(r => r.path === '/api/events/reschedule');
  const nonGet = summary.apiRequests.filter(r => r.method !== 'GET').map(r => ({ method: r.method, path: r.path, status: r.status ?? null, page: r.page }));
  expect('the-page-asks-for-the-reminder-draft-as-a-dry-run-only', remind.length === 1 && remind[0].method === 'POST' && remind[0].dryRun && remind[0].composer === true && remind[0].hasDraft === false
    && reschedule.length === 0 && same(nonGet.map(r => `${r.method} ${r.path} ${r.status}`), ['POST /api/auth/session 200', 'POST /api/events/remind 200']),
    { requestFilter: summary.requestFilter, nonGetApiRequests: nonGet });
  const afterPage = await counts();
  expect('nothing-queued-and-the-next-meeting-unchanged', same(afterPage.mail, before.mail) && same(afterPage.nextMeeting, before.nextMeeting) && afterPage.meetingReschedules === before.meetingReschedules,
    { mailBefore: before.mail, mailAfter: afterPage.mail, nextMeetingBefore: before.nextMeeting, nextMeetingAfter: afterPage.nextMeeting });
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
    expect('everything-the-check-made-is-gone-and-counts-match-the-start', same(after, before), { before, after, chromeProfileDeleted: !existsSync(profileDir) });
  } catch (error) { ok = false; note('after-counts-error', { message: String(error?.stack || error).slice(0, 600) }); }
  summary.finishedAt = new Date().toISOString();
  summary.ok = ok;
  delete summary.currentPage;
  writeFileSync(resultFile, JSON.stringify(redact(summary), null, 2) + '\n', 'utf8');
  console.log(ok ? 'ALL PASS' : 'FAILED');
  process.exit(ok ? 0 : 1);
}
