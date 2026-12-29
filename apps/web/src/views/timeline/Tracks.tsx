import { foldTrack, HERE, hideTrack, isPlace, joinTracks, linesFor, linesWanted, moveTrack, onlyTrack, shareLines, stand, TOGETHER, type Id, type Standing, type Thing, type Track, type TrackSettings } from '@alvea/model';
import { ArrowDown, ArrowRight, ArrowUp, Check, ChevronDown, Ellipsis, Eye, EyeOff, Focus, Layers, Rows3 } from 'lucide-react';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { MenuAt, MenuItem, Popover } from '../../components/Menu';
import { Glyph, Hexagon } from '../../components/ui';
import { useHere, type Here, type Step } from '../../data/places';
import { useUi } from '../../state/ui';

/** Over a track: its name, and what is only counted. */
export const SHELF = 34;
/** Under its things. */
export const FOOT = 5;
/** A thing, and what it says. */
const LEAST = 2;
/** Of a tree, everyone has a band: how many years are seen at once for that, and the most lines. */
const LIFETIMES = 130 * 365.25 * 86_400_000;
const MOST = 120;

export interface Laid extends Track {
  lines: number;
  standing: Standing;
  /** What its things stand on, from the line of time up. */
  base: number;
  /** From there to over its name. */
  high: number;
}
/** How the height is shared. `bare`: a single track, that needs no name. */
export interface Stack {
  tracks: Laid[];
  tall: number;
  bare: boolean;
}

const same = (a: readonly number[], b: readonly number[]) => a.length === b.length && a.every((x, i) => x === b[i]);

/** The place of its name, from the line of time up. */
export const shelfOf = (t: Laid): number => t.base + t.high - SHELF;

/** Each track on so many lines, one above the other from the line of time. What did not change is not placed again. */
export function useStack(tracks: readonly Track[], things: readonly Thing[], { room, line, lift, width }: { room: number; line: number; lift: number; width: number }): Stack {
  const kept = useRef(new Map<string, { own: readonly number[]; things: readonly Thing[]; lines: number; standing: Standing }>());
  return useMemo(() => {
    const seen = tracks.filter((t) => !t.hidden);
    const bare = tracks.length === 1 && !seen[0]!.folded;
    const around = (t: Track) => (bare ? lift : t.folded ? SHELF : SHELF + FOOT);
    const count = Math.max(3, Math.floor((room - seen.reduce((sum, t) => sum + around(t), 0)) / line));
    const own = (t: Track) => t.own.map((i) => things[i]!);
    const people = (t: Track) => Math.min(MOST, Math.ceil(linesFor(own(t), LIFETIMES / Math.max(1, width)) * 1.12) + 1);
    const wants = seen.map((t) => (t.folded ? 0 : t.tree ? Math.min(count, people(t)) : linesWanted(own(t), count)));
    const sum = (lines: readonly number[]) => lines.reduce((a, b) => a + b, 0);
    let lines = bare ? [count] : shareLines(wants, count, LEAST);
    // Rather a line less each than some out of sight; when that is not enough either, one goes down to them.
    if (sum(lines) > count) {
      const tight = shareLines(wants, count, 1);
      if (sum(tight) <= count) lines = tight;
    }
    // Alone, a tree shows everyone, and one goes up and down.
    if (seen.length === 1 && seen[0]!.tree && !seen[0]!.folded) lines = [Math.max(count, people(seen[0]!))];
    const before = kept.current;
    kept.current = new Map();
    let base = 0;
    const laid: Laid[] = [];
    for (let k = seen.length - 1; k >= 0; k--) {
      const track = seen[k]!;
      const was = before.get(track.key);
      const standing = was && was.lines === lines[k] && was.things === things && same(was.own, track.own) ? was.standing : stand(own(track), lines[k]!);
      kept.current.set(track.key, { own: track.own, things, lines: lines[k]!, standing });
      const high = around(track) + lines[k]! * line;
      laid.unshift({ ...track, lines: lines[k]!, standing, base, high });
      base += high;
    }
    return { tracks: laid, tall: base, bare };
  }, [tracks, things, room, line, lift, width]);
}

