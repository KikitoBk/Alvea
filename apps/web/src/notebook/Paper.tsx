import { HEXAGON, PAPERS, SHEET, SHEET_COLORS, flows, inkOn, keptPlace, noteColor, pictureIn, rankBetween, readIn, shapeColor, thumbKey, thumbPath, type Frame, type Id, type Sheet, type SheetElement, type SheetItem } from '@alvea/model';
import { Check, ImageOff, ImagePlus } from 'lucide-react';
import { memo, useEffect, useRef, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react';
import { useBlob, useBlobUrl } from '../data/files';
import { FONTS } from './fonts';
import { PageInk } from './PageInk';
import './sheet.css';

/** A millimetre in the browser's own pixels: the page is always laid out at this size, then brought to that of the screen. */
export const MM = 96 / 25.4;

export interface PaperHands {
  /** The text being written: an element, by its id. */
  writing?: string | null;
  /** Where things are while they are carried, before it is written down. */
  held?: ReadonlyMap<string, Frame> | null;
  onText?(id: string, text: string): void;
  onTitle?(text: string): void;
  onItems?(id: string, items: SheetItem[]): void;
  onTick?(id: string, item: string, done: boolean): void;
  /** What is where, to measure it. */
  register?(id: string, el: HTMLElement | null): void;
}

/**
 * A page as it is: small in a notebook, large to be read or changed. `width` in
 * pixels. `bare`: without the marks of what is still to be filled in.
 */
export const Paper = memo(function Paper({ sheet, title, spaceId, kept, width, small = false, bare = false, page, hands = {} }: { sheet: Sheet; title: string; spaceId: Id; /** Which of its pictures are in a repository (`keptPlaces`). */ kept?: unknown; width: number; small?: boolean; bare?: boolean; /** Whose page it is, for what is drawn on it by hand (decision 0058). */ page?: Id; hands?: PaperHands }) {
  const ground = PAPERS[sheet.paper];
  // What is drawn on a picture goes with it while one carries it.
  const held = hands.held?.size ? sheet.elements.map((e) => (hands.held!.has(e.id) ? { ...e, ...hands.held!.get(e.id) } : e)) : sheet.elements;
  return (
    <div className="sheet" style={{ width, height: (width * SHEET.height) / SHEET.width, background: ground }}>
      <div className="sheet-body" style={{ width: SHEET.width * MM, height: SHEET.height * MM, transform: `scale(${width / (SHEET.width * MM)})`, color: inkOn(ground) }}>
        {held.map((e) => (
          <Element key={e.id} e={e} ground={ground} title={title} spaceId={spaceId} kept={kept} small={small} bare={bare} hands={hands} />
        ))}
        {page && <PageInk page={page} elements={held} ground={ground} small={small} />}
      </div>
    </div>
  );
});

function Element({ e, ground, title, spaceId, kept, small, bare, hands }: { e: SheetElement; ground: string; title: string; spaceId: Id; kept: unknown; small: boolean; bare: boolean; hands: PaperHands }) {
  const font = FONTS[e.font ?? 'plain'];
  const behind = e.kind === 'note' ? noteColor(e.fill) : e.kind === 'shape' && e.shape !== 'line' ? shapeColor(e.fill) : null;
  const style: CSSProperties = {
    left: `${e.x}mm`,
    top: `${e.y}mm`,
    width: `${e.w}mm`,
    height: flows(e) ? undefined : `${e.h}mm`,
    transform: e.turn ? `rotate(${e.turn}deg)` : undefined,
    fontFamily: font.family,
    fontSize: `${e.size ?? 11}pt`,
    lineHeight: font.line,
    fontWeight: e.bold ? 700 : 400,
    fontStyle: e.italic ? 'italic' : undefined,
    textAlign: e.align,
    color: e.color ? SHEET_COLORS[e.color] : behind ? inkOn(behind) : undefined,
  };
  const writing = hands.writing === e.id;
  const text = e.bind === 'title' ? title : (e.text ?? '');
  const write = e.bind === 'title' ? hands.onTitle : hands.onText && ((t: string) => hands.onText!(e.id, t));
  const words = (hint: string) => <Words text={text} hint={bare ? '' : hint} writing={writing} onText={write} />;
  let inside: ReactNode;
  if (e.kind === 'text') inside = words(e.bind === 'title' ? 'Titre' : 'Texte');
  else if (e.kind === 'note') inside = <NotePaper color={noteColor(e.fill)}>{words('Note')}</NotePaper>;
  else if (e.kind === 'shape') inside = <Shape e={e}>{(text || writing) && words('')}</Shape>;
  else if (e.kind === 'picture') inside = <Picture e={e} spaceId={spaceId} kept={kept} small={small} bare={bare} />;
  else inside = <Checklist e={e} writing={writing} bare={bare} ground={ground} hands={hands} />;
  return (
    <div ref={(el) => hands.register?.(e.id, el)} data-element={e.id} data-kind={e.kind} data-light={(behind && inkOn(behind) === SHEET_COLORS.ink) || undefined} className="sheet-element" style={style}>
      {inside}
    </div>
  );
}

/** Text one reads, and writes in place: the same box, so that nothing moves when one starts. */
function Words({ text, hint, writing, onText, onKey, focus = true }: { text: string; hint: string; writing: boolean; onText?: (text: string) => void; onKey?(e: KeyboardEvent<HTMLElement>): void; focus?: boolean }) {
  const el = useRef<HTMLDivElement>(null);
  const start = useRef(text);
  if (!writing) start.current = text;
  // Only as one starts to write: later, the caret is where one put it.
  const first = useRef(focus);
  first.current = focus;
  useEffect(() => {
    if (!writing || !first.current || !el.current) return;
    el.current.focus({ preventScroll: true });
    const all = document.createRange();
    all.selectNodeContents(el.current);
    all.collapse(false);
    window.getSelection()?.removeAllRanges();
    window.getSelection()?.addRange(all);
  }, [writing]);
  if (!writing)
    return (
      <div className="sheet-words">
        {text || <span className="sheet-hint">{hint}</span>}
        {/* A line that is only begun counts, as when one writes. */}
        {text.endsWith('\n') && '\u200b'}
      </div>
    );
  return (
    <div
      ref={el}
      className="sheet-words sheet-writing"
      contentEditable="plaintext-only"
      suppressContentEditableWarning
      role="textbox"
      aria-multiline
      aria-label={hint || 'Texte'}
      data-hint={hint}
      onInput={(ev) => onText?.((ev.currentTarget.textContent ?? '').replace(/\u200b/g, ''))}
      onKeyDown={onKey}
    >
      {start.current}
    </div>
  );
}

/** A square of coloured paper, one corner folded. */
function NotePaper({ color, children }: { color: string; children: ReactNode }) {
  return (
    <div className="sheet-note" style={{ '--note-paper': color } as CSSProperties}>
      <span aria-hidden />
      {children}
    </div>
  );
}

function Shape({ e, children }: { e: SheetElement; children: ReactNode }) {
  const [w, h] = [e.w * MM, (e.h ?? 1) * MM];
  const paint = { fill: shapeColor(e.fill) ?? 'none', stroke: e.stroke ? SHEET_COLORS[e.stroke] : 'none', strokeWidth: e.stroke ? 2 : 0 };
  const inset = e.stroke ? 1 : 0;
  const box = { x: inset, y: inset, width: Math.max(0, w - 2 * inset), height: Math.max(0, h - 2 * inset) };
  return (
    <div className="sheet-shape">
      <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} aria-hidden>
        {e.shape === 'ellipse' ? (
          <ellipse cx={w / 2} cy={h / 2} rx={box.width / 2} ry={box.height / 2} {...paint} />
        ) : e.shape === 'hexagon' ? (
          <polygon points={HEXAGON.map(([u, v]) => `${box.x + u * box.width},${box.y + v * box.height}`).join(' ')} strokeLinejoin="round" {...paint} />
        ) : e.shape === 'line' ? (
          <line x1={0} x2={w} y1={h / 2} y2={h / 2} stroke={SHEET_COLORS[e.stroke ?? 'ink']} strokeWidth={2.4} strokeLinecap="round" />
        ) : (
          <rect {...box} rx={e.shape === 'round' ? Math.min(w, h) / 2 : 0} {...paint} />
        )}
      </svg>
      {children}
    </div>
  );
}

