import { create } from 'zustand';

/**
 * Our relay on Supabase (decision 0019, backend/supabase/functions/alvea):
 * reaches the services that do not answer a website, and holds their keys.
 * Everything that uses it has something to fall back on without it.
 */
/** Who calls it: the account of this app (account.ts), or the phone's widget (widget/phone.ts). */
export interface Caller {
  url: string;
  key: string;
  signedIn(): boolean;
  token(): Promise<string | null>;
}
let caller: Caller | null = null;
export const relayAs = (who: Caller) => void (caller = who);

export interface Services {
  tmdb: boolean;
  steam: boolean;
  steam_search: boolean;
  igdb: boolean;
  /** The app's public id at MyAnimeList, when it is on. */
  mal: string | null;
  /** The same at Google, for its agendas. Missing: the relay is from before them, and has to be put in place again. */
  google?: string | null;
  /** Notifications with the app closed (decision 0032). */
  push: boolean;
}

const NONE: Services = { tmdb: false, steam: false, steam_search: false, igdb: false, mal: null, push: false };
export const useServices = create<Services & { state: 'unknown' | 'ready' | 'absent' }>(() => ({ ...NONE, state: 'unknown' }));

export class RelayError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

export interface RelayCall {
  service: 'status' | 'tmdb' | 'steam' | 'igdb' | 'mal' | 'google' | 'push';
  path?: string;
  method?: 'GET' | 'POST' | 'PATCH' | 'DELETE';
  query?: Record<string, unknown>;
  body?: Record<string, unknown>;
  token?: string;
}

export async function relay<T>(call: RelayCall): Promise<T> {
  const token = await caller?.token();
  if (!caller || !token) throw new RelayError('Connecte-toi à ton compte Alvéa.', 401);
  const res = await fetch(`${caller.url}/functions/v1/alvea`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, apikey: caller.key, 'Content-Type': 'application/json' },
    body: JSON.stringify(call),
  });
  const body = (await res.json().catch(() => ({}))) as T & { error?: unknown };
  if (!res.ok) throw new RelayError(typeof body.error === 'string' ? body.error : `Le service a répondu ${res.status}`, res.status);
  return body;
}

/** Where whoever installed the relay gives it a key: Supabase's own page. */
export function secretsPage(): string {
  const project = caller && new URL(caller.url).hostname.match(/^([a-z0-9]+)\.supabase\.co$/)?.[1];
  return `https://supabase.com/dashboard/project/${project ?? '_'}/functions/secrets`;
}

let asking: Promise<Services> | null = null;
/** Which services the relay offers. Asked once; again after a failure of the network, or for a key just given. */
export function services(again = false): Promise<Services> {
  if (!caller?.signedIn()) return Promise.resolve(NONE);
  if (again) asking = null;
  asking ??= relay<Services>({ service: 'status' }).then(
    (s) => {
      const known = { ...NONE, ...s };
      useServices.setState({ ...known, state: 'ready' });
      return known;
    },
    () => {
      asking = null;
      useServices.setState({ ...NONE, state: 'absent' });
      return NONE;
    },
  );
  return asking;
}
