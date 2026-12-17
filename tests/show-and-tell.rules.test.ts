/**
 * Show and tell security rules (firestore.rules, storage.rules) against the
 * local emulators on firebase.json's ports. Opt-in, like privacy.rules.test.ts:
 *
 *   firebase emulators:exec --project demo-gayiclub --only firestore,auth,storage \
 *     "RUN_FIREBASE_RULES_TESTS=1 npx vitest run tests/show-and-tell.rules.test.ts"
 *
 * Hard-coded demo project and loopback addresses only.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { deleteApp, initializeApp, type FirebaseApp } from 'firebase/app';
import { connectAuthEmulator, deleteUser, getAuth, signInAnonymously } from 'firebase/auth';
import {
  addDoc, collection, connectFirestoreEmulator, deleteDoc, doc, getDoc, getDocs, getFirestore, serverTimestamp, setDoc, terminate, Timestamp, updateDoc,
  type Firestore,
} from 'firebase/firestore';
import { connectStorageEmulator, deleteObject, getBytes, getStorage, listAll, ref, uploadBytes, type FirebaseStorage } from 'firebase/storage';
import { MAX_PICTURE_BYTES, MAX_PICTURES_PER_POST, PICTURE_TYPES } from '@/lib/picture-files';

vi.mock('@/lib/firebase/client', () => ({ db: {} })); // lib/posts is imported for its limits only
const { MAX_TOOLS_PER_POST } = await import('@/lib/posts');

const RUN = process.env.RUN_FIREBASE_RULES_TESTS === '1';
const PROJECT = 'demo-gayiclub';
const BUCKET = `${PROJECT}.appspot.com`;
const FIRESTORE_REST = `http://127.0.0.1:8080/v1/projects/${PROJECT}/databases/(default)/documents`;
const STORAGE_REST = `http://127.0.0.1:9199/v0/b/${BUCKET}/o`;
const OWNER = { Authorization: 'Bearer owner' }; // the emulators' rule bypass for seeding and cleanup
const run = `${Date.now()}`;

type Client = { app: FirebaseApp; db: Firestore; storage: FirebaseStorage; uid: string | null };
const clients: Record<'author' | 'member' | 'organizer' | 'visitor', Client> = {} as never;
const createdDocs: string[] = [];

async function client(name: keyof typeof clients, signIn: boolean): Promise<Client> {
  const app = initializeApp({ projectId: PROJECT, apiKey: 'demo-key', storageBucket: BUCKET }, `show-and-tell-${name}-${run}`);
  const db = getFirestore(app);
  connectFirestoreEmulator(db, '127.0.0.1', 8080);
  const storage = getStorage(app);
  connectStorageEmulator(storage, '127.0.0.1', 9199);
  const auth = getAuth(app);
  connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
  const uid = signIn ? (await signInAnonymously(auth)).user.uid : null;
  return { app, db, storage, uid };
}

/** A post as lib/posts.ts createPost stores it, dated by the server's clock. */
function postRow(author: string, extra: Record<string, unknown> = {}) {
  return {
    author_user_id: author, title: 'Agent kit', body: 'Worth a look.', kind: 'link', link_url: 'https://tools.example.com/agent',
    tools: ['Claude'], wants_advice: true, can_demo: false, images: [], event_id: null,
    is_announcement: false, is_pinned: false, created_at: serverTimestamp(), updated_at: serverTimestamp(), ...extra,
  };
}
const later = () => Timestamp.fromDate(new Date('2030-01-01T00:00:00Z'));
const earlier = () => Timestamp.fromMillis(Date.now() - 60_000);
const without = (row: Record<string, unknown>, field: string) => Object.fromEntries(Object.entries(row).filter(([key]) => key !== field));
let ids = 0;
const newId = () => `rules-${run}-${++ids}`;
async function post(as: Client, row: Record<string, unknown>, id = newId()) {
  createdDocs.push(`posts/${id}`);
  await setDoc(doc(as.db, 'posts', id), row);
  return id;
}
const denied = { code: 'permission-denied' };
const storageDenied = { code: 'storage/unauthorized' };

