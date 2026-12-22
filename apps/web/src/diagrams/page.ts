import { encodePng } from '@alvea/model';
import { DOMImplementation, DOMParser, XMLSerializer } from '@xmldom/xmldom';

/**
 * The engine was made for a web page: it builds its drawing with `document`
 * and measures its texts on a canvas. A worker has neither, so it gets a small
 * document of its own. Imported before the engine, after Graphviz (which would
 * take this for a real page).
 */
const doc = new DOMImplementation().createDocument('http://www.w3.org/1999/xhtml', 'html', null) as unknown as Document;
const body = doc.createElement('body');
const head = doc.createElement('head');
doc.documentElement.append?.(head, body);
if (!head.parentNode) {
  doc.documentElement.appendChild(head);
  doc.documentElement.appendChild(body);
}

/** The engine turns the small pictures of its libraries into data URLs, at once. */
function canvas() {
  const made = new OffscreenCanvas(1, 1);
  return Object.assign(made, {
    toDataURL() {
      const { data, width, height } = made.getContext('2d')!.getImageData(0, 0, made.width, made.height);
      let text = '';
      for (const byte of encodePng(data, width, height)) text += String.fromCharCode(byte);
      return `data:image/png;base64,${btoa(text)}`;
    },
  });
}

const createElement = doc.createElement.bind(doc);
Object.defineProperties(doc, {
  head: { value: head },
  body: { value: body },
  createElement: { value: (name: string) => (name === 'canvas' ? canvas() : createElement(name)) },
});

const pen = new OffscreenCanvas(1, 1).getContext('2d')!;
const element = Object.getPrototypeOf(body) as object;
Object.defineProperties(element, {
  style: { get: () => ({}) },
  getBBox: {
    value(this: Element) {
      pen.font = `${this.getAttribute('font-size') ?? 12}px ${this.getAttribute('font-family') ?? 'sans-serif'}`;
      const m = pen.measureText(this.textContent ?? '');
      return { x: 0, y: -m.fontBoundingBoxAscent, width: m.width, height: m.fontBoundingBoxAscent + m.fontBoundingBoxDescent };
    },
  },
});

Object.assign(globalThis, { window: globalThis, document: doc, DOMParser, XMLSerializer });
