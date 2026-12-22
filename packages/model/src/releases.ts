/**
 * What comes out next for what is in the library (decision 0031). The
 * catalogues say it; the answer is copied on the object like its cover, in
 * properties only this writes. Pure: asking them is the app's job.
 */
import { claims, type MediaKind } from './media';
import type { Notice } from './reminders';
import type { AlvObject, PropertyValues } from './types';
import { dateOf, dayOf, momentOf, parseWhen, spanOf } from './when';

type Json = Record<string, unknown>;
const text = (v: unknown) => (typeof v === 'string' && v ? v : undefined);

export interface Release {
  /** A day or a moment (when.ts). */
  at: string;
  label: string;
}
export interface Found {
  next: Release | null;
  /** The latest already out, when the catalogue says so. */
  last?: Release | null;
  /** How many chapters are out. */
  chapters?: number;
  /** Nothing more to come: asked again much later. */
  over: boolean;
  /** The catalogue has nothing about it: what another one said stays. */
  unknown?: boolean;
}

export const FOLLOWED_KINDS = ['anime', 'series', 'manga', 'movie', 'game'] as const;
export type FollowedKind = (typeof FOLLOWED_KINDS)[number];

const RELEASED: Partial<Record<MediaKind, string>> = { movie: 'Sortie du film', game: 'Sortie du jeu' };
const HOUR = 3_600_000;

// ---------------------------------------------------------------------------
// What each catalogue answers

export function aniListReleases(media: Json): Found {
  const status = String(media.status ?? '');
  const over = status === 'FINISHED' || status === 'CANCELLED';
  const next = media.nextAiringEpisode as { airingAt?: number; episode?: number } | null | undefined;
  if (next?.airingAt) return { next: { at: momentOf(new Date(next.airingAt * 1000)), label: `Épisode ${next.episode ?? ''}`.trim() }, over: false };
  const { year, month, day } = (media.startDate ?? {}) as { year?: number; month?: number; day?: number };
  if (status === 'NOT_YET_RELEASED' && year && month && day) return { next: { at: `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`, label: 'Première diffusion' }, over: false };
  return { next: null, over };
}

function episode(json: unknown): Release | null {
  const e = (json ?? {}) as Json;
  const label = e.season && e.number ? `Saison ${String(e.season)}, épisode ${String(e.number)}` : 'Épisode spécial';
  // Without an hour, TVmaze still gives a moment: only the day is true.
  const stamp = text(e.airstamp);
  if (text(e.airtime) && stamp && !Number.isNaN(Date.parse(stamp))) return { at: momentOf(new Date(stamp)), label };
  const day = text(e.airdate);
  return day && parseWhen(day) ? { at: day, label } : null;
}
export function tvMazeReleases(show: Json): Found {
  const near = (show._embedded ?? {}) as Json;
  return { next: near.nextepisode ? episode(near.nextepisode) : null, last: near.previousepisode ? episode(near.previousepisode) : null, over: show.status === 'Ended' };
}

export function tmdbReleases(json: Json, kind: 'movie' | 'series'): Found {
  if (kind === 'movie') {
    // In French cinemas when it is known (2 and 3: limited, then everywhere).
    const countries = (((json.release_dates ?? {}) as Json).results ?? []) as Array<{ iso_3166_1?: string; release_dates?: Array<{ type?: number; release_date?: string }> }>;
    const french = (countries.find((c) => c.iso_3166_1 === 'FR')?.release_dates ?? []).filter((d) => d.type === 2 || d.type === 3).map((d) => String(d.release_date).slice(0, 10)).sort()[0];
    const at = french ?? text(json.release_date);
    return { next: at && parseWhen(at) ? { at, label: RELEASED.movie! } : null, over: false };
  }
  const read = (v: unknown): Release | null => {
    const e = (v ?? {}) as Json;
    const at = text(e.air_date);
    return at && parseWhen(at) ? { at, label: `Saison ${String(e.season_number)}, épisode ${String(e.episode_number)}` } : null;
  };
  return { next: read(json.next_episode_to_air), last: read(json.last_episode_to_air), over: json.status === 'Ended' || json.status === 'Canceled' };
}

