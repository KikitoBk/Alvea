import { fileOf } from '@alvea/model';
import type { Book, NavItem, Rendition } from 'epubjs';
import { AArrowDown, AArrowUp, ChevronLeft, ChevronRight, LoaderCircle, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useBlob } from '../data/files';
import { useDb, useObject } from '../data/hooks';
import { setReadingPosition } from '../data/repo';
import { useUi } from '../state/ui';

const SIZE_KEY = 'alvea.reader.size';
const loadSize = () => {
  try {
    return Number(localStorage.getItem(SIZE_KEY)) || 110;
  } catch {
    return 110;
  }
};

/**
 * An EPUB, read here (decision 0021): in place, offline, and at the same
 * page on every device. The book's own scripts never run: epub.js
 * shows each chapter in a frame without them.
 */
export default function EpubReader({ id }: { id: string }) {
  const db = useDb();
  const object = useObject(id);
  const file = object ? fileOf(object) : null;
  const { blob, error: missing } = useBlob(object?.spaceId ?? '', file?.hash ?? null, { place: file?.stored ?? null });
  const theme = useUi((s) => s.theme);
  const close = () => useUi.getState().read(null);
  const page = useRef<HTMLDivElement>(null);
  const rendition = useRef<Rendition | null>(null);
  const start = useRef<string | undefined>(undefined);
  if (object && start.current === undefined) start.current = typeof object.properties.position === 'string' ? object.properties.position : '';
  const [chapters, setChapters] = useState<NavItem[]>([]);
  const [at, setAt] = useState<{ href: string; percent: number | null }>({ href: '', percent: null });
  const [size, setSize] = useState(loadSize);
  const [state, setState] = useState<'opening' | 'open' | string>('opening');

  useEffect(() => {
    const element = page.current;
    if (!blob || !element) return;
    let book: Book | null = null;
    let closed = false;
    let saving: ReturnType<typeof setTimeout> | undefined;
    void (async () => {
      try {
        const [{ default: ePub }, bytes] = await Promise.all([import('epubjs'), blob.arrayBuffer()]);
        if (closed) return;
        book = ePub(bytes);
        const view = book.renderTo(element, { width: '100%', height: '100%', flow: 'paginated', spread: 'auto', minSpreadWidth: 1000 });
        rendition.current = view;
        const css = getComputedStyle(element);
        view.themes.default({ body: { color: `${css.color} !important`, background: 'transparent !important', 'line-height': '1.6 !important' }, 'p, li, h1, h2, h3, h4, blockquote, span, div': { color: 'inherit !important', background: 'transparent !important' }, 'a, a:visited': { color: 'inherit !important' } });
        view.themes.fontSize(`${loadSize()}%`);
        view.on('relocated', (where: { start: { cfi: string; href: string; percentage: number } }) => {
          setAt({ href: where.start.href, percent: book?.locations.length() ? where.start.percentage : null });
          clearTimeout(saving);
          saving = setTimeout(() => void setReadingPosition(db, id, where.start.cfi), 600);
        });
        view.on('keyup', onKey);
        await view.display(start.current || undefined).catch(() => view.display());
        if (closed) return;
        setState('open');
        const nav = await book.loaded.navigation;
        setChapters(nav.toc);
        // For the percentage: reads the whole book, so once it is open.
        await book.locations.generate(1600);
        if (!closed) (view as unknown as { reportLocation(): void }).reportLocation();
      } catch (e) {
        if (!closed) setState(`Ce livre n’a pas pu être ouvert : ${e instanceof Error ? e.message : String(e)}`);
      }
    })();
    return () => {
      closed = true;
      rendition.current = null;
      book?.destroy();
    };
    // Colours come from the theme: another theme opens the book again, at the same page.
  }, [blob, db, id, theme]);

  const turn = (by: 1 | -1) => void (by === 1 ? rendition.current?.next() : rendition.current?.prev());
  function onKey(e: KeyboardEvent) {
    // There, the arrows choose a chapter.
    if (e.target instanceof HTMLSelectElement && e.key !== 'Escape') return;
    if (e.key === 'ArrowRight' || e.key === 'PageDown') turn(1);
    else if (e.key === 'ArrowLeft' || e.key === 'PageUp') turn(-1);
    else if (e.key === 'Escape') close();
  }
  useEffect(() => {
    window.addEventListener('keyup', onKey);
    return () => window.removeEventListener('keyup', onKey);
  }, []);

  const resize = (by: number) => {
    const next = Math.min(200, Math.max(70, size + by));
    setSize(next);
    rendition.current?.themes.fontSize(`${next}%`);
    try {
      localStorage.setItem(SIZE_KEY, String(next));
    } catch {
      // The size just won't be remembered.
    }
  };
  const BUTTON = 'grid size-10 shrink-0 place-items-center rounded-full text-ink-muted transition-colors hover:bg-ink/[0.07] hover:text-ink';
  const problem = missing ?? (state !== 'opening' && state !== 'open' ? state : null);

  return (
    <div className="reader fixed inset-0 z-[60] flex flex-col" role="dialog" aria-label={`Lecture : ${object?.title ?? ''}`} data-testid="epub-reader">
      <header className="flex items-center gap-1 px-3 py-2">
        <button type="button" onClick={close} aria-label="Fermer le livre" className={BUTTON}>
          <X size={19} />
        </button>
        <p className="font-display min-w-0 flex-1 truncate px-1 text-[16px] font-bold">{object?.title}</p>
        {chapters.length > 1 && (
          <select
            aria-label="Chapitre"
            value={chapters.find((c) => c.href.split('#')[0] === at.href)?.href ?? ''}
            onChange={(e) => e.target.value && void rendition.current?.display(e.target.value)}
            className="h-9 w-[clamp(90px,24vw,240px)] min-w-0 rounded-xl bg-field px-2 text-[13px] ring-1 ring-line ring-inset"
          >
            <option value="">Chapitres</option>
            {chapters.map((c) => (
              <option key={c.id} value={c.href}>
                {c.label.trim()}
              </option>
            ))}
          </select>
        )}
        <button type="button" onClick={() => resize(-10)} aria-label="Texte plus petit" className={BUTTON}>
          <AArrowDown size={18} />
        </button>
        <button type="button" onClick={() => resize(10)} aria-label="Texte plus grand" className={BUTTON}>
          <AArrowUp size={18} />
        </button>
      </header>
      <div className="relative mx-auto min-h-0 w-full max-w-[1180px] flex-1 px-5 md:px-14">
        <div ref={page} className="size-full text-ink" />
        {problem ? (
          <p className="absolute inset-x-6 top-1/3 mx-auto max-w-[46ch] rounded-2xl bg-well p-5 text-center" role="alert">
            {problem}
          </p>
        ) : (
          state === 'opening' && (
            <p className="absolute inset-0 grid place-items-center text-ink-muted">
              <LoaderCircle className="animate-spin" />
            </p>
          )
        )}
      </div>
      <footer className="flex items-center justify-between px-3 py-2">
        <button type="button" onClick={() => turn(-1)} aria-label="Page précédente" className={BUTTON}>
          <ChevronLeft size={22} />
        </button>
        <span className="text-[13px] text-ink-faint tabular-nums">{at.percent === null ? '' : `${Math.round(at.percent * 100)} %`}</span>
        <button type="button" onClick={() => turn(1)} aria-label="Page suivante" className={BUTTON}>
          <ChevronRight size={22} />
        </button>
      </footer>
    </div>
  );
}
