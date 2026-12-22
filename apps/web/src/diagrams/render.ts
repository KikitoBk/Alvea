import { diagramError, diagramSize, hasOwnLook, tintDiagram, wrapDiagram, type DiagramError } from '@alvea/model';
import type { Theme } from '../state/ui';
import type { DrawAnswer, DrawRequest } from './plantuml.worker';

/** Longer than this, a diagram is stopped: the next one starts afresh. */
const PATIENCE_MS = 25_000;
const KEPT = 80;

export interface Drawn {
  svg: string;
  width: number;
  height: number;
  /** It has its own colours: shown on paper rather than on the theme. */
  paper: boolean;
}
export type DrawResult = { drawn: Drawn; error: null } | { drawn: null; error: DiagramError };

/**
 * The engine's stock colours, and what they become in each theme. Here in
 * full: a picture cannot read the page's variables.
 */
const DRESS: Record<Theme, { dark: boolean; colors: Record<string, string> }> = {
  ambre: {
    dark: true,
    colors: {
      '#FFFFFF': '#fff3df',
      '#E7E7E7': '#d9a865',
      '#DDDDDD': '#ffb547',
      '#222222': '#3b2817',
      '#313139': '#3b2817',
      '#2E5233': '#8a4b12',
      '#714137': '#5b3d10',
      '#555555': '#7a4a17',
      '#3F3F3F': '#4b3622',
      '#038048': '#82d6a3',
      '#84BE84': '#82d6a3',
    },
  },
  miel: {
    dark: false,
    colors: {
      '#000000': '#2b1704',
      '#181818': '#6b3d0c',
      '#222222': '#6b3d0c',
      '#E2E2F0': '#fff4da',
      '#F1F1F1': '#fff4da',
      '#ADD1B2': '#ffc24a',
      '#FEFFDD': '#ffe39c',
      '#C0C0C0': '#d3a765',
    },
  },
};

let worker: Worker | null = null;
let count = 0;
/** One at a time: that is how the engine works, and how one that never ends is found out. */
let line: Promise<unknown> = Promise.resolve();
const kept = new Map<string, Promise<DrawResult>>();

function ask(source: string, dark: boolean): Promise<string> {
  return new Promise((resolve, reject) => {
    worker ??= new Worker(new URL('./plantuml.worker.ts', import.meta.url), { type: 'module', name: 'plantuml' });
    const engine = worker;
    const id = ++count;
    const done = () => {
      clearTimeout(timer);
      engine.removeEventListener('message', onMessage);
      engine.removeEventListener('error', onError);
    };
    const stop = (message: string) => {
      done();
      engine.terminate();
      if (worker === engine) worker = null;
      reject(new Error(message));
    };
    const onMessage = ({ data }: MessageEvent<DrawAnswer>) => {
      if (data.id !== id) return;
      done();
      if ('svg' in data) resolve(data.svg);
      else reject(new Error(data.error));
    };
    const onError = () => stop('le moteur de diagrammes n’a pas pu s’ouvrir. Sans réseau, il faut l’avoir ouvert une première fois.');
    const timer = setTimeout(() => stop('ce diagramme est trop long à dessiner.'), PATIENCE_MS);
    engine.addEventListener('message', onMessage);
    engine.addEventListener('error', onError);
    engine.postMessage({ id, source, dark } satisfies DrawRequest);
  });
}

async function drawNow(text: string, theme: Theme): Promise<DrawResult> {
  const { source, added } = wrapDiagram(text);
  const paper = hasOwnLook(source);
  const dress = DRESS[theme];
  try {
    const svg = await ask(source, dress.dark && !paper);
    const error = diagramError(svg, added);
    if (error) return { drawn: null, error };
    return { drawn: { svg: paper ? svg : tintDiagram(svg, dress.colors), ...diagramSize(svg), paper }, error: null };
  } catch (e) {
    return { drawn: null, error: { line: null, message: e instanceof Error ? e.message : String(e) } };
  }
}

/** One diagram drawn in a theme's colours. The same one is drawn once. */
export function drawDiagram(source: string, theme: Theme): Promise<DrawResult> {
  const key = `${theme}\n${source}`;
  const known = kept.get(key);
  if (known) {
    kept.delete(key);
    kept.set(key, known);
    return known;
  }
  const next = line.then(() => drawNow(source, theme));
  line = next;
  kept.set(key, next);
  // A failure of the engine itself is not remembered: the next look tries again.
  void next.then((r) => r.error && r.error.line === null && kept.delete(key));
  if (kept.size > KEPT) kept.delete(kept.keys().next().value!);
  return next;
}

/** A picture to keep or send: on white or its own background, readable anywhere. */
export async function exportDiagram(source: string, format: 'svg' | 'png'): Promise<Blob> {
  const { drawn, error } = await drawDiagram(source, 'miel');
  if (!drawn) throw new Error(error.message);
  const { width, height } = drawn;
  const svg = drawn.svg.replace(/(<svg\b[^>]*>)/, `$1<rect width="${width}" height="${height}" fill="#ffffff"/>`);
  const blob = new Blob([svg], { type: 'image/svg+xml' });
  if (format === 'svg') return blob;
  const url = URL.createObjectURL(blob);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const scale = Math.min(3, 8000 / Math.max(width, height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);
    canvas.getContext('2d')!.drawImage(image, 0, 0, canvas.width, canvas.height);
    return await new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('l’image n’a pas pu être faite.'))), 'image/png'));
  } finally {
    URL.revokeObjectURL(url);
  }
}
