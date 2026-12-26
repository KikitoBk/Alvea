import { contentOf, placeRows, type AlvObject, type Id, type Space } from '@alvea/model';
import { FolderInput } from 'lucide-react';
import { useMemo } from 'react';
import { useDb } from '../data/hooks';
import { canDrop, dropPlace, targetOf } from '../data/placeMoves';
import { useHere, type Here } from '../data/places';
import { hint, release, useCarrying } from '../state/carry';
import { useUi } from '../state/ui';
import { useNarrow } from './narrow';
import { Glyph, Hexagon } from './ui';

/** Anywhere else: one chooses from the list. */
const ELSEWHERE = 'elsewhere';

/** `key`: of a cell or a step, whatever it stands for. Spread on it, it takes what one lets go there. */
export function usePlaceDrop(key: string) {
  const here = useHere();
  const carried = useCarrying((s) => s.carried);
  const over = useCarrying((s) => s.over === key);
  const state = !carried ? undefined : !canDrop(here, carried.id, targetOf(here, key, carried.id)) ? 'no' : over ? 'over' : 'yes';
  return { 'data-place': key, 'data-drop': state };
}

/**
 * To call when a view lets go of what it carried, before anything of its own:
 * true when an alvéole took it. A finger that held it without moving asked for
 * its menu.
 */
export function useLetGo(): () => boolean {
  const db = useDb();
  const here = useHere();
  return () => {
    const { carried, over, held } = release();
    if (!carried) return false;
    if (over === ELSEWHERE) {
      useUi.getState().setMovingPlace({ id: carried.id });
      return true;
    }
    const target = over && targetOf(here, over, carried.id);
    if (target && canDrop(here, carried.id, target)) {
      dropPlace(db, here, carried.id, target);
      return true;
    }
    if (held) useUi.getState().setObjectMenu({ id: carried.id, ...held });
    return held !== null;
  };
}

/** Those it could go in, the nearest first: in here, beside, then the others. */
function nearby(here: Here, id: Id, most: number, /** The cells of what is in here are on the screen. */ seen: boolean): Array<Space | AlvObject> {
  const { places, space, inside } = here;
  const none = () => false;
  const beside = space && inside ? contentOf(places, space.id, places.parents.get(inside.id) ?? null, none).places : [];
  const all = [
    ...(space && !seen ? contentOf(places, space.id, inside?.id ?? null, none).places : []),
    ...beside,
    ...(space && !here.path.slice(0, -1).some((s) => s.key === space.id) ? [space] : []),
    ...here.spaces.filter((s) => s.id !== space?.id),
    ...(space ? placeRows(places, space.id, id).map((r) => r.object) : []),
  ];
  const out = new Map<Id, Space | AlvObject>();
  for (const p of all) {
    if (out.size === most) break;
    if (p.id !== id && !out.has(p.id) && canDrop(here, id, targetOf(here, p.id, id))) out.set(p.id, p);
  }
  return [...out.values()];
}

function Spot({ place }: { place: Space | AlvObject }) {
  const here = useHere();
  const { name, glyph } = here.step(place);
  return (
    <li {...usePlaceDrop(place.id)} className="tray-spot flex h-12 min-w-0 items-center gap-2 rounded-2xl px-2.5">
      <Hexagon size={28}>
        <Glyph of={glyph} size={13} />
      </Hexagon>
      <span className="max-w-32 truncate font-medium max-sm:text-[13.5px]">{name}</span>
    </li>
  );
}

/** While one carries something: where it can go, without leaving where one is. */
export function CarryTray({ comb }: { comb: boolean }) {
  const here = useHere();
  const narrow = useNarrow();
  const carried = useCarrying((s) => s.carried);
  const id = carried?.id;
  const near = useMemo(() => (id ? nearby(here, id, narrow ? 3 : 6, comb) : []), [here, id, narrow, comb]);
  const over = useCarrying((s) => s.over);
  if (!carried) return null;
  const into = here.doors.find((d) => d.key === over)?.name ?? here.spaces.find((s) => s.id === over)?.name ?? here.places.objects.get(over ?? '')?.title;
  return (
    <>
      <div aria-hidden data-testid="carry-tray" className="glass-strong animate-pop fixed bottom-5 left-1/2 z-50 w-max max-w-[calc(100vw-24px)] -translate-x-1/2 rounded-[22px] p-1.5 max-md:bottom-[92px]">
        <ul className="flex items-center max-sm:flex-wrap max-sm:justify-center">
          <li className="shrink-0 pr-1 pl-3 text-[13px] text-ink-muted max-lg:hidden">Mettre dans</li>
          {near.map((p) => (
            <Spot key={p.id} place={p} />
          ))}
          <li data-place={ELSEWHERE} data-drop={over === ELSEWHERE ? 'over' : 'yes'} className="tray-spot flex h-12 shrink-0 items-center gap-2 rounded-2xl px-3 text-ink-muted">
            <FolderInput size={16} /> Ailleurs…
          </li>
        </ul>
      </div>
      <div ref={(el) => void (hint.el = el)} aria-hidden className="pointer-events-none fixed top-0 left-0 z-[61]">
        {over && <span className="glass-strong absolute top-14 left-0 w-max max-w-56 -translate-x-1/2 truncate rounded-full px-3 py-1 text-[13px] font-medium">{over === ELSEWHERE ? 'choisir où' : `dans ${into || 'Sans titre'}`}</span>}
      </div>
    </>
  );
}
