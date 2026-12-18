// Run with a fresh demo Firebase emulator suite and a .next-audit build.
// Playwright comes from the local verification tools via NODE_PATH.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createInterface } from 'node:readline';
import { initializeApp, deleteApp } from 'firebase-admin/app';
import { getFirestore, Timestamp } from 'firebase-admin/firestore';
import { getAuth } from 'firebase-admin/auth';

const { chromium } = createRequire(import.meta.url)('playwright');
const projectId = 'demo-gayiclub';
// Loopback ports from firebase.json. Refuse real Firebase or the default build.
assert.equal(process.env.GCLOUD_PROJECT, projectId);
assert.equal(process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID, projectId);
assert.equal(process.env.FIRESTORE_EMULATOR_HOST, '127.0.0.1:8080');
assert.equal(process.env.FIREBASE_AUTH_EMULATOR_HOST, '127.0.0.1:9099');
assert.equal(process.env.NEXT_PUBLIC_FIREBASE_USE_EMULATOR, '1');
assert.equal(process.env.NEXT_DIST_DIR, '.next-audit');

const app = initializeApp({ projectId });
const db = getFirestore(app);
const auth = getAuth(app);
const profiles = db.collection('user_profiles');
const password = randomUUID();
const account = displayName => auth.createUser({ email: randomUUID() + '@example.test', password, displayName });
const browser = await chromium.launch({ channel: 'chrome' });
// Node assigns a free port when given zero. Keep the app on localhost.
const server = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'start', '-H', 'localhost', '-p', '0'],
  { stdio: ['ignore', 'pipe', 'inherit'] });
