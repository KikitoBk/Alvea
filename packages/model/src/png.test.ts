/// <reference types="node" />
import { crc32, inflateSync } from 'node:zlib';
import { expect, it } from 'vitest';
import { encodePng } from './index';

it('writes PNG files others can read, large ones included', () => {
  for (const [width, height] of [[1, 1], [3, 2], [200, 150]] as const) {
    const pixels = Uint8Array.from({ length: width * height * 4 }, (_, i) => (i * 7) % 256);
    const png = Buffer.from(encodePng(pixels, width, height));
    expect(png.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
    const chunks: Record<string, Buffer> = {};
    for (let at = 8; at < png.length; ) {
      const length = png.readUInt32BE(at);
      expect(png.readUInt32BE(at + 8 + length)).toBe(crc32(png.subarray(at + 4, at + 8 + length)));
      chunks[png.subarray(at + 4, at + 8).toString()] = png.subarray(at + 8, at + 8 + length);
      at += length + 12;
    }
    expect([chunks.IHDR!.readUInt32BE(0), chunks.IHDR!.readUInt32BE(4)]).toEqual([width, height]);
    // inflateSync checks the sum at the end.
    const raw = inflateSync(chunks.IDAT!);
    const rows = Array.from({ length: height }, (_, y) => raw.subarray(y * (width * 4 + 1) + 1, (y + 1) * (width * 4 + 1)));
    expect(Buffer.concat(rows).equals(Buffer.from(pixels))).toBe(true);
  }
});
