/**
 * Files (decision 0016): what a file is, from its name and type, and where its
 * bytes go. Pure: reading, keeping and sending them is the app's job.
 */
import type { Id } from './types';

export type FileKind = 'image' | 'video' | 'audio' | 'pdf' | 'text' | 'model3d' | 'other';

/** 3D formats the viewer opens. */
export const MODEL_FORMATS = ['glb', 'gltf', 'stl', '3mf', 'obj', 'ply', 'fbx', 'dae'] as const;
export type ModelFormat = (typeof MODEL_FORMATS)[number];

const TEXT_FORMATS = new Set(
  'txt md markdown csv tsv json yaml yml toml ini cfg log xml html css js jsx ts tsx py rs go c h cpp hpp cs java kt gd gdshader glsl sh bat sql tscn tres godot gcode'.split(' '),
);
const IMAGE_FORMATS = new Set('png jpg jpeg gif webp avif svg bmp ico'.split(' '));

/** "piece.v2.STL" → "stl"; "" without one. */
export function extensionOf(name: string): string {
  const m = name.match(/[^./\\]\.([a-z\d]{1,10})$/i);
  return m ? m[1]!.toLowerCase() : '';
}

/** The name first: browsers do not know most 3D formats, and call many text files anything. */
export function fileKind(name: string, mime = ''): FileKind {
  const ext = extensionOf(name);
  if ((MODEL_FORMATS as readonly string[]).includes(ext)) return 'model3d';
  if (ext === 'pdf' || mime === 'application/pdf') return 'pdf';
  if (IMAGE_FORMATS.has(ext)) return 'image';
  if (TEXT_FORMATS.has(ext)) return 'text';
  if (mime.startsWith('video/')) return 'video';
  if (mime.startsWith('audio/')) return 'audio';
  if (mime.startsWith('image/')) return 'image';
  if (mime.startsWith('text/')) return 'text';
  return 'other';
}

/** 3D-printing formats are drawn with Z up, the others with Y up. */
export function upAxisOf(format: string): 'y' | 'z' {
  return format === 'stl' || format === '3mf' ? 'z' : 'y';
}

export interface NewFile {
  typeKey: 'file' | 'model3d';
  title: string;
  properties: Record<string, string | number>;
}

/** The object to create for a file someone adds. */
export function describeFile(file: { name: string; type: string; size: number }, hash: string): NewFile {
  const kind = fileKind(file.name, file.type);
  const format = extensionOf(file.name);
  return {
    typeKey: kind === 'model3d' ? 'model3d' : 'file',
    title: file.name,
    properties: {
      ...(format ? { format: format.toUpperCase() } : {}),
      size: file.size,
      ...(file.type ? { mime: file.type } : {}),
      hash,
      ...(kind === 'model3d' ? { up: upAxisOf(format) } : {}),
    },
  };
}

/** The file an object holds, or null. Its title can change: the format says what it is. */
export function fileOf(object: { title: string; properties: Record<string, unknown> }): { hash: string; kind: FileKind; format: string; mime: string; size: number; name: string } | null {
  const { hash, format, mime, size } = object.properties;
  if (typeof hash !== 'string' || !/^[0-9a-f]{64}$/.test(hash)) return null;
  const ext = typeof format === 'string' ? format.toLowerCase() : '';
  const title = object.title.trim() || 'fichier';
  const name = ext && extensionOf(title) !== ext ? `${title}.${ext}` : title;
  const type = typeof mime === 'string' ? mime : '';
  return { hash, kind: fileKind(name, type), format: ext, mime: type, size: typeof size === 'number' ? size : 0, name };
}

/** Where a file is kept online: under its alvéole, whose members alone may read it. */
export const storagePath = (spaceId: Id, key: string) => `${spaceId}/${key}`;

/** A small picture of an image or a 3D model, kept beside it. */
export const thumbKey = (hash: string) => `${hash}.thumb`;

/** The largest file the free server takes. A larger one stays on the device. */
export const MAX_ONLINE_SIZE = 50 * 1024 * 1024;
