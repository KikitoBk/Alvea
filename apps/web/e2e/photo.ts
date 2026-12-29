import type { Page } from '@playwright/test';

/** A photograph as a phone writes it, with where and when it was taken: `taken` as `2027:04:12 14:32:10`, Paris time. */
export async function photo(page: Page, { lat, lon, taken, hue = 30 }: { lat: number; lon: number; taken: string; hue?: number }): Promise<Buffer> {
  const plain = Buffer.from(
    await page.evaluate((hue) => {
      const c = Object.assign(document.createElement('canvas'), { width: 480, height: 480 });
      const g = c.getContext('2d')!;
      const sky = g.createLinearGradient(0, 0, 0, 480);
      sky.addColorStop(0, `hsl(${hue} 80% 78%)`);
      sky.addColorStop(1, `hsl(${hue + 30} 70% 52%)`);
      g.fillStyle = sky;
      g.fillRect(0, 0, 480, 480);
      g.fillStyle = `hsl(${hue + 20} 90% 92%)`;
      g.beginPath();
      g.arc(330, 150, 56, 0, 7);
      g.fill();
      for (const [y, l] of [[300, 38], [360, 27], [420, 17]] as const) {
        g.fillStyle = `hsl(${hue + 200} 35% ${l}%)`;
        g.beginPath();
        g.moveTo(0, 480);
        for (let x = 0; x <= 480; x += 10) g.lineTo(x, y + 34 * Math.sin(x / 70 + y));
        g.lineTo(480, 480);
        g.fill();
      }
      return c.toDataURL('image/jpeg', 0.86).split(',')[1]!;
    }, hue),
    'base64',
  );
  const out: number[] = [];
  const n = (v: number, bytes: number) => { for (let i = 0; i < bytes; i++) out.push((v >> (8 * i)) & 255); };
  const chars = (s: string) => out.push(...Buffer.from(`${s}\0`));
  const later = () => { const at = out.length; n(0, 4); return at; };
  const here = (at: number) => { for (let i = 0; i < 4; i++) out[at + i] = (out.length >> (8 * i)) & 255; };
  const entry = (tag: number, type: number, count: number) => { n(tag, 2); n(type, 2); n(count, 4); };
  const dms = (v: number) => { const a = Math.abs(v); const d = Math.floor(a); const m = Math.floor((a - d) * 60); n(d, 4); n(1, 4); n(m, 4); n(1, 4); n(Math.round(((a - d) * 60 - m) * 60_000), 4); n(1000, 4); };
  const side = (tag: number, letter: string) => { entry(tag, 2, 2); out.push(letter.charCodeAt(0), 0, 0, 0); };
  chars('II*'); n(8, 4);
  n(2, 2); entry(0x8769, 4, 1); const exif = later(); entry(0x8825, 4, 1); const gps = later(); n(0, 4);
  here(exif); n(2, 2); entry(0x9003, 2, 20); const when = later(); entry(0x9011, 2, 7); const zone = later(); n(0, 4);
  here(when); chars(taken); here(zone); chars('+02:00');
  here(gps); n(4, 2); side(1, lat < 0 ? 'S' : 'N'); entry(2, 5, 3); const latAt = later(); side(3, lon < 0 ? 'W' : 'E'); entry(4, 5, 3); const lonAt = later(); n(0, 4);
  here(latAt); dms(lat); here(lonAt); dms(lon);
  const size = out.length + 8;
  return Buffer.concat([plain.subarray(0, 2), Buffer.from([0xff, 0xe1, size >> 8, size & 255]), Buffer.from('Exif\0\0'), Buffer.from(out), plain.subarray(2)]);
}