function Picture({ e, spaceId, kept, small, bare }: { e: SheetElement; spaceId: Id; kept: unknown; small: boolean; bare: boolean }) {
  const place = e.hash ? keptPlace(kept, e.hash) : null;
  // Seen small, the small one is enough; the large one takes its place when it is there.
  const thumb = useBlobUrl(useBlob(spaceId, e.hash ? thumbKey(e.hash) : null, { quiet: true, place: place && { ...place, path: thumbPath(e.hash!) } }).blob);
  const { blob, error } = useBlob(spaceId, small ? null : (e.hash ?? null), { place });
  const whole = useBlobUrl(blob);
  const url = whole ?? thumb;
  const seen = pictureIn(e);
  if (!e.hash)
    return bare ? null : (
      <div className="sheet-empty-picture" style={{ borderRadius: `${e.round ?? 0}mm` }}>
        <ImagePlus size={Math.min(34, (e.h ?? 30) * MM * 0.3)} strokeWidth={1.5} />
        {(e.h ?? 0) > 34 && 'Ajouter une image'}
      </div>
    );
  return (
    <div className="sheet-picture" style={{ borderRadius: `${e.round ?? 0}mm` }}>
      {!url && error && (
        <div className="sheet-empty-picture">
          <ImageOff size={Math.min(30, (e.h ?? 30) * MM * 0.3)} strokeWidth={1.5} />
          {(e.h ?? 0) > 34 && e.w > 50 && <p>{error}</p>}
        </div>
      )}
      {url && <img src={url} alt="" aria-label={readIn(e)} draggable={false} decoding="async" style={{ width: `${seen.w * 100}%`, height: `${seen.h * 100}%`, left: `${seen.left * 100}%`, top: `${seen.top * 100}%` }} />}
    </div>
  );
}

