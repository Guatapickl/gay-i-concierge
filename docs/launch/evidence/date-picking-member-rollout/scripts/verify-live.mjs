// Signed-in live check of gayiclub.com after the build 1 rollout (Nexus task 6195f455).
//
// A temporary Firebase Auth account with no email address, no phone number and no display
// name is created with the Admin SDK. Headless Chrome signs it in on https://gayiclub.com with
// a custom token, using the official Firebase JS SDK at the exact version the site's lockfile
// pins (11.10.0, loaded from www.gstatic.com, which the site's Content-Security-Policy allows),
// then posts the ID token to the site's own POST /api/auth/session, which is what the site's
// sign-in does after Firebase Auth succeeds (syncSessionCookie in lib/firebase/authClient.ts).
// From then on every page is the live site's own code.
//
// Pages checked: /dates/2026-12, the signed-in home page (/), the December 13 meeting, the old
// ranked polls list (/vote) and one old ranked poll. Every expectation is recorded with pass or
// fail; screenshots are saved. Afterwards the temporary profile (created by the session route)
// and the account are deleted and the account and profile counts are compared with the start.
// It sends no email, answers nothing and writes nothing else. No token or cookie value is saved.
//
// Usage: node verify-live.mjs --out <evidence dir> --work <scratch dir> [--chrome-port 9363]
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const argv = process.argv.slice(2);
const opt = (name, fallback = null) => { const i = argv.indexOf(`--${name}`); return i >= 0 ? argv[i + 1] : fallback; };
const outDir = opt('out'), workDir = opt('work'), chromePort = Number(opt('chrome-port', '9363'));
if (!outDir || !workDir) throw new Error('--out and --work are required');
mkdirSync(outDir, { recursive: true }); mkdirSync(workDir, { recursive: true });

const require = createRequire('/Volumes/Projects/gay-i-concierge/package.json');
const { initializeApp, cert } = require('firebase-admin/app');
const { getAuth } = require('firebase-admin/auth');
const { getFirestore } = require('firebase-admin/firestore');
const admin = initializeApp({ credential: cert(require('/Volumes/Projects/gay-i-concierge/service-account.json')), projectId: 'gayiclub' });
const auth = getAuth(admin); const db = getFirestore(admin);

const origin = 'https://gayiclub.com';
// Public web config, as in apphosting.yaml.
const firebaseConfig = { apiKey: 'AIzaSyBHNWH7BsH3CkLidpkgoojOE-ArDfoOZIU', authDomain: 'gayiclub.firebaseapp.com', projectId: 'gayiclub', appId: '1:692568338842:web:431417ac41fa188e2a0a23' };
const SDK = 'https://www.gstatic.com/firebasejs/11.10.0';
const MEETING_ID = 'h54OozqepceXLj5V3wju';
const OLD_POLL_ID = 'k5J7IsmeXjkr9UWsWvbo';
const uid = `qa-rollout-check-${Date.now()}`;

const summary = { origin, uid, startedAt: new Date().toISOString(), steps: [], console: [], apiRequests: [], firestoreChannels: {} };
let ok = true;
const note = (step, data = {}) => { summary.steps.push({ step, at: new Date().toISOString(), ...data }); console.log(step, JSON.stringify(data).slice(0, 500)); };
const expect = (step, pass, data = {}) => { if (!pass) ok = false; note(step, { pass: !!pass, ...data }); return !!pass; };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const countAccounts = async () => { let n = 0, t; do { const p = await auth.listUsers(1000, t); n += p.users.length; t = p.pageToken; } while (t); return n; };
const countProfiles = async () => (await db.collection('user_profiles').count().get()).data().count;

const before = { accounts: await countAccounts(), profiles: await countProfiles() };
note('counts-before', before);

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const profileDir = join(workDir, `chrome-profile-${Date.now()}`);
let chrome = null, ws = null;