const closed = once(server, 'exit');
let base;
const requests = [];
const failures = [];
try {
  for await (const line of createInterface({ input: server.stdout })) {
    const origin = line.match(/http:\/\/localhost:\d+/);
    if (origin) base = origin[0];
    if (line.includes('Ready')) break;
  }
  assert.ok(base);
  async function visit(user, path) {
    const page = await browser.newPage();
    page.on('pageerror', error => failures.push(error.message));
    // Retain native navigation and the site's CSP. Before the load event,
    // restrict scripts to the local app so the shared feedback script cannot
    // connect outside the emulator test. The network guard below stays active.
    page.on('response', response => {
      if (response.request().resourceType() === 'document' && !response.headers()['content-security-policy']) {
        failures.push('Missing site CSP');
      }
    });
    await page.addInitScript(() => {
      document.addEventListener('DOMContentLoaded', () => {
        const policy = document.createElement('meta');
        policy.httpEquiv = 'Content-Security-Policy';
        policy.content = "script-src 'self' 'unsafe-inline'";
        document.head.append(policy);
      });
    });
    await page.route('**/*', async route => {
      const request = route.request();
      const url = new URL(request.url());
      if (![base, 'http://127.0.0.1:9099', 'http://127.0.0.1:8080'].includes(url.origin)) {
        failures.push(url.origin);
        return route.abort();
      }
      if (url.pathname.startsWith('/api/')) {
        requests.push(request.method() + ' ' + url.pathname);
        if (!['/api/auth/session', '/api/directory'].includes(url.pathname)) {
          failures.push(url.pathname);
          return route.abort();
        }
      }
      return route.continue();
    });
    await page.goto(base + path);
    await page.getByPlaceholder('Email address').fill(user.email);
    await page.getByPlaceholder('Password', { exact: true }).fill(password);
    await page.getByRole('button', { name: 'Sign In', exact: true }).click();
    await page.waitForURL(base + path);
    return page;
  }
  const newUser = await account('Suggested Name');
  const page = await visit(newUser, '/community?from=sign-in');
  const name = page.getByLabel('Display name');
  const directory = page.getByRole('heading', { name: 'Member directory' });
  await name.or(directory).waitFor();
  assert.equal(await name.isVisible(), true, 'Display name must precede the directory');
  assert.equal(await directory.count(), 0);
  assert.equal(await name.inputValue(), 'Suggested Name');
  assert.equal(await page.getByText('Skip for now').count(), 0);
  const reload = await page.reload();
  assert.ok(reload.ok(), 'Reload HTTP status ' + reload.status());
  assert.match(reload.headers()['content-type'], /text\/html/);
  assert.equal(new URL(page.url()).pathname, '/community');
  await name.or(page.getByText('Try again', { exact: true })).waitFor();
  assert.equal(await page.getByText('Try again', { exact: true }).count(), 0);
  await name.waitFor().catch(async error => {
    console.error('Reload', { url: page.url(), requests, failures, body: await page.locator('body').innerText() });
    throw error;
  });
  assert.ok(!requests.includes('GET /api/directory'));
  const saveName = page.getByRole('button', { name: 'Save and continue' });
  for (const invalid of ['    ', newUser.email]) {
    await name.fill(invalid);
    assert.equal(await saveName.isDisabled(), true);
  }
  await name.fill('  River Stone  ');
  await saveName.click();
  await directory.waitFor();
  assert.equal(new URL(page.url()).search, '?from=sign-in');
  await page.getByRole('heading', { name: 'River Stone' }).waitFor();
  assert.equal((await profiles.doc(newUser.uid).get()).get('full_name'), 'River Stone');
  console.log('PASS first sign-in, provider suggestion, refresh, validation, original URL and directory name');

  const returning = await account();
  const old = { full_name: null, interests: ['Art'], experience_level: 'advanced', beta_opt_in: true,
    created_at: Timestamp.now(), phone: 'private', email: returning.email };
  const subscription = db.collection('alerts_subscribers').doc(returning.uid);
  const preferences = { user_id: returning.uid, email_opt_in: true };
  await subscription.set(preferences);
  await profiles.doc(returning.uid).set(old);
  const member = await visit(returning, '/profile');
  await member.getByRole('button', { name: 'Skip for now' }).click();
  const saveProfile = member.getByRole('button', { name: 'Save Profile' });
  await saveProfile.waitFor();
  await member.reload();
  await saveProfile.waitFor();
  assert.equal(await member.getByText('Skip for now').count(), 0);
  assert.equal(await member.getByLabel('Display name').inputValue(), '');
  assert.equal(await member.getByLabel('Email updates').isChecked(), true);
  console.log('PASS returning unnamed member, one optional prompt, skipped and reloaded');

  const fields = { 'Display name': 'Kit', 'What I am working on': 'A zine\nfor the club',
    'Tools I use': 'Krita and Blender', Links: 'https://example.test/art\njavascript:alert()' };
  assert.doesNotMatch(await member.locator('main').innerText(), /experience level|interests/i);
  for (const [label, value] of Object.entries(fields)) await member.getByLabel(label, { exact: true }).fill(value);
  await saveProfile.click();
  await member.getByText('Profile saved.', { exact: true }).waitFor();
  await member.reload();
  await saveProfile.waitFor();
  for (const [label, value] of Object.entries(fields)) assert.equal(await member.getByLabel(label, { exact: true }).inputValue(), value);
  const saved = (await profiles.doc(returning.uid).get()).data();
  for (const [key, value] of Object.entries({ ...old, full_name: 'Kit' })) assert.deepEqual(saved[key], value);
  assert.deepEqual((await subscription.get()).data(), preferences);
  console.log('PASS profile save and reload, legacy data, join date, beta and email settings retained');

  await page.reload();
  await page.getByRole('heading', { name: 'Kit', exact: true }).click();
  await page.getByText(fields['Tools I use'], { exact: true }).waitFor();
  const detail = await page.locator('main').innerText();
  assert.match(detail, /A zine\s+for the club/);
  assert.doesNotMatch(detail, /AI Experience|Interests|advanced|@example.test|private/i);
  assert.equal(await page.locator('a[href="https://example.test/art"]').count(), 1);
  assert.equal(await page.locator('a[href^="javascript:"]').count(), 0);
  console.log('PASS another member sees the saved name, work, tools and safe links without the old meter or list');

  const legacy = await account();
  await profiles.doc(legacy.uid).set({ ...old, email: legacy.email, full_name: '   ' });
  const nudge = await visit(legacy, '/community');
  await nudge.getByLabel('Display name').fill('Jo');
  await nudge.getByRole('button', { name: 'Save and continue' }).click();
  await nudge.getByRole('heading', { name: 'Jo', exact: true }).waitFor();
  const named = await visit(legacy, '/community');
  await named.getByRole('heading', { name: 'Jo', exact: true }).waitFor();
  assert.equal(await named.getByLabel('Display name').count(), 0);
  console.log('PASS returning member names themselves directly, no repeat on a new sign-in');

  const blank = await account();
  const first = await visit(blank, '/community');
  assert.equal(await first.getByLabel('Display name').inputValue(), '');
  assert.equal(await first.getByText('Skip for now').count(), 0);
  await first.getByLabel('Display name').fill('Ash');
  await first.getByRole('button', { name: 'Save and continue' }).click();
  await first.getByRole('heading', { name: 'Ash', exact: true }).waitFor();
  console.log('PASS first sign-in without a provider name, mandatory choice appears in directory');

  // Establish an existing session, then give that account a pre-change unnamed
  // profile before opening home. There is no new sign-in on this visit.
  const restored = await account();
  await profiles.doc(restored.uid).set({ full_name: 'Returning' });
  const home = await visit(restored, '/community');
  await home.getByRole('heading', { name: 'Returning', exact: true }).waitFor();
  await profiles.doc(restored.uid).update({ full_name: null });
  const sessions = () => requests.filter(r => r === 'POST /api/auth/session').length;
  const before = sessions();
  await home.goto(base + '/');
  await home.getByRole('button', { name: 'Skip for now' }).waitFor();
  assert.equal(await home.getByRole('heading', { name: /Welcome back/ }).count(), 0);
  await home.goto(base + '/community');
  await home.getByRole('heading', { name: 'Member directory' }).waitFor();
  assert.equal(sessions(), before);
  assert.equal(await home.getByText('Skip for now').count(), 0);
  console.log('PASS restored session, one prompt on home even when left without answering');

  assert.deepEqual(failures, []);
  for (const collection of ['email_reminders', 'alerts_confirmations']) {
    assert.ok((await db.collection(collection).get()).empty);
  }
  const codes = await fetch('http://127.0.0.1:9099/emulator/v1/projects/' + projectId + '/oobCodes');
  assert.deepEqual((await codes.json()).oobCodes, []);
  console.log('PASS loopback only, no mail queue entries, preference confirmations or Auth emails');
} finally {
  await browser.close();
  server.kill();
  await closed;
  await deleteApp(app);
}
