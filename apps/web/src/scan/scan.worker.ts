/// <reference lib="webworker" />
import { LIKE, flowsOf, sameLight, withoutGlare } from '@alvea/model/glare';
import { SHOWN, WHOLE, after as then, areaOf, bentBy, clearness, greyOf, isPage, light, lookOf, pageSize, paperOf, roomAround, settle, straighten, through, toPhoto, type Flow, type Pixels, type Quad, type ScanLook } from '@alvea/model/scan';
import { Scanner, type DetectionOptions } from 'scanic';
import type { Cv } from './opencv';
import weights from 'scanic-ml/dist/doccornernet_lean.bin?url';

/**
 * Where a scan is made (decision 0054): the screen stays free, and nothing of
 * it is loaded before. Scanic finds the page, OpenCV brings several photos of
 * it together, UVDoc says how it bends (decision 0055); the rest is in the model.
 */

/** A photo beyond that is brought down: a page does not keep more, and a phone would run out of memory. */
const MOST = 4200;
/** What a page of a notebook keeps (addPicture): made at that size, it is not brought down again. */
const KEPT = 2480;

export type ScanAsk =
  | { what: 'open'; photos: Blob[] }
  | { what: 'live'; frame: ImageBitmap }
  /** Several photos are coming: what lays them together is large, and fetched the first time. */
  | { what: 'warm' }
  /** `look`, `curved`: null for what suits it. `curved`: paper that is not flat, like a page of a book. */
  | { what: 'make'; quad: Quad; look: ScanLook | null; curved: boolean | null };
export type ScanSays =
  | { what: 'open'; width: number; height: number; quad: Quad; sure: boolean }
  | { what: 'live'; quad: Quad | null }
  | { what: 'warm' }
  | { what: 'make'; look: ScanLook; curved: boolean; picture: Blob; ratio: number; used: number }
  /** How many photos are laid on the first. */
  | { what: 'step'; done: number; of: number };
export type ScanAnswer = { id: number } & (ScanSays | { what: 'error'; message: string });

const host = self as unknown as DedicatedWorkerGlobalScope;

let photos: Blob[] = [];
let whole: Pixels | null = null;
/** The page straightened, flattened, and how it bends, as long as its corners stay where they are. */
let made: { corners: string; bend?: Flow; plain?: Made; curved?: Made } | null = null;
interface Made {
  pixels: Pixels;
  used: number;
}

const canvasOf = (width: number, height: number) => {
  const canvas = new OffscreenCanvas(width, height);
  const context = canvas.getContext('2d', { willReadFrequently: true })!;
  context.imageSmoothingQuality = 'high';
  return { canvas, context };
};
function pixelsOf(image: ImageBitmap | OffscreenCanvas, width: number, height: number): Pixels {
  const { context } = canvasOf(width, height);
  context.drawImage(image, 0, 0, width, height);
  return context.getImageData(0, 0, width, height);
}
/** The right way up, as the phone says it was held. */
async function read(photo: Blob, most = MOST): Promise<Pixels> {
  const image = await createImageBitmap(photo, { imageOrientation: 'from-image' });
  const k = Math.min(1, most / Math.max(image.width, image.height));
  const pixels = pixelsOf(image, Math.round(image.width * k), Math.round(image.height * k));
  image.close();
  return pixels;
}
const smaller = (p: Pixels, most: number): Pixels => {
  const k = Math.min(1, most / Math.max(p.width, p.height));
  if (k === 1) return p;
  const { canvas, context } = canvasOf(p.width, p.height);
  context.putImageData(new ImageData(p.data as Uint8ClampedArray<ArrayBuffer>, p.width, p.height), 0, 0);
  return pixelsOf(canvas, Math.round(p.width * k), Math.round(p.height * k));
};
async function jpegOf(p: Pixels, quality: number): Promise<Blob> {
  const { canvas, context } = canvasOf(p.width, p.height);
  context.putImageData(new ImageData(p.data as Uint8ClampedArray<ArrayBuffer>, p.width, p.height), 0, 0);
  return canvas.convertToBlob({ type: 'image/jpeg', quality });
}

// ---------------------------------------------------------------------------
// Finding the page

let finder: Promise<{ scanner: Scanner; bytes: ArrayBuffer | null }> | null = null;
const ready = () =>
  (finder ??= (async () => {
    const scanner = new Scanner();
    const [bytes] = await Promise.all([
      fetch(weights)
        .then((r) => (r.ok ? r.arrayBuffer() : null))
        .catch(() => null),
      scanner.initialize(),
    ]);
    return { scanner, bytes };
  })());