/** What a track is called, and what stands before its name. */
export function useTrackNames(spaceId: Id | null, insideId: Id | null): (key: string) => { name: string; step: Step | null } {
  const here = useHere();
  return useMemo(() => {
    const placeOf = (key: string): Parameters<Here['step']>[0] | undefined => {
      const id = key === HERE ? (insideId ?? spaceId) : key;
      return here.spaces.find((s) => s.id === id) ?? here.places.objects.get(id ?? '');
    };
    return (key) => {
      const place = key === TOGETHER ? undefined : placeOf(key);
      const step = place ? here.step(place) : null;
      // A tree is no alvéole: one opens it.
      if (step && place && 'typeId' in place && !isPlace(place)) step.go = () => useUi.getState().openPage(place.id, place.spaceId);
      return { name: step?.name ?? 'Tout', step };
    };
  }, [here, spaceId, insideId]);
}
type Named = ReturnType<typeof useTrackNames>;

/** What one does with the tracks: kept with the view, and undone like the rest. */
export interface TrackActs {
  settings: TrackSettings | undefined;
  set(next: TrackSettings | undefined): void;
}

interface HeldTrack {
  id: number;
  y: number;
  base: number;
  now: number;
  moved: boolean;
  to: number;
  /** Of the others, as they stood when it was taken. */
  middles: number[];
}

