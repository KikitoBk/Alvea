import { PDFDocument, PDFName, type PDFFont, type PDFImage, type PDFPage } from '@cantoo/pdf-lib';
import { HEXAGON, KEPT_AT, PAPERS, SHEET, SHEET_COLORS, keptPlace, noteColor, pictureIn, readSheetBlocks, shapeColor, thumbKey, thumbPath, type AlvObject, type Id, type Sheet, type SheetElement, type SheetFont } from '@alvea/model';
import bricolage400 from '@fontsource/bricolage-grotesque/files/bricolage-grotesque-latin-400-normal.woff?url';
import bricolage700 from '@fontsource/bricolage-grotesque/files/bricolage-grotesque-latin-700-normal.woff?url';
import caveat400 from '@fontsource/caveat/files/caveat-latin-400-normal.woff?url';
import caveat700 from '@fontsource/caveat/files/caveat-latin-700-normal.woff?url';
import instrument400i from '@fontsource/instrument-sans/files/instrument-sans-latin-400-italic.woff?url';
import instrument400 from '@fontsource/instrument-sans/files/instrument-sans-latin-400-normal.woff?url';
import instrument700 from '@fontsource/instrument-sans/files/instrument-sans-latin-700-normal.woff?url';
import newsreader400i from '@fontsource/newsreader/files/newsreader-latin-400-italic.woff?url';
import newsreader400 from '@fontsource/newsreader/files/newsreader-latin-400-normal.woff?url';
import newsreader700 from '@fontsource/newsreader/files/newsreader-latin-700-normal.woff?url';
import { MARKER_OPACITY, inkColor, onPicture, outlinePath, seenOnPicture, type Drawn as Line, type Place } from '@alvea/model/ink';
import { create, registerFormat, type Font } from 'fontkit/core';
import { WOFFFont } from 'fontkit/formats/WOFFFont';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { loadBlob } from '../data/files';
import { FONTS } from './fonts';
import { autoOn } from './PageInk';
import { MM, Paper } from './Paper';

/**
 * Pages as a PDF, A5, to print or to give (decision 0051). Made on the device.
 * The page is laid out by the browser, out of sight, as on the screen; each
 * word is then written where it fell, so that a line ends at the same word.
 * Loaded when one asks for a PDF.
 */

registerFormat(WOFFFont);

/** Without an italic of its own, the letters are slanted, as browsers do. */
const FACES: Record<SheetFont, { 400: string; 700: string; italic?: string }> = {
  plain: { 400: instrument400, 700: instrument700, italic: instrument400i },
  title: { 400: bricolage400, 700: bricolage700 },
  serif: { 400: newsreader400, 700: newsreader700, italic: newsreader400i },
  hand: { 400: caveat400, 700: caveat700 },
};
/** Of a photo, what one sees on paper. */
const DOTS_PER_MM = 300 / 25.4;
/** From the browser's pixels to the points of a PDF. */
const POINT = 72 / 96;

export interface MadePdf {
  blob: Blob;
  /** Pictures that are neither here nor online, or only small. */
  missing: number;
}

