import { DIAGRAM_STARTERS, diagramsIn, type AlvObject, type ObjectType } from '@alvea/model';
import { ArrowLeft, Copy, Download, LoaderCircle, Maximize, Minus, Plus, TriangleAlert } from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { DiagramImage, diagramText, errorText, useDiagram } from '../components/Diagrams';
import { Crumbs } from '../components/PageTree';
import { SpaceChip } from '../components/SpaceChip';
import { TypeIcon } from '../components/ui';
import { useDraft } from '../components/useDraft';
import { useDb } from '../data/hooks';
import { patchObject, saveDiagram } from '../data/repo';
import { exportDiagram, type Drawn } from '../diagrams/render';
import { useUi } from '../state/ui';

const SAVE_DELAY_MS = 600;

/** A PlantUML diagram (decision 0027): its text on one side, the drawing it makes on the other. */
export default function DiagramPage({ object, type }: { object: AlvObject; type: ObjectType }) {
  const db = useDb();
  const leavePage = useUi((s) => s.leavePage);
  const stored = diagramText(object);
  const [text, setText] = useState(stored);
  const [side, setSide] = useState<'text' | 'drawing'>('drawing');
  const area = useRef<HTMLTextAreaElement>(null);

  // Written a moment after the last key, and on the way out.
  const pending = useRef<string | undefined>(undefined);
  const timer = useRef<number | undefined>(undefined);
  /** What was written and may still come back from the database: not someone else's change. */
  const mine = useRef(new Set<string>([stored]));
  const flush = useCallback(() => {
    window.clearTimeout(timer.current);
    if (pending.current === undefined) return;
    const next = pending.current;
    pending.current = undefined;
    mine.current.add(next);
    void saveDiagram(db, object.id, next);
  }, [db, object.id]);
  useEffect(() => {
    window.addEventListener('pagehide', flush);
    return () => {
      window.removeEventListener('pagehide', flush);
      flush();
    };
  }, [flush]);
  const write = (next: string) => {
    setText(next);
    pending.current = next;
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(flush, SAVE_DELAY_MS);
  };
  // Changed from another device: taken, unless one is writing here.
  useEffect(() => {
    if (pending.current !== undefined || mine.current.has(stored)) return;
    mine.current = new Set([stored]);
    setText(stored);
  }, [stored]);

  const parts = useMemo(() => diagramsIn(text), [text]);
  const [chosen, setChosen] = useState(0);
  const at = Math.min(chosen, Math.max(0, parts.length - 1));
  const part = parts[at];
  const { drawn, error, busy } = useDiagram(part?.source ?? null, 220);
  const empty = !part;

  /** Puts the cursor on a line of the text, selected whole. */
  const goToLine = (line: number) => {
    setSide('text');
    requestAnimationFrame(() => {
      const el = area.current;
      if (!el) return;
      const lines = text.split('\n');
      const start = lines.slice(0, line - 1).reduce((n, l) => n + l.length + 1, 0);
      el.focus();
      el.setSelectionRange(start, start + (lines[line - 1]?.length ?? 0));
    });
  };
  const errorLine = error?.line && part ? error.line + part.offset : null;

  return (
    <article data-drop-object={object.id} data-drop-space={object.spaceId} className="mx-auto flex h-full max-w-[1500px] flex-col px-2" data-testid="diagram-page">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 pt-2 pb-3">
        <button type="button" onClick={leavePage} className="flex h-9 items-center gap-2 rounded-full px-3 text-ink-muted transition-colors hover:bg-ink/[0.07] hover:text-ink">
          <ArrowLeft size={16} /> Retour
        </button>
        <span className="flex items-center gap-1.5 text-[13px] text-ink-muted max-md:hidden">
          <TypeIcon name={type.icon} size={14} />
          {type.name}
        </span>
        <span className="flex min-w-0 text-[13px]">
          <SpaceChip object={object} />
        </span>
        <Crumbs object={object} />
        <TitleField key={object.id} value={object.title} onSave={(title) => void patchObject(db, object.id, { title }, type)} />
      </div>

      <div role="tablist" aria-label="Diagramme" className="mb-2 grid grid-cols-2 gap-1 rounded-2xl bg-well p-1 md:hidden">
        {(['drawing', 'text'] as const).map((s) => (
          <button key={s} type="button" role="tab" aria-selected={side === s} onClick={() => setSide(s)} className={`rounded-xl py-1.5 font-medium transition-colors ${side === s ? 'ui-active' : 'text-ink-muted'}`}>
            {s === 'text' ? 'Texte' : empty ? 'Exemples' : 'Dessin'}
          </button>
        ))}
      </div>

      <div className="flex min-h-0 flex-1 gap-3 pb-1">
        <section className={`flex min-w-0 flex-col md:w-[38%] md:max-w-[560px] md:min-w-[280px] ${side === 'text' ? 'max-md:flex-1' : 'max-md:hidden'}`}>
          <SourceField ref={area} value={text} onChange={write} errorLine={errorLine} />
          <p className="flex min-h-9 items-center gap-2 px-1.5 pt-1.5 text-[13px]" role={error ? 'alert' : undefined}>
            {error && part ? (
              <button type="button" onClick={() => error.line && goToLine(error.line + part.offset)} className="flex items-start gap-2 text-left text-ink-muted hover:text-ink">
                <TriangleAlert size={15} className="mt-0.5 shrink-0 text-warning" /> {errorText(error, part.offset)}
              </button>
            ) : (
              <a href="https://plantuml.com/fr/" target="_blank" rel="noreferrer" className="text-ink-faint hover:text-ink-muted">
                Le guide de PlantUML
              </a>
            )}
          </p>
        </section>

        <section className={`relative min-w-0 flex-1 overflow-hidden rounded-[22px] bg-well ring-1 ring-ink/10 ring-inset ${side === 'text' ? 'max-md:hidden' : ''}`} aria-busy={busy}>
          {empty ? (
            <Starters
              onPick={(source) => {
                write(source);
                setSide('drawing');
              }}
            />
          ) : (
            <>
              {drawn && <Stage drawn={drawn} stale={error !== null} title={object.title} name={`${at}`} actions={<Exports source={part.source} title={object.title} disabled={error !== null} />} />}
              {!drawn && !error && (
                <p className="absolute inset-0 flex items-center justify-center gap-2 text-[13px] text-ink-muted">
                  <LoaderCircle size={15} className="animate-spin" /> Dessin en cours…
                </p>
              )}
              {!drawn && error && <p className="absolute inset-0 grid place-items-center p-8 text-center text-ink-muted">{errorText(error, part.offset)}</p>}
              {parts.length > 1 && (
                <div role="tablist" aria-label="Diagrammes du texte" className="glass-strong absolute top-3 left-3 flex max-w-[60%] gap-0.5 overflow-x-auto rounded-xl p-1">
                  {parts.map((_, i) => (
                    <button key={i} type="button" role="tab" aria-selected={i === at} onClick={() => setChosen(i)} className={`size-8 shrink-0 rounded-lg font-medium tabular-nums ${i === at ? 'ui-active' : 'text-ink-muted hover:text-ink'}`}>
                      {i + 1}
                    </button>
                  ))}
                </div>
              )}
            </>
          )}
        </section>
      </div>
    </article>
  );
}

