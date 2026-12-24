import { agendaPrefix, agendasOf, AGENDA_PAST, addDays, dayOf, GOOGLE_EVENT_FIELDS, parseGoogleObjectId, PLACE_TYPE, planAgenda, type GoogleCalendar, type GoogleEvent, type Id, type KnownEvent } from '@alvea/model';
import type { PowerSyncDatabase } from '@powersync/web';
import { useEffect } from 'react';
import { create } from 'zustand';
import { useAccount } from './account';
import { useDb } from './hooks';
import { answer, here, leave, secret, type Leaving } from './leaving';
import { relay, RelayError } from './relay';
import { applyAgendaPlan, moveAgendaEvents, removeAgendaEvents } from './repo';
import { toObject } from './rows';
import type { ObjectRow } from './schema';

/**
 * Google Agenda (decision 0046). One signs in on Google's page; the agendas
 * are then read from this device, straight from Google. What connects it stays
 * in this browser. Only the sign-in passes by the relay, which has the secret.
 * Nothing is ever written at Google: it is asked for reading only.
 */

/** Where the events of an agenda go: an alvéole, or one that is in it. */
export interface Destination {
  spaceId: Id;
  placeId: Id | null;
}
export interface Followed extends Destination {
  /** Google's own id of it. */
  id: string;
  key: string;
  /** Google's mark of what was read: the next time, only what changed since. */
  mark?: string;
  /** Some of its events were here after the last reading: none now, and it is no longer followed. */
  had?: boolean;
}
export interface Agenda {
  id: string;
  key: string;
  name: string;
  primary: boolean;
}
interface Linked {
  name: string;
  access: string;
  refresh: string;
  until: number;
  /** When it was last brought up to date. */
  at?: string;
  agendas: Agenda[];
  followed: Followed[];
  /** Google asks to sign in again. */
  expired?: boolean;
}

interface State {
  linked: Linked | null;
  busy: boolean;
  /** The agendas being brought or taken away, by key. */
  working: Readonly<Record<string, boolean>>;
  error: string | null;
  /** Back from Google's page: the window opens on it. */
  returned: boolean;
}

const KEY = 'alvea.google';
function load(): Linked | null {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? 'null') as Linked | null;
  } catch {
    return null;
  }
}
export const useAgenda = create<State>(() => ({ linked: load(), busy: false, working: {}, error: null, returned: false }));

function save(linked: Linked | null) {
  useAgenda.setState({ linked });
  try {
    if (linked) localStorage.setItem(KEY, JSON.stringify(linked));
    else localStorage.removeItem(KEY);
  } catch {
    // Kept until the page closes.
  }
}
/** What another tab wrote is not written over by this one. */
window.addEventListener('storage', (e) => {
  if (e.key === KEY) useAgenda.setState({ linked: load() });
});
const patch = (some: Partial<Linked>) => {
  const { linked } = useAgenda.getState();
  if (linked) save({ ...linked, ...some });
};
const patchOne = (key: string, some: Partial<Followed>) => patch({ followed: useAgenda.getState().linked?.followed.map((f) => (f.key === key ? { ...f, ...some } : f)) ?? [] });

/** Forgets the account here. What it brought stays, and other devices keep theirs. */
export function disconnectGoogle() {
  save(null);
  useAgenda.setState({ error: null });
}

const words = (e: unknown) => (e instanceof TypeError ? 'Google Agenda ne répond pas : vérifie le réseau.' : e instanceof Error ? e.message : String(e));

// ---------------------------------------------------------------------------
// Connecting

const SCOPE = 'https://www.googleapis.com/auth/calendar.readonly';

