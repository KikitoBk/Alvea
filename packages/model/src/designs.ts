/**
 * Designs (decision 0022): Penpot's editor works on a copy kept on the device;
 * what is synchronised is its last kept state, a file like others. Pure.
 */
import { parsePlace, thumbKey, thumbPath, type GitHubPlace } from './files';
import type { Id } from './types';

const HASH = /^[0-9a-f]{64}$/;

export interface DesignState {
  hash: string;
  /** Hashes of the pictures it uses. */
  media: string[];
  boards: number;
  stored: GitHubPlace | null;
}

/** The last kept state of a design. null: nothing drawn yet. */
export function designOf(object: { typeId: Id; properties: Record<string, unknown> }): DesignState | null {
  const { hash, media, boards, stored } = object.properties;
  if (object.typeId !== 'type.design' || typeof hash !== 'string' || !HASH.test(hash)) return null;
  return {
    hash,
    media: typeof media === 'string' ? media.split(' ').filter((h) => HASH.test(h)) : [],
    boards: typeof boards === 'number' ? boards : 0,
    stored: parsePlace(stored),
  };
}

/** Where a design goes in a repository, named so that one can find it there. */
export function designPath(title: string, hash: string): string {
  const slug = title
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\w-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  return `designs/${slug || 'design'}-${hash.slice(0, 8)}.json.gz`;
}
export const designMediaPath = (hash: string) => `designs/images/${hash}`;

/** Every blob of a design, pictures before the drawing that shows them, each with its path in a repository. */
export function designPieces(state: Pick<DesignState, 'hash' | 'media'>, path: string): Array<{ key: string; path: string }> {
  return [{ key: thumbKey(state.hash), path: thumbPath(state.hash) }, ...state.media.map((key) => ({ key, path: designMediaPath(key) })), { key: state.hash, path }];
}

/** What this device has of a design. */
export interface LocalDesign {
  /** The kept state it started from, or became. null: never kept. */
  base: string | null;
  /** Last edit, and the last one that was kept. */
  changedAt: number;
  keptAt: number;
}

export const isUnkept = (local: LocalDesign) => local.changedAt > local.keptAt;

/**
 * Which copy to open. "conflict": edited here and elsewhere since they last
 * agreed; the other one stays the design, this one becomes a copy beside it.
 */
export function copyToOpen(local: LocalDesign | null, hash: string | null): 'here' | 'online' | 'new' | 'conflict' {
  if (!local) return hash ? 'online' : 'new';
  if (!hash || local.base === hash) return 'here';
  return isUnkept(local) ? 'conflict' : 'online';
}

/** The same drawing under another id: Penpot writes a design's id in many places of it. */
export const withDesignId = (text: string, from: Id, to: Id) => text.replaceAll(from, to);

// ---------------------------------------------------------------------------
// Elements of a design (decision 0024)

/** Where an element is: its design, the page of the design, and the element itself. */
export interface Anchor {
  design: Id;
  page: string;
  shape: string;
}

/** What is selected in the drawing. `shape` and what follows: only when it is a single element. */
export interface DesignSelection {
  page: string;
  count: number;
  shape?: string;
  name?: string;
  kind?: string;
  width?: number;
  height?: number;
}

export type ExportFormat = 'png' | 'svg' | 'pdf';

/** The same element gives the same object, on any device. */
export const elementObjectId = (design: Id, shape: string): Id => `element:${design}:${shape}`;

export const formatAnchor = (a: Anchor) => `${a.design}/${a.page}/${a.shape}`;

/** The element a component stands for, or a file was exported from. */
export function anchorOf(object: { typeId: Id; properties: Record<string, unknown> }): Anchor | null {
  if (!['type.component', 'type.file'].includes(object.typeId) || typeof object.properties.anchor !== 'string') return null;
  const [design, page, shape, ...rest] = object.properties.anchor.split('/');
  return design && page && shape && rest.length === 0 ? { design, page, shape } : null;
}

const KINDS: Record<string, string> = {
  board: 'Planche',
  rectangle: 'Rectangle',
  ellipse: 'Ellipse',
  text: 'Texte',
  path: 'Tracé',
  group: 'Groupe',
  boolean: 'Forme combinée',
  image: 'Image',
  'svg-raw': 'Dessin SVG',
};
export const elementKind = (kind: string | undefined) => KINDS[kind ?? ''] ?? 'Élément';

/** The scale that gives a picture about `target` pixels wide or high: enough for a card, never huge. */
export function pictureScale(width = 0, height = 0, target = 480): number {
  const side = Math.max(width, height);
  return side > 0 ? Math.min(4, Math.max(0.05, Math.round((target / side) * 100) / 100)) : 1;
}

/** A file name one recognises, that a disk accepts. */
export function exportFileName(name: string | undefined, format: ExportFormat): string {
  const clean = (name ?? '').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '-').trim().slice(0, 80);
  return `${clean || 'element'}.${format}`;
}
