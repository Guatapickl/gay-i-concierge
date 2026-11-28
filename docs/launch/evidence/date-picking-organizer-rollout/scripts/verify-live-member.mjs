// Signed-in live check of gayiclub.com after the build 2 rollout (Nexus task 8cb5ae9a).
//
// Same method as build 1's check (docs/launch/evidence/date-picking-member-rollout/scripts/verify-live.mjs):
// a temporary Firebase Auth account with no email address, no phone number and no display name is
// created with the Admin SDK. Headless Chrome signs it in on https://gayiclub.com with a custom token,
// using the official Firebase JS SDK at the version the site's lockfile pins (11.10.0, loaded from
// www.gstatic.com, which the site's Content-Security-Policy allows), then posts the ID token to the
// site's own POST /api/auth/session, which is what the site's sign-in does after Firebase Auth
// succeeds. From then on every page is the live site's own code.
//
// What it checks, as a signed-in member who is not an organizer:
//   1. GET /api/dates/organizer and GET /api/dates/2026-12/results with the member's ID token answer
//      403 "Organizers only." (read-only GETs; both routes check sign-in and app_admins first);
//   2. /dates/manage shows "Date picking controls are for organizers only." and none of the controls;
//   3. /dates/2026-12/results shows "Date picking results are for organizers only.";
//   4. /dates/2026-12, the member calendar, shows that there is no date picking for December 2026;
//   5. the signed-in home page shows the December 13 meeting as the next meetup and no organizer link;
//   6. /events lists the December 13 meeting and shows none of the organizer buttons;
//   7. the December 13 meeting page.
// Nothing on the site is clicked. Afterwards the temporary profile (created by the session route) and
// the account are deleted and the account and profile counts are compared with the start. It sends no
// email, answers nothing and writes nothing else. No token or cookie value is saved.
//
// Usage: node verify-live-member.mjs --out <evidence dir> --work <scratch dir> [--chrome-port 9373]
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const argv = process.argv.slice(2);
const opt = (name, fallback = null) => { const i = argv.indexOf(`--${name}`); return i >= 0 ? argv[i + 1] : fallback; };
const outDir = opt('out'), workDir = opt('work'), chromePort = Number(opt('chrome-port', '9373'));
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
const MONTH = '2026-12';
const ORGANIZER_HREFS = ['/dates/manage', '/events/rsvps', '/events/new'];
const uid = `qa-rollout-check-${Date.now()}`;

const summary = { origin, uid, startedAt: new Date().toISOString(), steps: [], console: [], apiRequests: [], firestoreChannels: {} };
let ok = true;
const note = (step, data = {}) => { summary.steps.push({ step, at: new Date().toISOString(), ...data }); console.log(step, JSON.stringify(data).slice(0, 500)); };
const expect = (step, pass, data = {}) => { if (!pass) ok = false; note(step, { pass: !!pass, ...data }); return !!pass; };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const listAccounts = async () => {
  let accounts = 0, t; const qaAccounts = [];
  do { const p = await auth.listUsers(1000, t); accounts += p.users.length; qaAccounts.push(...p.users.filter(u => u.uid.startsWith('qa-')).map(u => u.uid)); t = p.pageToken; } while (t);
  return { accounts, qaAccounts };
};
const countProfiles = async () => (await db.collection('user_profiles').count().get()).data().count;

