import type { Id } from '@alvea/model';
import { keepPlace } from '../state/ui';

/** Going to a service's own page to sign in, in this tab, and coming back where one was (decision 0020). */

const LEAVING = 'alvea.accounts.leaving';

export interface Leaving {
  account: 'steam' | 'mal' | 'tmdb' | 'google';
  /** The alvéole chosen before leaving. */
  spaceId: Id | null;
  state: string;
  verifier?: string;
  withUnplayed?: boolean;
}

/** The address one comes back to: each service has it written down, to the letter. */
export const here = () => new URL(import.meta.env.BASE_URL, window.location.origin).href;
export const secret = () => [...crypto.getRandomValues(new Uint8Array(48))].map((b) => b.toString(16).padStart(2, '0')).join('');

export function leave(leaving: Leaving, page: string) {
  sessionStorage.setItem(LEAVING, JSON.stringify(leaving));
  keepPlace();
  window.location.assign(page);
}

/** Read before anything else can: the answer in the address bar is used once. */
export const answer = (() => {
  try {
    const raw = sessionStorage.getItem(LEAVING);
    const q = new URLSearchParams(window.location.search);
    if (!raw || !(q.has('code') || q.has('error') || q.has('request_token') || q.has('denied') || q.has('openid.mode'))) return null;
    sessionStorage.removeItem(LEAVING);
    window.history.replaceState(window.history.state, '', window.location.pathname);
    return { leaving: JSON.parse(raw) as Leaving, q };
  } catch {
    return null;
  }
})();