export async function makePdf(pages: readonly AlvObject[], { title, inkOf, onPage }: { title: string; /** What is drawn by hand on a page. */ inkOf(page: Id): Promise<readonly Line[]>; onPage?(done: number): void }): Promise<MadePdf> {
  const doc = await PDFDocument.create();
  doc.setTitle(title, { showInWindowTitleBar: true });
  doc.setLanguage('fr-FR');
  doc.setCreator('Alvéa');
  doc.setProducer('Alvéa');
  const press = new Press(doc);
  const host = document.createElement('div');
  host.inert = true;
  host.style.cssText = 'position:fixed;left:-9999px;top:0;visibility:hidden;contain:layout';
  document.body.append(host);
  const root = createRoot(host);
  try {
    for (const [i, page] of pages.entries()) {
      const sheet = readSheetBlocks(page.content);
      // Words are measured upright, and turned with their element once written.
      const upright = { ...sheet, elements: sheet.elements.filter((e) => e.kind !== 'picture').map((e) => ({ ...e, turn: undefined })) };
      await Promise.all(facesOf(sheet.elements).map((f) => document.fonts.load(f)));
      flushSync(() => root.render(<Paper sheet={upright} title={page.title} spaceId={page.spaceId} width={SHEET.width * MM} bare />));
      const out = press.page(PAPERS[sheet.paper]);
      for (const e of sheet.elements) await out.element(e, host.querySelector<HTMLElement>(`[data-element="${CSS.escape(e.id)}"]`), page);
      out.lines(await inkOf(page.id), sheet);
      out.done();
      onPage?.(i + 1);
      // The page one looks at goes on answering.
      await new Promise((r) => setTimeout(r));
    }
  } finally {
    root.unmount();
    host.remove();
  }
  return { blob: new Blob([(await doc.save()) as Uint8Array<ArrayBuffer>], { type: 'application/pdf' }), missing: press.missing };
}

/** The faces a page needs, for the browser to have them before it lays it out. */
function facesOf(elements: readonly SheetElement[]): string[] {
  const out = new Set<string>();
  for (const e of elements) if (e.kind !== 'picture') for (const weight of e.bold || e.kind === 'checklist' ? [400, 700] : [400]) out.add(`${e.italic ? 'italic ' : ''}${weight} 16px ${FONTS[e.font ?? 'plain'].family}`);
  return [...out];
}

// ---------------------------------------------------------------------------

type Rgb = readonly [number, number, number];
type Paint = { rgb: Rgb; alpha: number };
interface Face {
  kit: Font;
  font: PDFFont;
  key: string;
}
interface Look {
  face: Face;
  size: number;
  /** Where its letters stand, from the top of their line. */
  ascent: number;
  /** Bold or slanted letters the face does not have. */
  heavier: boolean;
  slant: number;
  /** For what the face cannot write. */
  css: string;
}

const n = (v: number) => String(Math.round(v * 1000) / 1000 + 0);
const hex = (color: string): Rgb => [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16) / 255) as unknown as Rgb;
/** A colour as the browser says it. */
function read(css: string): Paint {
  const v = (css.match(/-?[\d.]+(?:e-?\d+)?/g) ?? []).map(Number);
  const k = css.startsWith('rgb') ? 255 : 1;
  return { rgb: [(v[0] ?? 0) / k, (v[1] ?? 0) / k, (v[2] ?? 0) / k], alpha: v[3] ?? 1 };
}

/** What several pages share: typefaces, pictures, degrees of transparency. */
class Press {
  missing = 0;
  private readonly faces = new Map<string, Promise<Face>>();
  private readonly images = new Map<string, Promise<{ image: PDFImage; key: string } | null>>();
  private readonly looks = new Map<string, Promise<Look>>();
  private readonly doc: PDFDocument;
  constructor(doc: PDFDocument) {
    this.doc = doc;
  }

  page(ground: string): Drawn {
    const page = this.doc.addPage([(SHEET.width * 72) / 25.4, (SHEET.height * 72) / 25.4]);
    return new Drawn(this, this.doc, page, ground);
  }

  look(font: SheetFont, css: CSSStyleDeclaration): Promise<Look> {
    const size = parseFloat(css.fontSize);
    const bold = Number(css.fontWeight) >= 600;
    const italic = css.fontStyle === 'italic';
    const key = `${font} ${size} ${bold} ${italic}`;
    const known = this.looks.get(key);
    if (known) return known;
    const own = italic ? FACES[font].italic : undefined;
    const short = `${italic ? 'italic ' : ''}${bold ? 700 : 400} `;
    const look = this.face(own ?? FACES[font][bold ? 700 : 400]).then((face) => ({
      face,
      size,
      ascent: ascentOf(short + `${size}px ${FONTS[font].family}`),
      heavier: bold && own !== undefined,
      slant: italic && !own ? 0.25 : 0,
      css: `${short}SIZEpx ${FONTS[font].family}`,
    }));
    this.looks.set(key, look);
    return look;
  }

