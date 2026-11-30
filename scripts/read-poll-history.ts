import { adminDb } from '@/lib/firebase/admin';
import { readPollHistory } from '@/lib/poll-history';
import { buildPollReport } from '@/lib/poll-report';

async function main() {
  const [pollId, format = 'json'] = process.argv.slice(2);
  if (!pollId || pollId.includes('/') || !['json', 'html', 'text'].includes(format)) {
    throw new Error('Usage: npx vite-node --config vitest.config.ts scripts/read-poll-history.ts POLL_ID [json|html|text]');
  }
  const archive = await readPollHistory(adminDb(), pollId);
  if (!archive) throw new Error('Archived poll not found.');
  if (format === 'json') {
    process.stdout.write(JSON.stringify(archive, null, 2) + '\n');
  } else {
    if (!archive.outcome) throw new Error('No report was saved for this poll. Use json to read the original records.');
    const report = buildPollReport(archive.outcome);
    process.stdout.write((format === 'html' ? report.html : report.text) + '\n');
  }
}
main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
