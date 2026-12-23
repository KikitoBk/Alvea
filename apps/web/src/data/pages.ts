import { ancestorsOf, isPage, pageTree, parentsOf, type AlvObject, type Id, type PageNode } from '@alvea/model';
import type { PowerSyncDatabase } from '@powersync/web';
import { useMemo } from 'react';
import { asOne } from './acts';
import { useAllRelations, useObjectIndex, type TypeIndex } from './hooks';
import { moveTo } from './move';
import { createObject, createRelation, setParent } from './repo';

/** Pages in pages (decision 0036): reading the tree, making a page in it, moving one. */

export interface Pages {
  index: ReadonlyMap<Id, AlvObject>;
  /** The one place of each object. */
  parents: ReadonlyMap<Id, Id>;
}

export function usePages(): Pages {
  const index = useObjectIndex();
  const relations = useAllRelations();
  return useMemo(() => ({ index, parents: parentsOf(index, relations) }), [index, relations]);
}

/** The pages of an alvéole, or of all of them (null), as a tree. */
export function usePageTree(spaceId: Id | null, wanted?: (o: AlvObject) => boolean): PageNode[] {
  const index = useObjectIndex();
  const relations = useAllRelations();
  return useMemo(() => {
    const objects = [...index.values()];
    return pageTree(spaceId === null ? objects : objects.filter((o) => o.spaceId === spaceId), relations, wanted);
  }, [index, relations, spaceId, wanted]);
}

/** The pages right under one, in no particular order. */
export const childPages = ({ index, parents }: Pages, id: Id): AlvObject[] => [...parents].filter(([child, parent]) => parent === id && isPage(index.get(child)!)).map(([child]) => index.get(child)!);

/** What a page is in, outermost first. */
export const pathOf = ({ index, parents }: Pages, id: Id): AlvObject[] => ancestorsOf(id, parents).map((a) => index.get(a)!);

export async function newPage(db: PowerSyncDatabase, types: TypeIndex, { spaceId, parentId = null, title = '' }: { spaceId: Id; parentId?: Id | null; title?: string }): Promise<Id | undefined> {
  const type = types.byKey.get('document');
  if (!type) return undefined;
  const id = await createObject(db, { spaceId, type, title });
  if (parentId) await createRelation(db, id, parentId, 'relation.belongs_to');
  return id;
}

/** Puts a page in another, or at the top of an alvéole. It changes alvéole if it has to, with all it holds. */
export async function putPage(db: PowerSyncDatabase, { index, parents }: Pages, id: Id, to: { parentId: Id | null; space: { id: Id; name: string } }): Promise<void> {
  const page = index.get(id);
  const from = parents.get(id) ?? null;
  if (page?.spaceId === to.space.id) return setParent(db, id, from, to.parentId);
  const quoted = (name: string | undefined) => `«\u00a0${name?.trim() || 'Sans titre'}\u00a0»`;
  await asOne(`déplacement de ${quoted(page?.title)} vers ${quoted(to.parentId ? index.get(to.parentId)?.title : to.space.name)}`, async () => {
    // It could not leave: it stays where it is, not in a page of an alvéole it is not in.
    if (!(await moveTo(db, id, to.space))) return false;
    await setParent(db, id, from, to.parentId);
    return true;
  });
}
