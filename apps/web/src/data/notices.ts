import { releaseNotices, reminderNotices, type AlvObject, type Notice } from '@alvea/model';
import type { PowerSyncDatabase } from '@powersync/web';
import { useEffect, useRef } from 'react';
import { create } from 'zustand';
import { useUi } from '../state/ui';
import type { TypeIndex } from './hooks';
import { addNotices } from './repo';

/**
 * Tells what is due (decision 0030): reminders and releases, worked out from
 * the objects on this device. By itself, a browser only does it while the app
 * is open somewhere; with it closed, the server does (push.ts).
 */
const DAY = 86_400_000;
const KEPT = 7 * DAY;
/** Said out loud only if it just happened; older ones wait under the bell. */
const JUST_NOW = 10 * 60_000;

const SINCE = 'alvea.notices.since';
const QUIET = 'alvea.notices.quiet';
const AGENDA = 'alvea-agenda';

const stored = (key: string) => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};
const store = (key: string, value: string | null) => {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    // Only for this visit.
  }
};

/** A device that arrives does not hear about everything that rang before it. */
function since(): number {
  const known = Number(stored(SINCE));
  if (known) return known;
  const now = Date.now();
  store(SINCE, String(now));
  return now;
}

export type Permission = 'granted' | 'denied' | 'default' | 'missing';
const permission = (): Permission => (typeof Notification === 'undefined' ? 'missing' : Notification.permission);

interface State {
  permission: Permission;
  /** The person asked this device to keep quiet. */
  quiet: boolean;
  /** What just happened, shown in the app itself for a moment. */
  toast: Notice[];
}
export const useNotifier = create<State>(() => ({ permission: permission(), quiet: stored(QUIET) === '1', toast: [] }));

export function setQuiet(quiet: boolean) {
  store(QUIET, quiet ? '1' : null);
  useNotifier.setState({ quiet });
}
/** Only ever from a click: browsers refuse, for good, those who ask unprompted. */
export async function allowNotifications(): Promise<void> {
  if (typeof Notification === 'undefined') return;
  await Notification.requestPermission();
  useNotifier.setState({ permission: permission() });
  await askToBeWoken();
}

/** Where the browser allows it: an installed app, in Chrome or Edge. */
async function askToBeWoken() {
  try {
    const registration = (await navigator.serviceWorker.ready) as ServiceWorkerRegistration & { periodicSync?: { register(tag: string, options: { minInterval: number }): Promise<void> } };
    if (permission() === 'granted') await registration.periodicSync?.register(AGENDA, { minInterval: DAY / 2 });
  } catch {
    // Not installed, or not this browser.
  }
}

async function say(n: Notice): Promise<void> {
  const options = { body: n.body, tag: n.id, icon: `${import.meta.env.BASE_URL}icon-192.png`, badge: `${import.meta.env.BASE_URL}icon-192.png`, data: { objectId: n.objectId } };
  // A phone only takes them from the service worker.
  const registration = await navigator.serviceWorker?.getRegistration().catch(() => undefined);
  // On the very first visit it is still being installed, and would refuse.
  if (registration?.active) return registration.showNotification(n.title, options);
  const shown = new Notification(n.title, options);
  shown.onclick = () => {
    window.focus();
    useUi.getState().select(n.objectId);
  };
}

/** What was already said on this device, by the page or by the service worker. */
async function alreadyTold(): Promise<Set<string>> {
  try {
    const kept = await (await caches.open(AGENDA)).match(new URL('told.json', document.baseURI).href);
    return new Set(((await kept?.json()) as string[] | undefined) ?? []);
  } catch {
    return new Set();
  }
}

/** Leaves the service worker what rings in the coming days. */
async function leaveAgenda(notices: Notice[], told: Notice[]) {
  try {
    const cache = await caches.open(AGENDA);
    const put = (name: string, value: unknown) => cache.put(new URL(name, document.baseURI).href, new Response(JSON.stringify(value)));
    await put('agenda.json', notices.map((n) => ({ ...n, at: n.at.toISOString() })));
    if (told.length > 0) {
      await put('told.json', [...new Set([...(await alreadyTold()), ...told.map((n) => n.id)])].slice(-300));
    }
  } catch {
    // Private window…: nothing will be said once closed.
  }
}