  private face(url: string): Promise<Face> {
    let face = this.faces.get(url);
    if (!face) {
      const key = `F${this.faces.size + 1}`;
      face = (async () => {
        const res = await fetch(url);
        if (!res.ok) throw new Error('une police de caractères n’a pas pu être lue');
        const bytes = new Uint8Array(await res.arrayBuffer());
        const kit = create(bytes) as Font; // one face in a file
        // The same reading of the face places the letters and keeps those used.
        this.doc.registerFontkit({ create: () => kit } as unknown as Parameters<PDFDocument['registerFontkit']>[0]);
        // Six letters before its name: only some of its letters are there.
        const customName = `ALVEA${String.fromCharCode(64 + Number(key.slice(1)))}+${kit.postscriptName ?? key}`;
        return { kit, font: await this.doc.embedFont(bytes, { subset: true, customName }), key };
      })();
      this.faces.set(url, face);
    }
    return face;
  }

  /** A picture drawn once, kept once. */
  image(name: string, draw: () => Promise<HTMLCanvasElement | null>): Promise<{ image: PDFImage; key: string } | null> {
    let image = this.images.get(name);
    if (!image) {
      const key = `I${this.images.size + 1}`;
      image = draw().then(async (canvas) => canvas && { image: await embed(this.doc, canvas), key });
      this.images.set(name, image);
    }
    return image;
  }
}

/** One page being written: lengths are the browser's pixels, from the top left corner. */
class Drawn {
  private readonly ops: string[] = [];
  private readonly press: Press;
  private readonly doc: PDFDocument;
  private readonly sheet: PDFPage;
  constructor(press: Press, doc: PDFDocument, sheet: PDFPage, ground: string) {
    this.press = press;
    this.doc = doc;
    this.sheet = sheet;
    this.add('q', `${n(POINT)} 0 0 ${n(-POINT)} 0 ${n(sheet.getHeight())} cm`);
    this.fill(hex(ground), 1, rounded(0, 0, SHEET.width * MM, SHEET.height * MM, 0, 0));
  }
  private add(...ops: string[]) {
    this.ops.push(...ops);
  }
  done() {
    this.add('Q');
    const { context } = this.doc;
    this.sheet.node.addContentStream(context.register(context.flateStream(this.ops.join('\n'))));
  }

  /** `el`: the same, laid out. Pictures need none. */
  async element(e: SheetElement, el: HTMLElement | null, page: AlvObject) {
    const turn = ((e.turn ?? 0) * Math.PI) / 180;
    const [cos, sin] = [Math.cos(turn), Math.sin(turn)];
    this.add('q', `${[cos, sin, -sin, cos].map((v) => v.toFixed(6)).join(' ')} ${n(e.x * MM)} ${n(e.y * MM)} cm`);
    const [w, h] = [e.w * MM, (e.h ?? 0) * MM];
    if (e.kind === 'picture') await this.picture(e, w, h, page);
    else if (el) {
      if (e.kind === 'shape') this.shape(e, w, h);
      else if (e.kind === 'note') this.note(noteColor(e.fill), w, h);
      else if (e.kind === 'checklist') this.marks(e, el);
      await this.words(e.font ?? 'plain', el);
    }
    this.add('Q');
  }