export async function connectGoogle(clientId: string): Promise<void> {
  const leaving: Leaving = { account: 'google', spaceId: null, state: secret(), verifier: secret() };
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(leaving.verifier)));
  const challenge = btoa(String.fromCharCode(...hash)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  leave(
    leaving,
    `https://accounts.google.com/o/oauth2/v2/auth?${new URLSearchParams({
      client_id: clientId,
      redirect_uri: here(),
      response_type: 'code',
      scope: SCOPE,
      state: leaving.state,
      code_challenge: challenge,
      code_challenge_method: 'S256',
      // To stay signed in, and to be told how each time.
      access_type: 'offline',
      prompt: 'consent',
    })}`,
  );
}

interface GoogleToken {
  access_token: string;
  refresh_token?: string;
  expires_in: number;
  scope?: string;
}
const tokenOf = (t: GoogleToken) => ({ access: t.access_token, until: Date.now() + (t.expires_in - 60) * 1000 });

let arrived = false;
async function arrive(db: PowerSyncDatabase): Promise<void> {
  if (!answer || arrived || answer.leaving.account !== 'google') return;
  arrived = true;
  const { leaving, q } = answer;
  useAgenda.setState({ returned: true, busy: true, error: null });
  try {
    if (q.has('error')) throw new Error('La connexion a été refusée ou annulée.');
    if (q.get('state') !== leaving.state) throw new Error('Cette réponse ne correspond pas à ta demande : recommence.');
    const t = await relay<GoogleToken>({ service: 'google', path: 'token', body: { code: q.get('code'), code_verifier: leaving.verifier, redirect_uri: here() } }).catch((e: unknown) => {
      throw e instanceof RelayError && /invalid_client|unauthorized_client/.test(e.message) ? new Error('Google refuse les clés d’Alvéa : vérifie GOOGLE_CLIENT_ID et GOOGLE_CLIENT_SECRET dans Supabase.') : e instanceof RelayError && /invalid_grant|redirect_uri_mismatch/.test(e.message) ? new Error('Google n’a pas reconnu cette connexion : recommence.') : e;
    });
    if (t.scope && !t.scope.split(' ').includes(SCOPE)) throw new Error('Il manque l’accès à ton agenda : recommence, et laisse la case « Agenda » cochée sur la page de Google.');
    if (!t.refresh_token) throw new Error('Google n’a pas donné de quoi rester connecté : recommence.');
    // Signed in again: the agendas chosen before are kept.
    const before = useAgenda.getState().linked;
    save({ name: before?.name ?? 'Google', ...tokenOf(t), refresh: t.refresh_token, agendas: before?.agendas ?? [], followed: before?.followed ?? [] });
    await inTurn(() => readAgendas(db));
  } catch (e) {
    useAgenda.setState({ error: words(e) });
  } finally {
    useAgenda.setState({ busy: false });
  }
  void syncAgendas(db);
}

async function access(again = false): Promise<string> {
  const { linked } = useAgenda.getState();
  if (!linked) throw new Error('Google Agenda n’est pas connecté.');
  if (!again && linked.until > Date.now()) return linked.access;
  try {
    const next = tokenOf(await relay<GoogleToken>({ service: 'google', path: 'token', body: { grant_type: 'refresh_token', refresh_token: linked.refresh } }));
    patch({ ...next, expired: undefined });
    return next.access;
  } catch (e) {
    if (e instanceof RelayError && /invalid_grant/.test(e.message)) {
      patch({ expired: true });
      throw new Error('Google demande de te reconnecter.');
    }
    throw e;
  }
}

class Forgotten extends Error {}