// A real 1x1 PNG, and a file of any size that starts like one.
const PNG = Uint8Array.from(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC', 'base64'));
const pngOfSize = (size: number) => { const bytes = new Uint8Array(size); bytes.set(PNG.subarray(0, 8)); return bytes; };

describe.skipIf(!RUN)('Show and tell rules on the emulators', () => {
  beforeAll(async () => {
    clients.author = await client('author', true);
    clients.member = await client('member', true);
    clients.organizer = await client('organizer', true);
    clients.visitor = await client('visitor', false);
    const admin = await fetch(`${FIRESTORE_REST}/app_admins/${clients.organizer.uid}`, {
      method: 'PATCH', headers: { ...OWNER, 'Content-Type': 'application/json' }, body: JSON.stringify({ fields: { role: { stringValue: 'organizer' } } }),
    });
    expect(admin.ok).toBe(true);
    createdDocs.push(`app_admins/${clients.organizer.uid}`);
  }, 20000);

  afterAll(async () => {
    // Only this run's exact documents and files on the local demo emulators.
    for (const path of createdDocs) {
      const response = await fetch(`${FIRESTORE_REST}/${path}`, { method: 'DELETE', headers: OWNER });
      if (!response.ok && response.status !== 404) throw new Error(`Emulator cleanup failed: ${response.status}`);
    }
    for (const c of Object.values(clients)) {
      const user = getAuth(c.app).currentUser;
      if (user) await deleteUser(user);
      await terminate(c.db);
      await deleteApp(c.app);
    }
  }, 20000);

  describe('posts', () => {
    it('lets a member publish link and written posts with tools and flags that other members can read', async () => {
      const { author, member } = clients;
      const link = await post(author, postRow(author.uid!));
      const write = await post(author, postRow(author.uid!, { kind: 'write', link_url: null, title: 'How I built it', body: 'Steps.', tools: ['Cursor'], wants_advice: false, can_demo: true }));
      for (const id of [link, write]) expect((await getDoc(doc(member.db, 'posts', id))).exists()).toBe(true);
      const listed = (await getDocs(collection(member.db, 'posts'))).docs.map(d => d.id);
      expect(listed).toEqual(expect.arrayContaining([link, write]));
    });

    it('keeps posts, comments, reactions and previews from signed-out visitors', async () => {
      const { author, visitor } = clients;
      const id = await post(author, postRow(author.uid!));
      const comment = await addDoc(collection(author.db, 'post_comments'), { post_id: id, author_user_id: author.uid, body: 'First', created_at: serverTimestamp() });
      createdDocs.push(`post_comments/${comment.id}`);
      await expect(getDoc(doc(visitor.db, 'posts', id))).rejects.toMatchObject(denied);
      await expect(getDocs(collection(visitor.db, 'posts'))).rejects.toMatchObject(denied);
      await expect(getDocs(collection(visitor.db, 'post_comments'))).rejects.toMatchObject(denied);
      await expect(getDocs(collection(visitor.db, 'post_reactions'))).rejects.toMatchObject(denied);
      await expect(getDocs(collection(visitor.db, 'link_previews'))).rejects.toMatchObject(denied);
      await expect(setDoc(doc(visitor.db, 'posts', newId()), postRow('anyone'))).rejects.toMatchObject(denied);
    });

    it('refuses posts written as someone else, without a title, or outside the limits', async () => {
      const { author, member } = clients;
      const me = member.uid!;
      const refused: Record<string, unknown>[] = [
        postRow(author.uid!),
        postRow(me, { title: '' }),
        postRow(me, { title: '   ' }),
        postRow(me, { title: null }),
        postRow(me, { kind: 'video' }),
        postRow(me, { wants_advice: 'yes' }),
        postRow(me, { can_demo: 1 }),
        postRow(me, { link_url: 'javascript:alert(1)' }),
        postRow(me, { link_url: 'https://a b.example' }),
        postRow(me, { link_url: 'ftp://files.example.com/x' }),
        postRow(me, { tools: Array.from({ length: MAX_TOOLS_PER_POST + 1 }, (_, n) => `tool${n}`) }),
        postRow(me, { images: Array.from({ length: MAX_PICTURES_PER_POST + 1 }, (_, n) => ({ name: `${n + 1}`, width: 1, height: 1 })) }),
        postRow(me, { tools: 'Claude' }),
        // Only the server's clock dates a post: not a date ahead, not a device's own time, not none.
        postRow(me, { created_at: later() }),
        postRow(me, { updated_at: later() }),
        postRow(me, { created_at: earlier(), updated_at: earlier() }),
        without(postRow(me), 'created_at'),
      ];
      for (const row of refused) await expect(setDoc(doc(member.db, 'posts', newId()), row)).rejects.toMatchObject(denied);
      // The limits themselves are allowed.
      await post(member, postRow(me, {
        tools: Array.from({ length: MAX_TOOLS_PER_POST }, (_, n) => `tool${n}`),
        images: Array.from({ length: MAX_PICTURES_PER_POST }, (_, n) => ({ name: `${n + 1}`, width: 1, height: 1 })),
        link_url: 'http://plain-http.example.org/page?x=1',
      }));
    });

    it('lets only organizers announce and pin', async () => {
      const { member, organizer } = clients;
      for (const flags of [{ is_announcement: true }, { is_pinned: true }]) {
        await expect(setDoc(doc(member.db, 'posts', newId()), postRow(member.uid!, flags))).rejects.toMatchObject(denied);
      }
      await post(organizer, postRow(organizer.uid!, { is_announcement: true, is_pinned: true, title: 'Meetup moved' }));
      const memberPost = await post(member, postRow(member.uid!));
      await expect(updateDoc(doc(member.db, 'posts', memberPost), { is_pinned: true })).rejects.toMatchObject(denied);
      await expect(updateDoc(doc(member.db, 'posts', memberPost), { is_announcement: true })).rejects.toMatchObject(denied);
      await updateDoc(doc(organizer.db, 'posts', memberPost), { is_pinned: true, updated_at: Timestamp.now() });
      expect((await getDoc(doc(member.db, 'posts', memberPost))).get('is_pinned')).toBe(true);
    });

    it('lets authors edit their content but never who wrote it, when, or a non-web link', async () => {
      const { author, member } = clients;
      const id = await post(author, postRow(author.uid!));
      await updateDoc(doc(author.db, 'posts', id), { body: 'Edited.', updated_at: Timestamp.now() });
      for (const change of [{ author_user_id: member.uid }, { created_at: Timestamp.now() }, { link_url: 'javascript:alert(1)' }]) {
        await expect(updateDoc(doc(author.db, 'posts', id), change)).rejects.toMatchObject(denied);
      }
      await expect(updateDoc(doc(member.db, 'posts', id), { body: 'Not mine.' })).rejects.toMatchObject(denied);
    });

    it('lets authors and organizers delete posts, and no other member', async () => {
      const { author, member, organizer } = clients;
      const own = await post(author, postRow(author.uid!));
      const other = await post(author, postRow(author.uid!));
      await expect(deleteDoc(doc(member.db, 'posts', own))).rejects.toMatchObject(denied);
      await deleteDoc(doc(author.db, 'posts', own));
      await deleteDoc(doc(organizer.db, 'posts', other));
      for (const id of [own, other]) expect((await getDoc(doc(author.db, 'posts', id))).exists()).toBe(false);
    });

    it('keeps comments and reactions to their writers, and previews to the server', async () => {
      const { author, member } = clients;
      const id = await post(author, postRow(author.uid!));
      await expect(addDoc(collection(member.db, 'post_comments'), { post_id: id, author_user_id: author.uid, body: 'As you', created_at: serverTimestamp() })).rejects.toMatchObject(denied);
      for (const created_at of [later(), earlier()]) {
        await expect(addDoc(collection(member.db, 'post_comments'), { post_id: id, author_user_id: member.uid, body: 'Dated by me', created_at })).rejects.toMatchObject(denied);
      }
      const comment = await addDoc(collection(member.db, 'post_comments'), { post_id: id, author_user_id: member.uid, body: 'Nice', created_at: serverTimestamp() });
      createdDocs.push(`post_comments/${comment.id}`);
      const reaction = `${id}_${member.uid}_🎉`;
      createdDocs.push(`post_reactions/${reaction}`);
      await setDoc(doc(member.db, 'post_reactions', reaction), { post_id: id, user_id: member.uid, emoji: '🎉', created_at: Timestamp.now() });
      await expect(deleteDoc(doc(author.db, 'post_reactions', reaction))).rejects.toMatchObject(denied);
      await deleteDoc(doc(member.db, 'post_reactions', reaction));
      await expect(getDoc(doc(member.db, 'link_previews', 'any'))).rejects.toMatchObject(denied);
      await expect(setDoc(doc(member.db, 'link_previews', 'any'), { title: 'forged' })).rejects.toMatchObject(denied);
    });
  });

  describe('pictures', () => {
    const path = (uid: string, post: string, name: string) => `post-images/${uid}/${post}/${name}`;
    const uploads: string[] = [];
    afterAll(async () => {
      for (const p of uploads) {
        const response = await fetch(`${STORAGE_REST}/${encodeURIComponent(p)}`, { method: 'DELETE', headers: OWNER });
        if (!response.ok && response.status !== 404) throw new Error(`Emulator cleanup failed: ${response.status}`);
      }
    });

    it('lets the author upload, signed-in members read, and signed-out visitors nothing', async () => {
      const { author, member, visitor } = clients;
      const p = path(author.uid!, newId(), '1');
      uploads.push(p);
      await uploadBytes(ref(author.storage, p), PNG, { contentType: 'image/png' });
      expect(new Uint8Array(await getBytes(ref(member.storage, p)))).toEqual(PNG);
      await expect(getBytes(ref(visitor.storage, p))).rejects.toMatchObject(storageDenied);
      const direct = await fetch(`${STORAGE_REST}/${encodeURIComponent(p)}?alt=media`);
      expect(direct.status).toBe(403);
      await expect(listAll(ref(member.storage, `post-images/${author.uid}`))).rejects.toMatchObject(storageDenied);
    });

    it("refuses writes to another member's folder and deleting their files", async () => {
      const { author, member } = clients;
      const p = path(author.uid!, newId(), '1');
      uploads.push(p);
      await expect(uploadBytes(ref(member.storage, p), PNG, { contentType: 'image/png' })).rejects.toMatchObject(storageDenied);
      await uploadBytes(ref(author.storage, p), PNG, { contentType: 'image/png' });
      await expect(deleteObject(ref(member.storage, p))).rejects.toMatchObject(storageDenied);
      await deleteObject(ref(author.storage, p));
    });

    it('refuses oversize, non-picture and oddly named uploads, and takes one of exactly the limit', async () => {
      const { author } = clients;
      const folder = `post-images/${author.uid}/${newId()}`;
      const refused: [string, Uint8Array, string][] = [
        ['1', pngOfSize(MAX_PICTURE_BYTES + 1), 'image/png'],
        ['1', PNG, 'image/svg+xml'],
        ['1', PNG, 'text/html'],
        // A file's name is its number alone, as the site names them (pictureFileName).
        ['1.png', PNG, 'image/png'],
        ['1.svg', PNG, 'image/png'],
        ['1.PNG', PNG, 'image/png'],
        ['a.b.png', PNG, 'image/png'],
        // Numbers run from 1 to MAX_PICTURES_PER_POST.
        [`${MAX_PICTURES_PER_POST + 1}`, PNG, 'image/png'],
        ['0', PNG, 'image/png'],
        ['01', PNG, 'image/png'],
        ['photo', PNG, 'image/png'],
      ];
      for (const [name, bytes, contentType] of refused) {
        uploads.push(`${folder}/${name}`);
        await expect(uploadBytes(ref(author.storage, `${folder}/${name}`), bytes, { contentType })).rejects.toMatchObject(storageDenied);
      }
      uploads.push(`${folder}/2`);
      await uploadBytes(ref(author.storage, `${folder}/2`), pngOfSize(MAX_PICTURE_BYTES), { contentType: 'image/png' });
      uploads.push(`${folder}/${MAX_PICTURES_PER_POST}`);
      await uploadBytes(ref(author.storage, `${folder}/${MAX_PICTURES_PER_POST}`), PNG, { contentType: 'image/webp' });
      // A stored file is never replaced in place.
      await expect(uploadBytes(ref(author.storage, `${folder}/2`), PNG, { contentType: 'image/png' })).rejects.toMatchObject(storageDenied);
    }, 20000);

    it('keeps one file per picture number whatever its format, so a folder never holds more than the limit', async () => {
      const { author } = clients;
      const folder = `post-images/${author.uid}/${newId()}`;
      const formats = Object.entries(PICTURE_TYPES);
      const tryUpload = (name: string, contentType: string) => {
        uploads.push(`${folder}/${name}`);
        return uploadBytes(ref(author.storage, `${folder}/${name}`), PNG, { contentType })
          .catch((err: { code?: string }) => { if (err?.code !== storageDenied.code) throw err; });
      };
      // For each number: the number alone sent as every picture type, then the
      // number with each picture format's extension.
      for (let n = 1; n <= MAX_PICTURES_PER_POST; n++) {
        for (const [contentType] of formats) await tryUpload(`${n}`, contentType);
        for (const [contentType, extension] of formats) await tryUpload(`${n}.${extension}`, contentType);
      }
      const listed = await fetch(`${STORAGE_REST}?prefix=${encodeURIComponent(`${folder}/`)}`, { headers: OWNER });
      expect(listed.ok).toBe(true);
      const stored: string[] = ((await listed.json()).items ?? []).map((item: { name: string }) => item.name.slice(folder.length + 1));
      expect([...stored].sort((a, b) => a.localeCompare(b, 'en', { numeric: true })))
        .toEqual(Array.from({ length: MAX_PICTURES_PER_POST }, (_, i) => `${i + 1}`));
      // Each number kept its first upload: no later format overwrote it.
      const [firstType] = formats[0];
      for (const name of stored) {
        const meta = await fetch(`${STORAGE_REST}/${encodeURIComponent(`${folder}/${name}`)}`, { headers: OWNER });
        expect(meta.ok).toBe(true);
        expect((await meta.json()).contentType).toBe(firstType);
      }
    });

    it("lets an organizer remove a member's pictures, and no other member", async () => {
      const { author, member, organizer } = clients;
      const p = path(author.uid!, newId(), '1');
      uploads.push(p);
      await uploadBytes(ref(author.storage, p), PNG, { contentType: 'image/png' });
      await expect(deleteObject(ref(member.storage, p))).rejects.toMatchObject(storageDenied);
      await deleteObject(ref(organizer.storage, p));
      await expect(getBytes(ref(author.storage, p))).rejects.toMatchObject({ code: 'storage/object-not-found' });
    });

    it("lets signed-in members read the club's copies of preview pictures, and only the server write them", async () => {
      const { member, visitor } = clients;
      const p = `link-previews/${newId()}.png`;
      uploads.push(p);
      const seeded = await fetch(`${STORAGE_REST}?name=${encodeURIComponent(p)}`, { method: 'POST', headers: { ...OWNER, 'Content-Type': 'image/png' }, body: PNG });
      expect(seeded.ok).toBe(true);
      expect(new Uint8Array(await getBytes(ref(member.storage, p)))).toEqual(PNG);
      await expect(getBytes(ref(visitor.storage, p))).rejects.toMatchObject(storageDenied);
      await expect(uploadBytes(ref(member.storage, `link-previews/${newId()}.png`), PNG, { contentType: 'image/png' })).rejects.toMatchObject(storageDenied);
    });
  });
});
