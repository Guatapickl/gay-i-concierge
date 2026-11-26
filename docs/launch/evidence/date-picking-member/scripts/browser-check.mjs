// Signed-in browser check of the member date picking calendar, on a production
// build pointed at the loopback Firebase emulators. Drives headless Chrome over
// the DevTools protocol through the real sign-in page. Every expectation is
// asserted; a mismatch or timeout exits non-zero and the JSON names the step.
//
// Run from the repository root, inside the emulators:
//   firebase emulators:exec --project demo-gayiclub --only firestore,auth \
//     "node docs/launch/evidence/date-picking-member/scripts/browser-check.mjs --out <dir> --work <scratch dir>"
// The build must have been made with NEXT_PUBLIC_FIREBASE_USE_EMULATOR=1,
// NEXT_PUBLIC_FIREBASE_PROJECT_ID=demo-gayiclub and NEXT_DIST_DIR=<dist>.
import { execFileSync, spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { mkdirSync, writeFileSync } from 'node:fs';

const argv = process.argv.slice(2);
const opt = (name, fallback = null) => { const i = argv.indexOf(`--${name}`); return i >= 0 ? argv[i + 1] : fallback; };
const outDir = opt('out'), workDir = opt('work'), appPort = Number(opt('app-port', '4193')), chromePort = Number(opt('chrome-port', '9353'));
const distDir = opt('dist', '.next-audit');
if (!outDir || !workDir) throw new Error('--out and --work are required');
if (process.env.FIRESTORE_EMULATOR_HOST !== '127.0.0.1:8080' || process.env.FIREBASE_AUTH_EMULATOR_HOST !== '127.0.0.1:9099') throw new Error('run inside firebase emulators:exec (firestore on 8080, auth on 9099)');
mkdirSync(outDir, { recursive: true }); mkdirSync(workDir, { recursive: true });

// The origin must be localhost: the session route's same-origin check rejects 127.0.0.1.
const base = `http://localhost:${appPort}`;
const here = dirname(fileURLToPath(import.meta.url));
const password = randomBytes(12).toString('base64url'); // never written to disk
const fixture = (...args) => JSON.parse(execFileSync('npx', ['vite-node', '--config', 'vitest.config.ts', join(here, 'fixtures.ts'), ...args], { env: process.env, encoding: 'utf8' }).trim().split('\n').pop());
const sleep = ms => new Promise(r => setTimeout(r, ms));

// "The following month", by the New York calendar.
const [year, monthNumber] = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit' }).format(new Date()).split('-').map(Number);
const month = monthNumber === 12 ? `${year + 1}-01` : `${year}-${String(monthNumber + 1).padStart(2, '0')}`;

const summary = { base, month, startedAt: new Date().toISOString(), ballotResponses: [], console: [], steps: [] };
const redact = value => { if (typeof value === 'string') return value.replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '[test email]'); if (Array.isArray(value)) return value.map(redact); if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, redact(v)])); return value; };
class CheckFailure extends Error { constructor(step, message) { super(`${step}: ${message}`); this.name = 'CheckFailure'; } }
const assert = (step, condition, message) => { if (!condition) throw new CheckFailure(step, message); };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const note = (step, data) => { const clean = redact({ step, ...data }); summary.steps.push(clean); console.log(step, JSON.stringify(clean).slice(0, 400)); };

const server = spawn('npx', ['next', 'start', '-p', String(appPort)], {
  env: { ...process.env, NEXT_DIST_DIR: distDir, NEXT_PUBLIC_FIREBASE_USE_EMULATOR: '1', NEXT_PUBLIC_FIREBASE_PROJECT_ID: 'demo-gayiclub', NEXT_PUBLIC_FIREBASE_API_KEY: 'demo-key', FIREBASE_SERVICE_ACCOUNT_JSON: '', GOOGLE_CLOUD_PROJECT: 'demo-gayiclub' },
  stdio: ['ignore', 'pipe', 'pipe'],
});
let serverLog = ''; server.stdout.on('data', d => { serverLog += d; }); server.stderr.on('data', d => { serverLog += d; });
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const chrome = spawn(CHROME, ['--headless=new', '--disable-gpu', '--hide-scrollbars', `--remote-debugging-port=${chromePort}`,
  `--user-data-dir=${join(workDir, `chrome-profile-${Date.now()}`)}`, '--window-size=1280,1400', 'about:blank'], { stdio: 'ignore' });
let diagnose = null;

