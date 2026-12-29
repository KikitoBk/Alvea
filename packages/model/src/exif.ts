/**
 * Where and when a photo was taken (decision 0060), when its file says so. The
 * block is the same in a JPEG, a HEIC or a WebP: « Exif », then a small TIFF. It
 * is looked for rather than the file read whole. Pure.
 *
 * Android empties the position of the photos it hands to a page from its
 * gallery: what is left reads as nothing, never as a point off Africa.
 */
import { pointAt, type GeoPoint } from './where';
import { momentOf } from './when';

export interface PhotoFacts {
  at: GeoPoint | null;
  /** A date as Alvéa writes them. Without its time zone, a photo says the time of the device that looks at it. */
  taken: string | null;
}

/** The start is enough: the block comes before the picture. */
export const EXIF_WITHIN = 512 * 1024;

export function photoFacts(bytes: Uint8Array): PhotoFacts | null {
  for (let i = 0; i + 14 < bytes.length; i++) {
    // "Exif\0\0"
    if (bytes[i] !== 0x45 || bytes[i + 1] !== 0x78 || bytes[i + 2] !== 0x69 || bytes[i + 3] !== 0x66 || bytes[i + 4] !== 0 || bytes[i + 5] !== 0) continue;
    const facts = readTiff(new DataView(bytes.buffer, bytes.byteOffset + i + 6, bytes.length - i - 6));
    if (facts) return facts;
  }
  return null;
}

interface Tag {
  type: number;
  count: number;
  at: number;
}
const SIZES = [0, 1, 1, 2, 4, 8, 1, 1, 2, 4, 8, 4, 8];

function readTiff(view: DataView): PhotoFacts | null {
  try {
    const little = view.getUint16(0) === 0x4949;
    if ((!little && view.getUint16(0) !== 0x4d4d) || view.getUint16(2, little) !== 42) return null;
    const tags = (from: number): Map<number, Tag> => {
      const out = new Map<number, Tag>();
      const count = view.getUint16(from, little);
      for (let k = 0; k < count && k < 300; k++) {
        const at = from + 2 + k * 12;
        const type = view.getUint16(at + 2, little);
        const n = view.getUint32(at + 4, little);
        out.set(view.getUint16(at, little), { type, count: n, at: (SIZES[type] ?? 0) * n > 4 ? view.getUint32(at + 8, little) : at + 8 });
      }
      return out;
    };
    const text = (t: Tag | undefined): string => (t && t.type === 2 && t.count < 100 ? String.fromCharCode(...Array.from({ length: t.count }, (_, k) => view.getUint8(t.at + k))).split('\0')[0]!.trim() : '');
    const pointer = (t: Tag | undefined): Map<number, Tag> | null => (t && t.type === 4 ? tags(view.getUint32(t.at, little)) : null);
    const main = tags(view.getUint32(4, little));

    const gps = pointer(main.get(0x8825));
    const degrees = (t: Tag | undefined): number | null => {
      if (!t || t.type !== 5 || t.count < 1) return null;
      let sum = 0;
      for (let k = 0; k < Math.min(3, t.count); k++) {
        const under = view.getUint32(t.at + k * 8 + 4, little);
        if (under === 0) return null;
        sum += view.getUint32(t.at + k * 8, little) / under / 60 ** k;
      }
      return sum;
    };
    const [ns, ew] = [text(gps?.get(1)).toUpperCase(), text(gps?.get(3)).toUpperCase()];
    const [lat, lon] = [degrees(gps?.get(2)), degrees(gps?.get(4))];
    const real = lat !== null && lon !== null && lat <= 90 && lon <= 180 && (lat !== 0 || lon !== 0) && /^[NS]$/.test(ns) && /^[EW]$/.test(ew);
    const at = real ? pointAt(ns === 'S' ? -lat : lat, ew === 'W' ? -lon : lon) : null;

    const exif = pointer(main.get(0x8769));
    const m = /^(\d{4}):(\d{2}):(\d{2}) (\d{2}):(\d{2}):(\d{2})$/.exec(text(exif?.get(0x9003)));
    const zone = /^[+-]\d{2}:\d{2}$/.exec(text(exif?.get(0x9011)))?.[0] ?? '';
    const date = m && Number(m[1]) > 1900 ? new Date(`${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}${zone}`) : null;
    const taken = date && !Number.isNaN(date.getTime()) ? momentOf(date) : null;
    return at || taken ? { at, taken } : null;
  } catch {
    // Cut short, or not what it says.
    return null;
  }
}