  /** What is drawn by hand, as shapes: sharp at any size. The same order as on the screen, highlighters under the writing. */
  lines(all: readonly Line[], sheet: Sheet) {
    const by = (on: string | null, at: Place, lines: readonly Line[]) => {
      if (lines.length === 0) return;
      const turn = (at.turn * Math.PI) / 180;
      const k = at.k * MM;
      this.add('q', `${[k * Math.cos(turn), k * Math.sin(turn), -k * Math.sin(turn), k * Math.cos(turn)].map((v) => v.toFixed(6)).join(' ')} ${n(at.x * MM)} ${n(at.y * MM)} cm`);
      const auto = autoOn(PAPERS[sheet.paper], on);
      for (const marker of [true, false]) {
        const some = lines.filter((l) => (l.tool === 'marker') === marker);
        if (some.length === 0) continue;
        this.add('q');
        if (marker) {
          const key = PDFName.of('Marker');
          this.sheet.node.setExtGState(key, this.doc.context.obj({ Type: 'ExtGState', ca: MARKER_OPACITY, BM: 'Multiply' }));
          this.add('/Marker gs');
        }
        for (const l of some) this.add(`${hex(inkColor(l.color, auto)).map(n).join(' ')} rg ${outlinePath(l).replace(/[ML](\S+) ([^LMz\s]+)/g, (step, x: string, y: string) => `${x} ${y} ${step[0] === 'M' ? 'm' : 'l'} `).replaceAll('z', 'h ')}f`);
        this.add('Q');
      }
      this.add('Q');
    };
    by(null, { x: 0, y: 0, k: 1, turn: 0 }, all.filter((l) => l.on === null));
    for (const e of sheet.elements) if (e.kind === 'picture') by(e.id, onPicture(e), all.filter((l) => l.on === e.id && seenOnPicture(l, e)));
  }

  // -- What is behind the words

  private shape(e: SheetElement, w: number, h: number) {
    if (e.shape === 'line') return this.stroke(hex(SHEET_COLORS[e.stroke ?? 'ink']), 1, 2.4, `0 ${n(h / 2)} m ${n(w)} ${n(h / 2)} l`);
    const inset = e.stroke ? 1 : 0;
    const [bw, bh] = [Math.max(0, w - 2 * inset), Math.max(0, h - 2 * inset)];
    const round = Math.min(w, h) / 2;
    const path =
      e.shape === 'hexagon'
        ? `${HEXAGON.map(([u, v], i) => `${n(inset + u * bw)} ${n(inset + v * bh)} ${i ? 'l' : 'm'}`).join(' ')} h`
        : e.shape === 'ellipse'
          ? rounded(inset, inset, bw, bh, bw / 2, bh / 2)
          : e.shape === 'round'
            ? rounded(inset, inset, bw, bh, Math.min(round, bw / 2), Math.min(round, bh / 2))
            : rounded(inset, inset, bw, bh, 0, 0);
    const fill = shapeColor(e.fill);
    if (fill) this.fill(hex(fill), 1, path);
    if (e.stroke) this.stroke(hex(SHEET_COLORS[e.stroke]), 1, 2, path);
  }

  /** A square of coloured paper, one corner folded: what is written stays on it. */
  private note(color: string, w: number, h: number) {
    const fold = 5 * MM;
    this.add(`${rounded(0, 0, w, h, 0, 0)} W n`);
    this.fill(hex(color), 1, `0 0 m ${n(w)} 0 l ${n(w)} ${n(h - fold)} l ${n(w - fold)} ${n(h)} l 0 ${n(h)} l h`);
    const [paper, shade] = [hex(color), hex('#6b3a10')];
    this.fill(paper.map((v, i) => 0.78 * v + 0.22 * shade[i]!) as unknown as Rgb, 1, `${n(w - fold)} ${n(h - fold)} m ${n(w)} ${n(h - fold)} l ${n(w - fold)} ${n(h)} l h`);
  }

