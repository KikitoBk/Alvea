import { KEPT_AT, keptPlace, readIn, type AlvObject, type SheetElement } from '@alvea/model';
import type { PowerSyncDatabase } from '@powersync/web';
import { create } from 'zustand';
import { loadBlob } from './files';
import { noteReading } from './sheets';

/**
 * What is written in the pictures of a page (decision 0055): read on the
 * device, then kept with the picture, where the search finds it. By the bytes
 * of the picture: how it goes, for whoever looks. What was read is in the page.
 */
export type ReadingState = 'reading' | 'nothing' | 'away' | 'failed';
const useStates = create<Record<string, ReadingState | undefined>>(() => ({}));
export const useReadingState = (hash: string | undefined): ReadingState | undefined => useStates((s) => (hash ? s[hash] : undefined));

/** `again`: even if it was read already. The page may be closed before it is over. */
export async function readPicture(db: PowerSyncDatabase, page: AlvObject, e: Pick<SheetElement, 'id' | 'hash' | 'reading'>, again = false): Promise<void> {
  const { id, hash } = e;
  const state = hash && useStates.getState()[hash];
  if (!hash || state === 'reading' || (!again && (state === 'nothing' || readIn(e)))) return;
  useStates.setState({ [hash]: 'reading' });
  try {
    const [{ readText }, picture] = await Promise.all([import('../scan/reader'), loadBlob(page.spaceId, hash, keptPlace(page.properties[KEPT_AT], hash))]);
    const text = await readText(picture);
    if (text) await noteReading(db, page.id, id, { of: hash, text });
    useStates.setState({ [hash]: text ? undefined : 'nothing' });
  } catch {
    // What reads is not on this device yet, or the picture is not.
    useStates.setState({ [hash]: navigator.onLine ? 'failed' : 'away' });
  }
}
