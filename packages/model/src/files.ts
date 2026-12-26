/**
 * Files (decision 0016): what a file is, from its name and type, and where its
 * bytes go. Pure: reading, keeping and sending them is the app's job.
 */
import { isPlantUml } from './diagrams';
import type { Id } from './types';

export type FileKind = 'image' | 'video' | 'audio' | 'pdf' | 'text' | 'epub' | 'model3d' | 'diagram' | 'other';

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
  if (isPlantUml(ext)) return 'diagram';
  if (ext === 'epub' || mime === 'application/epub+zip') return 'epub';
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
export function fileOf(object: { title: string; properties: Record<string, unknown> }): { hash: string; kind: FileKind; format: string; mime: string; size: number; name: string; stored: GitHubPlace | null } | null {
  const { hash, format, mime, size } = object.properties;
  if (typeof hash !== 'string' || !/^[0-9a-f]{64}$/.test(hash)) return null;
  const ext = typeof format === 'string' ? format.toLowerCase() : '';
  const title = object.title.trim() || 'fichier';
  const name = ext && extensionOf(title) !== ext ? `${title}.${ext}` : title;
  const type = typeof mime === 'string' ? mime : '';
  return { hash, kind: fileKind(name, type), format: ext, mime: type, size: typeof size === 'number' ? size : 0, name, stored: parsePlace(object.properties.stored) };
}

/** Where a file is kept online: under its alvéole, whose members alone may read it. */
export const storagePath = (spaceId: Id, key: string) => `${spaceId}/${key}`;

/** A small picture of an image or a 3D model, kept beside it. */
export const thumbKey = (hash: string) => `${hash}.thumb`;

/** The largest file the free server takes. A larger one stays on the device. */
export const MAX_ONLINE_SIZE = 50 * 1024 * 1024;

// ---------------------------------------------------------------------------
// Files kept in a GitHub repository (decision 0017)

/** Where a file is in a repository. */
export interface GitHubPlace {
  owner: string;
  name: string;
  path: string;
}

/** The largest file GitHub accepts in a repository. */
export const MAX_GITHUB_SIZE = 100 * 1024 * 1024;

const FOLDER = 'fichiers';

/** A path one can read in the repository, that two different files never share. */
export function repositoryPath(name: string, hash: string): string {
  const ext = extensionOf(name);
  const base = (ext ? name.slice(0, -(ext.length + 1)) : name)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\w-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  return `${FOLDER}/${base || 'fichier'}-${hash.slice(0, 8)}${ext ? `.${ext}` : ''}`;
}

export const thumbPath = (hash: string) => `${FOLDER}/.vignettes/${hash}.webp`;

export const formatPlace = (p: GitHubPlace) => `github:${p.owner}/${p.name}:${p.path}`;

export function parsePlace(value: unknown): GitHubPlace | null {
  const m = typeof value === 'string' ? value.match(/^github:([\w.-]+)\/([\w.-]+):(.+)$/) : null;
  if (!m || m[3]!.split('/').some((part) => part === '..' || part === '.' || part === '')) return null;
  return { owner: m[1]!, name: m[2]!, path: m[3]! };
}

/**
 * Where files that are not objects are: the pictures of a page, the photos of a
 * family tree. One line each on the object that shows them, `<start of the
 * hash> github:owner/name:path`. Those without a line are on the account.
 */
export const KEPT_AT = 'kept_at';
const mark = (hash: string) => hash.slice(0, 16);

export function keptPlaces(kept: unknown): Map<string, GitHubPlace> {
  const out = new Map<string, GitHubPlace>();
  for (const line of typeof kept === 'string' ? kept.split('\n') : []) {
    const place = parsePlace(line.slice(17));
    if (place && /^[0-9a-f]{16} /.test(line)) out.set(line.slice(0, 16), place);
  }
  return out;
}
export const keptPlace = (kept: unknown, hash: string): GitHubPlace | null => keptPlaces(kept).get(mark(hash)) ?? null;

/** With one more, or the new place of one that had one. */
export function withPlace(kept: unknown, hash: string, place: GitHubPlace): string {
  return [...keptPlaces(kept).set(mark(hash), place)].map(([m, p]) => `${m} ${formatPlace(p)}`).join('\n');
}

/** What a file that has no name of its own is called in a repository: after what shows it. */
export function mediaName(title: string, mime: string): string {
  const [, sub = ''] = mime.toLowerCase().match(/^[a-z]+\/([a-z0-9]+)/) ?? [];
  const ext = sub === 'jpeg' ? 'jpg' : sub === 'octet' || sub.length > 5 ? '' : sub;
  return `${title.trim().replaceAll('.', ' ') || 'image'}${ext ? `.${ext}` : ''}`;
}

/** Files of a repository worth showing in Alvéa, from its tree: what the app can open. */
export function openableFiles(tree: unknown): Array<{ path: string; size: number; kind: FileKind }> {
  if (!Array.isArray(tree)) return [];
  return (tree as Array<Record<string, unknown>>)
    .filter((e) => e.type === 'blob' && typeof e.path === 'string' && !e.path.includes('/.vignettes/'))
    .map((e) => ({ path: e.path as string, size: Number(e.size ?? 0), kind: fileKind(e.path as string) }))
    .filter((f) => f.kind === 'model3d' || f.kind === 'image' || f.kind === 'pdf' || f.kind === 'epub')
    .sort((a, b) => Number(b.kind === 'model3d') - Number(a.kind === 'model3d') || a.path.localeCompare(b.path));
}
