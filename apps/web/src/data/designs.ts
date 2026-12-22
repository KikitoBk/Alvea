import { copyToOpen, designMediaPath, designOf, isUnkept, thumbKey, withDesignId, type AlvObject, type Id } from '@alvea/model';
import type { PowerSyncDatabase } from '@powersync/web';
import { useEffect } from 'react';
import { deleteBlob, getBlob, putBlob } from './blobs';
import { DESIGN_CHANNEL, getLocalDesign, getLocalDesigns, patchLocalDesign, putLocalDesign, type DesignRecord } from './designStore';
import { hashOf, imageThumb, loadBlob, sendFiles } from './files';
import { createObject, patchObject, saveDesign } from './repo';
import { toObject, toObjectType } from './rows';
import type { ObjectRow, ObjectTypeRow } from './schema';

/**
 * Penpot in Alvéa (decision 0022). Its editor is served by this site, its
 * server is a service worker of this site, and a design is an object: opening
 * one puts its last state on the device, closing it keeps the new one, which
 * then travels like any file.
 */
export const EDITOR = `${import.meta.env.BASE_URL}penpot/`;

/** Penpot asks for these; there is only one of each here (packages/penpot/server). */
const TEAM = 'a1fea000-0000-4000-8000-000000000001';
const PROJECT = 'a1fea000-0000-4000-8000-000000000002';

export type DesignMode = 'edit' | 'present';
export function editorUrl(id: Id, mode: DesignMode): string {
  const query: Record<string, string> = mode === 'edit' ? { screen: 'workspace', 'team-id': TEAM, 'project-id': PROJECT, 'file-id': id } : { screen: 'viewer', 'file-id': id, section: 'interactions', index: '0' };
  return `${EDITOR}?${new URLSearchParams(query)}`;
}

async function worker(): Promise<ServiceWorker> {
  if (!('serviceWorker' in navigator)) throw new Error('Ce navigateur ne permet pas d’ouvrir Penpot ici (navigation privée ?).');
  const known = await navigator.serviceWorker.getRegistration(EDITOR);
  if (!known?.active || !known.scope.endsWith('/penpot/')) {
    // A site that answers any address with its first page would register nonsense.
    const probe = await fetch(`${EDITOR}sw.js`, { method: 'HEAD' }).catch(() => null);
    if (!probe) throw new Error('Penpot s’ouvrira la première fois avec le réseau, puis marchera sans.');
    if (!probe.ok || !/javascript/.test(probe.headers.get('content-type') ?? '')) throw new Error('L’éditeur Penpot n’est pas installé sur ce site (pnpm penpot).');
  }
  const registration = await navigator.serviceWorker.register(`${EDITOR}sw.js`, { scope: EDITOR });
  const next = registration.active ?? registration.waiting ?? registration.installing;
  if (!next) throw new Error('Penpot n’a pas pu démarrer.');
  if (next.state !== 'activated')
    await new Promise<void>((resolve, reject) => {
      next.addEventListener('statechange', () => (next.state === 'activated' ? resolve() : next.state === 'redundant' && reject(new Error('Penpot n’a pas pu démarrer.'))));
    });
  return registration.active ?? next;
}

