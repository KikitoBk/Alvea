import * as Viz from '@plantuml/core/viz-global.js';

/** Graphviz, handed to the engine itself: bundled, it would not find it (decision 0027). */
Object.assign(globalThis, { PLANTUML_VIZ: Viz });
