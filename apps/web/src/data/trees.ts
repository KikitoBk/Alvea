import { thumbKey, TREE_TYPE, treeChanges, type AlvObject, type Id, type ObjectType, type Space, type TreeChange } from '@alvea/model';
import type { PowerSyncDatabase } from '@powersync/web';
import { useEffect } from 'react';
import { useUi } from '../state/ui';
import { putBlob } from './blobs';
import { hashOf, loadBlob, sendFiles } from './files';
import type { TypeIndex } from './hooks';
import { createObject, patchObject, saveTree, setParent } from './repo';
import { toObject } from './rows';
import type { ObjectRow } from './schema';

/**
 * Hestia in Alvéa (decision 0037). It is an app of its own, in its own
 * repository (modules/hestia), shown in a frame; Alvéa keeps its trees. What
 * the two say to each other is `HestiaHost`, written in Hestia
 * (apps/web/src/data/host.ts) and repeated here: a change there changes `version`.
 */
export const HESTIA = `${import.meta.env.BASE_URL}hestia/index.html`;

export interface HestiaStatus {
  kind: 'saved' | 'busy' | 'device' | 'problem';
  text: string;
}
interface HestiaHost {
  version: 2;
  tree: { id: Id; title: string; createdAt: string };
  locked: boolean;
  take: Id | null;
  load(): Promise<unknown[]>;
  write(changes: ReadonlyArray<{ id: Id; after: unknown }>, now: { people: number; files: string[] }): Promise<void>;
  watch(onChange: (changes: TreeChange[]) => void): void;
  getFile(key: string): Promise<Blob | null>;
  putFile(file: Blob, of?: string): Promise<string>;
  rename(title: string): Promise<void>;
  watchStatus(onStatus: (status: HestiaStatus) => void): void;
  openStatus(): void;
  leave(): void;
  trees(): Promise<Array<{ id: Id; title: string; createdAt: string; joined: boolean }>>;
  loadTree(id: Id): Promise<unknown[]>;
  follow(trees: readonly Id[], onChange: (tree: Id) => void): void;
  create(title: string, changes: ReadonlyArray<{ id: Id; after: unknown }>, now: { people: number; files: string[] }): Promise<Id>;
  open(id: Id): void;
}
declare global {
  interface Window {
    hestiaHost?: HestiaHost;
    /** In the frame: saves what is being typed. */
    hestiaFlush?: () => void;
  }
}

/** Whether Hestia is part of this site: a site that answers any address with its first page does not count. */
export async function hestiaIsHere(): Promise<boolean> {
  const page = await fetch(HESTIA).catch(() => null);
  return Boolean(page?.ok && (await page.text()).includes('id="hestia-data"'));
}

export interface TreeHost {
  host: HestiaHost;
  setStatus(status: HestiaStatus): void;
  close(): void;
}

