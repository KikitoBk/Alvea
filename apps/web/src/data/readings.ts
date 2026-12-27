import { KEPT_AT, keptPlace, type AlvObject, type SheetElement } from '@alvea/model';
import type { PowerSyncDatabase } from '@powersync/web';
import { loadBlob } from './files';
import { noteReading } from './sheets';

/**
 * What is written on a scanned page (decision 0055): read on the device while
 * one goes on, and kept with the picture, where the search finds it. Nothing
 * of it shows: one only finds the page. By the bytes of the pictures being read.
 */
const under = new Set<string>();

/** One that says it was not read yet (`unread`). The page may be closed before it is over; without network, it waits for it. */
export async function readPicture(db: PowerSyncDatabase, page: Pick<AlvObject, 'id' | 'spaceId' | 'properties'>, e: Pick<SheetElement, 'id' | 'hash' | 'unread'>): Promise<void> {
  const { id, hash, unread } = e;
  if (!hash || !unread || under.has(hash)) return;
  under.add(hash);
  try {
    const [{ readPage }, picture] = await Promise.all([import('../scan/reader'), loadBlob(page.spaceId, hash, keptPlace(page.properties[KEPT_AT], hash))]);
    const { text, title } = await readPage(picture);
    await noteReading(db, page.id, { id, hash, text, title: unread === 'title' ? title : '' });
  } catch {
    // What reads is not on this device yet, or the picture is not: again once there is network, or when the page is next opened.
    if (!navigator.onLine) window.addEventListener('online', () => void readPicture(db, page, e), { once: true });
  } finally {
    under.delete(hash);
  }
}
