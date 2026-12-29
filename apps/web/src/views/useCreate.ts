import { kindKey, matchesFilter, startsAs, startsWith, type AlvObject, type Id, type PropertyValues, type ViewDef } from '@alvea/model';
import { useRef } from 'react';
import { useDb, type TypeIndex } from '../data/hooks';
import { createObject, createRelation } from '../data/repo';
import { placeKey, useUi, type AddKind } from '../state/ui';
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

/** Whether a name is all it takes to make one there. */
export function startsByName(view: ViewDef, types: TypeIndex): boolean {
  return libraryKind(view, types) === null && !['issue', 'sheet', 'meal', 'pull_request', 'note', 'drawing', 'file', 'model3d'].includes(defaultTypeFor(view, types)?.key ?? '');
}

/** Making something from a view: of its type, in what it shows. `made` says what to do with it once there. */
export function useCreate(given: { view: ViewDef | undefined; types: TypeIndex; allTypes: TypeIndex; spaceId: Id | undefined; /** The alvéole one is in, in that one. */ insideId?: Id; made(id: Id, typeKey: string): void; /** Chosen on the device. Without it, there is none to make. */ files?(): void }) {
  const db = useDb();
  const latest = useRef(given);
  latest.current = given;
  return async (properties: PropertyValues = {}, typeKey?: string, placeId?: Id, /** Named already: one goes on where one is. */ title = '', /** Shown before it is written. */ given?: Id): Promise<Id | undefined> => {
    // Just opened, the app may not have read its alvéoles yet: what one asks for waits, or it would be lost without a word.
    for (const until = Date.now() + 10_000; !(latest.current.spaceId && latest.current.allTypes.byKey.size > 0) && Date.now() < until; ) await new Promise((r) => setTimeout(r, 50));
    const { view, types, allTypes, spaceId, insideId, made } = latest.current;
    const within = view?.query.within;
    const adds = libraryKind(view, types);
    // Looked for in a catalogue, or pasted, rather than typed.
    if (!typeKey && adds !== null) {
      useUi.getState().setAddDialog({ kind: adds, spaceId, placeId: placeId ?? within ?? insideId });
      return undefined;
    }
    // A page of a notebook too, of paper.
    const scan = typeKey === 'scan';
    const type = scan ? allTypes.byKey.get('sheet') : typeKey ? allTypes.byKey.get(typeKey) : view ? defaultTypeFor(view, types) : types.byKey.get('task');
    if (!spaceId || !type) return undefined;
    if (type.key === 'file' || type.key === 'model3d') {
      latest.current.files?.();
      return undefined;
    }
    // Written as a list, and made on GitHub: never an empty one to fill in.
    if (type.key === 'issue') {
      const { status: _, ...own } = properties;
      useUi.getState().setIssuesDialog({ spaceId, placeId: (typeKey ? placeId : within) ?? insideId, properties: own });
      return undefined;
    }
    // Starts from a template, never as an object with nothing to show.
    if (type.key === 'sheet') {
      useUi.getState().setSheetDialog({ spaceId, placeId: (typeKey ? placeId : within) ?? insideId, scan });
      return undefined;
    }
    // A recipe, or a few words: chosen, never an empty one to fill in.
    if (type.key === 'meal') {
      useUi.getState().setMealDialog({ spaceId, placeId: (typeKey ? placeId : within) ?? insideId });
      return undefined;
    }
    // Made among what one keeps to: it has what they all have, or it would vanish as it comes.
    const filters = view?.query.filters ?? [];
    const own = { ...startsAs(type), ...startsWith(filters, type), ...properties };
    // A type of one's own lives in its alvéole, wherever it is used from.
    const id = await createObject(db, { spaceId: type.spaceId ?? spaceId, type, title, properties: own, id: given });
    // Made from a view of what is in something: it goes in it, or it would vanish.
    const holder = (typeKey ? placeId : within) ?? insideId;
    if (holder) await createRelation(db, id, holder, 'relation.belongs_to');
    const ui = useUi.getState();
    ui.showMade(kindKey(type.key, own));
    if (filters.length > 0 && !filters.every((f) => matchesFilter({ id, title, properties: own } as AlvObject, f, type))) ui.keepToAll(placeKey(ui), {});
    if (!title) made(id, type.key);
    return id;
  };
}