try {
  for (let i = 0; i < 100; i++) { try { if ((await fetch(`${base}/robots.txt`)).ok) break; } catch { /* not listening yet */ } await sleep(300); if (i === 99) throw new CheckFailure('server', 'next start did not answer'); }
  const seeded = fixture('seed', month, password);
  note('seed', { month, offeredDays: seeded.cycle.days.length, firstOffered: seeded.cycle.days[0], closesAt: seeded.cycle.closesAt, emailLinkPath: seeded.emailLinkPath, emailSubject: seeded.emailSubject });
  assert('seed', seeded.emailLinkPath === `/dates/${month}`, `the email link should open /dates/${month}, got ${seeded.emailLinkPath}`);
  const link = `${base}${seeded.emailLinkPath}`;
  const offered = seeded.cycle.days;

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
    if (m.method === 'Network.responseReceived' && /\/api\/polls\/[^/]+\/ballot/.test(m.params.response.url)) summary.ballotResponses.push({ path: m.params.response.url.replace(base, ''), status: m.params.response.status, at: new Date().toISOString() });
  };
  const send = (method, params = {}) => new Promise((resolve, reject) => { const id = ++counter; pending.set(id, { resolve, reject }); ws.send(JSON.stringify({ id, method, params })); });
  const evaluate = async expression => { const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails)); return r.result.value; };
  const redactDom = () => evaluate(`(() => { const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); const nodes = []; while (walker.nextNode()) nodes.push(walker.currentNode);
    for (const n of nodes) { const t = n.nodeValue.replace(/[\\w.+-]+@[\\w-]+\\.[\\w.]+/g, '[test email]'); if (t !== n.nodeValue) n.nodeValue = t; } return true; })()`);
  const shot = async name => { await redactDom(); const r = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true }); writeFileSync(join(outDir, `${name}.png`), Buffer.from(r.data, 'base64')); note('screenshot', { name }); };
  const viewport = (width, height, mobile) => send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: mobile ? 2 : 1, mobile });
  // A navigation in flight has no document.body yet; treat evaluation errors as "not yet" while waiting.
  const waitFor = async (expression, timeoutMs, what = expression) => { const t0 = Date.now(); let lastError = null; while (Date.now() - t0 < timeoutMs) { try { if (await evaluate(expression)) return true; } catch (error) { lastError = error; } await sleep(300); } throw new CheckFailure('wait', `timed out after ${timeoutMs} ms waiting for ${what}${lastError ? ` (last error ${String(lastError.message).slice(0, 120)})` : ''}`); };
  const navigate = url => send('Page.navigate', { url });
  const where = () => evaluate('location.pathname + location.search');
  diagnose = async () => { const page = { url: await where(), text: await evaluate(`(document.body?.innerText ?? '').replace(/\\s+/g, ' ').slice(0, 500)`) }; await shot('failure'); return page; };

  const gridReady = `!!document.querySelector('[data-testid=date-picking-grid] [data-date]')`;
  // The Firestore client in headless Chrome occasionally stalls its stream against the emulator; one reload gives it a fresh connection.
  const openCalendar = async url => { await navigate(url); try { await waitFor(gridReady, 30000, 'the calendar grid'); } catch (error) { note('retry', { reason: String(error.message).slice(0, 120) }); await navigate(url); await waitFor(gridReady, 60000, 'the calendar grid (after one reload)'); } await sleep(500); };
  const readCalendar = () => evaluate(`(() => { const text = sel => document.querySelector(sel)?.innerText.trim() ?? null;
    const cells = [...document.querySelectorAll('[data-testid=date-picking-grid] [data-date]')].map(el => ({ date: el.getAttribute('data-date'), offered: el.getAttribute('data-offered') === 'true', state: el.getAttribute('data-state'), label: el.getAttribute('aria-label'), tag: el.tagName.toLowerCase(), disabled: el.disabled === true }));
    return { path: location.pathname, heading: text('h1'), eyebrow: document.querySelector('h1')?.parentElement?.querySelector('.eyebrow')?.innerText.trim() ?? null, status: text('[data-testid=date-picking-status]'), counts: text('[data-testid=date-picking-counts]'),
      alerts: [...document.querySelectorAll('[role=alert]')].map(a => a.innerText.trim()), saveButton: [...document.querySelectorAll('button')].some(b => b.textContent.trim() === 'Save my dates'), cells }; })()`);
  const stateOf = (calendar, date) => calendar.cells.find(c => c.date === date)?.state ?? null;
  const tap = async date => { assert('tap', await evaluate(`(() => { const b = document.querySelector('button[data-date="${date}"]'); if (!b || b.disabled) return false; b.click(); return true; })()`), `no tappable day ${date}`); await sleep(150); };
  const pressSave = async () => { assert('save', await evaluate(`(() => { const b = [...document.querySelectorAll('button')].find(b => b.textContent.trim() === 'Save my dates'); if (!b || b.disabled) return false; b.click(); return true; })()`), 'no Save my dates button'); };
  const waitStatus = text => waitFor(`document.querySelector('[data-testid=date-picking-status]')?.innerText.trim() === ${JSON.stringify(text)}`, 20000, `status "${text}"`);
  const signInFormReady = async () => {
    await waitFor(`!!document.querySelector('input[type=email]') && !!document.querySelector('input[type=password]')`, 20000, 'the sign-in form');
    // Submit only once React has hydrated the form; a native submit would reload the page instead of signing in.
    await waitFor(`(() => { const form = document.querySelector('input[type=password]')?.closest('form'); return !!form && Object.keys(form).some(k => k.startsWith('__reactProps')); })()`, 20000, 'the sign-in form to hydrate');
    await sleep(400);
  };
  const fill = (selector, value) => evaluate(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value').set.call(el, ${JSON.stringify(value)}); el.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
  const hasSession = async () => (await send('Network.getCookies', { urls: [base] })).cookies.some(c => c.name === '__session');
  const signedOutRedirect = `/auth/sign-in?next=${encodeURIComponent(seeded.emailLinkPath)}`;

  await send('Page.enable'); await send('Runtime.enable'); await send('Network.enable');
  await viewport(1280, 1400, false);

  // 1. Signed out, the email link goes to sign-in and remembers the calendar.
  await navigate(link); await signInFormReady();
  note('email-link-signed-out', { landedOn: await where() });
  assert('email-link-signed-out', await where() === signedOutRedirect, `expected ${signedOutRedirect}, got ${await where()}`);

  // 2. Magic-link sign-in from that page returns to the calendar too.
  await fill('input[type=email]', 'link-member@example.test');
  assert('magic-link', await evaluate(`(() => { const b = [...document.querySelectorAll('button')].find(b => b.textContent.trim() === 'Send Magic Link'); if (!b) return false; b.click(); return true; })()`), 'no Send Magic Link button');
  await waitFor(`/Check your email for a sign-in link/.test(document.body.innerText)`, 20000, 'the magic link confirmation');
  const codes = (await (await fetch('http://127.0.0.1:9099/emulator/v1/projects/demo-gayiclub/oobCodes')).json()).oobCodes ?? [];
  const code = codes.filter(c => c.email === 'link-member@example.test' && c.requestType === 'EMAIL_SIGNIN').pop();
  assert('magic-link', !!code, 'the Auth emulator recorded no sign-in link');
  const continueUrl = new URL(new URL(code.oobLink).searchParams.get('continueUrl'));
  assert('magic-link', continueUrl.pathname === '/auth/callback' && continueUrl.searchParams.get('next') === seeded.emailLinkPath, `the sign-in link should carry next=${seeded.emailLinkPath}, got ${continueUrl.pathname}${continueUrl.search}`);
  await navigate(code.oobLink);
  await waitFor(`location.pathname === ${JSON.stringify(seeded.emailLinkPath)}`, 30000, 'the magic link to land on the calendar');
  await waitFor(gridReady, 60000, 'the calendar grid after the magic link');
  note('magic-link', { continuePath: `${continueUrl.pathname}${continueUrl.search}`, landedOn: await where(), sessionCookie: await hasSession() });
  // Sign that member out completely before the password flow.
  await send('Network.clearBrowserCookies'); await send('Storage.clearDataForOrigin', { origin: base, storageTypes: 'all' });

  // 3. Password sign-in from the email link returns to the calendar.
  await navigate(link); await signInFormReady();
  assert('email-link-signed-out-again', await where() === signedOutRedirect, `expected ${signedOutRedirect}, got ${await where()}`);
  await fill('input[type=email]', 'date-picker@example.test'); await fill('input[type=password]', password);
  await evaluate(`document.querySelector('input[type=password]').closest('form').querySelector('button[type=submit]').click(); true`);
  await waitFor(`location.pathname === ${JSON.stringify(seeded.emailLinkPath)}`, 30000, 'sign-in to return to the calendar');
  try { await waitFor(gridReady, 30000, 'the calendar grid after sign-in'); } catch { await openCalendar(link); }
  await sleep(500);
  note('sign-in', { landedOn: await where(), sessionCookie: await hasSession() });
  assert('sign-in', await hasSession(), 'expected a __session cookie after sign-in');

  // 4. A member with nothing saved sees every offered day as available.
  const fresh = await readCalendar();
  const offeredCells = fresh.cells.filter(c => c.offered), hiddenCells = fresh.cells.filter(c => !c.offered);
  note('fresh-calendar', { heading: fresh.heading, eyebrow: fresh.eyebrow, status: fresh.status, counts: fresh.counts, daysInMonth: fresh.cells.length, offered: offeredCells.length, tooSoon: hiddenCells.map(c => c.date), states: [...new Set(offeredCells.map(c => c.state))], firstLabel: offeredCells[0]?.label });
  assert('fresh-calendar', same(offeredCells.map(c => c.date), offered), 'the offered days on screen should be exactly the cycle\'s options');
  assert('fresh-calendar', offeredCells.every(c => c.state === 'available' && c.tag === 'button' && !c.disabled && c.label.endsWith(': Available')), 'every offered day should start as an enabled Available button');
  assert('fresh-calendar', hiddenCells.every(c => c.tag !== 'button' && c.date < offered[0]), 'days inside the lead time must not be tappable');
  assert('fresh-calendar', fresh.status.startsWith('Nothing is saved yet') && fresh.saveButton, `unexpected status "${fresh.status}"`);
  assert('fresh-calendar', same(fixture('ballot', month, seeded.memberUid), { exists: false, ballotsForCycle: 0 }), 'opening the calendar must not store a ballot');
  await shot('desktop-1-every-day-available');

  // 5. Tapping one day walks it through the three states and back.
  const [dayA, dayB, dayC, dayD] = [offered[2], offered[5], offered[9], offered[12]];
  const cycle = [];
  for (let i = 0; i < 3; i++) { await tap(dayA); const c = await readCalendar(); cycle.push({ state: stateOf(c, dayA), label: c.cells.find(x => x.date === dayA).label }); }
  note('tap-cycle', { day: dayA, afterEachTap: cycle });
  assert('tap-cycle', same(cycle.map(c => c.state), ['preferred', 'unavailable', 'available']), `expected preferred, unavailable, available; got ${cycle.map(c => c.state)}`);
  assert('tap-cycle', cycle[0].label.endsWith(': I prefer this day') && cycle[1].label.endsWith(': Unavailable') && cycle[2].label.endsWith(': Available'), 'each state should be named in words');

  // 6. First save: two preferred days and one unavailable day.
  await tap(dayA); await tap(dayB); await tap(dayC); await tap(dayC);
  const marked = await readCalendar();
  assert('first-save', marked.status === 'You have changes that are not saved yet.', `unexpected status "${marked.status}"`);
  await shot('desktop-2-marked-not-saved');
  await pressSave(); await waitStatus('Your dates are saved.');
  const first = fixture('ballot', month, seeded.memberUid);
  note('first-save', { counts: (await readCalendar()).counts, stored: first });
  assert('first-save', same(first.preferred, [dayA, dayB].sort()) && same(first.unavailable, [dayC]) && first.availableCount === offered.length - 1 && first.ballotsForCycle === 1, `stored ballot does not match the screen: ${JSON.stringify(first)}`);
  await shot('desktop-3-saved');

  // 7. Reopening the link shows the saved marks.
  await openCalendar(link);
  const reopened = await readCalendar();
  note('reopen', { status: reopened.status, counts: reopened.counts, [dayA]: stateOf(reopened, dayA), [dayB]: stateOf(reopened, dayB), [dayC]: stateOf(reopened, dayC) });
  assert('reopen', stateOf(reopened, dayA) === 'preferred' && stateOf(reopened, dayB) === 'preferred' && stateOf(reopened, dayC) === 'unavailable' && reopened.status === 'Your dates are saved.', 'the saved marks should come back');
  assert('reopen', reopened.cells.filter(c => c.offered && ![dayA, dayB, dayC].includes(c.date)).every(c => c.state === 'available'), 'every other day should still be available');

  // 8. A second save replaces the first. Prefer many days to show there is no limit.
  await tap(dayC);                     // unavailable -> available
  await tap(dayB); await tap(dayB);   // preferred -> unavailable -> available
  await tap(dayD); await tap(dayD);   // available -> unavailable
  const many = offered.slice(14);
  for (const date of many) await tap(date); // available -> preferred
  await pressSave(); await waitStatus('Your dates are saved.');
  const second = fixture('ballot', month, seeded.memberUid);
  note('second-save', { counts: (await readCalendar()).counts, stored: second });
  assert('second-save', same(second.preferred, [dayA, ...many].sort()) && same(second.unavailable, [dayD]) && second.ballotsForCycle === 1 && second.createdAt === first.createdAt && second.updatedAt > first.updatedAt, `the second save should replace the first: ${JSON.stringify(second)}`);
  await viewport(390, 844, true); await sleep(500);
  const mobile = await evaluate(`({ scrollWidth: document.documentElement.scrollWidth, clientWidth: document.documentElement.clientWidth })`);
  note('mobile-layout', mobile);
  assert('mobile-layout', mobile.scrollWidth <= mobile.clientWidth, `horizontal overflow ${mobile.scrollWidth} > ${mobile.clientWidth}`);
  await shot('mobile-4-second-save');
  await evaluate(`document.documentElement.dataset.theme = 'dark'; true`); await sleep(500);
  await shot('mobile-5-second-save-dark');
  await evaluate(`delete document.documentElement.dataset.theme; true`);
  await viewport(1280, 1400, false); await sleep(300);

  // 9. What the organizer side will read: one answer, and the others as no answer.
  const answers = fixture('answers', month);
  note('stored-answers', { answered: answers.answered, noAnswer: answers.noAnswer, members: answers.members.map(m => ({ answer: m.answer, preferred: m.preferredDates.length, unavailable: m.unavailableDates.length })), availableOnEveryDay: answers.availableOnEveryDay, daysOffered: answers.daysOffered });
  assert('stored-answers', answers.answered === 1 && answers.noAnswer === 2, `expected 1 answered and 2 no answer, got ${answers.answered} and ${answers.noAnswer}`);
  assert('stored-answers', answers.members.find(m => m.userId === seeded.silentUid)?.answer === 'no_answer', 'the member who never saved must be no_answer');
  assert('stored-answers', Math.max(...answers.availableOnEveryDay) === 1, 'members with no answer must not be counted as available');

  // 10. The old vote page hands a calendar cycle to the calendar.
  await navigate(`${base}/vote/date-picking-${month}`);
  await waitFor(`location.pathname === ${JSON.stringify(seeded.emailLinkPath)}`, 30000, 'the old vote page to redirect to the calendar');
  await waitFor(gridReady, 30000, 'the calendar grid after the redirect'); await sleep(500);
  note('old-vote-page', { landedOn: await where() });

  // 11. Voting closes while the page is still open: the save is refused and the stored answer stays.
  fixture('close', month);
  await tap(dayA);
  await pressSave();
  await waitFor(`[...document.querySelectorAll('[role=alert]')].some(a => /Voting has closed/.test(a.innerText))`, 20000, 'the refusal message');
  const refused = await readCalendar();
  const afterRefusal = fixture('ballot', month, seeded.memberUid);
  const lastBallotResponse = summary.ballotResponses.at(-1);
  note('save-after-closing', { alerts: refused.alerts, response: lastBallotResponse?.status, storedUnchanged: same(afterRefusal, second) });
  assert('save-after-closing', lastBallotResponse?.status === 409, `expected HTTP 409, got ${lastBallotResponse?.status}`);
  assert('save-after-closing', same(afterRefusal, second), 'a refused save must leave the stored ballot as it was');
  await shot('desktop-6-save-refused-after-closing');

  // 12. Reopened after closing: read-only, showing what was saved.
  await openCalendar(link);
  const closed = await readCalendar();
  note('closed-calendar', { eyebrow: closed.eyebrow, status: closed.status, saveButton: closed.saveButton, enabledDays: closed.cells.filter(c => c.offered && !c.disabled).length, [dayA]: stateOf(closed, dayA), [dayD]: stateOf(closed, dayD) });
  assert('closed-calendar', !closed.saveButton && closed.cells.filter(c => c.offered).every(c => c.disabled) && closed.status === 'Voting has closed. These are the dates you saved.', 'a closed calendar must be read-only');
  assert('closed-calendar', stateOf(closed, dayA) === 'preferred' && stateOf(closed, dayD) === 'unavailable', 'a closed calendar should show the saved answer');
  await shot('desktop-7-closed');

  assert('ballot-responses', same(summary.ballotResponses.map(r => r.status), [200, 200, 409]), `expected ballot responses 200, 200, 409; got ${summary.ballotResponses.map(r => r.status)}`);
  summary.result = 'pass';
} catch (error) {
  summary.result = 'fail';
  summary.failure = redact(String(error.message));
  if (diagnose) { try { summary.failurePage = redact(await diagnose()); } catch { /* the page may be gone */ } }
  summary.serverLogTail = redact(serverLog.slice(-1500));
  console.error(summary.failure);
} finally {
  summary.finishedAt = new Date().toISOString();
  writeFileSync(join(outDir, 'browser-check.json'), `${JSON.stringify(summary, null, 2)}\n`);
  chrome.kill(); server.kill();
}
process.exit(summary.result === 'pass' ? 0 : 1);
