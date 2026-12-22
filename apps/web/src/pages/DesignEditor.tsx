import type { DesignSelection } from '@alvea/model';
import { ArrowLeft, Check, LoaderCircle, PanelRight, PenTool, Play, TriangleAlert } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { DesignContext } from '../components/DesignContext';
import { closeDesign, editorUrl, hasPreview, keepDesign, openDesign, type DesignMode } from '../data/designs';
import { drawCover, refreshPictures, showElement, type Drawing, type PenpotWindow } from '../data/elements';
import { useDb, useObject, useProfileNames, useRelationsOf, useSpaces, type TypeIndex } from '../data/hooks';
import { currentUserId } from '../data/user';
import { useUi } from '../state/ui';

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

const CONTEXT_KEY = 'alvea.design-context';
/** Whether the context was left open beside the last design, on this device. */
function wasOpen(): boolean {
  try {
    return localStorage.getItem(CONTEXT_KEY) === 'open';
  } catch {
    return false;
  }
}

/**
 * Penpot, whole, over Alvéa (decision 0022): its editor in a frame of this
 * site, and a bar to come back. Leaving waits for what is being saved; the
 * frame then stays a moment out of sight (`away`), while it draws the pictures
 * of the design and of its linked elements, and is there at once if one comes
 * back.
 */
