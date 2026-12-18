// Read-only: create/update times of every meeting_automation_requests/*/events document (no contents printed).
import { createRequire } from 'node:module';
import fs from 'node:fs';
const require = createRequire('/Volumes/Projects/gay-i-concierge/package.json');
const { initializeApp, cert } = require('firebase-admin/app');
const { getFirestore } = require('firebase-admin/firestore');
initializeApp({ credential: cert(JSON.parse(fs.readFileSync('/Volumes/Projects/gay-i-concierge/service-account.json', 'utf8'))), projectId: 'gayiclub' });
const db = getFirestore();
const snap = await db.collectionGroup('events').get();
const rows = snap.docs.filter(d => d.ref.parent.parent?.parent.id === 'meeting_automation_requests')
  .map(d => ({ created: d.createTime.toDate().toISOString(), updated: d.updateTime.toDate().toISOString() }));
console.log(JSON.stringify({ count: rows.length, parents: new Set(snap.docs.filter(d => d.ref.parent.parent?.parent.id === 'meeting_automation_requests').map(d => d.ref.parent.parent.id)).size, rows: rows.sort((x, y) => x.created.localeCompare(y.created)) }, null, 1));