/** The name of a track, over it: a touch folds it, up and down moves it, and the rest is behind the dots. */
export function Shelf({ track, tracks, all, named, left, bare, acts, onMoving }: { track: Laid; tracks: readonly Laid[]; all: readonly Track[]; named: Named; left: number; bare: boolean; acts: TrackActs; /** Where it would go, while it is held; null once it is let go. */ onMoving(to: number | null): void }) {
  const { name, step } = named(track.key);
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const held = useRef<HeldTrack | null>(null);
  const root = useRef<HTMLDivElement>(null);
  /** Under the hand, wherever the others have gone meanwhile. */
  const follow = () => {
    const h = held.current;
    if (h?.moved) root.current!.style.translate = `0 ${Math.round(track.base - h.now)}px`;
  };
  useLayoutEffect(follow, [track.base]);
  /** The last of what it goes among, for the hand that holds it. */
  const latest = useRef({ tracks, all, acts, onMoving });
  latest.current = { tracks, all, acts, onMoving };
  const drop = useRef<() => void>(undefined);
  useEffect(() => () => drop.current?.(), []);
  const onDown = (e: React.PointerEvent) => {
    if (e.button !== 0 || held.current || tracks.length < 2) return;
    const h: HeldTrack = { id: e.pointerId, y: e.clientY, base: track.base, now: track.base, moved: false, to: -1, middles: tracks.filter((t) => t.key !== track.key).map((t) => t.base + t.high / 2) };
    held.current = h;
    const button = e.currentTarget;
    const onMove = (e: PointerEvent) => {
      if (h.id !== e.pointerId) return;
      if (!h.moved) {
        if (Math.abs(e.clientY - h.y) < 7) return;
        h.moved = true;
        root.current!.dataset.held = '';
      }
      h.now = h.base - (e.clientY - h.y);
      follow();
      const to = h.middles.filter((m) => m > h.now).length;
      if (to !== h.to) latest.current.onMoving((h.to = to));
    };
    const onUp = (e: PointerEvent) => {
      if (h.id !== e.pointerId) return;
      drop.current?.();
      if (!h.moved) return;
      // The click that follows is not one.
      const quiet = (c: Event) => (c.stopPropagation(), c.preventDefault());
      button.addEventListener('click', quiet, { capture: true, once: true });
      window.setTimeout(() => button.removeEventListener('click', quiet, true), 60);
      const { tracks, all, acts, onMoving } = latest.current;
      if (e.type === 'pointerup' && h.to >= 0) acts.set(moveTrack(acts.settings, all, track.key, rankAmong(all, tracks, track.key, h.to)));
      onMoving(null);
    };
    // On the window: its place among the others changes under the hand, and what is moved in the page loses the pointer.
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    drop.current = () => {
      held.current = null;
      drop.current = undefined;
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      if (!root.current) return;
      root.current.style.translate = '';
      delete root.current.dataset.held;
    };
  };
  const run = (action: () => void) => () => {
    setMenu(null);
    action();
  };
  if (bare) return null;
  const at = tracks.findIndex((t) => t.key === track.key);
  const go = (to: number) => acts.set(moveTrack(acts.settings, all, track.key, rankAmong(all, tracks, track.key, to)));
  return (
    <div ref={root} className="timeline-shelf" data-folded={track.folded ? '' : undefined} style={{ bottom: shelfOf(track), height: SHELF }}>
      <div data-apart data-testid="timeline-track" data-track={track.key} className="timeline-track" style={{ left }} onContextMenu={(e) => (e.preventDefault(), setMenu({ x: e.clientX, y: e.clientY }))}>
        <button type="button" aria-expanded={!track.folded} title={track.folded ? 'Déplier' : 'Replier'} onPointerDown={onDown} onClick={() => acts.set(foldTrack(acts.settings, track.key, !track.folded))} className="timeline-track-name">
          <ChevronDown size={15} className={`shrink-0 text-ink-muted transition-transform ${track.folded ? '-rotate-90' : ''}`} />
          {step && (
            <Hexagon size={20}>
              <Glyph of={step.glyph} size={10} />
            </Hexagon>
          )}
          <span className="truncate">{name}</span>
        </button>
        <button type="button" aria-label={`Régler la piste ${name}`} title="Régler cette piste" aria-haspopup="menu" onClick={(e) => setMenu({ x: e.clientX || root.current!.getBoundingClientRect().left + left, y: e.clientY || root.current!.getBoundingClientRect().top })} className="timeline-track-more">
          <Ellipsis size={16} />
        </button>
        {menu && (
          <MenuAt label={`Piste ${name}`} x={menu.x} y={menu.y} width={250} onClose={() => setMenu(null)}>
            <MenuItem icon={<ChevronDown size={16} className={track.folded ? '' : 'rotate-180'} />} onClick={run(() => acts.set(foldTrack(acts.settings, track.key, !track.folded)))}>
              {track.folded ? 'Déplier' : 'Replier'}
            </MenuItem>
            {at > 0 && (
              <MenuItem icon={<ArrowUp size={16} />} onClick={run(() => go(at - 1))}>
                Monter
              </MenuItem>
            )}
            {at < tracks.length - 1 && (
              <MenuItem icon={<ArrowDown size={16} />} onClick={run(() => go(at + 1))}>
                Descendre
              </MenuItem>
            )}
            {tracks.length > 1 && (
              <MenuItem icon={<Focus size={16} />} onClick={run(() => acts.set(onlyTrack(foldTrack(acts.settings, track.key, false), all, track.key)))}>
                Ne montrer qu’elle
              </MenuItem>
            )}
            {tracks.length < all.length && (
              <MenuItem icon={<Eye size={16} />} onClick={run(() => acts.set(onlyTrack(acts.settings, all, null)))}>
                Montrer toutes les pistes
              </MenuItem>
            )}
            <MenuItem icon={<EyeOff size={16} />} onClick={run(() => acts.set(hideTrack(acts.settings, track.key, true)))}>
              Masquer
            </MenuItem>
            {step && track.key !== HERE && (
              <MenuItem icon={<ArrowRight size={16} />} onClick={run(step.go)}>
                Ouvrir
              </MenuItem>
            )}
          </MenuAt>
        )}
      </div>
    </div>
  );
}

