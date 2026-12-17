/**
 * Emulator-only fixtures and read-backs for the Show and tell browser check.
 * Run with: npx vite-node --config vitest.config.ts <this file> <action> [args]
 * Refuses to run unless the Firestore, Auth and Storage emulators on loopback
 * are configured for the demo project, so it can never create a member, a
 * post or a file in the live project.
 */
import { initializeApp, getApps } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore, Timestamp } from 'firebase-admin/firestore';
import { getStorage } from 'firebase-admin/storage';
import { storageBucketName } from '@/lib/firebase/bucket';

const PROJECT = 'demo-gayiclub';
if (
  process.env.FIRESTORE_EMULATOR_HOST !== '127.0.0.1:8080'
  || process.env.FIREBASE_AUTH_EMULATOR_HOST !== '127.0.0.1:9099'
  || process.env.FIREBASE_STORAGE_EMULATOR_HOST !== '127.0.0.1:9199'
  || process.env.GCLOUD_PROJECT !== PROJECT
) {
  throw new Error('fixtures.ts runs only inside firebase emulators:exec --project demo-gayiclub (firestore 8080, auth 9099, storage 9199)');
}
// The app names its bucket from NEXT_PUBLIC_FIREBASE_PROJECT_ID; this must be the demo one.
process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID = PROJECT;
delete process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET;
if (!getApps().length) initializeApp({ projectId: PROJECT });
const db = getFirestore();
const auth = getAuth();
const bucket = () => getStorage().bucket(storageBucketName());

const DAY = 24 * 3600 * 1000;
const at = (msAgo: number) => Timestamp.fromMillis(Date.now() - msAgo);

