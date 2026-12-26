import { PLACE_TYPE, chosenForms, guessForm, isPlace, placesAround, readFileChoices, readPlaces, spaceGlyph, type AlvObject, type FileChoice, type Form, type Id, type Places, type Space, type SpaceKind } from '@alvea/model';
import { createContext, useContext, useMemo } from 'react';
import { useUi, type Place } from '../state/ui';
import { isRead, useAllRelations, useAllViews, useObjects, type TypeIndex } from './hooks';
import { ownHoldsAt } from './tabs';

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
  /** What an alvéole is for, by its id: as one said, else by what is in it (decision 0052). */
  form(id: Id): Form;
  /** What stands in the cell of an object one goes in. */
  glyph(o: AlvObject): Step['glyph'];
  step(place: Space | AlvObject): Step;
}

export const DOOR_NAMES: Record<SpaceKind, string> = { personal: 'Personnel', group: 'Partagé' };

/** An alvéole shows what it is for; one that is for everything goes by its letter. */
const glyphFor = (form: Form, letter: string): Step['glyph'] => (form.icon ? { icon: form.icon } : { letter });
const spaceStep = (s: Space, form: Form): Step => ({ key: s.id, name: s.name, glyph: glyphFor(form, s.icon || s.name.slice(0, 1)), at: { spaceId: s.id, door: null, insideId: null }, go: () => useUi.getState().goToSpace(s.id) });

/** With a single alvéole of one's own, the door is that alvéole: nothing to choose behind it. */
function doorStep(kind: SpaceKind, spaces: readonly Space[], form: Here['form']): Step {
  const mine = spaces.filter((s) => s.kind === 'personal');
  if (kind === 'personal' && mine.length === 1) return spaceStep(mine[0]!, form(mine[0]!.id));
  return { key: `door:${kind}`, name: DOOR_NAMES[kind], glyph: { door: kind }, at: { spaceId: null, door: kind, insideId: null }, go: () => useUi.getState().goToDoor(kind) };
}

export function useWhere(spaces: readonly Space[], types: TypeIndex): Here {
  const all = useObjects(null);
  const objects = useMemo(() => new Map(all.map((o) => [o.id, o])), [all]);
  const relations = useAllRelations();
  const read = isRead(all) && isRead(relations);
  const { spaceId, door, insideId } = useUi();
  const places = useMemo(() => readPlaces(objects, relations), [objects, relations]);
  const views = useAllViews();
  const chosen = useMemo(() => chosenForms(views), [views]);
  const form = useMemo(() => {
    const known = new Map<Id, Form>();
    return (id: Id): Form => {
      const said = chosen.get(id) ?? known.get(id);
      if (said) return said;
      const object = objects.get(id);
      const guess = guessForm(ownHoldsAt({ places }, { spaceId: object?.spaceId ?? id, door: null, insideId: object ? id : null }, types));
      known.set(id, guess);
      return guess;
    };
  }, [chosen, objects, places, types]);
  return useMemo(() => {
    // One may be gone (another device, the trash): then one is in what held it.
    const space = spaces.find((s) => s.id === spaceId) ?? null;
    const found = insideId ? objects.get(insideId) : undefined;
    const inside = space && found && isPlace(found) && found.spaceId === space.id ? found : null;
    const at = space ? null : door;
    const doors = [doorStep('personal', spaces, form), doorStep('group', spaces, form)];
    const glyph = (o: AlvObject): Step['glyph'] => (o.typeId === PLACE_TYPE ? glyphFor(form(o.id), spaceGlyph(o.title)) : { icon: types.of(o)?.icon ?? 'box' });
    const placeStep = (o: AlvObject): Step => ({ key: o.id, name: o.title || 'Sans titre', glyph: glyph(o), at: { spaceId: o.spaceId, door: null, insideId: o.id }, go: () => useUi.getState().enter(o) });
    const step = (p: Space | AlvObject): Step => ('typeId' in p ? placeStep(p) : spaceStep(p, form(p.id)));
    const path: Step[] = [];
    const first = space?.kind ?? at;
    if (first) path.push(doors[first === 'personal' ? 0 : 1]!);
    if (space && path[0]!.key !== space.id) path.push(step(space));
    if (inside) path.push(...[...placesAround(places, inside.id), inside.id].map((id) => placeStep(objects.get(id)!)));
    return { read, places, spaces, space, door: at, inside, name: path.at(-1)?.name ?? 'Accueil', path, doors, form, glyph, step };
  }, [read, places, objects, spaces, spaceId, door, insideId, types, form]);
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

