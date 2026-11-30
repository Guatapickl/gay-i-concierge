import { createHash } from 'node:crypto';

/** A retry of the same date-picking booking must resolve to the same event. */
export function pollEventId(pollId: string) {
  return `poll-${createHash('sha256').update(pollId).digest('hex').slice(0, 40)}`;
}
