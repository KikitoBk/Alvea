import type { Id, PropertyValues, ViewDef } from '@alvea/model';
import { useDb, type TypeIndex } from '../data/hooks';
import { createObject, createRelation } from '../data/repo';
import { useUi, type AddKind } from '../state/ui';
import { defaultTypeFor } from './viewModel';

/** The kind a view is about, from its filter ("Films et séries": film). */
function firstKind(view: ViewDef): AddKind | undefined {
  const value = view.query.filters?.find((f) => f.field === 'media_kind')?.value;
  return (Array.isArray(value) ? value[0] : value) as AddKind | undefined;
}

/** What a view would add to the library, when it is about it; null when it is not. */
export function libraryKind(view: ViewDef | undefined, types: TypeIndex): AddKind | null | undefined {
  const key = view && defaultTypeFor(view, types)?.key;
  return key === 'video' || key === 'link' ? key : key === 'media_item' ? firstKind(view!) : null;
}

/** Making something from a view: of its type, in what it shows. `made` says what to do with it once there. */
export function useCreate({ view, types, allTypes, spaceId, insideId, made }: { view: ViewDef | undefined; types: TypeIndex; allTypes: TypeIndex; spaceId: Id | undefined; /** The project or list one is in. */ insideId?: Id; made(id: Id, typeKey: string): void }) {
  const db = useDb();
  return async (properties: PropertyValues = {}, typeKey?: string, listId?: Id): Promise<Id | undefined> => {
    const within = view?.query.within;
    const adds = libraryKind(view, types);
    // Looked for in a catalogue, or pasted, rather than typed.
    if (!typeKey && adds !== null) {
      useUi.getState().setAddDialog({ kind: adds, spaceId, listId: listId ?? within ?? insideId });
      return undefined;
    }
    // Views over every type (canvas, graph) create tasks; typed views create their type.
    const type = typeKey ? allTypes.byKey.get(typeKey) : view ? defaultTypeFor(view, types) : types.byKey.get('task');
    if (!spaceId || !type) return undefined;
    // A type of one's own lives in its alvéole, wherever it is used from.
    const id = await createObject(db, { spaceId: type.spaceId ?? spaceId, type, title: '', properties });
    // Made from a view of a list: it goes in it, or it would vanish.
    const holder = (typeKey ? listId : within) ?? insideId;
    if (holder) await createRelation(db, id, holder, 'relation.belongs_to');
    made(id, type.key);
    return id;
  };
}
