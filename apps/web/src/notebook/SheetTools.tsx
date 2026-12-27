import { NOTE_COLORS, PAPERS, SHEET_COLORS, SHEET_FONTS, SHEET_SHAPES, coverOf, fileOf, frameFor, readIn, type Align, type AlvObject, type Paper, type Sheet, type SheetColor, type SheetElement, type SheetKind, type SheetShape } from '@alvea/model';
import {
  AlignCenter,
  AlignCenterHorizontal,
  AlignCenterVertical,
  AlignEndHorizontal,
  AlignEndVertical,
  AlignLeft,
  AlignRight,
  AlignStartHorizontal,
  AlignStartVertical,
  Bold,
  BringToFront,
  Circle,
  Copy,
  CopyPlus,
  Hexagon,
  Image as ImageIcon,
  ImageUp,
  Italic,
  ListChecks,
  ListOrdered,
  LoaderCircle,
  Minus,
  PaintBucket,
  Plus,
  RefreshCw,
  Scaling,
  ScanLine,
  ScanText,
  SendToBack,
  Shapes,
  Square,
  Squircle,
  StickyNote,
  Trash2,
  Type,
  ZoomIn,
  type LucideIcon,
} from 'lucide-react';
import { Suspense, lazy, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { FileThumb } from '../components/Files';
import { useDraft } from '../components/useDraft';
import { useDb, useObjects } from '../data/hooks';
import { readPicture, useReadingState, type ReadingState } from '../data/readings';
import { addPicture } from '../data/sheets';
import { FONTS } from './fonts';

const Scanner = lazy(() => import('../scan/Scanner'));

/** What opens over the bar, for one thing to choose. */
export type Panel = 'font' | 'color' | 'fill' | 'stroke' | 'shape' | 'place' | 'picture' | 'scan' | 'words' | 'crop' | 'paper';

const COLOR_NAMES: Record<SheetColor, string> = { ink: 'Encre', stone: 'Pierre', sand: 'Sable', white: 'Blanc', honey: 'Miel', copper: 'Cuivre', coral: 'Corail', rose: 'Rose', violet: 'Violet', blue: 'Bleu', lagoon: 'Lagon', sage: 'Sauge' };
const NOTE_NAMES: Record<keyof typeof NOTE_COLORS, string> = { honey: 'Miel', rose: 'Rose', sage: 'Sauge', sky: 'Ciel', wax: 'Cire' };
const PAPER_NAMES: Record<Paper, string> = { white: 'Blanc', cream: 'Crème', kraft: 'Kraft', sage: 'Sauge', sky: 'Ciel', night: 'Nuit' };
const SHAPES: Record<SheetShape, { name: string; icon: LucideIcon }> = { rectangle: { name: 'Rectangle', icon: Square }, round: { name: 'Arrondi', icon: Squircle }, ellipse: { name: 'Rond', icon: Circle }, hexagon: { name: 'Hexagone', icon: Hexagon }, line: { name: 'Trait', icon: Minus } };
const NEXT_ALIGN = { left: 'center', center: 'right', right: 'left' } as const;
const ALIGN_ICONS = { left: AlignLeft, center: AlignCenter, right: AlignRight };
const PLACES: [Align, string, LucideIcon][] = [
  ['left', 'À gauche', AlignStartVertical],
  ['centre', 'Au milieu, en largeur', AlignCenterVertical],
  ['right', 'À droite', AlignEndVertical],
  ['top', 'En haut', AlignStartHorizontal],
  ['middle', 'Au milieu, en hauteur', AlignCenterHorizontal],
  ['bottom', 'En bas', AlignEndHorizontal],
];
const SIZES = [6, 7, 8, 9, 10, 11, 12, 13, 14, 16, 18, 20, 24, 28, 32, 38, 46, 56, 72, 96];
const bigger = (size: number, by: 1 | -1) => (by === 1 ? SIZES.find((s) => s > size) : SIZES.findLast((s) => s < size)) ?? size;

const Tool = ({ icon: Icon, label, on, onClick, children }: { icon?: LucideIcon; label: string; on?: boolean; onClick(): void; children?: ReactNode }) => (
  <button type="button" aria-label={label} title={label} aria-pressed={on} onClick={onClick} className={`flex h-11 min-w-11 shrink-0 items-center justify-center gap-1.5 rounded-[14px] px-2.5 transition-colors ${on ? 'ui-active' : 'text-ink-muted hover:bg-ink/[0.07] hover:text-ink'}`}>
    {Icon && <Icon size={18} />}
    {children}
  </button>
);
const Add = ({ icon: Icon, label, onClick }: { icon: LucideIcon; label: string; onClick(): void }) => (
  <button type="button" onClick={onClick} className="flex h-14 min-w-0 flex-1 flex-col items-center justify-center gap-1 rounded-[14px] px-3 text-[12.5px] font-medium text-ink-muted transition-colors hover:bg-ink/[0.07] hover:text-ink md:min-w-[76px]">
    <Icon size={20} />
    {label}
  </button>
);
const Swatch = ({ color, label, on, onClick, square = false }: { color: string | null; label: string; on: boolean; onClick(): void; square?: boolean }) => (
  <button type="button" aria-label={label} title={label} aria-pressed={on} onClick={onClick} className="grid h-11 w-9 shrink-0 place-items-center">
    <span className={`sheet-swatch ${square ? 'h-9 w-7 rounded-[5px]' : 'size-7 rounded-full'}`} data-on={on || undefined} data-none={color === null || undefined} style={{ background: color ?? undefined }} />
  </button>
);
const Gap = () => <span aria-hidden className="mx-1 h-6 w-px shrink-0 bg-ink/15 max-md:hidden" />;

/**
 * One bar, under the page, where a thumb is. With nothing chosen it adds; with
 * something chosen it is about that. What there is to choose from opens over it.
 */
export function SheetTools({
  object,
  sheet,
  element: e,
  panel,
  onPanel,
  onMake,
  onPut,
  onPaper,
  onDuplicate,
  onRemove,
  onOrder,
  onAlign,
}: {
  object: AlvObject;
  sheet: Sheet;
  element: SheetElement | null;
  panel: Panel | null;
  onPanel(panel: Panel | null): void;
  onMake(kind: SheetKind, more?: Partial<SheetElement>): void;
  onPut(patch: Partial<SheetElement>): void;
  onPaper(paper: Paper): void;
  onDuplicate(): void;
  onRemove(): void;
  onOrder(by: 1 | -1): void;
  onAlign(to: Align): void;
}) {
  const db = useDb();
  const toggle = (p: Panel) => () => onPanel(panel === p ? null : p);
  const bar = 'liquid liquid-dense max-w-full rounded-[22px] p-1.5';
  if (!e)
    return (
      <div role="toolbar" aria-label="Ajouter sur la page" className={`${bar} max-md:w-full`}>
        {panel === 'paper' && (
          <Row label="Papier">
            {(Object.keys(PAPERS) as Paper[]).map((p) => (
              <Swatch key={p} square color={PAPERS[p]} label={PAPER_NAMES[p]} on={sheet.paper === p} onClick={() => onPaper(p)} />
            ))}
          </Row>
        )}
        <div className="flex items-center">
          <Add icon={Type} label="Texte" onClick={() => onMake('text')} />
          <Add icon={ImageIcon} label="Image" onClick={() => onMake('picture')} />
          <Add icon={Shapes} label="Forme" onClick={() => onMake('shape')} />
          <Add icon={StickyNote} label="Note" onClick={() => onMake('note')} />
          <Add icon={ListChecks} label="Liste" onClick={() => onMake('checklist')} />
          <Gap />
          <Add icon={PaintBucket} label="Papier" onClick={toggle('paper')} />
        </div>
      </div>
    );

  const line = e.kind === 'shape' && e.shape === 'line';
  const writes = e.kind !== 'picture' && !line;
  const size = e.size ?? 11;
  const align = e.align ?? 'left';
  const ink = e.color ? SHEET_COLORS[e.color] : null;
  const dot = (color: string | null) => <span className="sheet-swatch size-5 rounded-full" data-none={color === null || undefined} style={{ background: color ?? undefined }} />;
  const colors = (chosen: string | undefined, name: string, more: ReactNode, onChoose: (c: SheetColor) => void) => (
    <Row label={name}>
      {more}
      {(Object.keys(SHEET_COLORS) as SheetColor[]).map((c) => (
        <Swatch key={c} color={SHEET_COLORS[c]} label={COLOR_NAMES[c]} on={chosen === c} onClick={() => onChoose(c)} />
      ))}
    </Row>
  );
  return (
    <div role="toolbar" aria-label="Régler ce qui est choisi" className={`${bar} max-md:w-full`}>
      {panel === 'font' && (
        <Row label="Écriture">
          {SHEET_FONTS.map((f) => (
            <button key={f} type="button" aria-pressed={(e.font ?? 'plain') === f} onClick={() => onPut({ font: f })} className={`h-11 shrink-0 rounded-[14px] px-3.5 text-[17px] ${(e.font ?? 'plain') === f ? 'ui-active' : 'text-ink-muted hover:text-ink'}`} style={{ fontFamily: FONTS[f].family }}>
              {FONTS[f].name}
            </button>
          ))}
        </Row>
      )}
      {panel === 'color' && colors(e.color, 'Couleur du texte', <Swatch color={null} label="Automatique" on={!e.color} onClick={() => onPut({ color: undefined })} />, (color) => onPut({ color }))}
      {panel === 'fill' &&
        (e.kind === 'note' ? (
          <Row label="Couleur de la note">
            {(Object.keys(NOTE_COLORS) as (keyof typeof NOTE_COLORS)[]).map((c) => (
              <Swatch key={c} square color={NOTE_COLORS[c]} label={NOTE_NAMES[c]} on={e.fill === c} onClick={() => onPut({ fill: c })} />
            ))}
          </Row>
        ) : (
          colors(e.fill, 'Couleur', <Swatch color={null} label="Sans fond" on={e.fill === 'none'} onClick={() => onPut({ fill: 'none', stroke: e.stroke ?? 'ink' })} />, (fill) => onPut({ fill }))
        ))}
      {panel === 'stroke' && colors(e.stroke, line ? 'Couleur' : 'Contour', line ? null : <Swatch color={null} label="Sans contour" on={!e.stroke} onClick={() => onPut({ stroke: undefined })} />, (stroke) => onPut({ stroke }))}
      {panel === 'shape' && (
        <Row label="Forme">
          {SHEET_SHAPES.map((s) => (
            <Tool key={s} icon={SHAPES[s].icon} label={SHAPES[s].name} on={e.shape === s} onClick={() => onPut(s === 'line' ? { shape: s, h: 4, stroke: e.stroke ?? 'ink' } : { shape: s, ...(line ? { h: e.w } : {}) })} />
          ))}
        </Row>
      )}
      {panel === 'place' && (
        <Row label="Placer">
          <Tool icon={BringToFront} label="Devant" onClick={() => onOrder(1)}>
            <span className="max-md:hidden">Devant</span>
          </Tool>
          <Tool icon={SendToBack} label="Derrière" onClick={() => onOrder(-1)}>
            <span className="max-md:hidden">Derrière</span>
          </Tool>
          <Gap />
          {PLACES.map(([to, label, icon]) => (
            <Tool key={to} icon={icon} label={label} onClick={() => onAlign(to)} />
          ))}
        </Row>
      )}
      {panel === 'crop' && (
        <Row label="Cadrage">
          <Slide label="Zoom" min={1} max={4} value={e.zoom ?? 1} onChange={(zoom) => onPut({ zoom })} />
          <Slide label="Gauche, droite" min={0} max={1} value={e.cx ?? 0.5} onChange={(cx) => onPut({ cx })} />
          <Slide label="Haut, bas" min={0} max={1} value={e.cy ?? 0.5} onChange={(cy) => onPut({ cy })} />
        </Row>
      )}
      {panel === 'picture' && <Pictures object={object} onScan={() => onPanel('scan')} onChoose={(p) => (onPut({ ...p, cx: undefined, cy: undefined, zoom: undefined }), onPanel(null))} />}
      {panel === 'scan' && (
        <Suspense fallback={null}>
          <Scanner
            onClose={() => onPanel('picture')}
            onDone={async (file, written) => {
              const picture = await addPicture(file);
              // A page is seen whole: an empty frame takes its shape. One that had a picture stays as it was drawn.
              onPut({ ...picture, object: undefined, cx: undefined, cy: undefined, zoom: undefined, ...(e.hash ? {} : frameFor({ x: e.x, y: e.y, w: e.w, h: e.h ?? e.w, turn: e.turn }, picture.ratio)) });
              // Read while one goes on: the search finds the page by what is written on it.
              if (written) void readPicture(db, object, { id: e.id, hash: picture.hash });
              onPanel(null);
            }}
          />
        </Suspense>
      )}

      {panel === 'words' && e.hash && <PictureText key={`${e.id} ${e.hash}`} text={readIn(e) ?? ''} hash={e.hash} onRead={(again) => void readPicture(db, object, e, again)} onText={(text) => onPut({ reading: text.trim() ? { of: e.hash!, text } : undefined })} />}

      <div className="flex items-center max-md:flex-col max-md:items-stretch">
        <div className="flex items-center gap-0.5 max-md:justify-between">
          {writes && (
            <>
              <Tool label="Écriture" on={panel === 'font'} onClick={toggle('font')}>
                <span className="text-[18px]" style={{ fontFamily: FONTS[e.font ?? 'plain'].family }}>
                  Aa
                </span>
              </Tool>
              <span className="flex items-center rounded-[14px] bg-well" role="group" aria-label="Taille du texte">
                <Tool icon={Minus} label="Plus petit" onClick={() => onPut({ size: bigger(size, -1) })} />
                <span className="min-w-6 text-center font-medium tabular-nums">{String(size).replace('.', ',')}</span>
                <Tool icon={Plus} label="Plus grand" onClick={() => onPut({ size: bigger(size, 1) })} />
              </span>
              <Tool icon={Bold} label="Gras" on={Boolean(e.bold)} onClick={() => onPut({ bold: e.bold ? undefined : true })} />
              <span className="contents max-md:hidden">
                <Tool icon={Italic} label="Italique" on={Boolean(e.italic)} onClick={() => onPut({ italic: e.italic ? undefined : true })} />
              </span>
              {e.kind === 'checklist' ? (
                <Tool icon={e.marks === 'number' ? ListOrdered : ListChecks} label={e.marks === 'number' ? 'Étapes numérotées' : 'Cases à cocher'} onClick={() => onPut({ marks: e.marks === 'number' ? 'box' : 'number' })} />
              ) : (
                <Tool icon={ALIGN_ICONS[align]} label="Aligner le texte" onClick={() => onPut({ align: NEXT_ALIGN[align] })} />
              )}
              <Tool label="Couleur du texte" on={panel === 'color'} onClick={toggle('color')}>
                {dot(ink)}
              </Tool>
            </>
          )}
          {e.kind === 'picture' && (
            <>
              <Tool icon={ImageUp} label="Choisir l’image" on={panel === 'picture'} onClick={toggle('picture')}>
                {e.hash ? 'Changer' : 'Choisir'}
              </Tool>
              {e.hash && (
                <Tool icon={ZoomIn} label="Cadrer" on={panel === 'crop'} onClick={toggle('crop')}>
                  Cadrer
                </Tool>
              )}
              {e.hash && (
                <Tool icon={ScanText} label="Texte de l’image" on={panel === 'words'} onClick={toggle('words')}>
                  Texte
                </Tool>
              )}
              <Tool icon={Squircle} label="Coins arrondis" on={Boolean(e.round)} onClick={() => onPut({ round: e.round ? undefined : 3 })}>
                Coins
              </Tool>
            </>
          )}
        </div>
        <Gap />
        <div className="flex items-center gap-0.5 max-md:justify-between">
          {(e.kind === 'shape' || e.kind === 'note') && (
            <>
              {e.kind === 'shape' && <Tool icon={SHAPES[e.shape ?? 'rectangle'].icon} label="Forme" on={panel === 'shape'} onClick={toggle('shape')} />}
              {!line && (
                <Tool icon={PaintBucket} label="Fond" on={panel === 'fill'} onClick={toggle('fill')} />
              )}
              {e.kind === 'shape' && <Tool icon={Scaling} label={line ? 'Couleur' : 'Contour'} on={panel === 'stroke'} onClick={toggle('stroke')} />}
              <Gap />
            </>
          )}
          <Tool icon={BringToFront} label="Placer" on={panel === 'place'} onClick={toggle('place')}>
            Placer
          </Tool>
          <Tool icon={CopyPlus} label="Dupliquer" onClick={onDuplicate}>
            <span className={e.kind === 'shape' ? 'max-md:hidden' : ''}>Dupliquer</span>
          </Tool>
          <Tool icon={Trash2} label="Supprimer" onClick={onRemove} />
        </div>
      </div>
    </div>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div role="group" aria-label={label} className="animate-fade-in mb-1.5 flex items-center gap-0.5 overflow-x-auto border-b border-line pb-1.5 [scrollbar-width:none] md:justify-center">
      {children}
    </div>
  );
}

function Slide({ label, min, max, value, onChange }: { label: string; min: number; max: number; value: number; onChange(v: number): void }) {
  return (
    <label className="flex min-w-0 flex-1 flex-col gap-1 px-2.5 py-1 text-[12.5px] text-ink-muted md:min-w-36">
      {label}
      <input type="range" min={min} max={max} step={0.01} value={value} onChange={(ev) => onChange(Number(ev.target.value))} className="accent-(--color-amber)" />
    </label>
  );
}

const NOT_READ: Record<Exclude<ReadingState, 'reading'>, string> = {
  nothing: 'Rien de lisible dans cette image. L’écriture à la main ne se lit pas.',
  away: 'Il faut être en ligne une première fois pour lire le texte d’une image.',
  failed: 'Cette image n’a pas pu être lue.',
};
/** What is written in the picture (decision 0055): for the search, to copy, and to put right. */
function PictureText({ text, hash, onRead, onText }: { text: string; hash: string; onRead(again: boolean): void; onText(text: string): void }) {
  const state = useReadingState(hash);
  const { draft, change, leave } = useDraft(text, onText);
  const [copied, setCopied] = useState(false);
  const read = useRef(onRead);
  read.current = onRead;
  // Asked for: that is what one came for.
  useLayoutEffect(() => read.current(false), []);
  const small = 'flex h-11 items-center gap-2 rounded-[14px] px-3.5 font-medium text-ink-muted hover:bg-ink/[0.07] hover:text-ink disabled:opacity-50';
  return (
    <div role="group" aria-label="Texte de l’image" className="animate-fade-in mb-1.5 border-b border-line pb-1.5 md:w-0 md:min-w-full">
      {text ? (
        <textarea aria-label="Texte lu dans l’image" value={draft} onChange={(ev) => change(ev.target.value)} onBlur={leave} rows={7} spellCheck={false} className="block w-full resize-none rounded-[14px] bg-well px-3.5 py-3 leading-relaxed outline-none focus-visible:ring-2 focus-visible:ring-amber" />
      ) : (
        <p role="status" className="flex min-h-24 items-center justify-center gap-2 px-4 text-center text-balance text-ink-muted">
          {state === 'reading' ? (
            <>
              <LoaderCircle size={16} className="shrink-0 animate-spin" /> Lecture du texte…
            </>
          ) : (
            (state && NOT_READ[state]) || 'Aucun texte.'
          )}
        </p>
      )}
      <div className="mt-1.5 flex items-center gap-1">
        {text && (
          <button type="button" onClick={() => void navigator.clipboard.writeText(draft).then(() => setCopied(true), () => undefined)} className={small}>
            <Copy size={16} /> {copied ? 'Copié' : 'Copier'}
          </button>
        )}
        <button type="button" disabled={state === 'reading'} onClick={() => onRead(true)} className={small}>
          {state === 'reading' && text ? <LoaderCircle size={16} className="animate-spin" /> : <RefreshCw size={16} />} Relire
        </button>
        {text && <span className="ml-auto pr-2 text-right text-[12.5px] text-ink-muted">La recherche trouve la page par ce texte.</span>}
      </div>
    </div>
  );
}

/** From the device, or one of the pictures the alvéole has already: that one is not copied. */
function Pictures({ object, onScan, onChoose }: { object: AlvObject; onScan(): void; onChoose(p: Partial<SheetElement>): void }) {
  const input = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);
  const there = useObjects(object.spaceId).filter((o) => fileOf(o)?.kind === 'image' && !coverOf(o));
  const add = async (file: File | undefined) => {
    if (!file) return;
    try {
      onChoose({ ...(await addPicture(file)), object: undefined });
    } catch {
      setError('Cette image n’a pas pu être lue.');
    }
  };
  return (
    <Row label="Images">
      <button type="button" onClick={() => input.current?.click()} className="btn-amber flex h-14 shrink-0 items-center gap-2 rounded-[14px] px-4 font-semibold">
        <ImageUp size={17} /> Depuis l’appareil
      </button>
      <button type="button" onClick={onScan} title="Une page ou une photo papier, redressée et éclaircie" className="ml-1.5 flex h-14 shrink-0 items-center gap-2 rounded-[14px] bg-well px-4 font-semibold hover:text-amber">
        <ScanLine size={17} /> Scanner
      </button>
      <input ref={input} type="file" accept="image/*" hidden onChange={(ev) => void add(ev.target.files?.[0])} />
      {error && <span className="px-3 text-danger">{error}</span>}
      {there.map((o) => (
        <button
          key={o.id}
          type="button"
          aria-label={o.title}
          title={o.title}
          onClick={(ev) => {
            const img = ev.currentTarget.querySelector('img');
            onChoose({ hash: fileOf(o)!.hash, object: o.id, ratio: img ? img.naturalWidth / img.naturalHeight : 1 });
          }}
          className="relative ml-1.5 size-14 shrink-0 overflow-hidden rounded-[12px] bg-well"
        >
          <FileThumb object={o} className="absolute inset-0 size-full" />
        </button>
      ))}
    </Row>
  );
}
