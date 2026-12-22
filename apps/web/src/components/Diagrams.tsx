import { diagramsIn, type AlvObject, type DiagramError } from '@alvea/model';
import { LoaderCircle, Maximize2, TriangleAlert, Workflow } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { drawDiagram, type Drawn } from '../diagrams/render';
import { useUi } from '../state/ui';

/** What a diagram object says. */
export const diagramText = (object: AlvObject): string => (typeof object.properties.source === 'string' ? object.properties.source : '');

export interface DiagramState {
  /** The last good drawing: it stays while the text is being changed. */
  drawn: Drawn | null;
  error: DiagramError | null;
  busy: boolean;
}

/** Draws a text in the theme's colours, a moment after it stops changing. */
export function useDiagram(source: string | null, wait = 0): DiagramState {
  const theme = useUi((s) => s.theme);
  const [state, setState] = useState<DiagramState>({ drawn: null, error: null, busy: source !== null });
  useEffect(() => {
    if (source === null) return setState({ drawn: null, error: null, busy: false });
    let alive = true;
    setState((s) => ({ ...s, busy: true }));
    const timer = window.setTimeout(() => {
      void drawDiagram(source, theme).then((r) => alive && setState((s) => ({ drawn: r.drawn ?? s.drawn, error: r.error, busy: false })));
    }, wait);
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [source, theme, wait]);
  return state;
}

/** As a picture, and never as markup: nothing in it can run, or reach the page. */
export const pictureUrl = (svg: string) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;

export function DiagramImage({ drawn, className = '', style }: { drawn: Drawn; className?: string; style?: React.CSSProperties }) {
  const url = useMemo(() => pictureUrl(drawn.svg), [drawn]);
  return <img src={url} alt="" draggable={false} width={drawn.width} height={drawn.height} className={`${drawn.paper ? 'diagram-paper' : ''} ${className}`} style={style} data-testid="diagram" />;
}

export function errorText(error: DiagramError, offset = 0): string {
  const text = error.line === null ? error.message : `Ligne ${error.line + offset} : ${error.message}`;
  return text.charAt(0).toLocaleUpperCase('fr') + text.slice(1);
}

/** The picture of a diagram on a card. Nothing while there is nothing to see. */
export function DiagramThumb({ source, className = '' }: { source: string; className?: string }) {
  const first = useMemo(() => diagramsIn(source)[0]?.source ?? null, [source]);
  const { drawn } = useDiagram(first);
  if (!drawn || first === null) return null;
  return <DiagramImage drawn={drawn} className={`object-contain p-2.5 ${className}`} />;
}

/** Every diagram of a text, one under the other: a file, a block of code. */
export function DiagramFigure({ source, large = false }: { source: string; large?: boolean }) {
  const parts = useMemo(() => diagramsIn(source), [source]);
  if (parts.length === 0) return <p className="rounded-2xl bg-well p-4 text-[13px] text-ink-muted">Ce diagramme est vide.</p>;
  return (
    <div className="flex flex-col gap-2">
      {parts.map((p, i) => (
        <One key={i} source={p.source} offset={p.offset} large={large} />
      ))}
    </div>
  );
}

function One({ source, offset, large }: { source: string; offset: number; large: boolean }) {
  const { drawn, error, busy } = useDiagram(source);
  if (error)
    return (
      <p className="flex items-start gap-2 rounded-2xl bg-well p-3.5 text-[13px] text-ink-muted" role="alert">
        <TriangleAlert size={15} className="mt-px shrink-0 text-warning" /> {errorText(error, offset)}
      </p>
    );
  return (
    <div className="grid min-h-24 place-items-center overflow-auto rounded-2xl bg-well p-4" aria-busy={busy}>
      {drawn ? <DiagramImage drawn={drawn} className={`h-auto max-w-full object-contain ${large ? '' : 'max-h-[320px]'}`} /> : <LoaderCircle size={16} className="animate-spin text-ink-faint" />}
    </div>
  );
}

/** A diagram in the panel: what it shows, and the way in. */
export function DiagramPreview({ object }: { object: AlvObject }) {
  const openPage = useUi((s) => s.openPage);
  const source = diagramText(object);
  const empty = !source.trim();
  return (
    <section className="px-5 pb-4" data-testid="diagram-preview">
      <button
        type="button"
        onClick={() => openPage(object.id)}
        aria-label="Ouvrir le diagramme"
        className="relative grid h-[220px] w-full place-items-center overflow-hidden rounded-2xl bg-well ring-1 ring-ink/10 transition-shadow ring-inset hover:ring-2 hover:ring-amber"
      >
        <span className="flex flex-col items-center gap-2 text-ink-faint">
          <Workflow size={24} />
          {empty && 'Rien d’écrit pour l’instant'}
        </span>
        <DiagramThumb source={source} className="absolute inset-0 size-full bg-(--panel-bg)" />
      </button>
      <button type="button" onClick={() => openPage(object.id)} className="btn-amber mt-3 flex h-10 items-center gap-2 rounded-2xl px-4 font-semibold">
        <Maximize2 size={15} /> {empty ? 'Écrire' : 'Modifier'}
      </button>
    </section>
  );
}
