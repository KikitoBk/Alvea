import { PLACE_TYPE, QUIET_TYPE_KEYS, contentOf, isPlace, kindsIn, spaceGlyph, tellInside, type AlvObject } from '@alvea/model';
import { useMemo, type ReactNode } from 'react';
import type { TypeIndex } from '../data/hooks';
import type { Here } from '../data/places';
import type { CombItem } from './Comb';
import { Glyph, Hexagon } from './ui';

/** What the screens of cells share: the Home, its doors, an alvéole. */

// Room for a cell to grow under the pointer.
export const SCROLL = '-ml-3 h-[calc(100%+12px)] -mt-3 overflow-x-hidden overflow-y-auto pt-3 pr-3 pb-10 pl-3';
export const count = (n: number, one: string, many: string) => (n === 1 ? `1 ${one}` : `${n} ${many}`);

const small = (children: ReactNode, key: string) => (
  <Hexagon key={key} size={30}>
    {children}
  </Hexagon>
);
/** At most five, then how many more. */
const some = (nodes: ReactNode[]) => (nodes.length > 5 ? [...nodes.slice(0, 4), small(<span className="text-[12px] tabular-nums">+{nodes.length - 4}</span>, 'more')] : nodes);

export const quietIn = (types: TypeIndex) => (o: AlvObject) => QUIET_TYPE_KEYS.has(types.of(o)?.key ?? '') || o.typeId === 'type.component';
/** What a cell says, and shows, of what is in it. */
export function tell(types: TypeIndex, places: readonly AlvObject[], objects: readonly AlvObject[]): Pick<CombItem, 'hint' | 'inside'> {
  return {
    hint: tellInside(places.length, kindsIn(objects, (o) => types.of(o))),
    inside: some(places.map((o) => small(<Glyph of={o.typeId === PLACE_TYPE ? { letter: spaceGlyph(o.title) } : { icon: types.of(o)?.icon ?? 'box' }} size={13} />, o.id))),
  };
}

export function useSpaceContent(here: Here, types: TypeIndex) {
  return useMemo(() => {
    const quiet = quietIn(types);
    return new Map(here.spaces.map((s) => [s.id, tell(types, contentOf(here.places, s.id, null, quiet).places, [...here.places.objects.values()].filter((o) => o.spaceId === s.id && !o.deletedAt && !isPlace(o)))]));
  }, [here.spaces, here.places, types]);
}

export const cellSize = (w: number) => (w < 620 ? Math.min(92, (w - 24) / 4.33) : 100);

