'use client';

import { useEffect, useState } from 'react';
import { useCurrentUser } from './useCurrentUser';
import { useDatePickingSchedule } from './useDatePickingSchedule';
import { OrganizerRequestError } from '@/lib/date-picking-organizer-client';

type View<T> = { kind: 'loading' } | { kind: 'signed-out' } | { kind: 'forbidden' } | { kind: 'error'; text: string } | { kind: 'ready'; data: T };

/** Organizer data comes from the authenticated API. Refresh it when meetings or ballots change. */
export function useDatePickingOrganizerData<T>(load: () => Promise<T>) {
  const { userId, loading } = useCurrentUser();
  const { schedule, tick, error } = useDatePickingSchedule(userId);
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState<{ load: typeof load; tick: number; revision: number; schedule: typeof schedule; view: View<T> } | null>(null);
  useEffect(() => {
    if (!userId || !schedule) return undefined;
    let current = true;
    const publish = (view: View<T>) => { if (current) setResult({ load, tick, revision, schedule, view }); };
    load().then(data => publish({ kind: 'ready', data }), error => {
      const status = error instanceof OrganizerRequestError ? error.status : null;
      if (status === 401) publish({ kind: 'signed-out' });
      else if (status === 403) publish({ kind: 'forbidden' });
      else publish({ kind: 'error', text: error instanceof Error ? error.message : String(error) });
    });
    return () => { current = false; };
  }, [load, tick, revision, schedule, userId]);
  let view: View<T> = { kind: 'loading' };
  if (!loading && !userId) view = { kind: 'signed-out' };
  else if (error) view = { kind: 'error', text: error };
  else if (result && result.load === load && result.schedule === schedule && result.tick === tick && result.revision === revision) view = result.view;
  return { view, refresh: () => setRevision(n => n + 1) };
}