try {
  const user = await auth.createUser({ uid });
  expect('temp-account-created-without-email', !user.email && !user.phoneNumber && !user.displayName && user.providerData.length === 0,
    { uid, hasEmail: !!user.email, hasPhone: !!user.phoneNumber, hasDisplayName: !!user.displayName, signInProviders: user.providerData.length });
  const customToken = await auth.createCustomToken(uid);

  chrome = spawn(CHROME, ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run', '--no-default-browser-check',
    `--remote-debugging-port=${chromePort}`, `--user-data-dir=${profileDir}`, '--window-size=1280,1400', 'about:blank'], { stdio: 'ignore' });
  let targets = [];
  for (let i = 0; i < 60 && !targets.length; i++) { try { targets = (await (await fetch(`http://127.0.0.1:${chromePort}/json`)).json()).filter(t => t.type === 'page'); } catch { /* not ready */ } if (!targets.length) await sleep(250); }
  if (!targets.length) throw new Error('headless Chrome did not start');
  ws = new WebSocket(targets[0].webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
  let counter = 0; const pending = new Map(); const methods = new Map();
  ws.onmessage = event => {
    const m = JSON.parse(event.data);
    if (m.id && pending.has(m.id)) { const { resolve, reject } = pending.get(m.id); pending.delete(m.id); if (m.error) reject(new Error(JSON.stringify(m.error))); else resolve(m.result); }
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') summary.console.push({ type: 'console.error', page: summary.currentPage, text: m.params.args.map(a => a.value ?? a.description ?? '').join(' ').slice(0, 300) });
    if (m.method === 'Runtime.exceptionThrown') summary.console.push({ type: 'exception', page: summary.currentPage, text: String(m.params.exceptionDetails?.exception?.description ?? m.params.exceptionDetails?.text ?? '').slice(0, 300) });
    if (m.method === 'Network.requestWillBeSent') {
      const url = new URL(m.params.request.url);
      if (url.origin === origin && url.pathname.startsWith('/api/')) methods.set(m.params.requestId, { method: m.params.request.method, path: url.pathname, page: summary.currentPage });
      const channel = url.hostname === 'firestore.googleapis.com' ? (url.pathname.match(/Firestore\/(\w+)\//)?.[1] ?? 'other') : null;
      if (channel) summary.firestoreChannels[channel] = (summary.firestoreChannels[channel] || 0) + 1;
    }
    if (m.method === 'Network.responseReceived' && methods.has(m.params.requestId)) summary.apiRequests.push({ ...methods.get(m.params.requestId), status: m.params.response.status });
  };
  const send = (method, params = {}) => new Promise((resolve, reject) => { const id = ++counter; pending.set(id, { resolve, reject }); ws.send(JSON.stringify({ id, method, params })); });
  const evaluate = async expression => { const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 300)); return r.result.value; };
  const waitFor = async (expression, timeoutMs, what) => { const t0 = Date.now(); while (Date.now() - t0 < timeoutMs) { try { if (await evaluate(expression)) return true; } catch { /* navigation in flight */ } await sleep(300); } return false; };
  const open = async (path, ready, what) => {
    summary.currentPage = path;
    await send('Page.navigate', { url: origin + path });
    await sleep(500);
    const arrived = await waitFor(ready, 45000, what);
    await sleep(800); // let late renders settle before reading and capturing
    return arrived;
  };
  const shot = async (name, clip) => { const r = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true, ...(clip ? { clip: { ...clip, scale: 1 } } : {}) }); writeFileSync(join(outDir, `${name}.png`), Buffer.from(r.data, 'base64')); note('screenshot', { name: `${name}.png` }); };
  const viewport = (width, height, mobile = false) => send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: mobile ? 2 : 1, mobile });
  const text = selector => `(document.querySelector(${JSON.stringify(selector)})?.innerText ?? '').trim()`;
  const bodyText = `(document.querySelector('main') ?? document.body).innerText.replace(/\\s+/g, ' ').trim()`;
  const sessionCookie = async () => (await send('Network.getCookies', { urls: [origin] })).cookies.find(c => c.name === '__session') ?? null;

  await send('Page.enable'); await send('Runtime.enable'); await send('Network.enable');
  await send('Emulation.setTimezoneOverride', { timezoneId: 'America/New_York' });
  await send('Emulation.setLocaleOverride', { locale: 'en-US' });
  await viewport(1280, 1400);

  // 1. A guest on the public front page, then sign the temporary member in.
  await open('/', `document.readyState === 'complete'`, 'the public front page');
  expect('guest-has-no-session-cookie', !(await sessionCookie()), { path: await evaluate('location.pathname') });
  const moduleCode = `
    import { initializeApp } from '${SDK}/firebase-app.js';
    import { getAuth, signInWithCustomToken } from '${SDK}/firebase-auth.js';
    try {
      const auth = getAuth(initializeApp(${JSON.stringify(firebaseConfig)}));
      const cred = await signInWithCustomToken(auth, ${JSON.stringify(customToken)});
      const idToken = await cred.user.getIdToken();
      const r = await fetch('/api/auth/session', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ idToken }) });
      window.__rolloutSignIn = { ok: true, uid: cred.user.uid, hasEmail: !!cred.user.email, sessionStatus: r.status, sessionBody: await r.json().catch(() => null) };
    } catch (e) { window.__rolloutSignIn = { ok: false, error: String((e && e.message) || e) }; }`;
  await evaluate(`(() => { window.__rolloutSignIn = null; const s = document.createElement('script'); s.type = 'module'; s.textContent = ${JSON.stringify(moduleCode)}; document.head.appendChild(s); return true; })()`);
  await waitFor('window.__rolloutSignIn !== null', 30000, 'the custom-token sign-in');
  const signIn = await evaluate('window.__rolloutSignIn');
  const cookie = await sessionCookie();
  expect('member-signed-in-with-session-cookie', signIn?.ok && signIn.uid === uid && !signIn.hasEmail && signIn.sessionStatus === 200 && signIn.sessionBody?.ok === true && !!cookie,
    { signIn, sessionCookie: cookie ? { present: true, httpOnly: cookie.httpOnly, secure: cookie.secure, sameSite: cookie.sameSite ?? null } : { present: false } });

  // 2. /dates/2026-12: the member sees that there is no date picking for December 2026.
  const datesReady = `/No date picking for|Sign in to pick your dates|Pick your December dates/.test(document.body?.innerText ?? '') || !!document.querySelector('[role=alert]')`;
  const arrived = await open('/dates/2026-12', datesReady, 'the December calendar page');
  const dates = await evaluate(`(() => { const card = [...document.querySelectorAll('p.font-semibold')].map(p => p.innerText.trim());
    return { path: location.pathname, title: document.title, cardHeadings: card, text: ${bodyText}.slice(0, 600), grid: !!document.querySelector('[data-testid=date-picking-grid]'),
      alerts: [...document.querySelectorAll('[role=alert]')].map(a => a.innerText.trim()), meetingsLink: [...document.querySelectorAll('a')].find(a => a.innerText.trim() === 'Meetings')?.getAttribute('href') ?? null }; })()`);
  expect('dates-2026-12-shows-no-date-picking-for-december-2026', arrived && dates.path === '/dates/2026-12' && dates.cardHeadings.includes('No date picking for December 2026')
    && dates.text.includes('The calendar opens when the club sends its date-picking email.') && !dates.grid && !dates.text.includes('Sign in to pick your dates') && dates.alerts.length === 0, dates);
  await shot('live-1-dates-2026-12-signed-in');
  await viewport(390, 844, true); await sleep(600);
  await shot('live-2-dates-2026-12-signed-in-mobile');
  await viewport(1280, 1400); await sleep(300);

  // 3. The signed-in home page shows the dashboard with the December 13 meeting as the next meetup.
  const homeReady = `/Welcome back/.test(${text('h1')}) && !/Loading your dashboard/.test(document.body.innerText)`;
  await viewport(1024, 1400); // one column, so the clipped screenshot holds only the greeting and the next meetup
  const homeArrived = await open('/', homeReady, 'the signed-in dashboard');
  const home = await evaluate(`(() => { const section = [...document.querySelectorAll('section')].find(s => /Next meetup/i.test(s.innerText));
    return { path: location.pathname, h1: ${text('h1')}, nextMeetup: section ? section.innerText.replace(/\\s+/g, ' ').trim() : null,
      eventLink: section?.querySelector('a[href^="/events/"]')?.getAttribute('href') ?? null, dashboardError: /Some dashboard updates could not load/.test(document.body.innerText),
      dateVoteCard: /Date vote open/i.test(document.body.innerText),
      clipBottom: section ? Math.ceil(section.getBoundingClientRect().bottom + window.scrollY + 16) : null }; })()`);
  expect('home-signed-in-dashboard-with-december-13-meeting', homeArrived && home.path === '/' && home.h1.startsWith('Welcome back') && !home.dashboardError
    && /Gay I Club Meeting/.test(home.nextMeetup ?? '') && /Dec\s*13/i.test(home.nextMeetup ?? '') && /Sun 6:30 PM/i.test(home.nextMeetup ?? '') && home.eventLink === `/events/${MEETING_ID}`,
    { ...home, nextMeetup: home.nextMeetup });
  expect('home-shows-no-open-date-vote', !home.dateVoteCard, { dateVoteCard: home.dateVoteCard });
  await shot('live-3-home-signed-in-next-meetup', home.clipBottom ? { x: 0, y: 0, width: 1024, height: home.clipBottom } : undefined);
  await viewport(1280, 1400); await sleep(300);

  // 4. The December 13 meeting page.
  const meetingReady = `/Gay I Club Meeting/.test(${text('h1')}) || /Event not found/.test(document.body?.innerText ?? '')`;
  const meetingArrived = await open(`/events/${MEETING_ID}`, meetingReady, 'the December 13 meeting');
  const meeting = await evaluate(`(() => ({ path: location.pathname, h1: ${text('h1')}, text: ${bodyText}.slice(0, 700), notFound: /Event not found/.test(document.body.innerText) }))()`);
  expect('meeting-page-december-13-2026-at-6-30-pm', meetingArrived && !meeting.notFound && meeting.h1 === 'Gay I Club Meeting' && /Sunday, December 13, 2026/i.test(meeting.text) && /6:30 PM/i.test(meeting.text),
    { path: meeting.path, h1: meeting.h1, hasDate: /Sunday, December 13, 2026/i.test(meeting.text), hasTime: /6:30 PM/i.test(meeting.text), notFound: meeting.notFound });
  await shot('live-4-meeting-2026-12-13');

  // 5. The old ranked polls list, and one old ranked poll.
  const votesReady = `/Meeting date votes/.test(${text('h1')}) || /Sign in to vote/.test(document.body?.innerText ?? '')`;
  const votesArrived = await open('/vote', votesReady, 'the polls list');
  const votes = await evaluate(`(() => { const sections = [...document.querySelectorAll('section')]; const closed = sections.find(s => /CLOSED/.test(s.querySelector('h2')?.innerText ?? ''));
    return { path: location.pathname, h1: ${text('h1')}, noOpenPolls: /No open polls right now/.test(document.body.innerText), signInPrompt: /Sign in to vote/.test(document.body.innerText),
      closed: closed ? [...closed.querySelectorAll('a')].map(a => ({ title: a.innerText.trim(), href: a.getAttribute('href') })) : [] }; })()`);
  expect('old-ranked-polls-list-loads', votesArrived && votes.h1 === 'Meeting date votes' && !votes.signInPrompt && votes.noOpenPolls && votes.closed.length === 3 && votes.closed.every(p => p.href.startsWith('/vote/')), votes);
  await shot('live-5-old-ranked-polls');
  const pollReady = `(!!document.querySelector('h1') && !/Loading poll/.test(document.body.innerText)) || /Poll not found/.test(document.body?.innerText ?? '')`;
  const pollArrived = await open(`/vote/${OLD_POLL_ID}`, pollReady, 'an old ranked poll');
  const poll = await evaluate(`(() => ({ path: location.pathname, h1: ${text('h1')}, notFound: /Poll not found/.test(document.body.innerText), text: ${bodyText}.slice(0, 500) }))()`);
  expect('old-ranked-poll-page-loads', pollArrived && !poll.notFound && poll.path === `/vote/${OLD_POLL_ID}` && poll.h1.length > 0, poll);
  await shot('live-6-old-ranked-poll');

  summary.currentPage = null;
  expect('no-client-firestore-writes', !summary.firestoreChannels.Write, { firestoreChannels: summary.firestoreChannels });
  const posts = summary.apiRequests.filter(r => r.method !== 'GET');
  expect('only-write-request-was-the-session-sign-in', posts.length === 1 && posts[0].path === '/api/auth/session' && posts[0].status === 200, { nonGetApiRequests: posts });
} catch (error) {
  ok = false;
  note('error', { message: String(error?.stack || error).slice(0, 600) });
} finally {
  try { ws?.close(); } catch { /* already closed */ }
  if (chrome) { chrome.kill('SIGTERM'); await sleep(1500); }
  rmSync(profileDir, { recursive: true, force: true }); // holds the temporary member's tokens; scratch only
  await db.collection('user_profiles').doc(uid).delete().catch(e => note('cleanup-profile-error', { message: e.message }));
  await auth.deleteUser(uid).catch(e => note('cleanup-account-error', { message: e.message }));
  const after = { accounts: await countAccounts(), profiles: await countProfiles() };
  const gone = await auth.getUser(uid).then(() => false, e => e.code === 'auth/user-not-found');
  const profileGone = !(await db.collection('user_profiles').doc(uid).get()).exists;
  expect('temp-account-and-profile-removed-counts-unchanged', gone && profileGone && after.accounts === before.accounts && after.profiles === before.profiles, { before, after, accountGone: gone, profileGone, chromeProfileDeleted: true });
  summary.finishedAt = new Date().toISOString();
  summary.ok = ok;
  delete summary.currentPage;
  writeFileSync(join(outDir, 'live-verification.json'), JSON.stringify(summary, null, 2) + '\n', 'utf8');
  console.log(ok ? 'ALL PASS' : 'FAILED');
  process.exit(ok ? 0 : 1);
}