const before = { ...(await listAccounts()), profiles: await countProfiles() };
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
  const waitFor = async (expression, timeoutMs) => { const t0 = Date.now(); while (Date.now() - t0 < timeoutMs) { try { if (await evaluate(expression)) return true; } catch { /* navigation in flight */ } await sleep(300); } return false; };
  const open = async (path, ready) => {
    summary.currentPage = path;
    await send('Page.navigate', { url: origin + path });
    await sleep(500);
    const arrived = await waitFor(ready, 45000);
    await sleep(800); // let late renders settle before reading and capturing
    return arrived;
  };
  const shot = async (name, clip) => { const r = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true, ...(clip ? { clip: { ...clip, scale: 1 } } : {}) }); writeFileSync(join(outDir, `${name}.png`), Buffer.from(r.data, 'base64')); note('screenshot', { name: `${name}.png` }); };
  const viewport = (width, height, mobile = false) => send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: mobile ? 2 : 1, mobile });
  const text = selector => `(document.querySelector(${JSON.stringify(selector)})?.innerText ?? '').trim()`;
  const bodyText = `(document.querySelector('main') ?? document.body).innerText.replace(/\\s+/g, ' ').trim()`;
  const alerts = `[...document.querySelectorAll('[role=alert]')].map(a => a.innerText.replace(/\\s+/g, ' ').trim())`;
  const organizerLinks = `[...document.querySelectorAll('a')].map(a => a.getAttribute('href')).filter(h => ${JSON.stringify(ORGANIZER_HREFS)}.includes(h))`;
  const sessionCookie = async () => (await send('Network.getCookies', { urls: [origin] })).cookies.find(c => c.name === '__session') ?? null;
  const pageApi = (page, path) => summary.apiRequests.filter(r => r.page === page && r.path === path);

  await send('Page.enable'); await send('Runtime.enable'); await send('Network.enable');
  await send('Emulation.setTimezoneOverride', { timezoneId: 'America/New_York' });
  await send('Emulation.setLocaleOverride', { locale: 'en-US' });
  await viewport(1280, 1400);

  // 1. A guest on the public front page; sign the temporary member in, then ask the two organizer
  // APIs directly with the member's ID token (GET only).
  await open('/', `document.readyState === 'complete'`);
  expect('guest-has-no-session-cookie', !(await sessionCookie()), { path: await evaluate('location.pathname') });
  const moduleCode = `
    import { initializeApp } from '${SDK}/firebase-app.js';
    import { getAuth, signInWithCustomToken } from '${SDK}/firebase-auth.js';
    try {
      const auth = getAuth(initializeApp(${JSON.stringify(firebaseConfig)}));
      const cred = await signInWithCustomToken(auth, ${JSON.stringify(customToken)});
      const idToken = await cred.user.getIdToken();
      const r = await fetch('/api/auth/session', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ idToken }) });
      const sessionBody = await r.json().catch(() => null);
      const read = async path => {
        const res = await fetch(path, { cache: 'no-store', headers: { Authorization: 'Bearer ' + idToken } });
        const data = await res.json().catch(() => null);
        return { path, status: res.status, body: res.status === 200 ? { keys: Object.keys(data ?? {}) } : data };
      };
      window.__rolloutSignIn = { ok: true, uid: cred.user.uid, hasEmail: !!cred.user.email, sessionStatus: r.status, sessionBody,
        organizerApi: await read('/api/dates/organizer'), resultsApi: await read('/api/dates/${MONTH}/results') };
    } catch (e) { window.__rolloutSignIn = { ok: false, error: String((e && e.message) || e) }; }`;
  await evaluate(`(() => { window.__rolloutSignIn = null; const s = document.createElement('script'); s.type = 'module'; s.textContent = ${JSON.stringify(moduleCode)}; document.head.appendChild(s); return true; })()`);
  await waitFor('window.__rolloutSignIn !== null', 30000);
  const signIn = await evaluate('window.__rolloutSignIn');
  const cookie = await sessionCookie();
  const { organizerApi = null, resultsApi = null, ...signInRest } = signIn ?? {};
  expect('member-signed-in-with-session-cookie', signIn?.ok && signIn.uid === uid && !signIn.hasEmail && signIn.sessionStatus === 200 && signIn.sessionBody?.ok === true && !!cookie,
    { signIn: signInRest, sessionCookie: cookie ? { present: true, httpOnly: cookie.httpOnly, secure: cookie.secure, sameSite: cookie.sameSite ?? null } : { present: false } });
  expect('organizer-api-refuses-the-member-with-403', organizerApi?.status === 403 && organizerApi.body?.error === 'Organizers only.', { organizerApi });
  expect('results-api-refuses-the-member-with-403', resultsApi?.status === 403 && resultsApi.body?.error === 'Organizers only.', { resultsApi });

  // 2. /dates/manage: the page asks the organizer API, gets 403 and shows the organizers-only notice.
  const manageReady = `!/Loading date picking/.test(document.body?.innerText ?? '') && (!!document.querySelector('[role=alert]') || !!document.querySelector('[data-testid=next-month-status]'))`;
  const manageArrived = await open('/dates/manage', manageReady);
  const manage = await evaluate(`(() => ({ path: location.pathname, alerts: ${alerts},
    controls: [...document.querySelectorAll('button')].map(b => b.innerText.trim()).filter(t => /Send it now|Hold this month|Remove the hold/.test(t)),
    nextMonthStatus: !!document.querySelector('[data-testid=next-month-status]'),
    organizerHeading: [...document.querySelectorAll('h1')].some(h => h.innerText.trim() === 'Date picking') }))()`);
  const manageApi = pageApi('/dates/manage', '/api/dates/organizer');
  expect('dates-manage-refuses-the-member', manageArrived && manage.path === '/dates/manage' && manage.alerts.some(a => a.includes('Date picking controls are for organizers only.'))
    && manage.controls.length === 0 && !manage.nextMonthStatus && !manage.organizerHeading && manageApi.length > 0 && manageApi.every(r => r.method === 'GET' && r.status === 403),
    { ...manage, pageApiRequests: manageApi });
  await shot('live-1-dates-manage-refused');

  // 3. The results page refuses the member the same way.
  const resultsPath = `/dates/${MONTH}/results`;
  const resultsArrived = await open(resultsPath, `!!document.querySelector('[role=alert]')`);
  const results = await evaluate(`(() => ({ path: location.pathname, alerts: ${alerts} }))()`);
  const resultsPageApi = pageApi(resultsPath, `/api/dates/${MONTH}/results`);
  expect('dates-results-refuses-the-member', resultsArrived && results.path === resultsPath && results.alerts.some(a => a.includes('Date picking results are for organizers only.'))
    && resultsPageApi.length > 0 && resultsPageApi.every(r => r.method === 'GET' && r.status === 403), { ...results, pageApiRequests: resultsPageApi });
  await shot('live-2-dates-results-refused');

  // 4. /dates/2026-12: the member calendar says there is no date picking for December 2026.
  const datesReady = `/No date picking for|Sign in to pick your dates|Pick your December dates/.test(document.body?.innerText ?? '') || !!document.querySelector('[role=alert]')`;
  const datesArrived = await open(`/dates/${MONTH}`, datesReady);
  const dates = await evaluate(`(() => { const card = [...document.querySelectorAll('p.font-semibold')].map(p => p.innerText.trim());
    return { path: location.pathname, title: document.title, cardHeadings: card, text: ${bodyText}.slice(0, 600), grid: !!document.querySelector('[data-testid=date-picking-grid]'),
      alerts: ${alerts}, meetingsLink: [...document.querySelectorAll('a')].find(a => a.innerText.trim() === 'Meetings')?.getAttribute('href') ?? null }; })()`);
  expect('dates-2026-12-shows-no-date-picking-for-december-2026', datesArrived && dates.path === `/dates/${MONTH}` && dates.cardHeadings.includes('No date picking for December 2026')
    && dates.text.includes('The calendar opens when the club sends its date-picking email.') && !dates.grid && !dates.text.includes('Sign in to pick your dates') && dates.alerts.length === 0, dates);
  await shot('live-3-dates-2026-12-signed-in');
  await viewport(390, 844, true); await sleep(600);
  await shot('live-4-dates-2026-12-signed-in-mobile');
  await viewport(1280, 1400); await sleep(300);

  // 5. The signed-in home page: the dashboard with the December 13 meeting as the next meetup.
  const homeReady = `/Welcome back/.test(${text('h1')}) && !/Loading your dashboard/.test(document.body.innerText)`;
  await viewport(1024, 1400); // one column, so the clipped screenshot holds only the greeting and the next meetup
  const homeArrived = await open('/', homeReady);
  const home = await evaluate(`(() => { const section = [...document.querySelectorAll('section')].find(s => /Next meetup/i.test(s.innerText));
    return { path: location.pathname, h1: ${text('h1')}, nextMeetup: section ? section.innerText.replace(/\\s+/g, ' ').trim() : null,
      eventLink: section?.querySelector('a[href^="/events/"]')?.getAttribute('href') ?? null, dashboardError: /Some dashboard updates could not load/.test(document.body.innerText),
      dateVoteCard: /Date vote open/i.test(document.body.innerText), organizerLinks: ${organizerLinks},
      clipBottom: section ? Math.ceil(section.getBoundingClientRect().bottom + window.scrollY + 16) : null }; })()`);
  expect('home-signed-in-dashboard-with-december-13-meeting', homeArrived && home.path === '/' && home.h1.startsWith('Welcome back') && !home.dashboardError
    && /Gay I Club Meeting/.test(home.nextMeetup ?? '') && /Dec\s*13/i.test(home.nextMeetup ?? '') && /Sun 6:30 PM/i.test(home.nextMeetup ?? '') && home.eventLink === `/events/${MEETING_ID}`, home);
  expect('home-shows-no-open-date-vote-and-no-organizer-links', !home.dateVoteCard && home.organizerLinks.length === 0, { dateVoteCard: home.dateVoteCard, organizerLinks: home.organizerLinks });
  await shot('live-5-home-signed-in-next-meetup', home.clipBottom ? { x: 0, y: 0, width: 1024, height: home.clipBottom } : undefined);
  await viewport(1280, 1400); await sleep(300);

  // 6. /events lists the December 13 meeting and none of the organizer buttons (Next meeting RSVPs,
  // Date picking, New Event), which build 2 shows to organizers only.
  const eventsReady = `/Upcoming events/i.test(document.body?.innerText ?? '') && !/Loading events/i.test(document.body.innerText)`;
  const eventsArrived = await open('/events', eventsReady);
  const events = await evaluate(`(() => { const card = document.querySelector('a[href="/events/${MEETING_ID}"]')?.closest('li');
    return { path: location.pathname, h1: ${text('h1')}, meetingCard: card ? card.innerText.replace(/\\s+/g, ' ').trim().slice(0, 300) : null,
      organizerLinks: ${organizerLinks}, organizerButtons: [...document.querySelectorAll('button')].map(b => b.innerText.trim()).filter(t => /Date picking|Next meeting RSVPs|New Event/i.test(t)) }; })()`);
  expect('events-list-shows-december-13-meeting-without-organizer-buttons', eventsArrived && events.path === '/events' && /Gay I Club Meeting/.test(events.meetingCard ?? '')
    && /Sun, Dec 13/i.test(events.meetingCard ?? '') && /6:30 PM/i.test(events.meetingCard ?? '') && events.organizerLinks.length === 0 && events.organizerButtons.length === 0, events);
  await shot('live-6-events-list');

  // 7. The December 13 meeting page.
  const meetingReady = `/Gay I Club Meeting/.test(${text('h1')}) || /Event not found/.test(document.body?.innerText ?? '')`;
  const meetingArrived = await open(`/events/${MEETING_ID}`, meetingReady);
  const meeting = await evaluate(`(() => ({ path: location.pathname, h1: ${text('h1')}, text: ${bodyText}.slice(0, 700), notFound: /Event not found/.test(document.body.innerText) }))()`);
  expect('meeting-page-december-13-2026-at-6-30-pm', meetingArrived && !meeting.notFound && meeting.h1 === 'Gay I Club Meeting' && /Sunday, December 13, 2026/i.test(meeting.text) && /6:30 PM/i.test(meeting.text),
    { path: meeting.path, h1: meeting.h1, hasDate: /Sunday, December 13, 2026/i.test(meeting.text), hasTime: /6:30 PM/i.test(meeting.text), notFound: meeting.notFound });
  await shot('live-7-meeting-2026-12-13');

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
  const after = { ...(await listAccounts()), profiles: await countProfiles() };
  const gone = await auth.getUser(uid).then(() => false, e => e.code === 'auth/user-not-found');
  const profileGone = !(await db.collection('user_profiles').doc(uid).get()).exists;
  expect('temp-account-and-profile-removed-counts-unchanged', gone && profileGone && after.accounts === before.accounts && after.profiles === before.profiles && after.qaAccounts.length === 0,
    { before, after, accountGone: gone, profileGone, chromeProfileDeleted: true });
  summary.finishedAt = new Date().toISOString();
  summary.ok = ok;
  delete summary.currentPage;
  writeFileSync(join(outDir, 'live-verification.json'), JSON.stringify(summary, null, 2) + '\n', 'utf8');
  console.log(ok ? 'ALL PASS' : 'FAILED');
  process.exit(ok ? 0 : 1);
}
