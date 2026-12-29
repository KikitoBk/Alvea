import { GOOGLE_LINK_KEY, PLACE_TYPE, QUIET_TYPE_KEYS, REMINDERS_KEY, calendarItems, canChangeType, foldFields, formatPropertyValue, isFromGoogle, isPlace, pageExcerpt, type Activity, type AlvObject, type ObjectType, type Relation, type RelationType } from '@alvea/model';
import { ArrowUpRight, ChevronDown, Clock, FileText, Link as LinkIcon, Plus, Trash, X } from 'lucide-react';
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { useActivity, useDb, useObject, useObjectIndex, useProfileNames, useRelationTypes, useRelationsOf, type TypeIndex } from '../data/hooks';
import { addChoice, changeObjectType, createRelation, deleteRelation, patchObject } from '../data/repo';
import { currentUserId } from '../data/user';
import { trash } from './Trash';
import { useUi } from '../state/ui';
import { AttachedFiles, FilePreview } from './Files';
import { DesignPreview, ElementPreview } from './Designs';
import { TreePreview } from './Trees';
import { DiagramPreview } from './Diagrams';
import { CommitsSection, GitHubPanel } from './GitHub';
import { GitHubList } from './GitHubLists';
import { PropertyEditor } from './PropertyEditor';
import { AddProperty } from './AddProperty';
import { EnterPlace } from './Places';
import { NewFromTemplate } from './Templates';
import { SectionTitle, TypeIcon, typeColor } from './ui';
import { useDraft } from './useDraft';
import { WhereChip } from './WhereChip';

const DrawingPreview = lazy(() => import('./Drawings').then((m) => ({ default: m.DrawingPreview })));
const MediaPanel = lazy(() => import('./MediaPanel'));
const PhotoPlace = lazy(() => import('../map/PhotoPlace'));
const MEDIA = new Set(['media_item', 'video', 'link']);

/**
 * The context of an object: its properties, everything it is related to and
 * its history, in one panel — so nobody has to search across tools.
 */
export function ContextPanel({ types }: { types: TypeIndex }) {
  const selectedId = useUi((s) => s.selectedId);
  const select = useUi((s) => s.select);
  const object = useObject(selectedId);
  // Beside a design being drawn, the context has its own place (DesignContext).
  const drawing = useUi((s) => s.design !== null);
  const db = useDb();
  const open = Boolean(selectedId && object && !object.deletedAt && !drawing);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      const at = e.target as HTMLElement;
      // Someone else's first: a field, a menu, a window, a page one writes in.
      if (e.key !== 'Escape' || e.defaultPrevented || at.closest('input, textarea, select, [contenteditable="true"]') || document.querySelector('[role="dialog"], [role="menu"]')) return;
      select(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, select]);

  if (!selectedId || !object || object.deletedAt || drawing) return null;
  const type = types.of(object);

  return (
    <aside
      data-testid="context-panel"
      data-drop-object={object.id}
      data-drop-space={object.spaceId}
      className="liquid liquid-dense panel-slab on-ink fixed top-[88px] right-4 bottom-4 z-30 flex w-[404px] max-w-[calc(100vw-32px)] animate-slide-in flex-col overflow-hidden rounded-[30px] max-md:inset-x-0 max-md:top-3 max-md:bottom-0 max-md:w-auto max-md:max-w-none max-md:rounded-b-none"
      aria-label="Contexte de l'objet"
    >
      <header className="flex items-center gap-2 px-5 pt-4 text-[12.5px] text-ink-muted">
        <TypeChip object={object} type={type} types={types} />
        <WhereChip object={object} />
        <button
          type="button"
          aria-label="Fermer"
          onClick={() => select(null)}
          className="ml-auto rounded-lg p-1.5 text-ink-faint transition-colors hover:bg-ink/[0.07] hover:text-ink"
        >
          <X size={16} />
        </button>
      </header>

      <div className="flex-1 overflow-y-auto">
        <ObjectContext key={object.id} object={object} types={types} />
      </div>

      <footer className="border-t border-line px-4 py-3">
        <button
          type="button"
          onClick={() => {
            void trash(db, object);
            select(null);
          }}
          className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-ink-faint transition-colors hover:bg-danger/10 hover:text-danger"
        >
          <Trash size={13} /> Mettre à la corbeille
        </button>
      </footer>
    </aside>
  );
}

