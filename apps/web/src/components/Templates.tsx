import { PLACE_TYPE, blockText, followTemplate, followingPage, gddBlocks, restoreRemoved, settleBlock, templateState, type AlvObject, type Id } from '@alvea/model';
import { ArrowUpRight, Check, FileText, LayoutTemplate, Unlink, X } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { useDb, useObject, useObjectIndex, useSpaces, type TypeIndex } from '../data/hooks';
import { changeFollowing, createFromTemplate, createTemplate, followPageTemplate, patchObject, stopFollowing } from '../data/repo';
import { useTemplates } from '../data/templates';
import { say } from '../data/acts';
import { useHere } from '../data/places';
import { useUi } from '../state/ui';
import { FIELD } from './githubShared';
import { Menu, MenuGroup, MenuItem } from './Menu';

/** A GDD to follow, with sections to start from. Returns its id. */
export function useNewGddTemplate(types: TypeIndex) {
  const db = useDb();
  return useCallback(
    async (spaceId: Id) => {
      const type = types.byKey.get('document');
      return type && createTemplate(db, { type, spaceId, title: 'GDD', blocks: gddBlocks() });
    },
    [db, types],
  );
}

const count = (n: number, one: string, many: string) => (n === 1 ? `1 ${one}` : `${n} ${many}`);

/** The way to a new document from an alvéole's panel. */
export function NewFromTemplate({ placeId }: { placeId: Id }) {
  const open = useUi((s) => s.setTemplateDialog);
  return (
    <p className="-mt-2 px-5 pb-4">
      <button type="button" onClick={() => open({ placeId })} className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-ink-faint transition-colors hover:bg-ink/[0.05] hover:text-amber-strong">
        <LayoutTemplate size={13} /> Document depuis un modèle
      </button>
    </p>
  );
}

// ---------------------------------------------------------------------------
// A new document from a template