export const pack = (text: string) => new Response(new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'))).blob();
export const unpack = (blob: Blob) => new Response(blob.stream().pipeThrough(new DecompressionStream('gzip'))).text();

export interface Opened {
  /** Edits of this device that would have been lost, put beside as a copy. */
  copy: Id | null;
}

/** Makes a design ready for the editor: the right copy, its pictures, and the editor itself. */
export async function openDesign(db: PowerSyncDatabase, object: AlvObject, { person, theme }: { person: string; theme: 'dark' | 'light' }): Promise<Opened> {
  const active = await worker();
  const kept = designOf(object);
  const local = (await getLocalDesign(object.id)) ?? null;
  const which = copyToOpen(local, kept?.hash ?? null);
  const place = kept?.stored ?? null;
  let copy: Id | null = null;
  let text = local?.text ?? null;

  if (which === 'conflict' && local?.text) {
    const type = await db.get<ObjectTypeRow & { id: string }>("SELECT * FROM object_types WHERE id = 'type.design'");
    copy = await createObject(db, { spaceId: object.spaceId, type: toObjectType(type), title: `${object.title || 'Sans titre'} (copie de cet appareil)`, properties: {} });
    await putLocalDesign({ ...local, id: copy, text: withDesignId(local.text, object.id, copy), base: null, keptAt: 0, openedAt: null, stale: [] });
    await keepDesign(db, copy);
  }
  if (kept && (which === 'online' || which === 'conflict')) text = await unpack(await loadBlob(object.spaceId, kept.hash, place));

  const now = Date.now();
  await putLocalDesign({
    ...(which === 'here' ? local! : { base: kept?.hash ?? null, changedAt: 0, keptAt: 0, media: kept?.media ?? [], stale: local?.stale ?? [] }),
    id: object.id,
    text,
    name: object.title.trim() || 'Sans titre',
    person,
    theme,
    openedAt: now,
  });
  // Penpot does not ask twice for a picture it did not get.
  await Promise.allSettled((kept?.media ?? []).map((hash) => loadBlob(object.spaceId, hash, place && { ...place, path: designMediaPath(hash) })));
  active.postMessage({ type: 'opened' });
  return { copy };
}

/** Whether the picture that stands for the design is as recent as the design. */
export async function hasPreview(id: Id): Promise<boolean> {
  const local = await getLocalDesign(id);
  return !local?.boards || Boolean(local.preview);
}

/** The editor let go of it. */
export async function closeDesign(db: PowerSyncDatabase, id: Id): Promise<void> {
  await keepDesign(db, id);
  await patchLocalDesign(id, { openedAt: null });
}

const keeping = new Map<Id, Promise<void>>();

/** Keeps the state of a design: from then on it is synchronised, and its picture is up to date. */
export function keepDesign(db: PowerSyncDatabase, id: Id): Promise<void> {
  const before = keeping.get(id) ?? Promise.resolve();
  const work = before
    .catch(() => undefined)
    .then(async () => {
      const local = await getLocalDesign(id);
      if (!local?.text) return;
      // Its picture is drawn when one leaves, a moment after the design was kept.
      const undrawn = Boolean(local.preview && local.base) && !(await getBlob(thumbKey(local.base!)));
      if (!isUnkept(local) && !undrawn) return;
      const row = await db.getOptional<ObjectRow & { id: string }>('SELECT * FROM objects WHERE id = ? AND deleted_at IS NULL', [id]);
      if (!row) return;
      const previous = designOf(toObject(row))?.hash ?? null;
      // Kept elsewhere meanwhile: decided when it is next opened (copyToOpen), not here.
      if (previous && previous !== local.base) return;
      const hash = await hashOf(new Blob([local.text]));
      if (hash !== previous) {
        await putBlob(hash, await pack(local.text));
        await saveDesign(db, id, { hash, media: local.media ?? [], boards: local.boards ?? 0 });
      }
      const preview = local.preview && !(await getBlob(thumbKey(hash))) ? await getBlob(local.preview) : undefined;
      if (preview) await imageThumb(preview.blob, 'planche.png').then((thumb) => putBlob(thumbKey(hash), thumb), () => undefined);
      const stale = [...(local.stale ?? [])];
      if (previous && previous !== hash) {
        // The state it replaces: gone from here at once, from online once the new one is there.
        if ((await getBlob(previous))?.online.length) stale.push(previous);
        await deleteBlob(previous);
        await deleteBlob(thumbKey(previous));
      }
      await patchLocalDesign(id, { base: hash, keptAt: local.changedAt, stale });
      void sendFiles(db);
    });
  keeping.set(id, work);
  return work.finally(() => keeping.get(id) === work && keeping.delete(id));
}

/** Drawings whose last edits are not kept yet: signing out would lose them. */
export async function keepAllDesigns(db: PowerSyncDatabase): Promise<void> {
  for (const d of await getLocalDesigns()) if (isUnkept(d)) await keepDesign(db, d.id).catch(() => undefined);
}

const PAUSE = 45_000;

/**
 * Keeps designs without being asked: a while after the last edit, and at the
 * start for what a closed tab left behind. A name changed in Penpot comes back.
 */
export function useDesignKeeper(db: PowerSyncDatabase) {
  useEffect(() => {
    const timers = new Map<Id, ReturnType<typeof setTimeout>>();
    void keepAllDesigns(db);
    const channel = new BroadcastChannel(DESIGN_CHANNEL);
    channel.onmessage = (event: MessageEvent<{ type: string; id: Id; name?: string }>) => {
      const { type, id, name } = event.data;
      if (type !== 'changed') return;
      clearTimeout(timers.get(id));
      timers.set(
        id,
        setTimeout(() => void keepDesign(db, id), PAUSE),
      );
      void rename(db, id, name);
    };
    return () => {
      channel.close();
      timers.forEach((t) => clearTimeout(t));
    };
  }, [db]);
}

async function rename(db: PowerSyncDatabase, id: Id, name: string | undefined) {
  const row = await db.getOptional<ObjectRow & { id: string }>('SELECT * FROM objects WHERE id = ?', [id]);
  if (!row || !name || name === (row.title?.trim() || 'Sans titre')) return;
  const type = await db.get<ObjectTypeRow & { id: string }>("SELECT * FROM object_types WHERE id = 'type.design'");
  await patchObject(db, id, { title: name }, toObjectType(type));
}

export type { DesignRecord };
