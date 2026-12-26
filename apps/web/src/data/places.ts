import { PLACE_TYPE, isPlace, placesAround, readFileChoices, readPlaces, spaceGlyph, type AlvObject, type FileChoice, type Id, type Places, type Space, type SpaceKind } from '@alvea/model';
import { createContext, useContext, useMemo } from 'react';
import { useUi, type Place } from '../state/ui';
import { isRead, useAllRelations, useObjects } from './hooks';

/** Alvéoles in alvéoles (decision 0038): where one is, and the way there. */

export interface Step {
  key: string;
  name: string;
  /** What stands in its cell: a letter, or for a repository its icon. */
  glyph: { letter: string } | { icon: string } | { door: SpaceKind };
  at: Place;
  go(): void;
}

export interface Here {
  /** Before that, an alvéole that seems empty may not be. */
  read: boolean;
  places: Places;
  spaces: readonly Space[];
  space: Space | null;
  door: SpaceKind | null;
  /** The alvéole one is in, in that one. */
  inside: AlvObject | null;
  name: string;
  /** From the Home, itself left out, to here. */
  path: Step[];
  /** The two alvéoles of the Home. */
  doors: Step[];
}

export const DOOR_NAMES: Record<SpaceKind, string> = { personal: 'Personnel', group: 'Partagé' };

/** An alvéole goes by its letter, wherever it is. */
export const glyphOf = (o: Pick<AlvObject, 'typeId' | 'title'>, icon: string): Step['glyph'] => (o.typeId === PLACE_TYPE ? { letter: spaceGlyph(o.title) } : { icon });

export const spaceStep = (s: Space): Step => ({ key: s.id, name: s.name, glyph: { letter: s.icon || s.name.slice(0, 1) }, at: { spaceId: s.id, door: null, insideId: null }, go: () => useUi.getState().goToSpace(s.id) });

/** With a single alvéole of one's own, the door is that alvéole: nothing to choose behind it. */
export function doorStep(kind: SpaceKind, spaces: readonly Space[]): Step {
  const mine = spaces.filter((s) => s.kind === 'personal');
  if (kind === 'personal' && mine.length === 1) return spaceStep(mine[0]!);
  return { key: `door:${kind}`, name: DOOR_NAMES[kind], glyph: { door: kind }, at: { spaceId: null, door: kind, insideId: null }, go: () => useUi.getState().goToDoor(kind) };
}

export function useWhere(spaces: readonly Space[], iconOf: (o: AlvObject) => string): Here {
  const all = useObjects(null);
  const objects = useMemo(() => new Map(all.map((o) => [o.id, o])), [all]);
  const relations = useAllRelations();
  const read = isRead(all) && isRead(relations);
  const { spaceId, door, insideId } = useUi();
  const places = useMemo(() => readPlaces(objects, relations), [objects, relations]);
  return useMemo(() => {
    // One may be gone (another device, the trash): then one is in what held it.
    const space = spaces.find((s) => s.id === spaceId) ?? null;
    const found = insideId ? objects.get(insideId) : undefined;
    const inside = space && found && isPlace(found) && found.spaceId === space.id ? found : null;
    const at = space ? null : door;
    const doors = [doorStep('personal', spaces), doorStep('group', spaces)];
    const placeStep = (o: AlvObject): Step => ({ key: o.id, name: o.title || 'Sans titre', glyph: glyphOf(o, iconOf(o)), at: { spaceId: o.spaceId, door: null, insideId: o.id }, go: () => useUi.getState().enter(o) });
    const path: Step[] = [];
    const first = space?.kind ?? at;
    if (first) path.push(doors[first === 'personal' ? 0 : 1]!);
    if (space && path[0]!.key !== space.id) path.push(spaceStep(space));
    if (inside) path.push(...[...placesAround(places, inside.id), inside.id].map((id) => placeStep(objects.get(id)!)));
    return { read, places, spaces, space, door: at, inside, name: path.at(-1)?.name ?? 'Accueil', path, doors };
  }, [read, places, objects, spaces, spaceId, door, insideId, iconOf]);
}

export const HereContext = createContext<Here | null>(null);
export const useHere = (): Here => useContext(HereContext)!;

/** Where what is added goes (decision 0050): in an alvéole itself, or in what is in it. */
export function useFileChoice(spaceId: Id, id: Id | null): FileChoice {
  const { places } = useHere();
  return useMemo(() => readFileChoices(places)(spaceId, id), [places, spaceId, id]);
}

/** Opening what holds a page: one goes in an alvéole, the rest is a page. */
export function openThere(object: Pick<AlvObject, 'id' | 'spaceId' | 'typeId' | 'deletedAt'>) {
  if (isPlace(object)) useUi.getState().enter(object);
  else useUi.getState().openPage(object.id);
}

