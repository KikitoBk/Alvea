import opencv from '@techstark/opencv-js';

export type Cv = typeof opencv;

/**
 * OpenCV, which is 11 MB: fetched the first time one scans in several photos.
 * It has a `then` that gives itself back, so that waiting for it, or for an
 * `import()` of it, would never end: this file takes it off first.
 */
export async function wake(): Promise<Cv> {
  const cv = opencv as Cv & { then?: unknown; onRuntimeInitialized?: () => void };
  delete cv.then;
  if (!cv.Mat) await new Promise<void>((done) => (cv.onRuntimeInitialized = done));
  return cv;
}
