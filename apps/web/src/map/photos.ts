import { fileOf, type AlvObject, type Id } from '@alvea/model';
import { EXIF_WITHIN, photoFacts, type PhotoFacts } from '@alvea/model/atlas';
import { useEffect, useState } from 'react';
import { getBlob, onBlobChange } from '../data/blobs';

/** What the files say of where they were taken: read again each time the app opens, never written anywhere. */
const read = new Map<string, PhotoFacts | null>();

/** undefined: its bytes are not on this device. */
async function factsOf(hash: string, name: string): Promise<PhotoFacts | null | undefined> {
  const known = read.get(hash);
  if (known !== undefined) return known;
  const blob = (await getBlob(hash).catch(() => undefined))?.blob;
  if (!blob) return undefined;
  // In a HEIC the block can be after the picture.
  const part = /hei[cf]$/i.test(name) || /hei[cf]/i.test(blob.type) ? blob : blob.slice(0, EXIF_WITHIN);
  const facts = await part.arrayBuffer().then((b) => photoFacts(new Uint8Array(b)), () => null);
  read.set(hash, facts);
  return facts;
}

const photoOf = (o: AlvObject) => {
  const file = fileOf(o);
  return file?.kind === 'image' && o.typeId === 'type.file' ? file : null;
};

/** Where and when each was taken, for those whose file is here and says so. Read little by little: nothing waits for it. */
export function usePhotoFacts(objects: readonly AlvObject[]): ReadonlyMap<Id, PhotoFacts> {
  const [facts, setFacts] = useState<ReadonlyMap<Id, PhotoFacts>>(new Map());
  const [arrived, setArrived] = useState(0);
  const key = objects.map((o) => o.id).join(' ');
  useEffect(() => {
    let here = true;
    void (async () => {
      const out = new Map<Id, PhotoFacts>();
      for (const [i, o] of objects.entries()) {
        const file = photoOf(o);
        const f = file && (await factsOf(file.hash, o.title));
        if (!here) return;
        if (f) out.set(o.id, f);
        // The page breathes between two batches.
        if (i % 20 === 19) await new Promise((r) => window.setTimeout(r));
      }
      setFacts((before) => (before.size === 0 && out.size === 0 ? before : out));
    })();
    return () => {
      here = false;
    };
  }, [key, arrived]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const hashes = new Set(objects.flatMap((o) => photoOf(o)?.hash ?? []));
    if (hashes.size === 0) return;
    return onBlobChange((k) => k !== '*' && hashes.has(k) && !read.has(k) && setArrived((n) => n + 1));
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return facts;
}