export default function DesignEditor({ id, mode, away, types, onGone }: { id: string; mode: DesignMode; away: boolean; types: TypeIndex; onGone(): void }) {
  const db = useDb();
  const object = useObject(id);
  const spaces = useSpaces();
  const names = useProfileNames();
  const theme = useUi((s) => s.theme);
  const open = useUi((s) => s.openDesign);
  const frame = useRef<HTMLIFrameElement>(null);
  const [src, setSrc] = useState<string | null>(null);
  const [shown, setShown] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [saving, setSaving] = useState(false);
  const [now, setNow] = useState<DesignMode>(mode);
  const leaving = useRef(false);
  const started = useRef(false);
  const [drawing, setDrawing] = useState<Drawing | null>(null);
  const [selection, setSelection] = useState<DesignSelection | null>(null);
  const [context, setContext] = useState(wasOpen);
  const [lost, setLost] = useState(false);
  /** Something was drawn since the pictures of its elements were. */
  const touched = useRef(false);

  const penpot = () => frame.current?.contentWindow as PenpotWindow | null | undefined;
  /** Until Penpot has nothing left to save, or something is wrong with it. */
  const settle = useCallback(async () => {
    for (let i = 0; i < 60 && penpot()?.alveaUnsaved?.(); i++) await wait(150);
    return !penpot()?.alveaUnsaved?.();
  }, []);

  useEffect(() => {
    if (!object || started.current) return;
    started.current = true;
    openDesign(db, object, { person: names.get(currentUserId()) ?? 'Moi', theme: theme === 'miel' ? 'light' : 'dark' }).then(
      ({ copy }) => {
        setCopied(copy !== null);
        setSrc(editorUrl(id, mode));
      },
      (e: unknown) => setError(e instanceof Error ? e.message : String(e)),
    );
  }, [db, id, mode, names, object, theme]);

  const leave = useCallback(async () => {
    if (leaving.current) return;
    leaving.current = true;
    if (!(await settle()) && !window.confirm('Penpot n’a pas pu enregistrer tes dernières modifications. Quitter quand même ?')) {
      leaving.current = false;
      return;
    }
    leaving.current = false;
    window.focus();
    open(null);
    if (src) await keepDesign(db, id).catch(() => undefined);
  }, [db, id, open, settle, src]);

  /** Pictures of what changed, drawn by Penpot while its editor is still there. */
  const drawPictures = useCallback(async () => {
    if (!drawing) return;
    if (touched.current) {
      touched.current = false;
      await refreshPictures(db, drawing, id).catch(() => undefined);
    }
    if (!(await hasPreview(id).catch(() => true))) await drawCover(drawing, id).catch(() => undefined);
  }, [db, drawing, id]);

  useEffect(() => {
    if (!away) return;
    let gone = false;
    void (async () => {
      await drawPictures();
      for (let i = 0; i < 24 && !gone && src && !(await hasPreview(id).catch(() => true)); i++) await wait(500);
      if (gone) return;
      if (src) await closeDesign(db, id).catch(() => undefined);
      if (!gone) onGone();
    })();
    return () => {
      gone = true;
    };
  }, [away, db, drawPictures, id, onGone, src]);

  useEffect(() => {
    const onMessage = (e: MessageEvent<{ from?: string; type?: string; selection?: DesignSelection }>) => {
      if (e.origin !== window.location.origin || e.source !== frame.current?.contentWindow || e.data?.from !== 'penpot') return;
      if (e.data.type === 'back') void leave();
      if (e.data.type === 'selection') setSelection(e.data.selection ?? null);
    };
    window.addEventListener('message', onMessage);
    // Penpot goes by itself from editing to presenting: the bar follows.
    const timer = setInterval(() => {
      try {
        const unsaved = Boolean(penpot()?.alveaUnsaved?.());
        if (unsaved) touched.current = true;
        setSaving(unsaved);
        const query = penpot()?.location.search ?? '';
        if (query.includes('screen=')) setNow(query.includes('screen=viewer') ? 'present' : 'edit');
      } catch {
        // The frame is between two pages.
      }
    }, 400);
    return () => {
      window.removeEventListener('message', onMessage);
      clearInterval(timer);
    };
  }, [leave]);

  const go = async (next: DesignMode) => {
    if (next === now || !(await settle())) return;
    await drawPictures();
    setShown(false);
    setNow(next);
    penpot()?.location.assign(editorUrl(id, next));
  };

  // Asked for again while it was still there: shown at once, in the mode asked for.
  const request = useUi((s) => s.design);
  useEffect(() => {
    if (request?.id === id && shown) void go(request.mode);
    // Only when asked: Penpot can change mode by itself.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [request]);

  const toggleContext = (open: boolean) => {
    setContext(open);
    try {
      localStorage.setItem(CONTEXT_KEY, open ? 'open' : 'closed');
    } catch {
      // It just won't be remembered.
    }
  };

  /** A page of Penpot is there: editing, it can be asked about the drawing. */
  const arrived = () => {
    setShown(true);
    setDrawing(null);
    setSelection(null);
    const here = penpot();
    if (!here?.location.search.includes('screen=workspace')) return;
    void here.alveaDrawing?.().then((d) => {
      if (penpot() !== here) return;
      setDrawing(d);
      setSelection(d.selection());
    });
  };

  // Come for an element: go to it as soon as the drawing answers.
  const wanted = request?.id === id ? request.element : undefined;
  useEffect(() => {
    if (!drawing || !wanted) return;
    // On a phone the context covers the drawing one asked to see.
    setContext(window.matchMedia('(min-width: 768px)').matches);
    void showElement(drawing, wanted.page, wanted.shape).then((found) => setLost(!found));
  }, [drawing, wanted]);
  useEffect(() => {
    if (!lost) return;
    const timer = setTimeout(() => setLost(false), 6000);
    return () => clearTimeout(timer);
  }, [lost]);

  // Something of Alvéa that takes the whole screen was opened from the context.
  const elsewhere = useUi((s) => `${s.pageId ?? ''}/${s.readingId ?? ''}`);
  const before = useRef(elsewhere);
  useEffect(() => {
    if (before.current === elsewhere) return;
    before.current = elsewhere;
    if (!away && elsewhere !== '/') void leave();
  }, [away, elsewhere, leave]);

  const relations = useRelationsOf(id).length;
  const space = spaces.find((s) => s.id === object?.spaceId);
  const TAB = 'flex h-8 items-center gap-1.5 rounded-full px-3 text-[13px] font-medium transition-colors';
  return (
    <div className={`reader fixed inset-0 z-[60] flex flex-col ${away ? 'invisible' : ''}`} aria-hidden={away} role="dialog" aria-label={`Design : ${object?.title || 'Sans titre'}`} data-testid="design-editor">
      <header className="flex h-12 shrink-0 items-center gap-2 px-2">
        <button type="button" onClick={() => void leave()} className="flex h-9 shrink-0 items-center gap-2 rounded-full px-3 text-[13.5px] font-medium text-ink-muted transition-colors hover:bg-ink/[0.07] hover:text-ink">
          <ArrowLeft size={16} /> <span className="max-sm:sr-only">{space?.name ?? 'Retour'}</span>
        </button>
        <p className="font-display min-w-0 truncate text-[16px] font-bold">{object?.title || 'Sans titre'}</p>
        {shown && now === 'edit' && (
          <span className="flex shrink-0 items-center gap-1.5 text-[12.5px] text-ink-faint" role="status">
            {saving ? <LoaderCircle size={13} className="animate-spin" /> : <Check size={13} />}
            <span className="max-sm:sr-only">{saving ? 'Enregistrement…' : 'Enregistré'}</span>
          </span>
        )}
        {copied && (
          <span className="flex min-w-0 items-center gap-1.5 truncate text-[12.5px] text-ink-muted" role="status">
            <TriangleAlert size={13} className="shrink-0" /> Modifié aussi ailleurs : ta version est à côté, en copie.
          </span>
        )}
        {lost && (
          <span className="flex min-w-0 items-center gap-1.5 truncate text-[12.5px] text-ink-muted" role="status">
            <TriangleAlert size={13} className="shrink-0" /> Cet élément n’est plus dans le design.
          </span>
        )}
        <div className="ml-auto flex shrink-0 rounded-full bg-well p-0.5" role="group" aria-label="Mode">
          <button type="button" aria-pressed={now === 'edit'} disabled={!shown} onClick={() => void go('edit')} className={`${TAB} ${now === 'edit' ? 'ui-active' : 'text-ink-muted hover:text-ink'}`}>
            <PenTool size={13} /> <span className="max-sm:sr-only">Modifier</span>
          </button>
          <button type="button" aria-pressed={now === 'present'} disabled={!shown} onClick={() => void go('present')} className={`${TAB} ${now === 'present' ? 'ui-active' : 'text-ink-muted hover:text-ink'}`}>
            <Play size={13} /> <span className="max-sm:sr-only">Présenter</span>
          </button>
        </div>
        <button
          type="button"
          aria-pressed={context}
          disabled={!shown}
          onClick={() => toggleContext(!context)}
          title="Tâches, documents et relations, à côté du dessin"
          className={`flex h-9 shrink-0 items-center gap-1.5 rounded-full px-3 text-[13px] font-medium transition-colors ${context ? 'ui-active' : 'text-ink-muted hover:bg-ink/[0.07] hover:text-ink'}`}
        >
          <PanelRight size={14} /> <span className="max-sm:sr-only">Contexte</span>
          {relations > 0 && <span className="tabular-nums opacity-70">{relations}</span>}
        </button>
      </header>
      <div className="relative flex min-h-0 flex-1">
        {src && (
          <iframe
            ref={frame}
            title="Penpot"
            src={src}
            allow="clipboard-read; clipboard-write; fullscreen"
            onLoad={arrived}
            className={`h-full min-w-0 flex-1 border-0 transition-opacity duration-300 ${shown ? '' : 'opacity-0'}`}
          />
        )}
        {context && shown && !away && object && <DesignContext types={types} design={object} selection={selection} drawing={drawing} onClose={() => toggleContext(false)} />}
        {error ? (
          <div className="absolute inset-0 grid place-items-center p-6 text-center">
            <div className="max-w-[44ch]">
              <p role="alert">{error}</p>
              <button type="button" onClick={() => open(null)} className="btn-amber mt-4 h-10 rounded-2xl px-5 font-semibold">
                Revenir à Alvéa
              </button>
            </div>
          </div>
        ) : (
          !shown && (
            <p className="absolute inset-0 grid place-content-center justify-items-center gap-3 text-ink-muted" role="status">
              <LoaderCircle className="animate-spin" />
              Ouverture de Penpot…
            </p>
          )
        )}
      </div>
    </div>
  );
}
