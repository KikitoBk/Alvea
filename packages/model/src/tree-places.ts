/**
 * The places of the family trees, under one's own on the map (decision 0060).
 * Hestia writes where each name is once (`place.…`); what happened there is in
 * the pages of the people. Read here, never written. Pure.
 */
import { edgeOf } from './lives';
import { personIn } from './trees';
import type { Id } from './types';
import { pointAt, type GeoPoint } from './where';

export interface TreeEvent {
  /** « Naissance de Jeanne Vautrin ». */
  title: string;
  /** « 1892 », « vers 1850 »; empty when nobody knows. */
  when: string;
  start: number | null;
}
export interface TreePlace {
  id: Id;
  tree: Id;
  name: string;
  at: GeoPoint;
  events: TreeEvent[];
}

/** As Hestia makes the id of a place out of its name (modules/hestia/packages/model/src/places.ts). */
const slug = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/œ/g, 'oe').replace(/æ/g, 'ae').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

type Rec = Record<string, unknown>;
const read = (text: string | null): Rec | null => {
  try {
    const r = JSON.parse(text ?? 'null') as unknown;
    return r && typeof r === 'object' ? (r as Rec) : null;
  } catch {
    return null;
  }
};
const said = (v: unknown) => (typeof v === 'string' ? v.trim() : '');

/** `rows`: what the trees are made of, each with the id it has in its tree. */
export function treePlaces(rows: ReadonlyArray<{ tree: Id; id: Id; text: string | null }>): TreePlace[] {
  const places = new Map<string, TreePlace>();
  const names = new Map<string, string>();
  const happened: Array<{ tree: Id; place: string; event: TreeEvent }> = [];
  const unions: Array<{ tree: Id; union: Rec }> = [];
  const tell = (tree: Id, title: string, moment: unknown) => {
    const { place, date } = (moment ?? {}) as Rec;
    if (!said(place)) return;
    const edge = edgeOf(said(date));
    happened.push({ tree, place: said(place), event: { title, when: edge?.say ?? '', start: edge?.from ?? null } });
  };
  for (const { tree, id, text } of rows) {
    const r = read(text);
    if (r?.kind === 'place' && typeof r.lat === 'number' && typeof r.lon === 'number' && said(r.name)) places.set(`${tree} ${id}`, { id: `${tree}.${id}`, tree, name: said(r.name), at: pointAt(r.lat, r.lon), events: [] });
    else if (r?.kind === 'union') unions.push({ tree, union: r });
    else if (r?.kind === 'person') {
      const name = personIn(text) ?? 'quelqu’un';
      names.set(`${tree} ${id}`, name);
      tell(tree, `Naissance de ${name}`, r.birth);
      tell(tree, `Décès de ${name}`, r.death);
      for (const f of Array.isArray(r.facts) ? (r.facts as Rec[]) : []) tell(tree, `${said(f?.label) || said(f?.text) || 'Événement'}, ${name}`, f);
    }
  }
  for (const { tree, union } of unions) {
    const who = (Array.isArray(union.partners) ? union.partners : []).map((p) => names.get(`${tree} ${String(p)}`)).filter(Boolean);
    tell(tree, `${union.type === 'pacs' ? 'PACS' : union.type === 'couple' ? 'Union' : 'Mariage'}${who.length ? ` de ${who.join(' et ')}` : ''}`, union.start);
  }
  for (const { tree, place, event } of happened) places.get(`${tree} place.${slug(place)}`)?.events.push(event);
  return [...places.values()]
    .filter((p) => p.events.length > 0)
    .map((p) => ({ ...p, events: p.events.sort((a, b) => (a.start ?? Infinity) - (b.start ?? Infinity)) }))
    .sort((a, b) => b.events.length - a.events.length || a.name.localeCompare(b.name, 'fr'));
}