async function google<T>(path: string, query: Record<string, string>, retry = true): Promise<T> {
  const res = await fetch(`https://www.googleapis.com/calendar/v3/${path}?${new URLSearchParams(query)}`, { headers: { Authorization: `Bearer ${await access()}` } });
  if (res.ok) return (await res.json()) as T;
  if (res.status === 401 && retry) {
    await access(true);
    return google(path, query, false);
  }
  // It does not remember that far back: everything is to be asked again.
  if (res.status === 410) throw new Forgotten();
  const { error } = (await res.json().catch(() => ({}))) as { error?: { message?: string; errors?: Array<{ reason?: string }> } };
  const reason = error?.errors?.[0]?.reason ?? '';
  if (res.status === 403 && /accessNotConfigured|SERVICE_DISABLED/.test(`${reason} ${error?.message ?? ''}`)) throw new Error('L’API Google Calendar n’est pas activée pour Alvéa : active-la dans Google Cloud, puis réessaie dans une minute.');
  if (res.status === 429 || /rateLimitExceeded/i.test(reason)) throw new Error('Google demande d’attendre un peu : Alvéa réessaiera d’elle-même.');
  if (res.status === 404) throw new Error('Google ne trouve plus un des agendas cochés : décoche-le pour enlever ses événements.');
  throw new Error(`Google Agenda a répondu ${res.status}.`);
}

/** The agendas there are. One that is gone from Google stays in the list as long as its events are here. */
async function readAgendas(db: PowerSyncDatabase): Promise<void> {
  const items: GoogleCalendar[] = [];
  for (let page: string | undefined; ; ) {
    const got = await google<{ items?: GoogleCalendar[]; nextPageToken?: string }>('users/me/calendarList', { maxResults: '250', ...(page ? { pageToken: page } : {}) });
    items.push(...(got.items ?? []));
    if (!(page = got.nextPageToken)) break;
  }
  const agendas = agendasOf(items);
  const linked = useAgenda.getState().linked;
  if (!linked) return;
  const gone = linked.agendas.filter((a) => linked.followed.some((f) => f.key === a.key) && !agendas.some((b) => b.key === a.key));
  save({ ...linked, agendas: [...agendas, ...gone], name: agendas.find((a) => a.primary)?.id ?? linked.name });
  await settle(db);
}

/**
 * What is followed is what is here: an agenda ticked, moved or unticked on
 * another device is so on this one too, with nothing to keep in common but the
 * events themselves.
 */
async function settle(db: PowerSyncDatabase): Promise<void> {
  const there = await whereTheyAre(db);
  // Read after: a box may be ticked meanwhile.
  const linked = useAgenda.getState().linked;
  if (!linked) return;
  const followed = linked.agendas.flatMap((a): Followed[] => {
    const f = linked.followed.find((x) => x.key === a.key);
    const at = there.get(a.key);
    if (!f) return at ? [{ id: a.id, key: a.key, spaceId: at.spaceId, placeId: at.placeId, had: true }] : [];
    if (at) return [at.spaceId === f.spaceId ? f : { ...f, spaceId: at.spaceId, placeId: at.placeId }];
    return f.had ? [] : [f];
  });
  patch({ followed });
}

// ---------------------------------------------------------------------------
// Bringing up to date

let queue: Promise<unknown> = Promise.resolve();
/** One thing at a time: a box unticked while its agenda is being read waits for it. */
function inTurn<T>(work: () => Promise<T>): Promise<T> {
  const next = queue.then(work, work);
  queue = next.catch(() => undefined);
  return next;
}

/** What an alvéole has of an agenda, the trash included. */
async function eventsOf(db: PowerSyncDatabase, spaceId: Id, key: string): Promise<Map<Id, KnownEvent>> {
  const prefix = agendaPrefix(spaceId, key);
  const rows = await db.getAll<ObjectRow & { id: string }>('SELECT * FROM objects WHERE id >= ? AND id < ?', [prefix, `${prefix}\uffff`]);
  return new Map(rows.map((r) => [r.id, toObject(r)]));
}