  private marks(e: SheetElement, el: HTMLElement) {
    const origin = el.getBoundingClientRect();
    for (const li of el.querySelectorAll<HTMLElement>('[data-item]')) {
      const mark = li.firstElementChild!;
      const css = getComputedStyle(mark);
      const [em, ink] = [parseFloat(css.fontSize), read(getComputedStyle(li).color)];
      const box = mark.getBoundingClientRect();
      const [x, y, w, h] = [box.left - origin.left, box.top - origin.top, box.width, box.height];
      const round = e.marks === 'number' ? w / 2 : 0.3 * em;
      const tick = mark.querySelector('svg')?.getBoundingClientRect();
      if (tick) {
        this.fill(hex(SHEET_COLORS.sage), 1, rounded(x, y, w, h, round, round));
        const k = tick.width / 24;
        const at = (u: number, v: number) => `${n(tick.left - origin.left + u * k)} ${n(tick.top - origin.top + v * k)}`;
        this.stroke([1, 1, 1], 1, 3.4 * k, `${at(20, 6)} m ${at(9, 17)} l ${at(4, 12)} l`);
      } else if (e.marks === 'number') this.fill(ink.rgb, 0.11, rounded(x, y, w, h, round, round));
      else {
        const line = 0.1 * em;
        this.stroke(ink.rgb, 0.45, line, rounded(x + line / 2, y + line / 2, w - line, h - line, round - line / 2, round - line / 2));
      }
    }
  }

  private async picture(e: SheetElement, w: number, h: number, page: AlvObject) {
    if (!e.hash) return;
    const round = Math.min((e.round ?? 0) * MM, w / 2, h / 2);
    const frame = rounded(0, 0, w, h, round, round);
    this.fill([120 / 255, 90 / 255, 60 / 255], 0.12, frame);
    const seen = pictureIn(e);
    const cut = [Math.round(e.w * DOTS_PER_MM), Math.round((e.h ?? 0) * DOTS_PER_MM), ...Object.values(seen).map((v) => v.toFixed(3))].join(' ');
    const got = await this.press.image(`${page.spaceId} ${e.hash} ${cut}`, async () => {
      const found = await bytesOf(page.spaceId, e.hash!, page.properties[KEPT_AT]);
      if (!found?.whole) this.press.missing++;
      return found && cropped(found.blob, e, seen).catch(() => (found.whole && this.press.missing++, null));
    });
    if (!got) return;
    this.add('q', `${frame} W n`);
    this.place(got, 0, 0, w, h);
    this.add('Q');
  }

  private place({ image, key }: { image: PDFImage; key: string }, x: number, y: number, w: number, h: number) {
    this.sheet.node.setXObject(PDFName.of(key), image.ref);
    this.add('q', `${n(w)} 0 0 ${n(-h)} ${n(x)} ${n(y + h)} cm`, `/${key} Do`, 'Q');
  }

  // -- The words

  private async words(font: SheetFont, el: HTMLElement) {
    const origin = el.getBoundingClientRect();
    const all = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    const range = document.createRange();
    const rectsOf = (node: Text, from: number, to: number) => {
      range.setStart(node, from);
      range.setEnd(node, to);
      return [...range.getClientRects()].filter((r) => r.width > 0);
    };
    while (all.nextNode()) {
      const node = all.currentNode as Text;
      const parent = node.parentElement!;
      const css = getComputedStyle(parent);
      const look = await this.press.look(font, css);
      const { rgb, alpha } = read(css.color);
      let seen = alpha;
      for (let p: HTMLElement | null = parent; p && p !== el; p = p.parentElement) seen *= Number(getComputedStyle(p).opacity);
      this.see(seen);
      const color = rgb.map(n).join(' ');
      this.add(`${color} rg ${color} RG`);
      for (const word of node.data.matchAll(/[^\s\u200b]+/gu)) {
        for (const [text, rect] of piecesOf(word[0], word.index, node, rectsOf)) await this.word(text, look, rect.left - origin.left, rect.top - origin.top, `rgba(${rgb.map((v) => Math.round(v * 255)).join(',')},${seen})`);
      }
      if (css.textDecorationLine.includes('line-through'))
        for (const r of rectsOf(node, 0, node.length)) {
          const y = n(r.top - origin.top + look.ascent * (2 / 3));
          this.add(`${n(0.06 * look.size)} w 0 J ${n(r.left - origin.left)} ${y} m ${n(r.right - origin.left)} ${y} l S`);
        }
    }
    this.see(1);
  }