/** What Hestia is given for one tree, for as long as it is open. */
export function hostTree(db: PowerSyncDatabase, object: AlvObject, type: ObjectType, { onLeave, onStatus, onOpen }: { onLeave(): void; onStatus(): void; onOpen(id: Id, spaceId: Id): void }): TreeHost {
  const { id } = object;
  /** Record → its text, as this page and the database last agreed. */
  const known = new Map<Id, string>();
  let tell: (changes: TreeChange[]) => void = () => undefined;
  let tellStatus: (status: HestiaStatus) => void = () => undefined;
  let status: HestiaStatus | null = null;
  let writing = 0;
  let missed = false;
  let open = true;

  const read = async (tree = id) => {
    const rows = await db.getAll<{ id: string; layout: string | null }>('SELECT id, layout FROM view_items WHERE view_id = ?', [tree]);
    return new Map(rows.flatMap((r) => (r.layout ? [[r.id.slice(tree.length + 1), r.layout] as const] : [])));
  };
  /** The other trees read here (a joined one shows several): their records, as Hestia last had them. */
  const others = new Map<Id, Map<Id, string>>();
  let followed: readonly Id[] = [];
  let tellOther: (tree: Id) => void = () => undefined;
  const lookAtOthers = async () => {
    for (const tree of followed) {
      const before = others.get(tree) ?? new Map<Id, string>();
      const changed = treeChanges(new Map(before), await read(tree)).length > 0;
      if (open && changed && followed.includes(tree)) tellOther(tree);
    }
  };
  /** Tells Hestia what came from elsewhere. Never while it writes: its own change would look undone. */
  const look = async () => {
    if (!open) return;
    if (writing > 0) return void (missed = true);
    const rows = await read();
    if (writing > 0) return void (missed = true);
    const changes = treeChanges(known, rows);
    if (open && changes.length > 0) tell(changes);
  };
  let loaded = false;
  const stop = db.onChangeWithCallback({ onChange: async () => void (loaded && (await look(), await lookAtOthers())) }, { tables: ['view_items'], throttleMs: 400 });

  const spaceNow = async () => (await db.getOptional<{ space_id: string }>('SELECT space_id FROM objects WHERE id = ?', [id]))?.space_id ?? object.spaceId;
  /** Its own alvéole first, then those of the trees shown with it. */
  const file = async (key: string) => {
    const spaces = new Set([await spaceNow()]);
    for (const tree of others.keys()) {
      const at = await db.getOptional<{ space_id: string }>('SELECT space_id FROM objects WHERE id = ?', [tree]);
      if (at) spaces.add(at.space_id);
    }
    for (const space of spaces) {
      const blob = await loadBlob(space, key).catch(() => null);
      if (blob) return blob;
    }
    return null;
  };

  const host: HestiaHost = {
    version: 2,
    tree: { id, title: object.title, createdAt: object.createdAt },
    locked: false,
    take: typeof object.properties.origin === 'string' ? object.properties.origin : null,
    async load() {
      const rows = await read();
      known.clear();
      for (const [record, text] of rows) known.set(record, text);
      loaded = true;
      return [...rows.values()].map((text) => JSON.parse(text) as unknown);
    },
    async write(changes, now) {
      const texts = changes.map((c) => ({ id: c.id, text: c.after ? JSON.stringify(c.after) : null }));
      writing++;
      try {
        const { files } = await saveTree(db, id, texts, now);
        for (const { id: record, text } of texts) {
          if (text === null) known.delete(record);
          else known.set(record, text);
        }
        if (files) void sendFiles(db);
      } finally {
        writing--;
        if (writing === 0 && missed) {
          missed = false;
          void look();
        }
      }
    },
    watch: (onChange) => (tell = onChange),
    getFile: file,
    async putFile(file, of) {
      // The frame's own Blob is of another page: made again as one of ours, it outlives it.
      const blob = new Blob([file], { type: file.type });
      const key = of ? thumbKey(of) : await hashOf(blob);
      await putBlob(key, blob);
      return key;
    },
    rename: (title) => patchObject(db, id, { title }, type),
    watchStatus(onChange) {
      tellStatus = onChange;
      if (status) onChange(status);
    },
    openStatus: onStatus,
    leave: onLeave,

    async trees() {
      const rows = await db.getAll<{ id: string; title: string | null; created_at: string }>('SELECT id, title, created_at FROM objects WHERE type_id = ? AND deleted_at IS NULL ORDER BY created_at', [TREE_TYPE]);
      const joined = new Set((await db.getAll<{ tree: string }>('SELECT DISTINCT view_id AS tree FROM view_items WHERE view_id = object_id AND substr(id, length(view_id) + 1, 8) = ?', ['.source.'])).map((r) => r.tree));
      return rows.map((r) => ({ id: r.id, title: r.title ?? '', createdAt: r.created_at, joined: joined.has(r.id) }));
    },
    async loadTree(tree) {
      const rows = await read(tree);
      others.set(tree, rows);
      return [...rows.values()].map((text) => JSON.parse(text) as unknown);
    },
    follow(trees, onChange) {
      followed = [...trees];
      tellOther = onChange;
    },
    async create(title, changes, now) {
      const spaceId = await spaceNow();
      // What is only online in another alvéole is brought here first, to be kept in this one too.
      const apart = others.size > 0 && (await db.getAll<{ id: string }>('SELECT id FROM objects WHERE space_id <> ? AND id IN (SELECT value FROM json_each(?))', [spaceId, JSON.stringify([...others.keys()])])).length > 0;
      if (apart) for (const key of now.files) await Promise.all([file(key), file(thumbKey(key))]);
      const made = await createObject(db, { spaceId, type, title });
      // Beside this one: in the same alvéole in the alvéole.
      for (const { to_id } of await db.getAll<{ to_id: string }>("SELECT to_id FROM relations WHERE from_id = ? AND type_id = 'relation.belongs_to'", [id])) await setParent(db, made, null, to_id);
      const { files } = await saveTree(db, made, changes.map((c) => ({ id: c.id, text: c.after ? JSON.stringify(c.after) : null })), now);
      if (files) void sendFiles(db);
      return made;
    },
    open: (tree) => void db.getOptional<{ space_id: string }>('SELECT space_id FROM objects WHERE id = ?', [tree]).then((o) => o && onOpen(tree, o.space_id)),
  };
  return {
    host,
    setStatus(next) {
      status = next;
      tellStatus(next);
    },
    close() {
      open = false;
      stop();
    },
  };
}

// ---------------------------------------------------------------------------
// From Hestia's own site

/** Asked there, on this device: "keep this tree in Alvéa". Its id is the one Hestia gave it. */
const asked = (() => {
  const url = new URL(window.location.href);
  const tree = url.searchParams.get('arbre');
  if (!tree) return null;
  url.searchParams.delete('arbre');
  window.history.replaceState(window.history.state, '', url);
  return /^[\w-]{1,64}$/.test(tree) ? tree : null;
})();
let answered = false;

/** Opens the tree that was made from it, or makes it: Hestia then brings its people in, by itself. */
export function useTreeFromHestia(db: PowerSyncDatabase, spaces: readonly Space[], types: TypeIndex) {
  const space = spaces.find((s) => s.kind === 'personal') ?? spaces[0];
  const type = types.byKey.get('family_tree');
  useEffect(() => {
    if (!asked || answered || !space || !type) return;
    answered = true;
    void (async () => {
      const trees = await db.getAll<ObjectRow & { id: string }>("SELECT * FROM objects WHERE type_id = 'type.family_tree' AND deleted_at IS NULL");
      const known = trees.map(toObject).find((o) => o.properties.origin === asked);
      const id = known?.id ?? (await createObject(db, { spaceId: space.id, type, title: '', properties: { origin: asked } }));
      useUi.getState().openPage(id, known?.spaceId ?? space.id);
    })();
  }, [db, space, type]);
}