/** The alvéole each agenda has its events in: the one that holds most of them. */
async function whereTheyAre(db: PowerSyncDatabase): Promise<Map<string, Destination>> {
  const rows = await db.getAll<{ id: string; space_id: string; place: string | null }>(
    `SELECT o.id, o.space_id, (SELECT r.to_id FROM relations r JOIN objects p ON p.id = r.to_id AND p.type_id = ? AND p.deleted_at IS NULL WHERE r.from_id = o.id AND r.type_id = 'relation.belongs_to' ORDER BY r.created_at LIMIT 1) AS place
     FROM objects o WHERE o.id >= 'google:' AND o.id < 'google;' AND o.deleted_at IS NULL`,
    [PLACE_TYPE],
  );
  const count = new Map<string, Map<string, Destination & { n: number }>>();
  for (const r of rows) {
    const key = parseGoogleObjectId(r.id)?.agenda;
    if (!key) continue;
    const of = count.get(key) ?? new Map<string, Destination & { n: number }>();
    const at = `${r.space_id} ${r.place ?? ''}`;
    of.set(at, { spaceId: r.space_id, placeId: r.place, n: (of.get(at)?.n ?? 0) + 1 });
    count.set(key, of);
  }
  return new Map([...count].map(([key, of]) => [key, [...of.values()].reduce((a, b) => (b.n > a.n ? b : a))]));
}

/** Where it goes today: an alvéole may have been moved in another since, or be gone. */
async function whereTo(db: PowerSyncDatabase, f: Followed): Promise<Destination | null> {
  if (f.placeId) {
    const place = await db.getOptional<{ space_id: string }>('SELECT space_id FROM objects WHERE id = ? AND type_id = ? AND deleted_at IS NULL', [f.placeId, PLACE_TYPE]);
    if (place) return { spaceId: place.space_id, placeId: f.placeId };
  } else if (await db.getOptional('SELECT id FROM spaces WHERE id = ?', [f.spaceId])) return { spaceId: f.spaceId, placeId: null };
  const there = (await whereTheyAre(db)).get(f.key);
  return there ? { spaceId: there.spaceId, placeId: there.placeId } : null;
}
const unfollow = (key: string) => patch({ followed: useAgenda.getState().linked?.followed.filter((f) => f.key !== key) ?? [] });

async function readOne(db: PowerSyncDatabase, key: string): Promise<void> {
  const f = useAgenda.getState().linked?.followed.find((x) => x.key === key);
  if (!f) return;
  const to = await whereTo(db, f);
  // Its alvéole is gone, and all that was in it.
  if (!to) return unfollow(key);
  if (to.spaceId !== f.spaceId || to.placeId !== f.placeId) patchOne(key, to);
  const since = addDays(dayOf(new Date()), -AGENDA_PAST);
  const read = async (mark: string | undefined) => {
    const events: GoogleEvent[] = [];
    for (let page: string | undefined; ; ) {
      const got = await google<{ items?: GoogleEvent[]; nextPageToken?: string; nextSyncToken?: string }>(`calendars/${encodeURIComponent(f.id)}/events`, {
        maxResults: '2500',
        fields: GOOGLE_EVENT_FIELDS,
        ...(mark ? { syncToken: mark } : { timeMin: `${since}T00:00:00Z` }),
        ...(page ? { pageToken: page } : {}),
      });
      events.push(...(got.items ?? []));
      if (!(page = got.nextPageToken)) return { events, next: got.nextSyncToken };
    }
  };
  let mark = f.mark;
  let got;
  try {
    got = await read(mark);
  } catch (e) {
    if (!(e instanceof Forgotten) || !mark) throw e;
    mark = undefined;
    got = await read(undefined);
  }
  await applyAgendaPlan(db, to, planAgenda({ spaceId: to.spaceId, agenda: key, events: got.events, known: await eventsOf(db, to.spaceId, key), since: mark ? null : since }));
  patchOne(key, { mark: got.next, had: [...(await eventsOf(db, to.spaceId, key)).values()].some((e) => !e.deletedAt) });
}

async function working<T>(key: string, work: () => Promise<T>): Promise<T | undefined> {
  useAgenda.setState((s) => ({ working: { ...s.working, [key]: true }, error: null }));
  try {
    return await inTurn(work);
  } catch (e) {
    useAgenda.setState({ error: words(e) });
    return undefined;
  } finally {
    useAgenda.setState((s) => ({ working: { ...s.working, [key]: false } }));
  }
}