const FRANCE = 'Q142';
/** The day a film or a game comes out: in France when it is known, else the first of all. */
export function wikidataRelease(entity: Json, kind: 'movie' | 'game'): Found {
  const list = ((entity.claims ?? {}) as Record<string, Json[]>).P577 ?? [];
  const days = list.flatMap((c) => {
    const value = ((((c.mainsnak ?? {}) as Json).datavalue ?? {}) as Json).value as { time?: string; precision?: number } | undefined;
    // 11: known to the day. "In 2027" says nothing one can note.
    if (c.rank === 'deprecated' || value?.precision !== 11) return [];
    const day = String(value.time).slice(1, 11);
    if (!parseWhen(day)) return [];
    const places = (((c.qualifiers ?? {}) as Record<string, Json[]>).P291 ?? []).map((q) => (((q.datavalue ?? {}) as Json).value as { id?: string } | undefined)?.id);
    return [{ day, french: places.includes(FRANCE), best: c.rank === 'preferred' }];
  });
  const first = (all: typeof days) => all.map((d) => d.day).sort()[0];
  const day = first(days.filter((d) => d.french)) ?? first(days.filter((d) => d.best)) ?? first(days);
  return { next: day ? { at: day, label: RELEASED[kind]! } : null, over: false };
}
/** The Steam page of a Wikidata game. */
export const steamIdOf = (entity: Json): number | undefined => Number(claims(entity, 'P1733')[0]) || undefined;

const MONTHS = 'jan feb mar apr may jun jul aug sep oct nov dec'.split(' ');
/** Steam writes "12 Mar, 2027", "Mar 12, 2027", "Q1 2027" or "Coming soon". */
export function steamRelease(data: Json): Found {
  const { coming_soon: soon, date } = (data.release_date ?? {}) as { coming_soon?: boolean; date?: string };
  const t = String(date ?? '');
  const m = t.match(/^(\d{1,2}) ([A-Za-z]{3})[a-z]*,? (\d{4})$/) ?? t.match(/^([A-Za-z]{3})[a-z]* (\d{1,2}), (\d{4})$/);
  const [day, name] = m ? (/^\d/.test(m[1]!) ? [m[1]!, m[2]!] : [m[2]!, m[1]!]) : [];
  const month = MONTHS.indexOf(String(name).toLowerCase()) + 1;
  const at = m && month > 0 ? `${m[3]!}-${String(month).padStart(2, '0')}-${day!.padStart(2, '0')}` : null;
  return { next: at && parseWhen(at) ? { at, label: RELEASED.game! } : null, over: soon === false };
}

/** Chapters have no announced date: only how many there are, when it is looked at. */
export function mangaBakaChapters(series: Json): Found {
  const count = Math.floor(Number(series.total_chapters));
  return { next: null, ...(count > 0 ? { chapters: count } : {}), over: series.status === 'completed' || series.status === 'cancelled' };
}

// ---------------------------------------------------------------------------
// On the object

const passed = (r: { at: string }, now: Date) => tellAt(r.at) <= now;
/** When to say it: at the time, or at nine for a whole day. */
function tellAt(at: string): Date {
  const w = parseWhen(at);
  if (!w) return new Date(8.64e15);
  if (!w.allDay) return spanOf(w).start;
  const d = dateOf(w.start);
  d.setHours(9);
  return d;
}

const stored = (properties: PropertyValues, at: 'release' | 'released'): Release | null => {
  const when = properties[at];
  return typeof when === 'string' ? { at: when, label: String(properties[`${at}_label`] ?? '') } : null;
};
const numberIn = (label: string) => Number(label.match(/^Épisode (\d+)$/)?.[1]) || null;