function TitleField({ value, onSave }: { value: string; onSave(title: string): void }) {
  const title = useDraft(value, (t) => (t.trim() !== value ? onSave(t.trim()) : false));
  return (
    <input
      aria-label="Titre de la page"
      value={title.draft}
      placeholder="Sans titre"
      onChange={(e) => title.change(e.target.value)}
      onBlur={title.leave}
      onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
      className="font-display min-w-0 flex-1 basis-60 rounded-lg bg-transparent px-2 text-[26px] font-bold tracking-[-0.02em] outline-none placeholder:text-ink-faint hover:bg-ink/[0.05] focus:bg-ink/[0.07]"
    />
  );
}

/** The text, with its line numbers: that is how PlantUML says where it is lost. */
function SourceField({ ref, value, onChange, errorLine }: { ref: React.RefObject<HTMLTextAreaElement | null>; value: string; onChange(value: string): void; errorLine: number | null }) {
  const gutter = useRef<HTMLDivElement>(null);
  const count = value.split('\n').length;
  return (
    <div className="diagram-source flex min-h-0 flex-1 overflow-hidden rounded-[22px] bg-field ring-1 ring-line transition-shadow ring-inset focus-within:ring-2 focus-within:ring-amber">
      <div ref={gutter} aria-hidden className="shrink-0 overflow-hidden py-4 pr-2 pl-4 text-right text-ink-faint/70 select-none">
        {Array.from({ length: count }, (_, i) => (
          <div key={i} className={i + 1 === errorLine ? 'font-bold text-danger' : ''}>
            {i + 1}
          </div>
        ))}
        {/* So the last lines can come up as high as the text's. */}
        <div className="h-40" />
      </div>
      <textarea
        ref={ref}
        aria-label="Texte du diagramme"
        value={value}
        wrap="off"
        spellCheck={false}
        autoCapitalize="off"
        autoCorrect="off"
        placeholder="@startuml"
        onChange={(e) => onChange(e.target.value)}
        onScroll={(e) => {
          if (gutter.current) gutter.current.scrollTop = e.currentTarget.scrollTop;
        }}
        onKeyDown={(e) => {
          // Tab indents; Escape first gives the keyboard back.
          if (e.key === 'Escape') return e.currentTarget.blur();
          if (e.key !== 'Tab' || e.shiftKey || e.ctrlKey || e.altKey) return;
          e.preventDefault();
          const el = e.currentTarget;
          const { selectionStart: start, selectionEnd: end } = el;
          onChange(`${value.slice(0, start)}  ${value.slice(end)}`);
          requestAnimationFrame(() => el.setSelectionRange(start + 2, start + 2));
        }}
        className="min-w-0 flex-1 resize-none bg-transparent py-4 pr-4 pl-2 outline-none placeholder:text-ink-faint"
      />
    </div>
  );
}

