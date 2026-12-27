import type { Quad, ScanLook } from '@alvea/model/scan';
import type { ScanAnswer, ScanAsk, ScanSays } from './scan.worker';

type Says<K extends ScanSays['what']> = Extract<ScanSays, { what: K }>;

/** A scan under way: it has its worker, and lets go of it when it is over. */
export class Scan {
  private readonly worker = new Worker(new URL('./scan.worker.ts', import.meta.url), { type: 'module', name: 'scan' });
  private count = 0;

  private ask<K extends 'open' | 'live' | 'make' | 'warm'>(ask: Extract<ScanAsk, { what: K }>, give: Transferable[] = [], onStep?: (done: number, of: number) => void): Promise<Says<K>> {
    const id = ++this.count;
    return new Promise((resolve, reject) => {
      const over = () => {
        this.worker.removeEventListener('message', onMessage);
        this.worker.removeEventListener('error', onError);
      };
      const onMessage = ({ data }: MessageEvent<ScanAnswer>) => {
        if (data.id !== id) return;
        if (data.what === 'step') return onStep?.(data.done, data.of);
        over();
        if (data.what === 'error') reject(new Error(data.message));
        else resolve(data as unknown as Says<K>);
      };
      const onError = () => {
        over();
        reject(new Error('scan'));
      };
      this.worker.addEventListener('message', onMessage);
      this.worker.addEventListener('error', onError);
      this.worker.postMessage({ id, ...ask }, give);
    });
  }

  /** The page in what the camera sees now, to draw around it. */
  live = async (frame: ImageBitmap): Promise<Quad | null> => (await this.ask({ what: 'live', frame }, [frame])).quad;
  /** Several photos will come. */
  warm = (): Promise<unknown> => this.ask({ what: 'warm' });
  /** One photo, or several of the same page: the first says how it is seen. */
  open = (photos: Blob[]): Promise<Says<'open'>> => this.ask({ what: 'open', photos });
  /** `look`, `curved` (the page is not flat): null for what suits it. */
  make = (quad: Quad, look: ScanLook | null, curved: boolean | null, onStep?: (done: number, of: number) => void): Promise<Says<'make'>> => this.ask({ what: 'make', quad, look, curved }, [], onStep);
  close = (): void => this.worker.terminate();
}