/** From a rank among those one sees to one among all of them, hidden ones too. */
function rankAmong(all: readonly Track[], seen: readonly Track[], key: string, to: number): number {
  const others = seen.filter((t) => t.key !== key);
  const next = others[to]?.key;
  const rest = all.filter((t) => t.key !== key);
  if (next !== undefined) return rest.findIndex((t) => t.key === next);
  const last = others.at(-1)?.key;
  return rest.findIndex((t) => t.key === last) + 1;
}
/** As they would stand, were it let go there. */
export const tried = (all: readonly Track[], key: string, to: number): TrackSettings['order'] => moveTrack(undefined, all, key, rankAmong(all, all.filter((t) => !t.hidden), key, to))?.order;

const SMALL = 'grid size-9 shrink-0 place-items-center rounded-lg text-ink-muted transition-colors hover:bg-ink/[0.07] hover:text-ink disabled:opacity-30 disabled:hover:bg-transparent';

/** All of them, those one does not see too. */
export function TracksButton({ all, named, acts }: { all: readonly Track[]; named: Named; acts: TrackActs }) {
  const together = Boolean(acts.settings?.together);
  const hidden = all.filter((t) => t.hidden).length;
  return (
    <Popover
      label="Pistes"
      buttonTitle="Pistes : lesquelles, et dans quel ordre"
      width={320}
      align="right"
      buttonClass="flex h-11 items-center gap-2 rounded-full px-3.5 font-medium text-ink-muted transition-colors hover:bg-ink/[0.07] hover:text-ink max-md:w-11 max-md:justify-center max-md:px-0"
      button={
        <>
          <Rows3 size={17} />
          <span className="max-md:hidden">Pistes</span>
        </>
      }
    >
      {() => (
        <div className="p-1.5" data-testid="timeline-tracks">
          {!together && (
            <ul>
              {all.map((t, i) => {
                const { name, step } = named(t.key);
                return (
                  <li key={t.key} className="flex items-center">
                    <button type="button" role="switch" aria-checked={!t.hidden} aria-label={name} title={t.hidden ? 'Montrer' : 'Masquer'} onClick={() => acts.set(hideTrack(acts.settings, t.key, !t.hidden))} className={`flex h-11 min-w-0 flex-1 items-center gap-2.5 rounded-xl px-2 text-left transition-colors hover:bg-ink/[0.07] ${t.hidden ? 'text-ink-muted' : ''}`}>
                      {t.hidden ? <EyeOff size={16} className="shrink-0" /> : <Eye size={16} className="shrink-0 text-amber" />}
                      {step && (
                        <Hexagon size={24}>
                          <Glyph of={step.glyph} size={12} />
                        </Hexagon>
                      )}
                      <span className="min-w-0 flex-1 truncate font-medium">{name}</span>
                    </button>
                    <button type="button" aria-label={`Monter ${name}`} title="Monter" disabled={i === 0} onClick={() => acts.set(moveTrack(acts.settings, all, t.key, i - 1))} className={SMALL}>
                      <ArrowUp size={15} />
                    </button>
                    <button type="button" aria-label={`Descendre ${name}`} title="Descendre" disabled={i === all.length - 1} onClick={() => acts.set(moveTrack(acts.settings, all, t.key, i + 1))} className={SMALL}>
                      <ArrowDown size={15} />
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
          <div className={together ? '' : 'mt-1 border-t border-line pt-1'}>
            {!together && hidden > 0 && (
              <button type="button" onClick={() => acts.set(onlyTrack(acts.settings, all, null))} className="flex h-10 w-full items-center gap-2.5 rounded-xl px-2 text-left font-medium transition-colors hover:bg-ink/[0.07]">
                <Eye size={16} className="shrink-0 text-ink-muted" /> Toutes les montrer
              </button>
            )}
            <button type="button" role="switch" aria-checked={together} onClick={() => acts.set(joinTracks(acts.settings, !together))} className="flex h-10 w-full items-center gap-2.5 rounded-xl px-2 text-left font-medium transition-colors hover:bg-ink/[0.07]">
              <Layers size={16} className="shrink-0 text-ink-muted" /> <span className="flex-1">Tout sur une seule ligne de temps</span> {together && <Check size={16} className="text-amber" />}
            </button>
          </div>
        </div>
      )}
    </Popover>
  );
}