/** What the object is; for what one describes oneself, a way to make it something else. */
function TypeChip({ object, type, types }: { object: AlvObject; type: ObjectType | undefined; types: TypeIndex }) {
  const db = useDb();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('pointerdown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('pointerdown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);
  const look = 'inline-flex items-center gap-1.5 rounded-full bg-ink/[0.06] px-2.5 py-1 font-medium ring-1 ring-ink/10 ring-inset';
  const label = (
    <>
      <TypeIcon name={type?.icon ?? 'box'} size={13} />
      <span className="text-ink">{type?.name ?? 'Objet'}</span>
    </>
  );
  // A type that is gone (deleted elsewhere) can be replaced too.
  if (type && (!canChangeType(type) || isFromGoogle(object)))
    return (
      <span className={look} style={{ color: typeColor(type) }}>
        {label}
      </span>
    );
  return (
    <span ref={ref} className="relative">
      <button type="button" aria-haspopup="menu" aria-expanded={open} title="Changer de type" onClick={() => setOpen(!open)} className={`${look} transition-shadow hover:ring-ink/30`} style={{ color: typeColor(type) }}>
        {label}
        <ChevronDown size={12} className="text-ink-faint" />
      </button>
      {open && (
        <span role="menu" aria-label="Changer de type" className="menu-solid animate-pop absolute top-9 left-0 z-20 flex max-h-72 w-52 flex-col overflow-y-auto rounded-2xl p-1.5 text-[13.5px]">
          {types
            .in(object.spaceId)
            .list.filter((t) => canChangeType(t) && t.id !== type?.id)
            .map((t) => (
              <button
                key={t.id}
                type="button"
                role="menuitem"
                onClick={() => {
                  setOpen(false);
                  void changeObjectType(db, object.id, t, true);
                }}
                className="flex items-center gap-2.5 rounded-xl px-2.5 py-2 text-left hover:bg-ink/[0.07]"
              >
                <span style={{ color: typeColor(t) }}>
                  <TypeIcon name={t.icon} size={15} />
                </span>
                <span className="truncate text-ink">{t.name}</span>
              </button>
            ))}
        </span>
      )}
    </span>
  );
}

/**
 * Everything about an object, from its title to its history. `beside`: next to
 * a drawing, where what it is linked to matters most; `here`: it is the element
 * selected in it, so neither its picture nor the way to it are needed.
 */
export function ObjectContext({ object, types, beside = false, here = false }: { object: AlvObject; types: TypeIndex; beside?: boolean; here?: boolean }) {
  const db = useDb();
  const pageId = useUi((s) => s.pageId);
  const drawn = useUi((s) => s.design?.id === object.id);
  const type = types.of(object);
  return (
    <>
      {/* The page beside says it, larger. */}
      {pageId === object.id ? <div className="h-3" /> : <TitleEditor key={object.id} object={object} type={type} />}
      {isFromGoogle(object) && <FromGoogle object={object} />}
      {isPlace(object) && !beside && <EnterPlace object={object} />}
      {pageId !== object.id && <FilePreview object={object} />}
      {type?.key === 'file' && (
        <Suspense fallback={null}>
          <PhotoPlace object={object} type={type} />
        </Suspense>
      )}
      {type?.key === 'design' && pageId !== object.id && !drawn && <DesignPreview object={object} />}
      {type?.key === 'diagram' && pageId !== object.id && <DiagramPreview object={object} />}
      {type?.key === 'family_tree' && pageId !== object.id && <TreePreview object={object} />}
      {type?.key === 'drawing' && (
        <Suspense fallback={null}>
          <DrawingPreview object={object} />
        </Suspense>
      )}
      {!here && <ElementPreview object={object} />}

      {type && MEDIA.has(type.key) && (
        <Suspense fallback={null}>
          <MediaPanel key={object.id} object={object} type={type} />
        </Suspense>
      )}

      {type && (type.key !== 'component' || type.properties.some((def) => !def.hidden)) && <Fields key={`fields-${object.id}`} object={object} type={type} />}

      {beside && <RelationsSection object={object} types={types} beside />}
      <GitHubPanel object={object} types={types} />
      <CommitsSection key={`commits-${object.id}`} object={object} types={types} />
      {type?.key !== 'diagram' && type?.key !== 'family_tree' && type?.key !== 'sheet' && <PageSection object={object} />}
      {object.typeId === PLACE_TYPE && <NewFromTemplate placeId={object.id} />}
      <AttachedFiles key={`files-${object.id}`} object={object} />
      {!beside && <RelationsSection object={object} types={types} />}
      <ActivitySection objectId={object.id} type={type} />
    </>
  );
}

