/**
 * The tracks of the Frise (decision 0056): one for each alvéole, so that one
 * can be compared with another. Which one a thing is on is read from where the
 * thing is; what is kept is their order, those that are folded and those that
 * are hidden, with the view. Pure.
 */
import { contentOf, insideOf, type Places } from './places';
import type { AlvObject, Id, TrackSettings } from './types';

/** What is in the alvéole itself, and in none of those in it. */
export const HERE = 'here';
/** All on one track. */
export const TOGETHER = 'together';

/** One that there can be, and what is on it. */
export interface TrackPlace {
  key: string;
  holds(o: AlvObject): boolean;
  /** A family tree, for its people: they are on no other. */
  tree?: boolean;
}

/** The track of the people of a tree. */
export const treeTrack = (tree: Id): TrackPlace => ({ key: tree, holds: (o) => o.id === tree, tree: true });

/** From the Home, each alvéole; in one, what is right in it, then each of those it holds, with all that they hold. */
export function trackPlaces(places: Places, spaceIds: readonly Id[], spaceId: Id | null, insideId: Id | null): TrackPlace[] {
  if (!spaceId) return spaceIds.map((key) => ({ key, holds: (o) => o.spaceId === key }));
  return [
    { key: HERE, holds: () => false },
    ...contentOf(places, spaceId, insideId, () => false).places.map(({ id }) => {
      const inIt = insideOf(places, id);
      return { key: id, holds: (o: AlvObject) => o.id === id || inIt.has(o.id) };
    }),
  ];
}

export interface Track {
  key: string;
  /** Its things, by their rank in what was given. */
  own: number[];
  folded: boolean;
  hidden: boolean;
  tree?: boolean;
}

/**
 * Each thing on one track, those that hold nothing left out. What is in several
 * alvéoles is on the first one that shows: hidden here, it is still seen there.
 */
export function tracksOf(objects: readonly AlvObject[], among: readonly TrackPlace[], settings: TrackSettings = {}): Track[] {
  if (settings.together || among.length === 0) return objects.length > 0 ? [{ key: TOGETHER, own: objects.map((_, i) => i), folded: false, hidden: false }] : [];
  const ranks = new Map((settings.order ?? []).map((key, i) => [key, i]));
  const ordered = [...among].sort((a, b) => (ranks.get(a.key) ?? ranks.size) - (ranks.get(b.key) ?? ranks.size));
  const folded = new Set(settings.folded);
  const hidden = new Set(settings.hidden);
  const tracks = ordered.map(({ key, tree }): Track => ({ key, own: [], folded: folded.has(key), hidden: hidden.has(key), ...(tree ? { tree } : {}) }));
  const known = new Map<Id, Track | undefined>();
  objects.forEach((o, i) => {
    if (!known.has(o.id)) {
      const its = tracks.filter((_, k) => ordered[k]!.holds(o));
      known.set(o.id, its.find((t) => t.tree) ?? its.find((t) => !t.hidden) ?? its[0] ?? tracks.find((t) => t.key === HERE));
    }
    known.get(o.id)?.own.push(i);
  });
  // An alvéole that holds nothing but its own dates is a thing among those around it.
  const here = tracks.find((t) => t.key === HERE);
  if (here) {
    for (const t of tracks) if (t !== here && !t.tree && !t.hidden && t.own.every((i) => objects[i]!.id === t.key)) here.own.push(...t.own.splice(0));
    here.own.sort((a, b) => a - b);
  }
  return tracks.filter((t) => t.own.length > 0);
}

// ---------------------------------------------------------------------------
// Setting them

/** Only what differs from what there is without it. */
const kept = ({ order, folded, hidden, together }: TrackSettings): TrackSettings | undefined => {
  const out: TrackSettings = {
    ...(order?.length ? { order } : {}),
    ...(folded?.length ? { folded } : {}),
    ...(hidden?.length ? { hidden } : {}),
    ...(together ? { together } : {}),
  };
  return Object.keys(out).length > 0 ? out : undefined;
};
const toggled = (keys: readonly string[] | undefined, key: string, on: boolean) => [...(keys ?? []).filter((k) => k !== key), ...(on ? [key] : [])];

export const foldTrack = (s: TrackSettings = {}, key: string, on: boolean) => kept({ ...s, folded: toggled(s.folded, key, on) });
export const hideTrack = (s: TrackSettings = {}, key: string, on: boolean) => kept({ ...s, hidden: toggled(s.hidden, key, on) });
export const joinTracks = (s: TrackSettings = {}, on: boolean) => kept({ ...s, together: on });
/** This one alone, or all of them again. */
export const onlyTrack = (s: TrackSettings = {}, tracks: readonly Track[], key: string | null) => kept({ ...s, hidden: key === null ? [] : tracks.filter((t) => t.key !== key).map((t) => t.key) });
/** To another place among those there are; `to`: its rank once it is there. */
export function moveTrack(s: TrackSettings = {}, tracks: readonly Track[], key: string, to: number) {
  const now = tracks.map((t) => t.key);
  const order = now.filter((k) => k !== key);
  order.splice(Math.max(0, Math.min(order.length, to)), 0, key);
  // Those that hold nothing today keep their place for the day they do.
  return kept({ ...s, order: [...order, ...(s.order ?? []).filter((k) => !order.includes(k))] });
}

// ---------------------------------------------------------------------------
// Sharing the height

/**
 * How many lines each track has, of so many: enough for what little some hold,
 * more for those that hold more, `least` for each even if that is more than
 * there is, and one goes up and down. `wants`: the lines each could fill.
 */
export function shareLines(wants: readonly number[], count: number, least: number): number[] {
  const lines = wants.map((w) => Math.min(w, least));
  let left = count - lines.reduce((a, b) => a + b, 0);
  const weights = wants.map((w) => Math.log2(1 + w));
  while (left > 0) {
    let best = -1;
    for (let i = 0; i < wants.length; i++) if (lines[i]! < wants[i]! && (best < 0 || weights[i]! / (lines[i]! + 1) > weights[best]! / (lines[best]! + 1))) best = i;
    if (best < 0) break;
    lines[best]!++;
    left--;
  }
  return lines;
}