/**
 * What changes on an object after asking, or null. What was next stays until
 * something else is announced: it then becomes the latest out.
 */
export function releasePatch(properties: PropertyValues, found: Found, now: Date): PropertyValues | null {
  // Only the time that passes counts, then: what was to come may be out.
  if (found.unknown) {
    const kept = stored(properties, 'release');
    found = { ...found, next: kept && !passed(kept, now) ? kept : null };
  }
  const before = stored(properties, 'release');
  const announced = found.next && !passed(found.next, now) ? found.next : null;
  const next = announced ?? (before && passed(before, now) ? before : null);
  let last = stored(properties, 'released');
  const later = (r: Release | null | undefined) => {
    if (r && passed(r, now) && (!last || tellAt(r.at) > tellAt(last.at))) last = r;
  };
  if (before && before.at !== next?.at) later(before);
  later(found.last);
  // Several episodes went by since it was last looked at.
  const from = before && passed(before, now) ? numberIn(before.label) : null;
  const to = next && next !== before ? numberIn(next.label) : null;
  if (from && to && to > from + 1 && next) {
    const at = new Date(tellAt(next.at).getTime() - 7 * 24 * HOUR);
    later({ at: momentOf(at < now ? at : now), label: to - from === 2 ? `Épisode ${to - 1}` : `Épisodes ${from + 1} à ${to - 1}` });
  }
  const known = typeof properties.chapters_out === 'number' ? properties.chapters_out : null;
  const chapters = found.chapters ?? null;
  if (known !== null && chapters !== null && chapters > known) later({ at: momentOf(now), label: chapters === known + 1 ? `Chapitre ${chapters}` : `Chapitres ${known + 1} à ${chapters}` });

  const after: PropertyValues = {
    release: next?.at ?? null,
    release_label: next?.label ?? null,
    released: last?.at ?? null,
    released_label: last?.label ?? null,
    // A catalogue that corrects itself downwards would announce the same ones again.
    chapters_out: Math.max(known ?? 0, chapters ?? 0) || null,
  };
  const changed = Object.entries(after).filter(([k, v]) => (properties[k] ?? null) !== v);
  return changed.length > 0 ? Object.fromEntries(changed) : null;
}

/** Whether to ask about it: what one follows, in the kinds that have a date. */
export function followedKind(object: AlvObject): FollowedKind | null {
  const p = object.properties;
  if (object.deletedAt || object.typeId !== 'type.media_item' || p.status === 'dropped' || typeof p.ref !== 'string') return null;
  return (FOLLOWED_KINDS as readonly unknown[]).includes(p.media_kind) ? (p.media_kind as FollowedKind) : null;
}

/** How long an answer holds. */
export function askAgainAfter(kind: FollowedKind, found: Found | null, now: Date): number {
  const DAY = 24 * HOUR;
  if (!found) return 6 * HOUR; // it did not answer
  if (found.over) return 30 * DAY;
  if ((kind === 'movie' || kind === 'game') && found.next && passed(found.next, now)) return 60 * DAY;
  return kind === 'anime' || kind === 'series' ? 6 * HOUR : DAY;
}

export function releaseNotices(object: AlvObject): Notice[] {
  if (!followedKind(object) || object.properties.release_mute === true) return [];
  const added = new Date(object.createdAt);
  return (['released', 'release'] as const).flatMap((key) => {
    const r = stored(object.properties, key);
    const at = r && tellAt(r.at);
    // What was out before it joined the list is no news.
    if (!r || !at || at < added) return [];
    const body = /^(Sortie|Première)/.test(r.label) ? `${r.label} aujourd’hui` : /^Épisodes|^Chapitres/.test(r.label) ? `${r.label} sont sortis` : `${r.label} est sorti`;
    return [{ id: `release:${object.id}:${r.label}:${/^(Sortie|Première)/.test(r.label) ? dayOf(at) : ''}`, objectId: object.id, kind: 'release' as const, title: object.title, body, at }];
  });
}
