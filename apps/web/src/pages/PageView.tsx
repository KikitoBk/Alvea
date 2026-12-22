import { baseRelationTypeId, pageBlocks, pageContent, templateLink, type Id } from '@alvea/model';
import { ArrowLeft } from 'lucide-react';
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { DesignPreview } from '../components/Designs';
import { FilePreview } from '../components/Files';
import { InheritedMarks, TemplateBar } from '../components/Templates';
import { TypeIcon } from '../components/ui';
import { useDb, useObject, useObjectIndex, useRelationsOf, useSpaces, type TypeIndex } from '../data/hooks';
import { createObject, patchObject, savePage } from '../data/repo';
import { useUi } from '../state/ui';
import { MentionContext, type MentionTarget } from './mentions';

// The editor and its styles weigh more than the rest of the app: loaded on first page.
const PageEditor = lazy(() => import('./PageEditor'));
const DiagramPage = lazy(() => import('./DiagramPage'));

const ListItems = lazy(() => import('../components/MediaPanel').then((m) => ({ default: m.ListItems })));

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
  const select = useUi((s) => s.select);

  // Saving: the latest blocks wait a moment, and are flushed when the page closes.
  const pending = useRef<unknown>(undefined);
  const timer = useRef<number | undefined>(undefined);
  /** The template it followed when the editor read it: what is written goes with that. */
  const link = useRef(templateLink(object?.content));
  /** The content the editor holds, as saved, and older ones still coming back from the database. */
  const held = useRef<{ now: string; before: Set<string> } | null>(null);
  const flush = useCallback(async () => {
    window.clearTimeout(timer.current);
    if (pending.current === undefined) return;
    const blocks = pending.current;
    pending.current = undefined;
    if (held.current) held.current = { now: JSON.stringify(pageContent(blocks, link.current)), before: held.current.before.add(held.current.now) };
    await savePage(db, id, blocks, link.current);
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
    (blocks: unknown) => {
      pending.current = blocks;
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => void flush(), SAVE_DELAY_MS);
    },
    [flush],
  );

  // A page that follows a template can change under the editor: it is read again,
  // unless something is being written, which is saved first and brought up to date after.
  const [version, setVersion] = useState(0);
  const content = useMemo(() => (object ? JSON.stringify(object.content ?? null) : null), [object]);
  useEffect(() => {
    if (content === null) return;
    if (!held.current) {
      held.current = { now: content, before: new Set() };
      link.current = templateLink(JSON.parse(content));
      return;
    }
    if (content === held.current.now) return held.current.before.clear();
    if (held.current.before.has(content) || pending.current !== undefined) return;
    const next = templateLink(JSON.parse(content));
    if (!next && !link.current) return;
    held.current = { now: content, before: new Set() };
    link.current = next;
    setVersion((v) => v + 1);
  }, [content]);

  const spaceName = useMemo(() => new Map(spaces.map((s) => [s.id, s.name])), [spaces]);
  const targets: MentionTarget[] = useMemo(
    () =>
      [...index.values()]
        .filter((o) => o.id !== id && types.of(o)?.key !== 'commit')
        .map((o) => {
          const type = types.of(o);
          const typeName = type?.name ?? 'Objet';
          return { id: o.id, title: o.title, typeName, context: `${typeName}, ${spaceName.get(o.spaceId) ?? 'autre alvéole'}` };
        }),
    [index, id, types, spaceName],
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
      return createObject(db, { spaceId: object.spaceId, type: task, title, properties: {} });
    },
    [db, object, types],
  );

  const mentionsType = baseRelationTypeId('mentions');
  const mentionedIn = relations
    .filter((r) => r.typeId === mentionsType && r.toId === id)
    .map((r) => index.get(r.fromId))
    .filter((o) => o !== undefined);

  if (!object) return <p className="p-6 text-ink-faint">Cette page n'existe plus.</p>;
  const type = types.of(object);
  if (type?.key === 'diagram')
    return (
      <Suspense fallback={<p className="p-6 text-ink-faint">Ouverture du diagramme…</p>}>
        <DiagramPage key={object.id} object={object} type={type} spaceName={spaceName.get(object.spaceId) ?? ''} />
      </Suspense>
    );

  return (
    <article
      data-drop-object={object.id}
      data-drop-space={object.spaceId}
      className="mx-auto flex h-full max-w-[820px] flex-col [&>*]:shrink-0 overflow-y-auto px-2 pb-24" data-testid="page-view">
      <div className="mb-3 flex items-center gap-3 pt-2">
        <button
          type="button"
          onClick={() => openPage(null)}
          className="flex h-9 items-center gap-2 rounded-full px-3 text-ink-muted transition-colors hover:bg-ink/[0.07] hover:text-ink"
        >
          <ArrowLeft size={16} /> Retour
        </button>
        <span className="flex items-center gap-1.5 text-[13px] text-ink-muted">
          <TypeIcon name={type?.icon ?? ""} size={14} />
          {type?.name}, {spaceName.get(object.spaceId)}
        </span>
      </div>

      <TitleField
        key={object.id}
        value={object.title}
        onSave={(title) => void patchObject(db, object.id, { title }, type)}
      />

      <TemplateBar object={object} types={types} settle={flush} />
      <InheritedMarks object={object} />

      <FilePreview object={object} large />
      {type?.key === 'design' && <DesignPreview object={object} large />}
      {type?.key === 'collection' && (
        <Suspense fallback={null}>
          <ListItems object={object} large />
        </Suspense>
      )}

      <MentionContext.Provider value={mentionContext}>
        <Suspense fallback={<p className="px-[54px] py-4 text-ink-faint">Ouverture de l'éditeur…</p>}>
          <PageEditor key={`${object.id}/${version}`} initialContent={pageBlocks(object.content)} targets={targets} onChange={onChange} onCreateTarget={createTarget} />
        </Suspense>
      </MentionContext.Provider>

      {mentionedIn.length > 0 && (
        <section className="mt-10 border-t border-line px-[54px] pt-5">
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

function TitleField({ value, onSave }: { value: string; onSave(title: string): void }) {
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  const save = () => {
    if (text.trim() !== value) onSave(text.trim());
  };
  return (
    <textarea
      aria-label="Titre de la page"
      rows={1}
      value={text}
      placeholder="Sans titre"
      onChange={(e) => setText(e.target.value.replace(/\n/g, ''))}
      onBlur={save}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          (e.target as HTMLTextAreaElement).blur();
        }
      }}
      className="font-display field-sizing-content mb-2 w-full resize-none bg-transparent px-[54px] text-[44px] leading-[1.1] font-extrabold tracking-[-0.03em] outline-none placeholder:text-ink-faint/60"
    />
  );
}