export function TemplateDialog({ types, defaultSpaceId }: { types: TypeIndex; defaultSpaceId: Id | null }) {
  const request = useUi((s) => s.templateDialog);
  const setRequest = useUi((s) => s.setTemplateDialog);
  const close = useCallback(() => setRequest(null), [setRequest]);
  useEffect(() => {
    if (!request) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [request, close]);
  if (!request) return null;
  return (
    <div className="scrim fixed inset-0 z-50 grid grid-cols-[minmax(0,480px)] place-items-start justify-center overflow-y-auto px-4 py-[10vh]" onMouseDown={close}>
      <section role="dialog" aria-label="Nouveau document depuis un modèle" onMouseDown={(e) => e.stopPropagation()} className="glass-strong animate-pop w-full rounded-[22px] p-6">
        <header className="mb-5 flex items-start justify-between gap-4">
          <h2 className="font-display min-w-0 text-[26px] leading-tight font-bold">Nouveau document depuis un modèle</h2>
          <button type="button" onClick={close} aria-label="Fermer" className="rounded-full p-1.5 text-ink-muted hover:bg-ink/[0.07]">
            <X size={18} />
          </button>
        </header>
        <NewDocument key={`${request.templateId ?? ''}/${request.placeId ?? ''}`} types={types} templateId={request.templateId} placeId={request.placeId} defaultSpaceId={defaultSpaceId} onDone={close} />
      </section>
    </div>
  );
}

function NewDocument({ types, templateId, placeId, defaultSpaceId, onDone }: { types: TypeIndex; templateId?: Id; placeId?: Id; defaultSpaceId: Id | null; onDone(): void }) {
  const db = useDb();
  const templates = useTemplates();
  const index = useObjectIndex();
  const spaces = useSpaces();
  const { inside } = useHere();
  const openPage = useUi((s) => s.openPage);
  const goToSpace = useUi((s) => s.goToSpace);
  const newGdd = useNewGddTemplate(types);
  const inner = useMemo(() => [...index.values()].filter((o) => o.typeId === PLACE_TYPE).sort((a, b) => a.title.localeCompare(b.title, 'fr')), [index]);
  const nameOf = useMemo(() => new Map(spaces.map((s) => [s.id, s.name])), [spaces]);

  const [picked, setPicked] = useState(templateId);
  const [place, setPlace] = useState<string | null>(placeId ? `place:${placeId}` : inside?.typeId === PLACE_TYPE ? `place:${inside.id}` : null);
  const [title, setTitle] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const template = templates.find((t) => t.object.id === picked) ?? templates[0];
  const where = place ?? (defaultSpaceId ? `space:${defaultSpaceId}` : `space:${spaces[0]?.id ?? ''}`);
  const [kind, id] = where.split(/:(.*)/s) as [string, Id];
  const within = kind === 'place' ? index.get(id) : undefined;
  const suggested = [template?.object.title, within?.title ?? nameOf.get(id)].filter(Boolean).join(' ');

  // Not everything read yet: "no template" would flash, and the title change under one's fingers.
  if (index.size === 0 || spaces.length === 0) return null;
  if (!template)
    return (
      <>
        <p className="text-ink-muted">Un modèle est un document que d’autres suivent. Quand tu le changes, ils changent aussi, sauf là où ils ont été réécrits.</p>
        <button
          type="button"
          onClick={() => defaultSpaceId && void newGdd(defaultSpaceId)}
          className="btn-amber mt-5 flex h-11 items-center gap-2 rounded-2xl px-5 font-semibold"
        >
          <LayoutTemplate size={16} /> Créer un modèle de GDD
        </button>
        <p className="mt-3 text-[13px] text-ink-faint">Ou ouvre un document que tu as déjà : « Modèle », sous son titre.</p>
      </>
    );

  const create = async (e: FormEvent) => {
    e.preventDefault();
    const type = types.byKey.get('document');
    const spaceId = within?.spaceId ?? id;
    if (!type) return;
    try {
      const made = await createFromTemplate(db, { templateId: template.object.id, type, title: (title ?? suggested).trim() || suggested, spaceId, placeId: within?.id });
      onDone();
      goToSpace(spaceId);
      openPage(made);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };
  return (
    <form onSubmit={(e) => void create(e)} className="flex flex-col gap-4">
      <label className="flex flex-col gap-1.5 text-[13px] font-medium text-ink-muted">
        Modèle
        <select value={template.object.id} onChange={(e) => setPicked(e.target.value)} className={`${FIELD} text-[15px] text-ink`}>
          {templates.map((t) => (
            <option key={t.object.id} value={t.object.id}>
              {t.object.title || 'Sans titre'}
              {t.followers.length > 0 ? ` (${count(t.followers.length, 'document le suit', 'documents le suivent')})` : ''}
            </option>
          ))}
        </select>
      </label>
      <label className="flex flex-col gap-1.5 text-[13px] font-medium text-ink-muted">
        Pour
        <select value={where} onChange={(e) => setPlace(e.target.value)} className={`${FIELD} text-[15px] text-ink`}>
          {spaces.map((s) => (
            <optgroup key={s.id} label={s.name}>
              <option value={`space:${s.id}`}>{s.name}</option>
              {inner
                .filter((p) => p.spaceId === s.id)
                .map((p) => (
                  <option key={p.id} value={`place:${p.id}`}>
                    {p.title || 'Sans titre'}
                  </option>
                ))}
            </optgroup>
          ))}
        </select>
      </label>
      <label className="flex flex-col gap-1.5 text-[13px] font-medium text-ink-muted">
        Titre
        <input value={title ?? suggested} onChange={(e) => setTitle(e.target.value)} className={`${FIELD} text-[15px] text-ink`} />
      </label>
      {error && (
        <p role="alert" className="text-[13px] text-danger">
          {error}
        </p>
      )}
      <div className="mt-1 flex flex-wrap items-center gap-2">
        <button type="submit" className="btn-amber flex h-11 items-center justify-center gap-2 rounded-2xl px-5 font-semibold">
          <FileText size={16} /> Créer le document
        </button>
        {!templates.some((t) => t.object.title === 'GDD') && defaultSpaceId && (
          <button
            type="button"
            onClick={() =>
              void newGdd(defaultSpaceId).then((made) => {
                onDone();
                if (made) openPage(made);
              })
            }
            className="h-11 rounded-2xl px-3 text-ink-muted hover:bg-ink/[0.06] hover:text-ink"
          >
            Créer un modèle de GDD
          </button>
        )}
      </div>
    </form>
  );
}

// ---------------------------------------------------------------------------
// On the page

const LINK = 'inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-[13px] font-medium text-ink-muted transition-colors hover:bg-ink/[0.07] hover:text-ink';
const CHOICE = 'inline-flex h-8 items-center gap-1.5 rounded-lg bg-ink/[0.06] px-2.5 text-[13px] font-medium ring-1 ring-ink/10 ring-inset hover:bg-ink/[0.1]';

/**
 * Under the title of a document: what it follows, or what follows it. `settle`
 * saves what is being written first, since these actions rewrite the page.
 */
export function TemplateBar({ object, types, settle }: { object: AlvObject; types: TypeIndex; settle(): Promise<void> }) {
  const page = useMemo(() => followingPage(object.content), [object.content]);
  const isTemplate = object.properties.template === true;
  // A document like any other has nothing to tell: what it could follow is in `TemplateMenu`.
  if (!page && !isTemplate) return null;
  return (
    <div className="mb-5 px-[54px] text-[13.5px] text-ink-muted max-md:px-4" data-testid="template-bar">
      {page && <Following object={object} settle={settle} />}
      {isTemplate && <Followed object={object} types={types} />}
    </div>
  );
}

function Panel({ children }: { children: ReactNode }) {
  return <div className="mb-2 rounded-2xl bg-well px-4 py-3 ring-1 ring-ink/10 ring-inset">{children}</div>;
}

/** What a document can do with templates, out of the way of those who only write. */
export function TemplateMenu({ object, types, settle }: { object: AlvObject; types: TypeIndex; settle(): Promise<void> }) {
  const db = useDb();
  const templates = useTemplates().filter((t) => t.object.id !== object.id);
  const following = useMemo(() => followingPage(object.content) !== null, [object.content]);
  if (types.of(object)?.key !== 'document' || following || object.properties.template === true) return null;
  const follow = async (id: Id) => {
    try {
      await settle();
      await followPageTemplate(db, object.id, id);
    } catch (e) {
      say(e instanceof Error ? e.message : String(e));
    }
  };
  return (
    <Menu label="Modèle" width={300} buttonClass="inline-flex h-7 items-center gap-1 rounded-full px-2 text-[13px] text-ink-faint transition-colors hover:bg-ink/[0.07] hover:text-ink" button={() => <><LayoutTemplate size={13} /> Modèle</>}>
      {(close) => (
        <>
          <MenuItem
            icon={<LayoutTemplate size={16} />}
            onClick={() => {
              close();
              void patchObject(db, object.id, { properties: { template: true } }, types.of(object));
            }}
          >
            En faire un modèle
          </MenuItem>
          {templates.length > 0 && (
            <MenuGroup title="Suivre un modèle" className="!pb-0">
              {templates.map((t) => (
                <MenuItem
                  key={t.object.id}
                  icon={<FileText size={16} />}
                  onClick={() => {
                    close();
                    void follow(t.object.id);
                  }}
                >
                  {t.object.title || 'Sans titre'}
                </MenuItem>
              ))}
            </MenuGroup>
          )}
          <p className="mt-1 border-t border-line px-2.5 pt-2 pb-1 text-[12.5px] leading-snug text-ink-faint">Les documents qui suivent un modèle changent avec lui, sauf là où ils ont été réécrits.</p>
        </>
      )}
    </Menu>
  );
}

function Followed({ object, types }: { object: AlvObject; types: TypeIndex }) {
  const db = useDb();
  const openPage = useUi((s) => s.openPage);
  const openDialog = useUi((s) => s.setTemplateDialog);
  const followers = useTemplates().find((t) => t.object.id === object.id)?.followers ?? [];
  return (
    <Panel>
      <p className="flex items-start gap-2.5">
        <LayoutTemplate size={16} className="mt-0.5 shrink-0 text-amber" />
        <span>
          <strong className="font-semibold text-ink">Modèle.</strong>{' '}
          {followers.length === 0
            ? 'Aucun document ne le suit pour l’instant.'
            : `${count(followers.length, 'document le suit', 'documents le suivent')} : ce que tu changes ici y change aussi, sauf ce qui y a été réécrit.`}
        </span>
      </p>
      {followers.length > 0 && (
        <ul className="mt-2.5 flex flex-wrap gap-1.5">
          {followers.map((f) => (
            <li key={f.id}>
              <button type="button" onClick={() => openPage(f.id)} className={CHOICE}>
                <FileText size={13} /> {f.title || 'Sans titre'}
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="mt-2 -ml-2 flex flex-wrap gap-1">
        <button type="button" onClick={() => openDialog({ templateId: object.id })} className={LINK}>
          <FileText size={14} /> Nouveau document depuis ce modèle
        </button>
        {followers.length === 0 && (
          <button type="button" onClick={() => void patchObject(db, object.id, { properties: { template: null } }, types.of(object))} className={LINK}>
            <X size={14} /> Ce n’est plus un modèle
          </button>
        )}
      </div>
    </Panel>
  );
}

function Following({ object, settle }: { object: AlvObject; settle(): Promise<void> }) {
  const db = useDb();
  const openPage = useUi((s) => s.openPage);
  const page = useMemo(() => followingPage(object.content)!, [object.content]);
  const template = useObject(page.template.id);
  const there = template && !template.deletedAt ? template : null;
  const state = useMemo(() => (there ? templateState(page, there.content) : null), [page, there]);
  const act = async (change: Parameters<typeof changeFollowing>[2]) => {
    await settle();
    await changeFollowing(db, object.id, change);
  };
  return (
    <Panel>
      <p className="flex items-start gap-2.5">
        <LayoutTemplate size={16} className="mt-0.5 shrink-0 text-amber" />
        <span>
          {there ? (
            <>
              Suit le modèle <strong className="font-semibold text-ink">{there.title || 'Sans titre'}</strong>. Les parties marquées d’un trait changent avec lui ; ce que tu écris ici reste ici.
            </>
          ) : (
            'Son modèle est à la corbeille, ou dans une alvéole que tu ne vois pas. Le texte reste entier.'
          )}
        </span>
      </p>
      {state?.changed.map(({ mine, theirs }) => (
        <div key={mine.id} className="mt-3 rounded-xl p-3 ring-1 ring-amber/40 ring-inset" data-testid="template-change">
          <p className="font-medium text-ink">Le modèle a changé une partie que tu as réécrite</p>
          <dl className="mt-1.5 grid grid-cols-[76px_1fr] gap-x-3 gap-y-1">
            <dt className="text-ink-faint">Ici</dt>
            <dd className="line-clamp-3 text-ink">{blockText(mine) || 'Vide'}</dd>
            <dt className="text-ink-faint">Modèle</dt>
            <dd className="line-clamp-3 text-ink">{blockText(theirs) || 'Vide'}</dd>
          </dl>
          <div className="mt-2.5 flex flex-wrap gap-1.5">
            <button type="button" onClick={() => void act((p, t) => settleBlock(p, t, mine.id, 'mine'))} className={CHOICE}>
              <Check size={13} /> Garder la mienne
            </button>
            <button type="button" onClick={() => void act((p, t) => settleBlock(p, t, mine.id, 'theirs'))} className={CHOICE}>
              Prendre celle du modèle
            </button>
          </div>
        </div>
      ))}
      <div className="mt-2 -ml-2 flex flex-wrap gap-1">
        {there && (
          <button type="button" onClick={() => openPage(there.id)} className={LINK}>
            <ArrowUpRight size={14} /> Ouvrir le modèle
          </button>
        )}
        {state && state.removed.length > 0 && (
          <button type="button" title={state.removed.map(blockText).join('\n')} onClick={() => void act(restoreRemoved)} className={LINK}>
            Remettre {count(state.removed.length, 'partie retirée', 'parties retirées')}
          </button>
        )}
        <button type="button" onClick={() => void settle().then(() => stopFollowing(db, object.id))} className={LINK}>
          <Unlink size={14} /> Ne plus suivre
        </button>
      </div>
    </Panel>
  );
}

/** Marks, in the editor, the blocks that are still the template's. Ids come from the editor, and only plain ones are used. */
export function InheritedMarks({ object }: { object: AlvObject }) {
  const page = useMemo(() => followingPage(object.content), [object.content]);
  const template = useObject(page?.template.id ?? null);
  const css = useMemo(() => {
    if (!page || !template || template.deletedAt) return '';
    const ids = templateState(followTemplate(page, template.content), template.content).followed.filter((id) => /^[\w-]+$/.test(id));
    const blocks = (after = '') => ids.map((id) => `.alv-editor [data-node-type="blockOuter"][data-id="${id}"]${after}`).join(',');
    return ids.length ? `${blocks()}{position:relative}${blocks('::after')}{content:"";position:absolute;left:-16px;top:4px;bottom:4px;width:2px;border-radius:2px;background:var(--color-amber);opacity:.55;pointer-events:none}` : '';
  }, [page, template]);
  return css ? <style data-testid="inherited-marks">{css}</style> : null;
}