/** Its properties: those it has, and those one looks for first. The rest waits behind a line, or a game would open on ten dashes. */
function Fields({ object, type }: { object: AlvObject; type: ObjectType }) {
  const db = useDb();
  const [whole, setWhole] = useState(false);
  /** The one that was just added: one fills it in. */
  const [fresh, setFresh] = useState<string | null>(null);
  const { shown, folded } = foldFields(type.properties, object.properties);
  const defs = whole ? type.properties.filter((d) => shown.includes(d) || folded.includes(d)) : shown;
  return (
    <section aria-label="Propriétés" className="mx-3 mb-4 rounded-2xl bg-well px-3 py-2 ring-1 ring-ink/10 ring-inset">
      {defs.map((def) => (
        <div key={def.key} data-field={def.key} className="grid grid-cols-[104px_1fr] items-center gap-2 py-0.5">
          <span className="truncate self-start py-1 text-ink-faint" title={def.label}>
            {def.label}
          </span>
          {def.source === 'github' && (def.key === 'labels' || def.key === 'assignees') ? (
            <GitHubList object={object} def={def} />
          ) : (
          <PropertyEditor
            def={def}
            value={object.properties[def.key]}
            onChange={(value) => patchObject(db, object.id, { properties: { [def.key]: value } }, type)}
            properties={object.properties}
            onPatch={(properties) => void patchObject(db, object.id, { properties }, type)}
            item={def.kind === 'date' && !def.source ? calendarItems([object], () => type, [def.key])[0] : undefined}
            onAddChoice={def.owner ? (label) => void addChoice(db, object.id, type, def.key, label) : undefined}
            spaceId={object.spaceId}
            fresh={fresh === def.key}
          />
          )}
        </div>
      ))}
      <div className="-mx-1.5 flex flex-wrap items-center">
        {folded.length > 0 && (
          <button type="button" aria-expanded={whole} onClick={() => setWhole(!whole)} className="inline-flex h-8 items-center gap-1.5 rounded-lg px-1.5 text-[13px] text-ink-faint transition-colors hover:bg-ink/[0.05] hover:text-ink">
            <ChevronDown size={13} className={`transition-transform ${whole ? 'rotate-180' : ''}`} />
            {whole ? 'Moins de champs' : folded.length === 1 ? '1 champ vide' : `${folded.length} champs vides`}
          </button>
        )}
        {!QUIET_TYPE_KEYS.has(type.key) && type.key !== 'component' && (
          <AddProperty
            type={type}
            spaceId={object.spaceId}
            onAdded={setFresh}
            buttonClass="inline-flex h-8 items-center gap-1.5 rounded-lg px-1.5 text-[13px] text-ink-faint transition-colors hover:bg-ink/[0.05] hover:text-amber-strong"
            button={
              <>
                <Plus size={13} /> Propriété
              </>
            }
          />
        )}
      </div>
    </section>
  );
}

function TitleEditor({ object, type }: { object: AlvObject; type: ObjectType | undefined }) {
  const db = useDb();
  const title = useDraft(object.title, (next) => void patchObject(db, object.id, { title: next }, type));
  return (
    <textarea
      aria-label="Titre"
      // Just made, it has no name: that is what comes first.
      autoFocus={!object.title && object.typeId !== 'type.note' && Date.now() - Date.parse(object.createdAt) < 5000}
      readOnly={type?.key === 'commit' || isFromGoogle(object)}
      rows={2}
      value={title.draft}
      onChange={(e) => title.change(e.target.value)}
      onBlur={title.leave}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          e.currentTarget.blur();
        }
      }}
      placeholder="Sans titre"
      className="font-display field-sizing-content w-full resize-none bg-transparent px-5 pt-3 pb-4 text-[28px] leading-[1.05] font-bold tracking-[-0.02em] placeholder:text-ink-faint focus:outline-none [font-stretch:85%]"
    />
  );
}

