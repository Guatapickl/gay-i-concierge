import { expect, it, vi } from 'vitest';
import type { Firestore } from 'firebase-admin/firestore';
import { FakeAdminDb } from './_fakeAdminDb';
import { ensureProfileForIdToken } from '@/lib/firebase/userProfiles';
import { GET } from '@/app/api/directory/route';

const admin = vi.hoisted(() => ({ adminDb: vi.fn(), userFromRequest: async () => ({ uid: 'reader' }) }));
vi.mock('@/lib/firebase/admin', () => admin);

it('asks for confirmation even with a provider name and withholds that suggestion from the directory', async () => {
  const db = new FakeAdminDb();
  admin.adminDb.mockReturnValue(db);
  const uid = 'new';
  const auth = {
    verifyIdToken: async () => ({ uid }),
    getUser: async () => ({ uid, displayName: 'Provider Name' }),
  };
  const login = () => ensureProfileForIdToken('token', { auth: auth as never, db: db as unknown as Firestore });
  const directory = async () => (await (await GET(new Request('https://example.test/api/directory'))).json()).members;
  await Promise.all([login(), login()]);
  expect(db.rows('user_profiles')).toMatchObject([{ id: uid, data: { name_step: 'required' } }]);
  expect(await directory()).toMatchObject([{ id: uid, full_name: null }]);

  await db.collection('user_profiles').doc(uid).update({ full_name: 'Chosen', name_step: 'complete' });
  await login();
  expect(await directory()).toMatchObject([{ id: uid, full_name: 'Chosen' }]);
});

it('keeps profile text on the member detail and private fields off both directory responses', async () => {
  const fields = { working_on: 'Comics', tools: 'Ink', links: 'https://example.test/art' };
  const db = new FakeAdminDb().seed('user_profiles', [{ id: 'artist', data: {
    ...fields, full_name: 'Kit', email: 'hidden@example.test', phone: 'private', beta_opt_in: true, name_step: 'complete',
  } }]);
  admin.adminDb.mockReturnValue(db);
  const url = 'https://example.test/api/directory';
  const list = await (await GET(new Request(url))).json();
  const detail = await (await GET(new Request(url + '?id=artist'))).json();
  expect(detail.member).toMatchObject(fields);
  expect(list.members[0]).not.toHaveProperty('working_on');
  expect(JSON.stringify([list, detail])).not.toMatch(/hidden|private|beta_opt_in|name_step/);
});
