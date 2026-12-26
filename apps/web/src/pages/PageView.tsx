import { baseRelationTypeId, isAgendaOnly, isFromGoogle, isPage, isTags, isWritten, newPageView, PAGE_RENDERERS, PAGE_VIEW, pagesIn, PLACE_TYPE, SHEET_TYPE, startsAs, SUBPAGE, tagsOf, templateLink, type Id, type TemplateLink, type ViewRenderer } from '@alvea/model';
import { ArchiveRestore, ArrowLeft, FilePlus } from 'lucide-react';
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { DesignPreview } from '../components/Designs';
import { FilePreview } from '../components/Files';
import { TagEditor } from '../components/Tags';
import { InheritedMarks, TemplateBar, TemplateMenu } from '../components/Templates';
import { Crumbs, PageLink, PagesButton, SubPages } from '../components/PageTree';
import { WhereChip } from '../components/WhereChip';
import { TypeIcon, typeColor } from '../components/ui';
import { useDraft } from '../components/useDraft';
import { useDb, useObject, useObjectIndex, useRelationsOf, useSpaces, useViews, type TypeIndex } from '../data/hooks';
import { createObject, patchObject, restoreObjects, savePage } from '../data/repo';
import { childPages, newPage, usePages } from '../data/pages';
import { useUi } from '../state/ui';
import { EmbeddedView, openOnce } from '../views/EmbeddedView';
import { RENDERER_ICONS } from '../views/rendererIcons';
import { DetailsButton } from './DetailsButton';
import { PageBlocksContext, type PageBlocks, type PageInsert } from './pageBlocks';
import { MentionContext, type MentionTarget } from './mentions';
import { useFound } from './found';
import { People, useMe } from './People';
import type { Person, Written } from './PageEditor';

// The editor and its styles weigh more than the rest of the app: loaded on first page.
const PageEditor = lazy(() => import('./PageEditor'));
const DiagramPage = lazy(() => import('./DiagramPage'));
const TreePage = lazy(() => import('./TreePage'));
const SheetScreen = lazy(() => import('../notebook/SheetScreen'));

const SAVE_DELAY_MS = 600;

/**
 * An object's page, full screen over the current view: title, body, and the
 * pages that mention it. Any object can have one; documents live in theirs.
 * `types`: those already read, or it would first show as a page what is a diagram.
 */