/** Where it is changed: the rest of the panel (its page, its links, its reminders) is one's own. */
function FromGoogle({ object }: { object: AlvObject }) {
  const link = object.properties[GOOGLE_LINK_KEY];
  return (
    <p className="-mt-1 flex flex-wrap items-center gap-x-2 px-5 pb-4 text-[13px] text-ink-faint">
      Vient de Google Agenda
      {typeof link === 'string' && /^https:\/\//.test(link) && (
        <a href={link} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-medium text-amber-strong hover:underline">
          Le modifier <ArrowUpRight size={13} />
        </a>
      )}
    </p>
  );
}

interface RelationLine {
  relation: Relation;
  label: string;
  other: AlvObject | undefined;
}

/** The object's page: a glimpse, and the way in. */
function PageSection({ object }: { object: AlvObject }) {
  const index = useObjectIndex();
  const openPage = useUi((s) => s.openPage);
  const pageOpen = useUi((s) => s.pageId === object.id);
  const excerpt = pageExcerpt(object.content, (id) => index.get(id)?.title);
  if (pageOpen) return null;
  return (
    <section className="px-5 pt-1 pb-4" data-testid="page-section">
      <SectionTitle icon={<FileText size={13} />}>Page</SectionTitle>
      <button
        type="button"
        onClick={() => openPage(object.id)}
        className="glass-lite w-full rounded-2xl px-3.5 py-3 text-left transition-colors hover:!border-(--card-hover-border)"
      >
        {excerpt ? (
          <span className="line-clamp-3 text-ink-muted">{excerpt}</span>
        ) : (
          <span className="text-ink-faint">Pas encore de page.</span>
        )}
        <span className="mt-1.5 block font-semibold text-amber">{excerpt ? 'Ouvrir la page' : 'Écrire la page'}</span>
      </button>
    </section>
  );
}

function RelationsSection({ object, types, beside = false }: { object: AlvObject; types: TypeIndex; beside?: boolean }) {
  const db = useDb();
  const select = useUi((s) => s.select);
  const relations = useRelationsOf(object.id);
  const relationTypes = useRelationTypes();
  const index = useObjectIndex();
  const [adding, setAdding] = useState(false);

  // Read each relation from this object's side: "bloque" outgoing, "bloqué par" incoming.
  const groups = useMemo(() => {
    const map = new Map<string, RelationLine[]>();
    for (const r of relations) {
      const rt = relationTypes.get(r.typeId);
      const outgoing = r.fromId === object.id;
      const label = rt ? (outgoing ? rt.label : rt.inverseLabel) : r.typeId;
      const line = { relation: r, label, other: index.get(outgoing ? r.toId : r.fromId) };
      if (!line.other) continue; // target deleted or not visible
      if (types.of(line.other)?.key === 'commit') continue; // commits have their own section
      // The alvéoles it is in are said above, and what is in one is seen by going in.
      if (r.typeId === 'relation.belongs_to' && !beside && (outgoing ? line.other : object).typeId === PLACE_TYPE) continue;
      map.set(label, [...(map.get(label) ?? []), line]);
    }
    return [...map.entries()];
  }, [relations, relationTypes, index, object, types, beside]);

  return (
    <section className="px-5 pt-1 pb-4" data-testid="relations">
      <SectionTitle icon={<LinkIcon size={13} />}>Relations</SectionTitle>
      {groups.length === 0 && !adding && <p className="text-ink-faint">Aucune relation.</p>}
      {groups.map(([label, lines]) => (
        <div key={label} className="mb-2">
          <p className="mb-1 text-[12.5px] text-ink-faint first-letter:uppercase">{label}</p>
          <ul className="flex flex-col gap-0.5">
            {lines.map(({ relation, other }) => (
              <li key={relation.id} className="group flex items-center gap-2 rounded-lg px-2 py-1.5 transition-colors hover:bg-ink/[0.05]">
                <span className="shrink-0" style={{ color: typeColor(types.of(other!)) }}>
                  <TypeIcon name={types.of(other!)?.icon ?? 'box'} />
                </span>
                <button type="button" onClick={() => select(other!.id)} className="truncate text-left hover:text-amber-strong">
                  {other!.title || 'Sans titre'}
                </button>
                <button
                  type="button"
                  aria-label="Retirer la relation"
                  onClick={() => deleteRelation(db, relation.id)}
                  className="ml-auto grid size-7 shrink-0 place-items-center rounded-lg text-ink-faint opacity-0 transition-opacity group-hover:opacity-100 hover:text-danger focus-visible:opacity-100 pointer-coarse:opacity-100"
                >
                  <X size={13} />
                </button>
              </li>
            ))}
          </ul>
        </div>
      ))}
      {adding ? (
        <RelationPicker
          relationTypes={[...relationTypes.values()].filter((r) => r.key !== 'follows')}
          candidates={[...index.values()].filter((o) => o.id !== object.id)}
          types={types}
          onPick={(typeId, toId) => {
            void createRelation(db, object.id, toId, typeId);
            setAdding(false);
          }}
          onCancel={() => setAdding(false)}
        />
      ) : (
        <button
          type="button"
          onClick={() => setAdding(true)}
          className="mt-1 inline-flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-ink-faint transition-colors hover:bg-ink/[0.05] hover:text-amber-strong"
        >
          <Plus size={13} /> Ajouter une relation
        </button>
      )}
    </section>
  );
}