export const noticesOf = (objects: readonly AlvObject[], types: TypeIndex): Notice[] => objects.flatMap((o) => [...reminderNotices(o, types.of(o)), ...releaseNotices(o)]).sort((a, b) => a.at.getTime() - b.at.getTime());

/** Rings what is due, on time while the app is open, then waits for the next. */
export function useNoticeKeeper(db: PowerSyncDatabase, objects: readonly AlvObject[], types: TypeIndex) {
  const latest = useRef({ objects, types });
  latest.current = { objects, types };
  const ring = useRef<() => void>(() => undefined);

  useEffect(() => {
    const from = since();
    let timer = 0;
    let agenda = '';
    let busy = false;
    let again = false;
    let alive = true;
    ring.current = async () => {
      if (busy) return void (again = true);
      busy = true;
      window.clearTimeout(timer);
      const now = Date.now();
      const all = noticesOf(latest.current.objects, latest.current.types);
      const due = all.filter((n) => n.at.getTime() <= now && n.at.getTime() >= Math.max(from, now - KEPT));
      const coming = all.filter((n) => n.at.getTime() > now);
      try {
        const fresh = await addNotices(db, due);
        const loud = fresh.filter((n) => now - n.at.getTime() < JUST_NOW);
        const { quiet } = useNotifier.getState();
        if (loud.length > 0 && !quiet) {
          useNotifier.setState({ toast: loud });
          if (permission() === 'granted') {
            // Rung a minute ago with the app closed: not a second time for opening it.
            const told = await alreadyTold();
            for (const n of loud.filter((x) => !told.has(x.id)).slice(0, 5)) await say(n).catch(() => undefined);
          }
        }
        const week = quiet ? [] : coming.filter((n) => n.at.getTime() < now + 2 * KEPT).slice(0, 100);
        const key = week.map((n) => `${n.id}${n.title}`).join('|');
        if (key !== agenda || fresh.length > 0) await leaveAgenda(week, fresh);
        agenda = key;
      } finally {
        busy = false;
      }
      if (!alive) return;
      if (again) {
        again = false;
        return ring.current();
      }
      // Never asleep for long: a laptop's clock jumps when it wakes up.
      const next = coming[0] ? coming[0].at.getTime() - Date.now() : Infinity;
      timer = window.setTimeout(() => ring.current(), Math.max(250, Math.min(next + 50, 30_000)));
    };
    ring.current();
    void askToBeWoken();
    const look = () => {
      useNotifier.setState({ permission: permission() });
      if (!document.hidden) ring.current();
    };
    document.addEventListener('visibilitychange', look);
    // Changed beside the address, without leaving the page.
    let status: PermissionStatus | null = null;
    void navigator.permissions?.query({ name: 'notifications' }).then(
      (s) => {
        if (!alive) return;
        status = s;
        s.addEventListener('change', look);
      },
      () => undefined,
    );
    return () => {
      alive = false;
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', look);
      status?.removeEventListener('change', look);
    };
  }, [db]);

  // Something changed: what rings next may have too.
  // Changes come in bursts (typing, syncing): once, after them.
  useEffect(() => {
    const t = window.setTimeout(() => ring.current(), 400);
    return () => window.clearTimeout(t);
  }, [objects, types]);
}

/** Opens what a notification was about: from the address of a new window, or word from the service worker. */
export function useOpenFromNotice() {
  useEffect(() => {
    const open = (id: string) => useUi.setState({ selectedId: id, pageId: null });
    const url = new URL(window.location.href);
    const id = url.searchParams.get('objet');
    if (id) {
      url.searchParams.delete('objet');
      window.history.replaceState(window.history.state, '', url);
      open(id);
    }
    const onMessage = (e: MessageEvent<{ type?: string; objectId?: string }>) => e.data?.type === 'alvea.open' && e.data.objectId && open(e.data.objectId);
    navigator.serviceWorker?.addEventListener('message', onMessage);
    return () => navigator.serviceWorker?.removeEventListener('message', onMessage);
  }, []);
}
