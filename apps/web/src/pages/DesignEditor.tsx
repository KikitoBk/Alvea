import { ArrowLeft, Check, LoaderCircle, PenTool, Play, TriangleAlert } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { closeDesign, editorUrl, hasPreview, keepDesign, openDesign, type DesignMode } from '../data/designs';
import { useDb, useObject, useProfileNames, useSpaces } from '../data/hooks';
import { currentUserId } from '../data/user';
import { useUi } from '../state/ui';

type PenpotWindow = Window & { alveaUnsaved?: () => boolean };
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Penpot, whole, over Alvéa (decision 0022): its editor in a frame of this
 * site, and a bar to come back. Leaving waits for what is being saved; the
 * frame then stays a moment out of sight (`away`), while Penpot draws the
 * picture of the boards, and is there at once if one comes back.
 */
export default function DesignEditor({ id, mode, away, onGone }: { id: string; mode: DesignMode; away: boolean; onGone(): void }) {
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

  useEffect(() => {
    if (!away) return;
    let gone = false;
    void (async () => {
      for (let i = 0; i < 24 && !gone && src && !(await hasPreview(id).catch(() => true)); i++) await wait(500);
      if (gone) return;
      if (src) await closeDesign(db, id).catch(() => undefined);
      if (!gone) onGone();
    })();
    return () => {
      gone = true;
    };
  }, [away, db, id, onGone, src]);

  useEffect(() => {
    const onMessage = (e: MessageEvent<{ from?: string; type?: string }>) => {
      if (e.origin === window.location.origin && e.source === frame.current?.contentWindow && e.data?.from === 'penpot' && e.data.type === 'back') void leave();
    };
    window.addEventListener('message', onMessage);
    // Penpot goes by itself from editing to presenting: the bar follows.
    const timer = setInterval(() => {
      try {
        setSaving(Boolean(penpot()?.alveaUnsaved?.()));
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
        <div className="ml-auto flex shrink-0 rounded-full bg-well p-0.5" role="group" aria-label="Mode">
          <button type="button" aria-pressed={now === 'edit'} disabled={!shown} onClick={() => void go('edit')} className={`${TAB} ${now === 'edit' ? 'ui-active' : 'text-ink-muted hover:text-ink'}`}>
            <PenTool size={13} /> <span className="max-sm:sr-only">Modifier</span>
          </button>
          <button type="button" aria-pressed={now === 'present'} disabled={!shown} onClick={() => void go('present')} className={`${TAB} ${now === 'present' ? 'ui-active' : 'text-ink-muted hover:text-ink'}`}>
            <Play size={13} /> <span className="max-sm:sr-only">Présenter</span>
          </button>
        </div>
      </header>
      <div className="relative min-h-0 flex-1">
        {src && (
          <iframe
            ref={frame}
            title="Penpot"
            src={src}
            allow="clipboard-read; clipboard-write; fullscreen"
            onLoad={() => setShown(true)}
            className={`size-full border-0 transition-opacity duration-300 ${shown ? '' : 'opacity-0'}`}
          />
        )}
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
