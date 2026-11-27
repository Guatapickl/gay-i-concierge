/**
 * Browser side of the organizer's date picking pages. Every call goes through
 * an organizer-only API route that checks sign-in and `app_admins` itself.
 */
import { authHeader } from './firebase/authClient';
import type { DatePickingResults, OrganizerOverview, StartResult } from './date-picking-organizer';

export class OrganizerRequestError extends Error {
  constructor(message: string, public readonly status: number | null) { super(message); this.name = 'OrganizerRequestError'; }
}

async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = await authHeader();
  if (!headers.Authorization) throw new OrganizerRequestError('Sign in first.', 401);
  let res: Response;
  try {
    res = await fetch(path, { ...init, cache: 'no-store', headers: { ...headers, ...(init.body ? { 'Content-Type': 'application/json' } : {}) } });
  } catch (error) {
    throw new OrganizerRequestError(`Could not reach the server (${(error as Error).message}).`, null);
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new OrganizerRequestError(String(data?.error || `Request failed (HTTP ${res.status}).`), res.status);
  return data as T;
}

export const getDatePickingOverview = () => call<OrganizerOverview>('/api/dates/organizer');
export const sendDatePickingNow = (month: string) => call<StartResult>('/api/dates/organizer', { method: 'POST', body: JSON.stringify({ action: 'send_now', month }) });
export const setDatePickingHold = (month: string, held: boolean) => call<{ month: string; held: boolean; alreadyStarted: boolean }>('/api/dates/organizer', { method: 'POST', body: JSON.stringify({ action: held ? 'hold' : 'release', month }) });
export const getDatePickingResults = (month: string) => call<DatePickingResults>(`/api/dates/${encodeURIComponent(month)}/results`);
