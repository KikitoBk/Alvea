import { textRead, titleRead } from '@alvea/model/reading';
import french from '@tesseract.js-data/fra/4.0.0_best_int/fra.traineddata.gz?url';
import { OEM, PSM, createWorker, type Worker as Reader, type WorkerParams } from 'tesseract.js';
import core from 'tesseract.js-core/tesseract-core-simd-lstm.wasm.js?url';
import script from 'tesseract.js/dist/worker.min.js?url';

/**
 * Reads what is printed in a picture (decision 0055), with Tesseract and what
 * it knows of French: 5 MB, fetched the first time, from here and from nowhere
 * else. In a worker of its own, one picture at a time.
 */
let waking: Promise<Reader> | null = null;
const wake = () =>
  (waking ??= (async () => {
    // It adds the name of a language to where it is told to look: behind a question mark, that changes nothing.
    const where = `${french}?`;
    // Once it is under way, what it misses would only be said on the side: seen to first.
    await Promise.all(
      [script, core, `${where}/fra.traineddata.gz`].map(async (needed) => {
        const answer = await fetch(needed);
        if (!answer.ok) throw new Error(`tesseract: ${answer.status}`);
        await answer.arrayBuffer();
      }),
    );
    const reader = await new Promise<Reader>((done, fail) => createWorker('fra', OEM.LSTM_ONLY, { workerPath: script, corePath: core, langPath: where, workerBlobURL: false, cacheMethod: 'none', errorHandler: fail }).then(done, fail));
    // Ink is told from paper around each place (Sauvola): a photo is never lit the same all over. Wide enough for a title.
    // It looks for titles and columns first: taken for one block, a page loses a title larger than the rest four times out of ten.
    await reader.setParameters({ thresholding_method: '2', thresholding_window_size: '0.8', tessedit_pageseg_mode: PSM.AUTO } as Partial<WorkerParams>);
    return reader;
  })().catch((e: unknown) => {
    waking = null;
    throw e;
  }));

/** Nobody has anything to read for that long: it lets go of its memory. */
const REST = 60_000;
let rest: ReturnType<typeof setTimeout> | undefined;
let line: Promise<unknown> = Promise.resolve();

/** A page of a notebook at 300 dots an inch: more would only take longer. A small one is made larger, for letters it can tell apart. */
const MOST = 2480;
const LEAST = 1600;
async function sheetOf(picture: Blob): Promise<Blob> {
  const url = URL.createObjectURL(picture);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const [w, h] = [img.naturalWidth || 1200, img.naturalHeight || 1200];
    const long = Math.max(w, h);
    const k = long > MOST ? MOST / long : Math.min(2, Math.max(1, LEAST / long));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(w * k);
    canvas.height = Math.round(h * k);
    const context = canvas.getContext('2d')!;
    context.fillStyle = 'white';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.imageSmoothingQuality = 'high';
    context.drawImage(img, 0, 0, canvas.width, canvas.height);
    return await new Promise((done, fail) => canvas.toBlob((b) => (b ? done(b) : fail(new Error('canvas'))), 'image/jpeg', 0.95));
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Empty: nothing that can be read, or nothing that stands out as its title. */
export function readPage(picture: Blob): Promise<{ text: string; title: string }> {
  const work = line.then(async () => {
    clearTimeout(rest);
    try {
      const reader = await wake();
      const { data } = await reader.recognize(await sheetOf(picture), {}, { text: false, blocks: true });
      const paragraphs = (data.blocks ?? []).flatMap((b) => b.paragraphs);
      return { text: textRead(paragraphs), title: titleRead(paragraphs) };
    } finally {
      rest = setTimeout(() => {
        void waking?.then((r) => r.terminate());
        waking = null;
      }, REST);
    }
  });
  line = work.catch(() => undefined);
  return work;
}
