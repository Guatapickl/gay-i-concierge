// Read-only: which link_previews docs and link-previews/ files exist, and whether each address appears in an existing post.
// Prints no address and no post text: only the key, status, times, picture path and a yes/no match.
import { createRequire } from 'node:module';
import fs from 'node:fs';
const require = createRequire('/Volumes/Projects/gay-i-concierge/package.json');
const { initializeApp, cert } = require('firebase-admin/app');
const { getFirestore } = require('firebase-admin/firestore');
const { getStorage } = require('firebase-admin/storage');
initializeApp({ credential: cert(JSON.parse(fs.readFileSync('/Volumes/Projects/gay-i-concierge/service-account.json', 'utf8'))), projectId: 'gayiclub' });
const db = getFirestore();
const posts = (await db.collection('posts').get()).docs.map(d => ({ id: d.id, body: String(d.get('body') ?? ''), link: String(d.get('link_url') ?? '') }));
const previews = (await db.collection('link_previews').get()).docs.map(d => {
  const url = String(d.get('url') ?? '');
  const inPosts = posts.filter(p => p.body.includes(url) || p.link === url).map(p => p.id);
  return { key: d.id, status: d.get('status'), created_at: d.get('created_at')?.toDate().toISOString(), image_path: d.get('image_path') ?? null, hasTitle: !!d.get('title'), addressInExistingPosts: inPosts.length };
});
const [files] = await getStorage().bucket('gayiclub.firebasestorage.app').getFiles({ prefix: 'link-previews/' });
console.log(JSON.stringify({ previews, files: files.map(f => ({ name: f.name, contentType: f.metadata.contentType, size: Number(f.metadata.size), created: f.metadata.timeCreated })) }, null, 1));
