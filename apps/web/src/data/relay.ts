import { create } from 'zustand';
import { accountsEnabled, supabase, useAccount } from './account';

/**
 * Our relay on Supabase (decision 0019, backend/supabase/functions/alvea):
 * reaches the services that do not answer a website, and holds their keys.
 * Everything that uses it has something to fall back on without it.
 */
export interface Services {
  tmdb: boolean;
  steam: boolean;
  steam_search: boolean;
  igdb: boolean;
  /** The app's public id at MyAnimeList, when it is on. */
  mal: string | null;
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
  service: 'status' | 'tmdb' | 'steam' | 'igdb' | 'mal' | 'push';
  path?: string;
  method?: 'GET' | 'POST' | 'PATCH' | 'DELETE';
  query?: Record<string, unknown>;
  body?: Record<string, unknown>;
  token?: string;
}

export async function relay<T>(call: RelayCall): Promise<T> {
  const session = (await (await supabase()).auth.getSession()).data.session;
  if (!session) throw new RelayError('Connecte-toi à ton compte Alvéa.', 401);
  const res = await fetch(`${import.meta.env.VITE_SUPABASE_URL as string}/functions/v1/alvea`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${session.access_token}`, apikey: import.meta.env.VITE_SUPABASE_ANON_KEY as string, 'Content-Type': 'application/json' },
    body: JSON.stringify(call),
  });
  const body = (await res.json().catch(() => ({}))) as T & { error?: unknown };
  if (!res.ok) throw new RelayError(typeof body.error === 'string' ? body.error : `Le service a répondu ${res.status}`, res.status);
  return body;
}

let asking: Promise<Services> | null = null;
/** Which services the relay offers. Asked once; again after a failure of the network. */
export function services(): Promise<Services> {
  if (!accountsEnabled || useAccount.getState().mode !== 'account') return Promise.resolve(NONE);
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