/** Every agenda that is followed. One that fails does not hold the others back. */
export async function syncAgendas(db: PowerSyncDatabase, asked = false): Promise<void> {
  const { linked, busy } = useAgenda.getState();
  if (!linked || busy || (linked.expired && !asked)) return;
  useAgenda.setState({ busy: true, error: null });
  let failed: unknown = null;
  try {
    // New ones are made at Google: the list is read again when one asks.
    await inTurn(() => (asked ? readAgendas(db) : settle(db)));
    for (const { key } of useAgenda.getState().linked?.followed ?? []) {
      // Just ticked or moved: it is being read already.
      if (useAgenda.getState().working[key]) continue;
      await inTurn(() => readOne(db, key)).catch((e: unknown) => (failed ??= e));
    }
  } catch (e) {
    failed = e;
  }
  if (!failed) patch({ at: new Date().toISOString() });
  useAgenda.setState({ busy: false, ...(failed ? { error: words(failed) } : {}) });
}

/** Ticked: its events come. */
export async function followAgenda(db: PowerSyncDatabase, agenda: Agenda, to: Destination): Promise<void> {
  const linked = useAgenda.getState().linked;
  if (!linked || linked.followed.some((f) => f.key === agenda.key)) return;
  patch({ followed: [...linked.followed, { id: agenda.id, key: agenda.key, ...to }] });
  await working(agenda.key, () => readOne(db, agenda.key));
}

/** Unticked: they go, but for those someone added to, which wait in the trash. Tells how many did. */
export async function unfollowAgenda(db: PowerSyncDatabase, key: string): Promise<{ removed: number; kept: number } | undefined> {
  const f = useAgenda.getState().linked?.followed.find((x) => x.key === key);
  if (!f) return undefined;
  return working(key, async () => {
    const to = (await whereTo(db, f)) ?? f;
    const events = await eventsOf(db, to.spaceId, key);
    const done = await removeAgendaEvents(db, [...events].flatMap(([id, e]) => (e.deletedAt ? [] : [id])), to.placeId);
    unfollow(key);
    return done;
  });
}

/** Its events go to another alvéole, with what was added to them. */
export async function moveAgenda(db: PowerSyncDatabase, key: string, to: Destination): Promise<void> {
  const f = useAgenda.getState().linked?.followed.find((x) => x.key === key);
  if (!f) return;
  await working(key, async () => {
    const from = (await whereTo(db, f)) ?? f;
    if (from.spaceId === to.spaceId && from.placeId === to.placeId) return;
    await moveAgendaEvents(db, [...(await eventsOf(db, from.spaceId, key))].flatMap(([id, e]) => (e.deletedAt ? [] : [id])), from, to);
    // In another alvéole, only those with something added were carried: Google gives the rest again.
    patchOne(key, { ...to, ...(from.spaceId === to.spaceId ? {} : { mark: undefined, had: undefined }) });
    await readOne(db, key);
  });
}

// ---------------------------------------------------------------------------

const EVERY = 5 * 60_000;

/** Keeps the agendas up to date while the app is open: at the start, when one comes back to it, and now and then. */
export function useAgendaSync() {
  const db = useDb();
  const signedIn = useAccount((s) => s.mode === 'account');
  useEffect(() => {
    if (!signedIn) return;
    void arrive(db);
    const check = () => {
      const { linked } = useAgenda.getState();
      if (linked && navigator.onLine && !document.hidden && Date.now() - Date.parse(linked.at ?? '1970-01-01') > EVERY - 30_000) void syncAgendas(db);
    };
    check();
    const timer = setInterval(check, EVERY);
    window.addEventListener('online', check);
    document.addEventListener('visibilitychange', check);
    return () => {
      clearInterval(timer);
      window.removeEventListener('online', check);
      document.removeEventListener('visibilitychange', check);
    };
  }, [db, signedIn]);
}