function Starters({ onPick }: { onPick(source: string): void }) {
  return (
    <div className="absolute inset-0 overflow-y-auto p-5">
      <h2 className="font-display text-[22px] font-bold tracking-[-0.02em]">Partir d’un exemple</h2>
      <p className="mb-4 text-ink-muted max-md:hidden">Ou écris directement ton texte à gauche.</p>
      <ul className="grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-3 xl:grid-cols-[repeat(auto-fill,minmax(190px,1fr))]">
        {DIAGRAM_STARTERS.map((s) => (
          <li key={s.key}>
            <button type="button" onClick={() => onPick(s.source)} className="glass-lite group block w-full overflow-hidden rounded-2xl text-left transition-colors hover:!border-(--card-hover-border)">
              <Example source={s.source} />
              <span className="block px-3.5 pt-1 pb-3 font-semibold">{s.label}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
function Example({ source }: { source: string }) {
  const { drawn } = useDiagram(source);
  return <span className="relative block h-[124px]">{drawn && <DiagramImage drawn={drawn} className="absolute inset-3 h-[calc(100%-24px)] w-[calc(100%-24px)] object-contain" />}</span>;
}

/** The drawing, to look at closely: drag to move, wheel or pinch to zoom, double-click to see it whole. */
function Stage({ drawn, stale, title, name, actions }: { drawn: Drawn; stale: boolean; title: string; name: string; actions: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<{ x: number; y: number; k: number } | null>(null);
  /** Whether it is shown whole: it then stays so when it grows. */
  const whole = useRef(true);
  const fit = useCallback(() => {
    const el = box.current;
    if (!el) return;
    whole.current = true;
    const k = Math.max(0.05, Math.min(1.6, (el.clientWidth - 56) / drawn.width, (el.clientHeight - 120) / drawn.height));
    setView({ k, x: (el.clientWidth - drawn.width * k) / 2, y: (el.clientHeight - drawn.height * k) / 2 });
  }, [drawn.width, drawn.height]);
  useLayoutEffect(() => {
    whole.current = true;
  }, [name]);
  useLayoutEffect(() => {
    if (whole.current) fit();
    const el = box.current;
    if (!el) return;
    const watch = new ResizeObserver(() => whole.current && fit());
    watch.observe(el);
    return () => watch.disconnect();
  }, [fit, name]);

  const zoom = useCallback((factor: number, cx?: number, cy?: number) => {
    const el = box.current;
    if (!el) return;
    whole.current = false;
    const x = cx ?? el.clientWidth / 2;
    const y = cy ?? el.clientHeight / 2;
    setView((v) => {
      if (!v) return v;
      const k = Math.min(8, Math.max(0.05, v.k * factor));
      return { k, x: x - ((x - v.x) * k) / v.k, y: y - ((y - v.y) * k) / v.k };
    });
  }, []);
  // React listens to the wheel passively: it could not keep the page still.
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      zoom(Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0016)), e.clientX - r.left, e.clientY - r.top);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [zoom]);

  const fingers = useRef(new Map<number, { x: number; y: number }>());
  const onPointerMove = (e: React.PointerEvent) => {
    const before = fingers.current.get(e.pointerId);
    if (!before) return;
    const now = { x: e.clientX, y: e.clientY };
    const other = [...fingers.current].find(([id]) => id !== e.pointerId)?.[1];
    fingers.current.set(e.pointerId, now);
    whole.current = false;
    if (other) {
      const r = box.current!.getBoundingClientRect();
      const d = Math.hypot(now.x - other.x, now.y - other.y) / Math.max(1, Math.hypot(before.x - other.x, before.y - other.y));
      zoom(d, (now.x + other.x) / 2 - r.left, (now.y + other.y) / 2 - r.top);
    } else setView((v) => v && { ...v, x: v.x + now.x - before.x, y: v.y + now.y - before.y });
  };
  const lift = (e: React.PointerEvent) => fingers.current.delete(e.pointerId);

  return (
    <>
      <div
        ref={box}
        role="img"
        aria-label={`Dessin de ${title || 'ce diagramme'}`}
        className="absolute inset-0 cursor-grab touch-none overflow-hidden active:cursor-grabbing"
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
        }}
        onPointerMove={onPointerMove}
        onPointerUp={lift}
        onPointerCancel={lift}
        onDoubleClick={fit}
      >
        {view && <DiagramImage drawn={drawn} className={`max-w-none transition-opacity ${stale ? 'opacity-35' : ''}`} style={{ position: 'absolute', left: view.x, top: view.y, width: drawn.width * view.k, height: drawn.height * view.k }} />}
      </div>
      <div className="absolute right-3 bottom-3 left-3 flex flex-wrap items-end justify-end gap-2">
        {actions}
        <div className="glass-strong flex items-center rounded-xl p-1">
          <Tool label="Réduire" onClick={() => zoom(1 / 1.25)}>
            <Minus size={15} />
          </Tool>
          <button type="button" onClick={fit} title="Voir en entier" className="h-8 min-w-12 rounded-lg px-1.5 text-[12.5px] text-ink-muted tabular-nums hover:bg-ink/[0.08] hover:text-ink">
            {Math.round((view?.k ?? 1) * 100)} %
          </button>
          <Tool label="Agrandir" onClick={() => zoom(1.25)}>
            <Plus size={15} />
          </Tool>
          <Tool label="Voir en entier" onClick={fit}>
            <Maximize size={14} />
          </Tool>
        </div>
      </div>
    </>
  );
}

function Tool({ label, onClick, children }: { label: string; onClick(): void; children: ReactNode }) {
  return (
    <button type="button" aria-label={label} title={label} onClick={onClick} className="grid size-8 place-items-center rounded-lg text-ink-muted transition-colors hover:bg-ink/[0.08] hover:text-ink">
      {children}
    </button>
  );
}

/** As an image for elsewhere: on white, whatever the theme. */
function Exports({ source, title, disabled }: { source: string; title: string; disabled: boolean }) {
  const [said, setSaid] = useState<string | null>(null);
  useEffect(() => {
    if (!said) return;
    const t = window.setTimeout(() => setSaid(null), 2500);
    return () => window.clearTimeout(t);
  }, [said]);
  const save = async (format: 'svg' | 'png') => {
    try {
      const url = URL.createObjectURL(await exportDiagram(source, format));
      const link = document.createElement('a');
      link.href = url;
      link.download = `${title.trim().replace(/[\\/:*?"<>|]+/g, '-') || 'diagramme'}.${format}`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (e) {
      setSaid(e instanceof Error ? e.message : String(e));
    }
  };
  const copy = async () => {
    try {
      // The promise itself: Safari wants the copy asked for within the click.
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': exportDiagram(source, 'png') })]);
      setSaid('Image copiée');
    } catch {
      setSaid('Ce navigateur ne copie pas les images : utilise PNG.');
    }
  };
  const cls = 'flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-[12.5px] font-medium text-ink-muted transition-colors hover:bg-ink/[0.08] hover:text-ink disabled:opacity-50';
  return (
    <>
      {said && (
        <span className="glass-strong rounded-xl px-3 py-2 text-[12.5px]" role="status">
          {said}
        </span>
      )}
      <div className="glass-strong flex items-center rounded-xl p-1">
        <button type="button" disabled={disabled} onClick={() => void copy()} className={cls}>
          <Copy size={14} /> Copier
        </button>
        <button type="button" disabled={disabled} onClick={() => void save('png')} aria-label="Télécharger en PNG" className={cls}>
          <Download size={14} /> PNG
        </button>
        <button type="button" disabled={disabled} onClick={() => void save('svg')} aria-label="Télécharger en SVG" className={cls}>
          SVG
        </button>
      </div>
    </>
  );
}