/** `sure`: else it is only where to start from. */
async function find(p: Pixels): Promise<{ quad: Quad; sure: boolean } | null> {
  const { scanner, bytes } = await ready();
  const image = new ImageData(p.data as Uint8ClampedArray<ArrayBuffer>, p.width, p.height);
  const grey = greyOf(p);
  const seen = async (way: DetectionOptions) => {
    const r = await scanner.scan(image, way).catch(() => null);
    if (!r?.corners) return null;
    const { topLeft, topRight, bottomRight, bottomLeft } = r.corners;
    const raw = [topLeft, topRight, bottomRight, bottomLeft].map(({ x, y }) => ({ x: Math.min(1, Math.max(0, x / p.width)), y: Math.min(1, Math.max(0, y / p.height)) })) as unknown as Quad;
    if (!isPage(raw)) return null;
    const quad = settle(grey, p.width, p.height, raw);
    return { quad, clear: clearness(grey, p.width, p.height, quad), sure: way.detector === 'ml' ? (r.confidence ?? 0) >= 0.6 : r.isValid === true };
  };
  // The one that has learnt what a page looks like, and the one that follows edges.
  const learnt = bytes && (await seen({ detector: 'ml', ml: { modelBytes: bytes } }));
  const drawn = await seen({ detector: 'classical' });
  // On its own, one of its pictures is no place to start from: all of the photo is nearer to the page.
  if (!learnt?.sure) return drawn?.sure && areaOf(drawn.quad) > 0.35 ? { quad: drawn.quad, sure: drawn.clear > 10 } : null;
  // The second sees a picture in the page as readily as the page: it has to be as large, on much clearer edges.
  if (drawn?.sure && drawn.clear > learnt.clear * 1.4 && areaOf(drawn.quad) > areaOf(learnt.quad) * 0.9) return drawn;
  return learnt;
}

// ---------------------------------------------------------------------------
// Several photos

let vision: Promise<Cv> | null = null;
const openCv = () =>
  (vision ??= import('./opencv')
    .then((m) => m.wake())
    .catch((e: unknown) => {
      // Asked again once the network is back.
      vision = null;
      throw e;
    }));

/** What takes a point of the first photo to where it is in each of the others: the same details, found in both. */
async function placesOf(small: readonly Pixels[]): Promise<(number[] | null)[]> {
  const cv = await openCv();
  const orb = new cv.ORB(1500);
  const none = new cv.Mat();
  const seen = small.map((p) => {
    const image = cv.matFromImageData(new ImageData(p.data as Uint8ClampedArray<ArrayBuffer>, p.width, p.height));
    const grey = new cv.Mat();
    cv.cvtColor(image, grey, cv.COLOR_RGBA2GRAY);
    const points = new cv.KeyPointVector();
    const looks = new cv.Mat();
    orb.detectAndCompute(grey, none, points, looks);
    image.delete();
    grey.delete();
    return { points, looks, width: p.width, height: p.height };
  });
  const first = seen[0]!;
  const matcher = new cv.BFMatcher(cv.NORM_HAMMING, true);
  const out = seen.map((other, i) => {
    if (i === 0) return [1, 0, 0, 0, 1, 0, 0, 0, 1];
    if (first.looks.rows < 20 || other.looks.rows < 20) return null;
    const pairs = new cv.DMatchVector();
    matcher.match(first.looks, other.looks, pairs);
    const best = Array.from({ length: pairs.size() }, (_, k) => pairs.get(k))
      .sort((a, b) => a.distance - b.distance)
      .slice(0, 400);
    pairs.delete();
    if (best.length < 20) return null;
    const spots = (of: typeof first, which: 'queryIdx' | 'trainIdx') =>
      cv.matFromArray(best.length, 1, cv.CV_32FC2, best.flatMap((m) => {
        const { x, y } = of.points.get(m[which]).pt;
        return [x / of.width, y / of.height];
      }));
    const [from, to, held] = [spots(first, 'queryIdx'), spots(other, 'trainIdx'), new cv.Mat()];
    const place = cv.findHomography(from, to, cv.RANSAC, 0.004, held);
    const agree = cv.countNonZero(held);
    const m = place.rows === 3 && agree >= 16 && agree > best.length * 0.12 ? [...place.data64F] : null;
    for (const x of [from, to, held, place]) x.delete();
    return m;
  });
  for (const { points, looks } of seen) {
    points.delete();
    looks.delete();
  }
  for (const x of [orb, none, matcher]) x.delete();
  return out;
}

