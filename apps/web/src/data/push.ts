import { pushPlan, type AlvObject, type Id } from '@alvea/model';
import type { PowerSyncDatabase } from '@powersync/web';
import { useEffect, useRef } from 'react';
import { create } from 'zustand';
import { supabase, useAccount } from './account';
import type { TypeIndex } from './hooks';
import { noticesOf, useNotifier } from './notices';
import { relay, services, useServices } from './relay';

/**
 * Being told with the app closed (decision 0032). This device leaves the
 * server two things: where to reach it, and what will ring in its alvéoles.
 * The server only keeps time. Without an account or without our function,
 * nothing here runs and reminders ring with the app open, as before.
 */
export const usePush = create<{ on: boolean }>(() => ({ on: false }));

const toB64 = (b: ArrayBuffer | null | undefined) => (b ? btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '') : '');
const supported = () => 'serviceWorker' in navigator && 'PushManager' in window;

async function call<T>(name: string, args?: Record<string, unknown>): Promise<T> {
  const { data, error } = await (await supabase()).rpc(name, args);
  if (error) throw new Error(error.message);
  return data as T;
}

/** Tells the server where this browser is reached. Again at each start: addresses change. */
async function enroll(): Promise<void> {
  if (!supported() || !(await services()).push) return;
  const { key } = await relay<{ key: string }>({ service: 'push', path: 'key' });
  const { pushManager } = await navigator.serviceWorker.ready;
  let known = await pushManager.getSubscription();
  // Made for another server: its messages would be refused.
  if (known && toB64(known.options.applicationServerKey) !== key) {
    await known.unsubscribe();
    known = null;
  }
  known ??= await pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
  const { endpoint, keys } = known.toJSON();
  await call('push_register', { endpoint, p256dh: keys?.p256dh, auth: keys?.auth });
  usePush.setState({ on: true });
}

/** This device no longer wants to hear, or changes hands. */
export async function forgetDevice(): Promise<void> {
  usePush.setState({ on: false });
  const known = supported() ? await (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription() : null;
  if (!known) return;
  await call('push_unregister', { endpoint: known.endpoint }).catch(() => undefined);
  // Enough by itself: the server hears that the address is gone.
  await known.unsubscribe();
}

/** A real one, by the same road as the others: within a minute, app closed or not. */
export const tryPush = () => call('push_try');

export function usePushKeeper() {
  const signedIn = useAccount((s) => s.mode === 'account');
  const allowed = useNotifier((s) => s.permission === 'granted');
  const quiet = useNotifier((s) => s.quiet);
  useEffect(() => {
    if (!signedIn || !allowed) return;
    const work = () => void (quiet ? forgetDevice() : enroll()).catch((e: unknown) => console.warn('Notifications with the app closed are off', e));
    work();
    window.addEventListener('online', work);
    return () => window.removeEventListener('online', work);
  }, [signedIn, allowed, quiet]);
}

// ---------------------------------------------------------------------------
// What will ring

/** From when on what this device knows must have been confirmed: one that slept for a week would bring old plans back. */
let since = Math.floor(Date.now() / 1000) * 1000;
window.addEventListener('offline', () => (since = Date.now()));
// The tests have no sync server to be in step with.
const upToDate = (db: PowerSyncDatabase) => Boolean(import.meta.env.VITE_TEST_DB) || (db.currentStatus.connected && (db.currentStatus.lastSyncedAt?.getTime() ?? 0) >= since);

const HOUR = 3_600_000;

/** Keeps the server's agenda in step with the objects, for every member of each alvéole. */
export function useAgendaSender(db: PowerSyncDatabase, objects: readonly AlvObject[], types: TypeIndex) {
  const signedIn = useAccount((s) => s.mode === 'account');
  const offered = useServices((s) => s.push);
  const latest = useRef({ objects, types });
  latest.current = { objects, types };
  const send = useRef<() => void>(() => undefined);

  // Asks once whether the server does this at all: this device may have nothing to ring and still plan for the others.
  useEffect(() => {
    if (!signedIn) return;
    const ask = () => void services();
    ask();
    window.addEventListener('online', ask);
    return () => window.removeEventListener('online', ask);
  }, [signedIn]);

  useEffect(() => {
    if (!signedIn || !offered) return;
    const sent = new Map<Id, string>();
    let timer = 0;
    let busy = false;
    let again = false;
    let alive = true;
    const later = (ms: number) => {
      window.clearTimeout(timer);
      if (alive) timer = window.setTimeout(() => send.current(), ms);
    };
    const work = async () => {
      if (busy) return void (again = true);
      busy = true;
      let next = HOUR; // the horizon moves with time
      try {
        if (!upToDate(db)) next = 5000;
        else {
          const { objects: all, types: known } = latest.current;
          const spaces = (await db.getAll<{ id: Id }>('SELECT id FROM spaces')).map((s) => s.id);
          const plan = pushPlan(noticesOf(all, known), new Map(all.map((o) => [o.id, o.spaceId])), spaces, new Date());
          const changed = Object.entries(plan).filter(([id, items]) => sent.get(id) !== JSON.stringify(items));
          if (changed.length > 0) {
            // An alvéole made a moment ago may not have reached the server yet.
            const taken = await call<Id[]>('push_plan', { spaces: Object.fromEntries(changed) });
            for (const [id, items] of changed) if (taken?.includes(id)) sent.set(id, JSON.stringify(items));
            if (changed.some(([id]) => !taken?.includes(id))) next = 60_000;
          }
        }
      } catch {
        next = 5 * 60_000; // no network, or no such function yet
      } finally {
        busy = false;
      }
      if (again) {
        again = false;
        next = 0;
      }
      later(next);
    };
    send.current = () => void work();
    send.current();
    // Set, then closed at once: what waits leaves before the page does.
    const leaving = () => document.hidden && send.current();
    const back = () => send.current();
    document.addEventListener('visibilitychange', leaving);
    window.addEventListener('online', back);
    return () => {
      alive = false;
      window.clearTimeout(timer);
      send.current = () => undefined;
      document.removeEventListener('visibilitychange', leaving);
      window.removeEventListener('online', back);
    };
  }, [db, signedIn, offered]);

  useEffect(() => {
    const t = window.setTimeout(() => send.current(), 1200);
    return () => window.clearTimeout(t);
  }, [objects, types]);
}
