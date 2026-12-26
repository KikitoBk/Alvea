import { CELLS, START, dayOf, formOpens, holdsIn, insideOf, kindsIn, opensOn, ownIn, withIssues, type AlvObject, type Form, type Holds, type Id, type Kind, type ViewDef } from '@alvea/model';
import { useQuery } from '@powersync/react';
import { useMemo, useState } from 'react';
import type { Place } from '../state/ui';
import type { TypeIndex } from './hooks';
import type { Here } from './places';

/** Which ways of looking an alvéole has in its bar, and how it opens (decision 0049). The rules are in the model. */

/** All that is in a place, in the alvéoles in it too. */
export function objectsAt({ places, spaces }: Pick<Here, 'places' | 'spaces'>, { spaceId, door, insideId }: Place): AlvObject[] {
  const all = [...places.objects.values()];
  if (insideId) {
    const held = insideOf(places, insideId);
    return all.filter((o) => held.has(o.id));
  }
  if (spaceId) return all.filter((o) => o.spaceId === spaceId);
  const mine = door && new Set(spaces.filter((s) => s.kind === door).map((s) => s.id));
  return mine ? all.filter((o) => mine.has(o.spaceId)) : all;
}

export const kindsAt = (objects: readonly AlvObject[], inside: AlvObject | null | undefined, types: TypeIndex): Kind[] =>
  withIssues(kindsIn(objects, (o) => types.of(o)), inside ? [...objects, inside] : objects, types.byKey.get('issue'));

function holdsOf(here: Pick<Here, 'places'>, at: Place, objects: readonly AlvObject[], types: TypeIndex): Holds {
  const kinds = kindsAt(objects, at.insideId ? here.places.objects.get(at.insideId) : null, types);
  return holdsIn(objects, kinds, (o) => types.of(o), { today: dayOf(new Date()), home: !at.spaceId });
}
/** All a view shows there, whatever alvéole it is in. */
export const holdsAt = (here: Pick<Here, 'places' | 'spaces'>, at: Place, types: TypeIndex): Holds => holdsOf(here, at, objectsAt(here, at), types);
/** What makes its tabs: its own things. Those of the alvéoles in it make theirs. */
export const ownHoldsAt = (here: Pick<Here, 'places'>, at: Place, types: TypeIndex): Holds => holdsOf(here, at, at.spaceId ? ownIn(here.places, at.spaceId, at.insideId) : [], types);

/** The views where something has a place of its own: the canvases one filled. */
export function usePlaced(): ReadonlySet<Id> {
  const { data } = useQuery<{ view_id: Id }>('SELECT DISTINCT view_id FROM view_items WHERE view_id <> object_id');
  return useMemo(() => new Set(data.map((r) => r.view_id)), [data]);
}

/**
 * How the place one is in opened. It stays so while one is there, whatever one
 * adds to it: a view never changes under one's hands. Next time, it opens by
 * what is there then.
 */
export function useOpening(place: string, views: readonly ViewDef[], holds: Holds, form: Form | undefined): string {
  const natural = useMemo(() => formOpens(form, views, holds) ?? opensOn(views, holds), [form, views, holds]);
  const [held, setHeld] = useState({ place, form, opens: natural });
  // Said to be for something else: it opens as that at once.
  const holding = held.place === place && held.form === form && held.opens !== START && (held.opens === CELLS ? holds.through || form !== undefined : views.some((v) => v.id === held.opens && v.config.tab !== false));
  const opens = holding ? held.opens : natural;
  if (held.place !== place || held.form !== form || held.opens !== opens) setHeld({ place, form, opens });
  return opens;
}
