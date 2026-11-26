/**
 * Write the invitation exactly as the test batch queued it (same month, same
 * closing time) so it can be read without access to the mail queue.
 * Run with: npx vite-node --config vitest.config.ts <this file> <month> <queuedAt ISO> <out dir>
 */
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { datePickingInviteEmail } from '@/lib/emailTemplates';
import { closesAtFor } from '@/lib/date-picking-days';

const [, , month, queuedAt, outDir] = process.argv;
const email = datePickingInviteEmail({ target_month: month, closes_at: closesAtFor(new Date(queuedAt)) });
writeFileSync(join(outDir, 'invitation-email.html'), email.html);
writeFileSync(join(outDir, 'invitation-email.txt'), `Subject: ${email.subject}\n\n${email.text}\n`);
console.log(JSON.stringify({ subject: email.subject, calendarUrl: email.calendarUrl, links: [...email.html.matchAll(/href="([^"]+)"/g)].map(m => m[1]) }));
