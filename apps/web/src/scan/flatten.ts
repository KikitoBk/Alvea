import { SHOWN, flowOfGrid, planesOf, through, type Flow, type Pixels } from '@alvea/model/scan';
import * as ort from 'onnxruntime-web/wasm';
import engine from 'onnxruntime-web/ort-wasm-simd-threaded.wasm?url';
import weights from './uvdoc/uvdoc.onnx?url';

/** What it answers: a grid of points (`uvdoc/convert.py`). */
const GRID = { cols: 30, rows: 44 };
/** Of the edge of the paper it is less sure: a thread less of the page, rather than one more of the table. */
const LESS = 0.006;
const INSIDE: Flow = { cols: 1, rows: 1, dx: Float32Array.of(LESS, -LESS, LESS, -LESS), dy: Float32Array.of(LESS, LESS, -LESS, -LESS) };

/**
 * UVDoc, that has learnt how paper bends (decision 0055): 8 MB, and 4 MB for
 * what runs it, fetched the first time one flattens a page. It is shown the
 * page with a little of what is around it (`roomAround`), and says where each
 * part of the flat one is in there.
 */
export async function wake(): Promise<(page: Pixels) => Promise<Flow>> {
  // One thread: a page of GitHub Pages may not share memory between several.
  ort.env.wasm.numThreads = 1;
  ort.env.wasm.wasmPaths = { wasm: engine };
  const answer = await fetch(weights);
  if (!answer.ok) throw new Error(`uvdoc: ${answer.status}`);
  const network = await ort.InferenceSession.create(await answer.arrayBuffer(), { executionProviders: ['wasm'] });
  return async (page) => {
    const photo = new ort.Tensor('float32', planesOf(page), [1, 3, SHOWN.height, SHOWN.width]);
    const { grid } = await network.run({ photo });
    const flow = flowOfGrid(grid!.data as Float32Array, GRID.cols, GRID.rows);
    if (!flow) throw new Error('uvdoc');
    return through(flow, INSIDE)!;
  };
}