const actions: Record<string, (...args: string[]) => Promise<unknown>> = {
  /**
   * Three members (one an organizer), an upcoming and a past event, and four
   * posts written before Show and tell: two shaped exactly like the two live
   * Hub posts (channel 'general', no title, boolean is_pinned, Timestamp
   * created_at; read on 2026-12-17), one Community Feed recap (no channel,
   * linked to an event) and one pinned organizer announcement. One old
   * comment with a web address in it and one old reaction.
   */
  async seed(password) {
    const author = await auth.createUser({ email: 'show-author@example.test', password, emailVerified: true, displayName: 'Avery Tester' });
    const member = await auth.createUser({ email: 'show-member@example.test', password, emailVerified: true, displayName: 'Jordan Tester' });
    const organizer = await auth.createUser({ email: 'show-organizer@example.test', password, emailVerified: true, displayName: 'Riley Organizer' });
    const profiles: [string, string][] = [[author.uid, 'Avery Tester'], [member.uid, 'Jordan Tester'], [organizer.uid, 'Riley Organizer']];
    for (const [uid, fullName] of profiles) {
      await db.collection('user_profiles').doc(uid).set({ full_name: fullName, experience_level: 'intermediate', interests: ['agents'], created_at: at(30 * DAY) });
    }
    await db.collection('app_admins').doc(organizer.uid).set({ created_at: at(30 * DAY) });

    const upcoming = await db.collection('events').add({
      title: 'January meetup', description: 'Show and tell night.', location: 'LGBT Community Center',
      event_datetime: Timestamp.fromMillis(Date.now() + 20 * DAY), end_datetime: Timestamp.fromMillis(Date.now() + 20 * DAY + 2 * 3600 * 1000),
      created_at: at(DAY),
    });
    const past = await db.collection('events').add({
      title: 'November meetup', description: 'Agents and evals.', location: 'LGBT Community Center',
      event_datetime: at(25 * DAY), end_datetime: at(25 * DAY - 2 * 3600 * 1000), created_at: at(40 * DAY),
    });

    const legacy = (fields: Record<string, unknown>) => ({ title: null, event_id: null, is_announcement: false, is_pinned: false, ...fields });
    const hubWithAddress = await db.collection('posts').add(legacy({
      author_user_id: member.uid, channel: 'general', created_at: at(20 * 3600 * 1000), updated_at: at(20 * 3600 * 1000),
      body: 'Has anyone tried running the new open-weight coding models locally? The release notes are at https://github.com/firebase/firebase-js-sdk/releases and I would love to compare notes at the next meeting about what actually fits on a laptop.',
    }));
    const hubPlain = await db.collection('posts').add(legacy({
      author_user_id: author.uid, channel: 'general', created_at: at(28 * 3600 * 1000), updated_at: at(28 * 3600 * 1000),
      body: 'Hi everyone! I joined last month and have been building a small assistant that keeps our kitchen inventory. It mostly works, sometimes it orders twelve lemons. I would love tips on keeping an agent from repeating itself, and on how people here test prompts before trusting them with real errands. Happy to share what I learned so far.',
    }));
    const feedRecap = await db.collection('posts').add(legacy({
      author_user_id: organizer.uid, title: 'November meetup recap', created_at: at(24 * DAY), updated_at: at(24 * DAY), event_id: past.id,
      body: 'Thanks for coming! Slides and notes are in the resources page.',
    }));
    const announcement = await db.collection('posts').add(legacy({
      author_user_id: organizer.uid, title: 'Welcome to the club', is_announcement: true, is_pinned: true, created_at: at(35 * DAY), updated_at: at(35 * DAY),
      body: 'Introduce yourself and tell us what you are building.',
    }));
    await db.collection('post_comments').add({
      post_id: hubWithAddress.id, author_user_id: author.uid, created_at: at(19 * 3600 * 1000),
      body: 'The paper behind most of them: https://arxiv.org/abs/1706.03762',
    });
    await db.collection('post_reactions').doc(`${hubWithAddress.id}_${organizer.uid}_👍`).set({
      post_id: hubWithAddress.id, user_id: organizer.uid, emoji: '👍', created_at: at(18 * 3600 * 1000),
    });
    return {
      authorUid: author.uid, memberUid: member.uid, organizerUid: organizer.uid,
      upcomingEventId: upcoming.id, pastEventId: past.id,
      legacy: { hubWithAddress: hubWithAddress.id, hubPlain: hubPlain.id, feedRecap: feedRecap.id, announcement: announcement.id },
    };
  },

  /** Every post as stored, newest first. */
  async posts() {
    const snap = await db.collection('posts').orderBy('created_at', 'desc').get();
    return snap.docs.map(d => {
      const p = d.data();
      return {
        id: d.id, author_user_id: p.author_user_id, title: p.title ?? null, kind: p.kind ?? null, link_url: p.link_url ?? null,
        tools: p.tools ?? null, wants_advice: p.wants_advice ?? null, can_demo: p.can_demo ?? null, images: p.images ?? null,
        event_id: p.event_id ?? null, is_announcement: p.is_announcement, is_pinned: p.is_pinned, channel: p.channel ?? null,
        created_at_type: p.created_at instanceof Timestamp ? 'Timestamp' : typeof p.created_at, fields: Object.keys(p).sort(),
      };
    });
  },

  /** Files under a Storage prefix: size, type, first bytes, and whether a test marker survived. */
  async files(prefix, marker = '') {
    const [files] = await bucket().getFiles({ prefix });
    return Promise.all(files.map(async file => {
      const [meta] = await file.getMetadata();
      const [bytes] = await file.download();
      return {
        name: file.name, size: Number(meta.size), contentType: meta.contentType ?? null,
        signature: bytes.subarray(0, 8).toString('hex'),
        containsMarker: marker ? bytes.includes(Buffer.from(marker, 'latin1')) : null,
      };
    }));
  },

  /** Stored link previews (server-written). */
  async previews() {
    const snap = await db.collection('link_previews').get();
    return snap.docs.map(d => {
      const p = d.data();
      // The evidence keeps the start of each description; the full text stays in the emulator.
      return { key: d.id, status: p.status, url: p.url, title: p.title, description_start: p.description ? String(p.description).slice(0, 80) : null, site_name: p.site_name, image_path: p.image_path };
    });
  },
};

const [, , action, ...args] = process.argv;
if (!actions[action]) throw new Error(`unknown action ${action}`);
actions[action](...args).then(result => { console.log(JSON.stringify(result)); process.exit(0); }, error => { console.error(error); process.exit(1); });
