// Read-only look in the Praxis support inbox for the date picking test invitation.
// The same check the September launch notes used (docs/launch/mail-findings-2026-09-06.md):
// find the test message in the mailbox the plus-address delivers to.
//
// Every folder is opened read-only and messages are fetched without marking them
// read. Only messages whose subject matches are looked at, and only their delivery
// headers are kept: no body, and no other message in the mailbox, is read.
//
// Run with the mailbox credentials in the environment (never written to a file here):
//   PRAXIS_EMAIL_USER=... PRAXIS_EMAIL_PASSWORD=... NODE_PATH=<dir with imapflow> \
//     node inbox-receipt.mjs --subject "Pick your December dates" --to <test inbox> --since 2026-11-26
import { createRequire } from 'node:module';

const require = createRequire(`${process.env.NODE_PATH || process.cwd()}/`);
const { ImapFlow } = require('imapflow');

const args = process.argv.slice(2);
const flag = name => { const i = args.indexOf(`--${name}`); return i === -1 ? undefined : args[i + 1]; };
const subject = flag('subject');
const to = flag('to');
const since = flag('since');
const user = process.env.PRAXIS_EMAIL_USER;
const pass = process.env.PRAXIS_EMAIL_PASSWORD;
if (!subject || !to || !since || !user || !pass) {
  console.error('usage: inbox-receipt.mjs --subject <subject> --to <address> --since YYYY-MM-DD (credentials in PRAXIS_EMAIL_USER / PRAXIS_EMAIL_PASSWORD)');
  process.exit(2);
}

// Headers that show who the message was for, who sent it, and how it arrived.
const KEPT = ['delivered-to', 'to', 'from', 'reply-to', 'subject', 'date', 'message-id', 'authentication-results', 'received-spf', 'list-unsubscribe'];
const unfold = value => value.replace(/\r?\n[ \t]+/g, ' ').trim();
function parseHeaders(raw) {
  const out = {};
  const received = [];
  for (const line of raw.toString('utf8').replace(/\r?\n[ \t]+/g, ' ').split(/\r?\n/)) {
    const at = line.indexOf(':');
    if (at < 1) continue;
    const name = line.slice(0, at).toLowerCase();
    const value = unfold(line.slice(at + 1));
    if (name === 'received') received.push(value);
    else if (KEPT.includes(name)) out[name] = out[name] ? `${out[name]} | ${value}` : value;
  }
  // Received lines are newest first: the first is the mailbox provider taking the message in.
  return { ...out, receivedByMailbox: received[0] ?? null, receivedHops: received.length };
}

const client = new ImapFlow({ host: 'imap.gmail.com', port: 993, secure: true, auth: { user, pass }, logger: false });
await client.connect();
const report = { checkedAt: new Date().toISOString(), mailbox: user, searchedFor: { subject, to, since }, readOnly: true, folders: [], messages: [] };
try {
  const folders = (await client.list()).filter(f => f.path === 'INBOX' || ['\\All', '\\Junk'].includes(f.specialUse));
  for (const folder of folders) {
    const lock = await client.getMailboxLock(folder.path, { readOnly: true });
    try {
      const uids = await client.search({ subject, since: new Date(`${since}T00:00:00Z`) }, { uid: true }) || [];
      report.folders.push({ folder: folder.path, matches: uids.length });
      if (!uids.length) continue;
      for await (const message of client.fetch(uids, { uid: true, internalDate: true, flags: true, headers: true }, { uid: true })) {
        const headers = parseHeaders(message.headers);
        report.messages.push({
          folder: folder.path,
          uid: message.uid,
          // When the mailbox provider stored the message.
          arrivedAt: message.internalDate instanceof Date ? message.internalDate.toISOString() : String(message.internalDate),
          // The folder is open read-only, so this check cannot change the flag.
          alreadyMarkedReadBeforeThisCheck: message.flags.has('\\Seen'),
          addressedToTestInbox: [headers['delivered-to'], headers.to].some(v => (v ?? '').toLowerCase().includes(to.toLowerCase())),
          headers,
        });
      }
    } finally {
      lock.release();
    }
  }
} finally {
  await client.logout();
}
console.log(JSON.stringify(report, null, 2));