  private async word(text: string, look: Look, x: number, top: number, color: string) {
    const { kit, font, key } = look.face;
    if (![...text].every((c) => kit.hasGlyphForCodePoint(c.codePointAt(0)!))) return this.drawn(text, look, x, top, color);
    // The letters, then what brings some of them closer than their width says.
    const { glyphs, positions } = kit.layout(text);
    const codes = font.encodeText(text).asString();
    const run = glyphs.map((g, i) => {
      const by = ((g.advanceWidth - positions[i]!.xAdvance) * 1000) / kit.unitsPerEm;
      return `<${codes.slice(i * 4, i * 4 + 4)}>${Math.abs(by) > 0.5 ? n(by) : ''}`;
    });
    this.sheet.node.setFontDictionary(PDFName.of(key), font.ref);
    // As browsers thicken letters: less when they are large.
    const extra = look.size * (1 / 24 + (1 / 32 - 1 / 24) * Math.min(1, Math.max(0, (look.size - 9) / 27)));
    this.add('BT', `/${key} ${n(look.size)} Tf ${look.heavier ? `2 Tr ${n(extra)} w` : '0 Tr'}`, `1 0 ${n(look.slant)} -1 ${n(x)} ${n(top + look.ascent)} Tm [${run.join('')}] TJ`, 'ET');
  }

  /** What the typeface does not have, an emoji or a letter from afar: a picture of it, as the screen shows it. */
  private async drawn(text: string, look: Look, x: number, top: number, color: string) {
    const css = look.css.replace('SIZE', n(look.size));
    const g = document.createElement('canvas').getContext('2d')!;
    g.font = css;
    const size = g.measureText(text);
    const pad = look.size * 0.3;
    const [w, h] = [size.width + 2 * pad, look.size * 2];
    const got = await this.press.image(`${text} ${css} ${color}`, async () => {
      const k = Math.min(6, 2000 / w);
      const canvas = document.createElement('canvas');
      [canvas.width, canvas.height] = [Math.ceil(w * k), Math.ceil(h * k)];
      const c = canvas.getContext('2d')!;
      c.scale(k, k);
      c.font = css;
      c.fillStyle = color;
      c.fillText(text, pad, look.size * 1.4);
      return canvas;
    });
    if (!got) return;
    this.see(1);
    this.place(got, x - pad, top + look.ascent - look.size * 1.4, w, h);
    this.see(read(color).alpha);
  }

  // -- Paint

  private now = 1;
  private see(alpha: number) {
    if (alpha === this.now) return;
    this.now = alpha;
    const key = PDFName.of(`A${Math.round(alpha * 1000)}`);
    this.sheet.node.setExtGState(key, this.doc.context.obj({ Type: 'ExtGState', ca: alpha, CA: alpha }));
    this.add(`${key.toString()} gs`);
  }
  private fill(rgb: Rgb, alpha: number, path: string) {
    this.see(alpha);
    this.add(`${rgb.map(n).join(' ')} rg ${path} f`);
    this.see(1);
  }
  private stroke(rgb: Rgb, alpha: number, width: number, path: string) {
    this.see(alpha);
    this.add(`${rgb.map(n).join(' ')} RG ${n(width)} w 1 J 1 j ${path} S`);
    this.see(1);
  }
}

// ---------------------------------------------------------------------------

/** A box with round corners; an ellipse when they meet. */
function rounded(x: number, y: number, w: number, h: number, rx: number, ry: number): string {
  if (rx <= 0 || ry <= 0) return `${n(x)} ${n(y)} ${n(w)} ${n(h)} re`;
  const [cx, cy] = [rx * 0.44772, ry * 0.44772];
  const [r, b] = [x + w, y + h];
  const c = (...v: number[]) => `${v.map(n).join(' ')} c`;
  return [
    `${n(x + rx)} ${n(y)} m ${n(r - rx)} ${n(y)} l`,
    c(r - cx, y, r, y + cy, r, y + ry),
    `${n(r)} ${n(b - ry)} l`,
    c(r, b - cy, r - cx, b, r - rx, b),
    `${n(x + rx)} ${n(b)} l`,
    c(x + cx, b, x, b - cy, x, b - ry),
    `${n(x)} ${n(y + ry)} l`,
    c(x, y + cy, x + cx, y, x + rx, y),
    'h',
  ].join(' ');
}