const newId = () => crypto.randomUUID().slice(0, 13);
/** Boxes to tick, or numbered steps: what is done is ticked the same way. */
function Checklist({ e, writing, bare, ground, hands }: { e: SheetElement; writing: boolean; bare: boolean; ground: string; hands: PaperHands }) {
  const items = e.items ?? [];
  const list = useRef<HTMLUListElement>(null);
  const goTo = useRef<string | null>(null);
  // A line just added, or the one before the line just taken out, is written next.
  useEffect(() => {
    if (!goTo.current) return;
    const words = list.current?.querySelector<HTMLElement>(`[data-item="${goTo.current}"] [contenteditable]`);
    if (!words) return;
    goTo.current = null;
    words.focus({ preventScroll: true });
    window.getSelection()?.selectAllChildren(words);
    window.getSelection()?.collapseToEnd();
  });
  const onKey = (i: number) => (ev: KeyboardEvent<HTMLElement>) => {
    const item = items[i]!;
    if (ev.key === 'Enter') {
      ev.preventDefault();
      const id = newId();
      goTo.current = id;
      hands.onItems?.(e.id, [...items, { id, text: '', done: false, z: rankBetween(item.z, items[i + 1]?.z ?? null) }]);
    } else if (ev.key === 'Backspace' && !ev.currentTarget.textContent && items.length > 1) {
      ev.preventDefault();
      goTo.current = (items[i - 1] ?? items[i + 1])!.id;
      hands.onItems?.(e.id, items.filter((x) => x !== item));
    }
  };
  return (
    <ul ref={list} className="sheet-list" data-marks={e.marks ?? 'box'} style={{ '--ground': ground } as CSSProperties}>
      {items.map((item, i) => {
        const mark = item.done ? <Check strokeWidth={3.4} /> : e.marks === 'number' ? i + 1 : null;
        return (
          <li key={item.id} data-item={item.id} data-done={item.done || undefined}>
            {hands.onTick ? (
              <button type="button" role="checkbox" aria-checked={item.done} aria-label={item.text || `Ligne ${i + 1}`} onClick={() => hands.onTick!(e.id, item.id, !item.done)}>
                {mark}
              </button>
            ) : (
              <span className="sheet-mark">{mark}</span>
            )}
            <Words
              text={item.text}
              hint={bare ? '' : e.marks === 'number' ? 'Étape' : 'Une ligne'}
              writing={writing}
              focus={i === 0 && goTo.current === null}
              onText={(text) => hands.onItems?.(e.id, items.map((x) => (x === item ? { ...x, text } : x)))}
              onKey={onKey(i)}
            />
          </li>
        );
      })}
    </ul>
  );
}
