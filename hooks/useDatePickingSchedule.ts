'use client';

import { useEffect, useState } from 'react';
import { watchCalendarSchedule, type DatePickingSchedule } from '@/lib/date-picking-client';

/** Keep member and organizer displays current while the page stays open, including at midnight. */
export function useDatePickingSchedule(userId: string | null) {
  const [state, setState] = useState<{ userId: string; schedule: DatePickingSchedule | null; error: string | null; receivedAt: number } | null>(null);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!userId) return undefined;
    return watchCalendarSchedule(
      schedule => setState({ userId, schedule, error: null, receivedAt: Date.now() }),
      error => setState({ userId, schedule: null, error: error.message, receivedAt: Date.now() }),
    );
  }, [userId]);
  const schedule = state?.userId === userId ? state?.schedule ?? null : null;
  const now = Math.max(state?.receivedAt ?? 0, tick);
  useEffect(() => {
    const future = (schedule?.cycles ?? []).filter(c => c.status === 'open' && c.closes_at)
      .map(c => Date.parse(c.closes_at!)).filter(time => time > now);
    if (!future.length) return undefined;
    // Browsers cap timeout delays to a signed 32-bit integer.
    const delay = Math.min(Math.max(0, Math.min(...future) - Date.now()), 2 ** 31 - 1);
    const timer = setTimeout(() => setTick(Date.now()), delay);
    return () => clearTimeout(timer);
  }, [schedule, now]);
  return { schedule, tick, error: state?.userId === userId ? state?.error ?? null : null };
}