/** A word too long for its line is on several: what is on each. */
function* piecesOf(word: string, at: number, node: Text, rectsOf: (node: Text, from: number, to: number) => DOMRect[]): Generator<[string, DOMRect]> {
  const rects = rectsOf(node, at, at + word.length);
  if (rects.length === 0) return;
  if (rects.every((r) => Math.abs(r.top - rects[0]!.top) < 1)) return yield [word.normalize('NFC'), rects[0]!];
  let part = '';
  let first: DOMRect | null = null;
  for (const c of word) {
    const r = rectsOf(node, at, at + c.length)[0];
    at += c.length;
    if (first && r && Math.abs(r.top - first.top) >= 1) {
      yield [part.normalize('NFC'), first];
      part = '';
      first = null;
    }
    first ??= r ?? null;
    part += c;
  }
  if (first) yield [part.normalize('NFC'), first];
}

/** How far under the top of their line the letters stand. */
function ascentOf(font: string): number {
  const probe = document.createElement('div');
  probe.style.cssText = `position:fixed;left:-9999px;top:0;visibility:hidden;white-space:pre;font:${font}`;
  const words = document.createTextNode('Ax');
  const foot = document.createElement('i');
  foot.style.cssText = 'display:inline-block;width:1px;height:0';
  probe.append(words, foot);
  document.body.append(probe);
  const range = document.createRange();
  range.selectNodeContents(words);
  const ascent = foot.getBoundingClientRect().bottom - range.getBoundingClientRect().top;
  probe.remove();
  return ascent;
}

/** The picture, or the small one when that is all there is. */
async function bytesOf(spaceId: Id, hash: string, kept: unknown): Promise<{ blob: Blob; whole: boolean } | null> {
  const place = keptPlace(kept, hash);
  const whole = await loadBlob(spaceId, hash, place).catch(() => null);
  if (whole) return { blob: whole, whole: true };
  const small = await loadBlob(spaceId, thumbKey(hash), place && { ...place, path: thumbPath(hash) }).catch(() => null);
  return small && { blob: small, whole: false };
}

/** Only what the page shows of it, as fine as paper needs. */
async function cropped(blob: Blob, e: SheetElement, seen: ReturnType<typeof pictureIn>): Promise<HTMLCanvasElement> {
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const [w, h] = [e.w * DOTS_PER_MM, (e.h ?? 0) * DOTS_PER_MM];
    // Never larger than the photo itself: that would only be weight.
    const k = Math.min(1, img.naturalWidth / (seen.w * w) || 1);
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(w * k));
    canvas.height = Math.max(1, Math.round(h * k));
    const g = canvas.getContext('2d')!;
    g.imageSmoothingQuality = 'high';
    g.drawImage(img, seen.left * canvas.width, seen.top * canvas.height, seen.w * canvas.width, seen.h * canvas.height);
    return canvas;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Photos as JPEG; what lets the page show through, as it is. */
async function embed(doc: PDFDocument, canvas: HTMLCanvasElement): Promise<PDFImage> {
  const pixels = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data;
  let clear = false;
  for (let i = 3; i < pixels.length && !clear; i += 4) clear = pixels[i]! < 255;
  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, clear ? 'image/png' : 'image/jpeg', 0.86));
  if (!blob) throw new Error('une image n’a pas pu être préparée');
  const bytes = await blob.arrayBuffer();
  return clear ? doc.embedPng(bytes) : doc.embedJpg(bytes);
}