export function RelationPicker({
  relationTypes,
  candidates,
  types,
  onPick,
  onCancel,
}: {
  relationTypes: RelationType[];
  candidates: AlvObject[];
  types: TypeIndex;
  onPick: (relationTypeId: string, toId: string) => void;
  onCancel: () => void;
}) {
  const [typeId, setTypeId] = useState(relationTypes.find((r) => r.key === 'linked_to')?.id ?? relationTypes[0]?.id ?? '');
  const [search, setSearch] = useState('');
  const needle = search.trim().toLocaleLowerCase('fr');
  const quiet = (o: AlvObject) => QUIET_TYPE_KEYS.has(types.of(o)?.key ?? '');
  const matches = candidates
    .filter((o) => o.title.toLocaleLowerCase('fr').includes(needle))
    .sort((a, b) => Number(quiet(a)) - Number(quiet(b)))
    .slice(0, 8);

  // Opened at the end of a panel: it comes into view with what it offers.
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // It answers with a promise in newer browsers, which React would take for what to do when leaving.
    box.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, []);
  return (
    <div ref={box} className="glass-strong mt-2 animate-pop scroll-mb-4 rounded-xl p-2">
      <div className="flex gap-2">
        <select
          aria-label="Type de relation"
          value={typeId}
          onChange={(e) => setTypeId(e.target.value)}
          className="h-8 rounded-lg bg-field px-2 ring-1 ring-ink/12 ring-inset"
        >
          {relationTypes.map((r) => (
            <option key={r.id} value={r.id}>
              {r.label}
            </option>
          ))}
        </select>
        <input
          autoFocus
          aria-label="Chercher un objet"
          placeholder="Chercher un objet…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          onKeyDown={(e) => e.key === 'Escape' && onCancel()}
          className="h-8 min-w-0 flex-1 rounded-lg bg-field px-2.5 ring-1 ring-ink/12 ring-inset placeholder:text-ink-faint focus:ring-amber/40 focus:outline-none"
        />
      </div>
      <ul className="mt-1.5 max-h-48 overflow-y-auto">
        {matches.map((o) => (
          <li key={o.id}>
            <button
              type="button"
              onClick={() => onPick(typeId, o.id)}
              className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left hover:bg-ink/[0.07]"
            >
              <TypeIcon name={types.of(o)?.icon ?? 'box'} className="shrink-0 text-ink-faint" />
              <span className="truncate">{o.title || 'Sans titre'}</span>
            </button>
          </li>
        ))}
        {matches.length === 0 && <li className="px-1.5 py-1 text-ink-faint">Aucun résultat.</li>}
      </ul>
      <button type="button" onClick={onCancel} className="mt-1 text-[12px] text-ink-faint hover:text-ink-muted">
        Annuler
      </button>
    </div>
  );
}

