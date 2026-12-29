/**
 * What an alvéole is for (decision 0052): a notebook, tasks, films and books…
 * There is still one sort of alvéole, which holds anything and goes anywhere
 * (decision 0045); its form says how it opens, what one makes in it first, and
 * what stands in its cell. One chooses it when making one, or never: then it
 * follows from what is in it, like its tabs. Pure.
 */
import { CELLS, byWeight, type Holds } from './tabs';
import type { Id, ObjectType, ViewDef, ViewRenderer } from './types';
import type { Kind } from './ways';

export type FormKey = 'free' | 'notebook' | 'menu' | 'tasks' | 'library' | 'documents' | 'agenda' | 'board' | 'files';

export interface Form {
  key: FormKey;
  name: string;
  /** What one puts in it, in a few words. */
  more: string;
  /** Of its cell. Missing: its letter. */
  icon?: string;
  /** How it opens. Missing: on all there is, its alvéoles first. */
  way?: ViewRenderer;
  /** The type of what one makes in it first. */
  makes?: string;
}

export const FORMS: readonly Form[] = [
  { key: 'free', name: 'Un peu de tout', more: 'D’autres alvéoles, ou des choses mélangées' },
  { key: 'notebook', name: 'Carnet', more: 'Recettes, voyage, artbook : des pages à composer', icon: 'notebook', way: 'notebook', makes: 'sheet' },
  { key: 'menu', name: 'Menu de la semaine', more: 'Les repas et la liste de courses, à partir de tes recettes', icon: 'utensils', way: 'menu', makes: 'meal' },
  { key: 'tasks', name: 'Tâches', more: 'À faire, en cours, fait', icon: 'square-check', way: 'kanban', makes: 'task' },
  { key: 'library', name: 'Jeux, films, livres', more: 'Leurs couvertures, et où tu en es', icon: 'clapperboard', way: 'gallery', makes: 'media_item' },
  { key: 'documents', name: 'Documents', more: 'Du texte, des documents dans des documents', icon: 'file-text', way: 'pages', makes: 'document' },
  { key: 'agenda', name: 'Agenda', more: 'Des événements sur un calendrier', icon: 'calendar', way: 'calendar', makes: 'event' },
  { key: 'board', name: 'Tableau blanc', more: 'Des notes et des dessins, posés où tu veux', icon: 'sticky-note', way: 'canvas', makes: 'note' },
  { key: 'files', name: 'Fichiers', more: 'Images, PDF, modèles 3D', icon: 'image', way: 'gallery', makes: 'file' },
];
const BY_KEY = new Map(FORMS.map((f) => [f.key, f]));
export const FREE: Form = BY_KEY.get('free')!;
export const formOf = (key: string | null | undefined): Form | undefined => BY_KEY.get(key as FormKey);

/** Where it is kept: with one of the ways every alvéole has, that shows everything there is. */
export const FORM_WAY: ViewRenderer = 'list';
/** The one that was chosen, from the views of an alvéole. */
export const chosenForm = (views: readonly ViewDef[]): Form | undefined => formOf(views.find((v) => v.config.way && v.renderer === FORM_WAY)?.config.form);

/** Those chosen everywhere, from all that is stored: for the cells one sees from outside. Keys: the alvéole, wherever it is. */
export function chosenForms(stored: readonly ViewDef[]): Map<Id, Form> {
  const out = new Map<Id, Form>();
  for (const v of stored) {
    const at = v.config.place ?? v.spaceId;
    const form = v.config.way && v.renderer === FORM_WAY ? formOf(v.config.form) : undefined;
    if (at && form) out.set(at, form);
  }
  return out;
}

const FILES = new Set(['file', 'model3d', 'asset', 'design']);
/** What it is by what is in it, when nobody chose. */
export function guessForm(holds: Holds): Form {
  if (holds.through) return FREE;
  const way = byWeight(holds)[0];
  const form = way === 'gallery' && FILES.has(holds.kinds.find((k) => !k.quiet)?.type.key ?? '') ? BY_KEY.get('files') : FORMS.find((f) => f.way === way);
  return form ?? FREE;
}

/** What it opens on, when that was chosen. */
export function formOpens(form: Form | undefined, views: readonly ViewDef[], holds: Holds): typeof CELLS | Id | undefined {
  if (!form) return undefined;
  if (!form.way) return holds.kinds.length > 0 || holds.cells ? CELLS : undefined;
  return views.find((v) => v.config.way && v.renderer === form.way && v.config.tab !== false)?.id;
}

/** With nothing of it yet, it still shows as what it is: its columns, its shelves, to be filled. */
export function withForm(there: readonly Kind[], form: Form | undefined, typeOf: (key: string) => ObjectType | undefined): Kind[] {
  const type = form?.makes ? typeOf(form.makes) : undefined;
  if (!type || there.some((k) => k.type.key === type.key)) return [...there];
  const kind: Kind = { key: type.key, label: type.pluralName || type.name, one: type.name, type, count: 0 };
  return [...there, kind];
}
