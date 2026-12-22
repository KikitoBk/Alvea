// The order matters: Graphviz, then the document, then the engine.
import './graphviz';
import './page';
import { renderToString } from '@plantuml/core';

/**
 * PlantUML, away from the interface: a long diagram never freezes it, and one
 * that never ends can be stopped (see render.ts). Nothing here goes online.
 */

/** What the engine asks for by file name, kept with the app and read on first use. */
const EXTRAS: Record<string, () => Promise<unknown>> = {
  'themes.js': () => import('@plantuml/core/themes.js'),
  'emoji.js': () => import('@plantuml/core/emoji.js'),
  'openiconic.js': () => import('@plantuml/core/openiconic.js'),
  'c4.min.js': () => import('./stdlib/c4.min.js'),
  'archimate.min.js': () => import('./stdlib/archimate.min.js'),
  'domainstory.min.js': () => import('./stdlib/domainstory.min.js'),
};
Object.assign(globalThis, {
  PLANTUML_STDLIB_LOADER: (url: string, ok: () => void, fail: (message: string) => void) => {
    const load = EXTRAS[url];
    if (load) load().then(ok, (e: unknown) => fail(String(e)));
    else fail(`${url} n’est pas inclus`);
  },
});

export interface DrawRequest {
  id: number;
  source: string;
  dark: boolean;
}
export type DrawAnswer = { id: number; svg: string } | { id: number; error: string };

const answer = (a: DrawAnswer) => self.postMessage(a);
self.onmessage = ({ data: { id, source, dark } }: MessageEvent<DrawRequest>) =>
  renderToString(
    source.split('\n'),
    (svg) => answer({ id, svg }),
    (error) => answer({ id, error: String(error) }),
    { dark },
  );