export function PageView({ id, types }: { id: Id; types: TypeIndex }) {
  const db = useDb();
  const object = useObject(id);
  const spaces = useSpaces();
  const index = useObjectIndex();
  const relations = useRelationsOf(id);
  const openPage = useUi((s) => s.openPage);
  const leavePage = useUi((s) => s.leavePage);
  const select = useUi((s) => s.select);
  const pages = usePages();
  // What has a stage and dates has them beside; what one writes has the room for itself.
  const kept = object ? !isWritten(object) && object.typeId !== SHEET_TYPE : false;
  useEffect(() => {
    if (kept && !window.matchMedia('(max-width: 767px)').matches) select(id);
  }, [kept, id, select]);

  // Saving: the latest blocks wait a moment, and are flushed when the page closes.
  const pending = useRef<{ read: () => Written; mine: boolean } | null>(null);
  const timer = useRef<number | undefined>(undefined);
  /** The template it follows, as last read: what is written goes with that. */
  const link = useRef<TemplateLink | null>(null);
  link.current = useMemo(() => templateLink(object?.content), [object?.content]);
  const flush = useCallback(async () => {
    window.clearTimeout(timer.current);
    if (!pending.current) return;
    const { read, mine } = pending.current;
    pending.current = null;
    await savePage(db, id, { ...read(), link: link.current }, { quiet: !mine });
  }, [db, id]);
  useEffect(() => {
    const save = () => void flush();
    window.addEventListener('pagehide', save);
    return () => {
      window.removeEventListener('pagehide', save);
      save();
    };
  }, [flush]);
  const onChange = useCallback(
    (read: () => Written, mine: boolean) => {
      pending.current = { read, mine: mine || (pending.current?.mine ?? false) };
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => void flush(), SAVE_DELAY_MS);
    },
    [flush],
  );

  // Who else is here (decision 0033).
  const [people, setPeople] = useState<Person[]>([]);
  const me = useMe();

  const spaceName = useMemo(() => new Map(spaces.map((s) => [s.id, s.name])), [spaces]);
  const spaceId = object?.spaceId;
  const targets: MentionTarget[] = useMemo(
    () =>
      [...index.values()]
        .filter((o) => o.id !== id && types.of(o)?.key !== 'commit')
        // The hundreds an agenda brings come after one's own things; what is here, and what one just worked on, before the rest.
        .sort((a, b) => Number(isAgendaOnly(a)) - Number(isAgendaOnly(b)) || Number(b.spaceId === spaceId) - Number(a.spaceId === spaceId) || b.updatedAt.localeCompare(a.updatedAt))
        .map((o) => {
          const type = types.of(o);
          const typeName = type?.name ?? 'Objet';
          return { id: o.id, title: o.title, typeName, context: o.spaceId === spaceId ? typeName : `${typeName}, ${spaceName.get(o.spaceId) ?? 'autre alvéole'}`, icon: type?.icon ?? 'box', color: typeColor(type) };
        }),
    [index, id, spaceId, types, spaceName],
  );

  const mentionContext = useMemo(
    () => ({
      titleOf: (target: string) => index.get(target)?.title,
      open: (target: string) => select(target),
    }),
    [index, select],
  );

  const createTarget = useCallback(
    async (title: string) => {
      const task = types.byKey.get('task');
      if (!object || !task) return undefined;
      return createObject(db, { spaceId: object.spaceId, type: task, title, properties: startsAs(task), within: useUi.getState().insideId ?? undefined });
    },
    [db, object, types],
  );

  // Blocks that show something else than text (decision 0036).
  const blocks: PageBlocks | null = useMemo(
    () =>
      object && {
        subpage: ({ page, title }) => {
          const there = pages.index.get(page);
          if (!there)
            return (
              <button type="button" onClick={() => openPage(page)} className="flex min-h-10 w-full items-center gap-2 rounded-xl px-2 text-left text-ink-faint hover:bg-ink/[0.05]">
                <span className="line-through">{title || 'Sans titre'}</span> <span className="text-[13px]">à la corbeille</span>
              </button>
            );
          return <PageLink object={there} types={types} count={childPages(pages, page).length} elsewhere={pages.parents.get(page) !== id} onOpen={() => openPage(page)} />;
        },
        view: ({ id: blockId, def, view, onDef, onRemove }) => <EmbeddedView page={object} blockId={blockId} def={def} viewId={view} onDef={onDef} onRemove={onRemove} />,
      },
    [object, pages, types, id, openPage],
  );
  const views = useViews(object?.spaceId ?? null);
  const inserts: PageInsert[] = useMemo(() => {
    if (!object) return [];
    return [
      {
        title: 'Sous-page',
        subtext: 'Une page dans cette page',
        aliases: ['page', 'sous page', 'subpage', 'document'],
        group: 'Dans cette page',
        icon: <FilePlus size={18} />,
        block: async () => {
          const page = await newPage(db, types, { spaceId: object.spaceId, parentId: object.id });
          return page ? { type: SUBPAGE, props: { page, title: '' } } : undefined;
        },
        then: ({ props }) => openPage(props.page!),
      },
      ...PAGE_RENDERERS.map((renderer): PageInsert => {
        const Icon = RENDERER_ICONS[renderer];
        const { title, subtext, aliases } = VIEW_WORDS[renderer]!;
        return {
          title,
          subtext,
          aliases: ['vue', 'base de données', 'database', ...aliases],
          group: 'De l’alvéole',
          icon: <Icon size={18} />,
          block: async () => ({ type: PAGE_VIEW, props: { def: JSON.stringify(newPageView(renderer)), view: '' } }),
          then: ({ id: blockId }) => blockId && openOnce(blockId),
        };
      }),
      ...views
        .filter((v) => !v.config.way && PAGE_RENDERERS.includes(v.renderer))
        .map((v): PageInsert => {
          const Icon = RENDERER_ICONS[v.renderer];
          return { title: `Vue : ${v.name}`, subtext: 'La vue de l’alvéole, montrée ici', aliases: ['vue', v.name], group: 'Vues de l’alvéole', icon: <Icon size={18} />, block: async () => ({ type: PAGE_VIEW, props: { def: '', view: v.id } }) };
        }),
    ];
  }, [db, object, types, views, openPage]);
  const placed = useMemo(() => pagesIn(object?.content), [object?.content]);

  const article = useRef<HTMLElement>(null);
  useFound(id, article);

  const mentionsType = baseRelationTypeId('mentions');
  const mentionedIn = relations
    .filter((r) => r.typeId === mentionsType && r.toId === id)
    .map((r) => index.get(r.fromId))
    .filter((o) => o !== undefined);

  if (!object) return <Gone />;
  if (object.deletedAt)
    return (
      <div className="mx-auto flex max-w-[820px] flex-col items-start gap-4 px-5 pt-10">
        <h2 className="font-display text-[34px] leading-tight font-bold">{object.title || 'Sans titre'}</h2>
        <p className="text-ink-muted">Cette page est à la corbeille. Ce qui y est écrit est gardé.</p>
        <div className="flex gap-2">
          <button type="button" onClick={() => void restoreObjects(db, [id])} className="btn-amber flex h-10 items-center gap-2 rounded-xl px-4 font-semibold">
            <ArchiveRestore size={16} /> Restaurer
          </button>
          <button type="button" onClick={leavePage} className="h-10 rounded-xl px-4 font-medium ring-1 ring-line ring-inset hover:bg-ink/[0.07]">
            Retour
          </button>
        </div>
      </div>
    );
  const type = types.of(object);
  if (type?.key === 'diagram')
    return (
      <Suspense fallback={<p className="p-6 text-ink-faint">Ouverture du diagramme…</p>}>
        <DiagramPage key={object.id} object={object} type={type} />
      </Suspense>
    );

  if (type?.key === 'family_tree')
    return (
      <Suspense fallback={<p className="p-6 text-ink-faint">Ouverture de l’arbre…</p>}>
        <TreePage key={object.id} object={object} type={type} />
      </Suspense>
    );

  if (type?.key === 'sheet')
    return (
      <Suspense fallback={<p className="p-6 text-ink-faint">Ouverture de la page…</p>}>
        <SheetScreen first={object.id} types={types} />
      </Suspense>
    );

  const tagged = type?.properties.find((d) => d.key === 'tags' && isTags(d));
  return (
    <article
      ref={article}
      data-drop-object={object.id}
      data-drop-space={object.spaceId}
      className="mx-auto flex h-full max-w-[820px] flex-col [&>*]:shrink-0 overflow-y-auto px-2 pb-24" data-testid="page-view">
      <div className="mb-3 flex flex-wrap items-center gap-x-2 gap-y-1 pt-2">
        <button
          type="button"
          onClick={leavePage}
          className="flex h-9 items-center gap-2 rounded-full px-3 text-ink-muted transition-colors hover:bg-ink/[0.07] hover:text-ink"
        >
          <ArrowLeft size={16} /> Retour
        </button>
        <PagesButton object={object} types={types} />
        <span className="flex items-center gap-1.5 text-[13px] text-ink-muted max-sm:hidden">
          <TypeIcon name={type?.icon ?? ""} size={14} />
          {type?.name}
        </span>
        <span className="flex min-w-0 text-[13px] max-sm:max-w-[42vw]">
          <WhereChip object={object} />
        </span>
        <Crumbs object={object} />
        {object.properties.draft === true && type && (
          <button type="button" title="Ce n’est plus un brouillon" onClick={() => void patchObject(db, object.id, { properties: { draft: null } }, type)} className="flex h-7 items-center rounded-full bg-ink/10 px-2.5 text-[13px] text-ink-muted transition-colors hover:bg-ink/15 hover:text-ink">
            Brouillon
          </button>
        )}
        <People people={people} />
        <DetailsButton id={id} className={people.length > 0 ? '' : 'ml-auto'} />
      </div>

      <TitleField
        key={object.id}
        value={object.title}
        isNew={!object.title && isWritten(object)}
        fixed={isFromGoogle(object)}
        onSave={(title) => void patchObject(db, object.id, { title }, type)}
      />

      {/* What it is about, and what it follows, are read before it is (decision 0053). */}
      <div className="mb-4 flex flex-wrap items-center gap-x-1 px-[54px] max-md:px-[18px]">
        {tagged && type && <TagEditor label={tagged.label} add="Tag" value={tagsOf(object)} spaceId={object.spaceId} onChange={(tags) => void patchObject(db, object.id, { properties: { tags: tags.length > 0 ? tags : null } }, type)} />}
        <TemplateMenu object={object} types={types} settle={flush} />
      </div>
      <TemplateBar object={object} types={types} settle={flush} />
      <InheritedMarks object={object} />

      <FilePreview object={object} large />
      {type?.key === 'design' && <DesignPreview object={object} large />}

      <MentionContext.Provider value={mentionContext}>
        <Suspense fallback={<p className="px-[54px] py-4 text-ink-faint">Ouverture de l'éditeur…</p>}>
          <PageBlocksContext.Provider value={blocks}>
          <PageEditor key={object.id} pageId={object.id} content={object.content} me={me} onPeople={setPeople} targets={targets} inserts={inserts} onChange={onChange} onCreateTarget={createTarget} />
          </PageBlocksContext.Provider>
        </Suspense>
      </MentionContext.Provider>

      {(isPage(object) || object.typeId === PLACE_TYPE) && <SubPages object={object} types={types} placed={placed} />}

      {mentionedIn.length > 0 && (
        <section className="mt-10 border-t border-line px-[54px] max-md:px-[18px] pt-5">
          <h2 className="mb-2 text-[13px] font-semibold text-ink-muted">Mentionné dans</h2>
          <ul className="flex flex-wrap gap-2">
            {mentionedIn.map((o) => (
              <li key={o.id}>
                <button
                  type="button"
                  onClick={() => openPage(o.id)}
                  className="glass-lite flex items-center gap-2 rounded-xl px-3 py-1.5 transition-colors hover:!border-(--card-hover-border)"
                >
                  <TypeIcon name={types.of(o)?.icon ?? ""} size={14} />
                  {o.title || 'Sans titre'}
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </article>
  );
}

/** Just made, or not read yet: it is not there for a moment, and that is not worth a word. */
function Gone() {
  const [sure, setSure] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setSure(true), 900);
    return () => window.clearTimeout(timer);
  }, []);
  return sure ? <p className="p-6 text-ink-faint">Cette page n’existe plus.</p> : null;
}

/** How each way of looking is called in the "/" menu: by what one wants. */
const VIEW_WORDS: Partial<Record<ViewRenderer, { title: string; subtext: string; aliases: string[] }>> = {
  table: { title: 'Tableau d’éléments', subtext: 'Une ligne par tâche, film, document…', aliases: ['tableau', 'table', 'lignes', 'colonnes'] },
  list: { title: 'Liste d’éléments', subtext: 'Des tâches, des documents…', aliases: ['liste'] },
  kanban: { title: 'Kanban', subtext: 'Des colonnes par statut', aliases: ['tableau', 'board', 'colonnes'] },
  calendar: { title: 'Calendrier', subtext: 'Ce qui a une date', aliases: ['agenda', 'dates', 'planning'] },
  gallery: { title: 'Galerie', subtext: 'Jeux, films, livres…', aliases: ['jeux', 'films', 'livres', 'images'] },
  dashboard: { title: 'Bilan', subtext: 'Où ça en est, en chiffres', aliases: ['tableau de bord', 'avancement', 'dashboard'] },
};

function TitleField({ value, isNew, fixed, onSave }: { value: string; isNew: boolean; /** Changed elsewhere. */ fixed: boolean; onSave(title: string): void }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  // A page just made begins by its name.
  const first = useRef(isNew);
  useEffect(() => {
    if (first.current) ref.current?.focus();
  }, []);
  const title = useDraft(value, (t) => (t.trim() !== value ? onSave(t.trim()) : false));
  return (
    <textarea
      ref={ref}
      aria-label="Titre de la page"
      rows={1}
      readOnly={fixed}
      value={title.draft}
      placeholder="Sans titre"
      onChange={(e) => title.change(e.target.value.replace(/\n/g, ''))}
      onBlur={title.leave}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          const text = e.currentTarget.closest('article')?.querySelector<HTMLElement>('.alv-editor [contenteditable="true"]');
          e.currentTarget.blur();
          text?.focus();
        }
      }}
      className="font-display field-sizing-content mb-2 w-full resize-none bg-transparent px-[54px] max-md:px-[18px] text-[44px] max-md:text-[31px] leading-[1.1] font-extrabold tracking-[-0.03em] outline-none placeholder:text-ink-faint/60"
    />
  );
}