async function together(page: readonly number[], bend: Flow | undefined, width: number, height: number, step: (done: number) => void): Promise<Made> {
  const small: Pixels[] = [];
  for (const p of photos) small.push(await read(p, 1000));
  const places = await placesOf(small);
  step(1);
  const there = places.flatMap((m, i) => (m ? [{ photo: photos[i]!, small: small[i]!, m: then(m, page) }] : []));
  const k = Math.min(1, 600 / Math.max(width, height));
  const [w, h] = [Math.round(width * k), Math.round(height * k)];
  const flows = there.length > 1 ? flowsOf(there.map((t) => straighten(t.small, t.m, w, h, bend)), (i, flow) => straighten(there[i]!.small, there[i]!.m, w, h, through(bend, flow))) : [];
  step(2);
  const laid = [straighten(whole!, page, width, height, bend)];
  for (const [i, t] of there.entries()) {
    const found = flows[i - 1];
    if (i > 0 && found && found.like > LIKE) {
      const pixels = straighten(await read(t.photo), t.m, width, height, through(bend, found.flow));
      sameLight(laid[0]!, pixels);
      laid.push(pixels);
    }
    step(2 + i);
  }
  return { pixels: laid.length > 1 ? withoutGlare(laid) : laid[0]!, used: laid.length };
}

// ---------------------------------------------------------------------------
// A page that is not flat

let flattener: Promise<(page: Pixels) => Promise<Flow>> | null = null;
/** How the page bends in the first photo. */
async function readBend(quad: Quad): Promise<Flow> {
  flattener ??= import('./flatten')
    .then((m) => m.wake())
    .catch((e: unknown) => {
      flattener = null;
      throw e;
    });
  // Brought down first: read here and there in a large one, letters would be noise.
  const page = straighten(smaller(whole!, 1200), roomAround(quad), SHOWN.width, SHOWN.height);
  return (await flattener)(page);
}
const bendOf = async (quad: Quad): Promise<Flow> => (made!.bend ??= await readBend(quad));

/** Of twenty real photos, sheets on a table are under half of that, open books over one and a half: a flat page stays as it was taken. */
const BENT = 0.004;
/** One does not wait for a slow network longer than that, when nobody asked for anything. */
const PATIENCE = 8000;
/** Words on paper that is not flat. What tells may not be on this device yet, and there may be no network, or little: flat, then. */
async function isBent(quad: Quad): Promise<boolean> {
  const { width, height } = pageSize(quad, whole!.width, whole!.height, 700);
  if (lookOf(paperOf(straighten(smaller(whole!, 1000), toPhoto(quad), width, height))) !== 'page') return false;
  const seen = bendOf(quad).then(
    (bend) => bentBy(bend) > BENT,
    () => false,
  );
  return Promise.race([seen, new Promise<false>((late) => setTimeout(() => late(false), PATIENCE))]);
}

// ---------------------------------------------------------------------------

async function answer(ask: ScanAsk, says: (s: ScanSays) => void): Promise<ScanSays> {
  if (ask.what === 'live') {
    const pixels = pixelsOf(ask.frame, ask.frame.width, ask.frame.height);
    ask.frame.close();
    return { what: 'live', quad: (await find(pixels))?.quad ?? null };
  }
  if (ask.what === 'warm') {
    await openCv();
    return ask;
  }
  if (ask.what === 'open') {
    photos = ask.photos;
    made = null;
    whole = await read(photos[0]!);
    const found = await find(smaller(whole, 1000));
    return { what: 'open', width: whole.width, height: whole.height, quad: found?.quad ?? WHOLE, sure: found?.sure ?? false };
  }
  if (!whole) throw new Error('Aucune photo.');
  const corners = JSON.stringify(ask.quad);
  if (made?.corners !== corners) made = { corners };
  const curved = ask.curved ?? (await isBent(ask.quad));
  const way = curved ? 'curved' : 'plain';
  if (!made[way]) {
    const { width, height } = pageSize(ask.quad, whole.width, whole.height, KEPT);
    const of = photos.length + 1;
    const [page, bend] = curved ? [roomAround(ask.quad), await bendOf(ask.quad)] : [toPhoto(ask.quad), undefined];
    const one = photos.length > 1 ? await together(page, bend, width, height, (done) => says({ what: 'step', done, of })) : { pixels: straighten(whole, page, width, height, bend), used: 1 };
    for (let o = 3; o < one.pixels.data.length; o += 4) one.pixels.data[o] = 255;
    made[way] = one;
  }
  const { pixels, used } = made[way]!;
  const paper = paperOf(pixels);
  const look = ask.look ?? lookOf(paper);
  const done: Pixels = { ...pixels, data: new Uint8ClampedArray(pixels.data) };
  light(done, look, paper);
  return { what: 'make', look, curved, picture: await jpegOf(done, 0.92), ratio: pixels.width / pixels.height, used };
}

// One at a time, in the order they were asked.
let line: Promise<unknown> = Promise.resolve();
host.addEventListener('message', ({ data: { id, ...ask } }: MessageEvent<{ id: number } & ScanAsk>) => {
  line = line.then(async () => {
    const say = (s: ScanSays | { what: 'error'; message: string }) => host.postMessage({ id, ...s } satisfies ScanAnswer);
    try {
      say(await answer(ask as ScanAsk, say));
    } catch (e) {
      say({ what: 'error', message: e instanceof Error ? e.message : String(e) });
    }
  });
});