const ACTION_LABEL: Record<Activity['action'], string> = {
  create: 'Créé',
  update: 'Modifié',
  delete: 'Mis à la corbeille',
  restore: 'Restauré',
  relate: 'Relation ajoutée',
  unrelate: 'Relation retirée',
};

function describe(entry: Activity, type: ObjectType | undefined): string {
  if (entry.action !== 'update') return ACTION_LABEL[entry.action];
  const parts = Object.entries(entry.diff).map(([field, [before, after]]) => {
    if (field === 'title') return 'Titre modifié';
    if (field === 'content') return type?.key === 'design' ? 'Dessin modifié' : type?.key === 'diagram' ? 'Diagramme modifié' : type?.key === 'family_tree' ? 'Arbre modifié' : 'Page modifiée';
    if (field === 'file') return 'Fichier remplacé';
    if (field === 'template') return 'Mis à jour depuis son modèle';
    if (field === 'space') return before ? `Déplacé de ${String(before)} vers ${String(after)}` : `Déplacé vers ${String(after)}`;
    if (field === 'type') return `Devient ${(type?.name ?? 'autre chose').toLocaleLowerCase('fr')}`;
    if (field === 'github.invited') return `${String(after)} invité(e) sur GitHub`;
    if (field === 'github.removed') return `${String(before)} retiré(e) du dépôt GitHub`;
    if (field === 'github.comment') {
      const text = String(after ?? '').replace(/\s+/g, ' ');
      return `Commenté sur GitHub : « ${text.length > 80 ? `${text.slice(0, 79).trimEnd()}…` : text} »`;
    }
    const key = field.replace(/^properties\./, '');
    if (key === REMINDERS_KEY) return after ? 'Rappels modifiés' : 'Rappels retirés';
    const def = type?.properties.find((d) => d.key === key) ?? type?.archived?.find((d) => d.key === key);
    // The history of another type it was before.
    if (!def) return 'Propriété modifiée';
    const from = formatPropertyValue(def, before as never) || '—';
    const to = formatPropertyValue(def, after as never) || '—';
    return `${def.label} : ${from} → ${to}`;
  });
  return parts.join(', ');
}

const relativeTime = new Intl.RelativeTimeFormat('fr', { numeric: 'auto' });
function ago(iso: string): string {
  const seconds = Math.round((new Date(iso).getTime() - Date.now()) / 1000);
  const abs = Math.abs(seconds);
  if (abs < 60) return relativeTime.format(seconds, 'second');
  if (abs < 3600) return relativeTime.format(Math.round(seconds / 60), 'minute');
  if (abs < 86400) return relativeTime.format(Math.round(seconds / 3600), 'hour');
  return relativeTime.format(Math.round(seconds / 86400), 'day');
}

function ActivitySection({ objectId, type }: { objectId: string; type: ObjectType | undefined }) {
  const entries = useActivity(objectId);
  // Names only matter once someone else writes: alone, history stays as it was.
  const names = useProfileNames();
  const me = currentUserId();
  if (entries.length === 0) return null;
  return (
    <section className="px-5 pt-1 pb-4" data-testid="activity">
      <SectionTitle icon={<Clock size={13} />}>Historique</SectionTitle>
      <ol className="relative flex flex-col gap-2 border-l border-line pl-3.5">
        {entries.map((e) => (
          <li key={e.id} className="relative grid grid-cols-[1fr_auto] gap-2 text-[12.5px]">
            <span className="absolute top-1.5 -left-[18px] size-[7px] rounded-full bg-amber/70 ring-2 ring-(--panel-bg)" aria-hidden />
            <span className="text-ink-muted">
              {e.userId !== me && names.get(e.userId) && <span className="font-medium text-ink">{names.get(e.userId)} : </span>}
              {describe(e, type)}
            </span>
            <time dateTime={e.at} className="text-ink-faint">
              {ago(e.at)}
            </time>
          </li>
        ))}
      </ol>
    </section>
  );
}
