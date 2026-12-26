import { describe, expect, it } from 'vitest';
import { BASE_OBJECT_TYPES, convertObject, describeFile, extensionOf, fileKind, fileOf, formatBytes, formatPlace, keptPlace, keptPlaces, mediaName, openableFiles, parsePlace, repositoryPath, joinNote, splitNote, viewFields, withPlace, type AlvObject } from './index';

const HASH = 'a'.repeat(64);

describe('notes', () => {
  it('keeps one text as a title and a body, and gives it back', () => {
    expect(splitNote('Idée\n\nDes lignes\n- et des points\n')).toEqual({ title: 'Idée', body: 'Des lignes\n- et des points' });
    expect(splitNote('  Seule  ')).toEqual({ title: 'Seule', body: null });
    expect(splitNote('')).toEqual({ title: '', body: null });
    const text = 'Un\ndeux\n\ntrois';
    const { title, body } = splitNote(text);
    expect(joinNote(title, body)).toBe(text);
  });

  it('becomes a task: its body turns into the page, its colour goes', () => {
    const task = BASE_OBJECT_TYPES.find((t) => t.key === 'task')!;
    const note = { title: 'Idée', properties: { body: 'Voir\n- ceci', color: 'rose' }, content: null } as unknown as AlvObject;
    expect(convertObject(note, task)).toEqual({
      properties: {},
      content: [
        { type: 'paragraph', content: [{ type: 'text', text: 'Voir', styles: {} }] },
        { type: 'bulletListItem', content: [{ type: 'text', text: 'ceci', styles: {} }] },
      ],
    });
    // Going back and forth between types loses nothing, except the text that moved to the page.
    const quest = { ...note, properties: { body: 'Voir', reward: 12, status: 'todo' } } as unknown as AlvObject;
    expect(convertObject(quest, task, true).properties).toEqual({ reward: 12, status: 'todo' });
    // A page already written is never replaced.
    expect(convertObject({ ...note, content: ['déjà'] }, task).content).toEqual(['déjà']);
  });
});

describe('files', () => {
  it('knows what a file is, by its name first', () => {
    expect(extensionOf('piece.v2.STL')).toBe('stl');
    expect(extensionOf('.gitignore')).toBe('');
    expect(fileKind('piece.stl')).toBe('model3d');
    expect(fileKind('scene.gltf', 'model/gltf+json')).toBe('model3d');
    expect(fileKind('player.gd', 'application/octet-stream')).toBe('text');
    expect(fileKind('photo', 'image/heic')).toBe('image');
    expect(fileKind('plan.pdf')).toBe('pdf');
    expect(fileKind('film.mp4', 'video/mp4')).toBe('video');
    expect(fileKind('archive.zip', 'application/zip')).toBe('other');
  });

  it('describes a file as an object, and reads it back after a rename', () => {
    const made = describeFile({ name: 'Cryptex.stl', type: '', size: 2_400_000 }, HASH);
    expect(made).toEqual({ typeKey: 'model3d', title: 'Cryptex.stl', properties: { format: 'STL', size: 2_400_000, hash: HASH, up: 'z' } });
    expect(fileOf({ title: 'Anneau du cryptex', properties: made.properties })).toMatchObject({ kind: 'model3d', format: 'stl', name: 'Anneau du cryptex.stl' });
    expect(fileOf({ title: 'x', properties: {} })).toBeNull();
    // Never a path or anything else in place of a hash.
    expect(fileOf({ title: 'x', properties: { hash: '../autre/secret' } })).toBeNull();
  });

  it('writes sizes in French', () => {
    expect(formatBytes(820)).toBe('820 o');
    expect(formatBytes(2_400_000).replace(/\s/g, ' ')).toBe('2,4 Mo');
    expect(formatBytes(123_456_789).replace(/\s/g, ' ')).toBe('123 Mo');
  });

  it('keeps its inner workings out of filters and columns', () => {
    const keys = viewFields(BASE_OBJECT_TYPES.filter((t) => t.key === 'model3d')).map((f) => f.key);
    expect(keys).toEqual(['title', 'format', 'size', 'up', 'tags']);
  });
});

describe('files in a GitHub repository', () => {
  it('gives each a readable path of its own', () => {
    expect(repositoryPath('Été, pièce n°2.STL', HASH)).toBe('fichiers/Ete-piece-n-2-aaaaaaaa.stl');
    expect(repositoryPath('***', HASH)).toBe('fichiers/fichier-aaaaaaaa');
  });
  it('reads back where a file is, and nothing outside the repository', () => {
    const place = { owner: 'kiki', name: 'pieces-3d', path: 'fichiers/a-1.stl' };
    expect(parsePlace(formatPlace(place))).toEqual(place);
    expect(parsePlace('github:kiki/pieces:../autre')).toBeNull();
    expect(parsePlace(null)).toBeNull();
  });
  it('says for each picture of a page where it is', () => {
    const [a, b] = ['a'.repeat(64), `b${'0'.repeat(63)}`];
    const at = (path: string) => ({ owner: 'kiki', name: 'photos', path });
    const kept = withPlace(withPlace(undefined, a, at('fichiers/Tarte aaaa.jpg')), b, at('fichiers/plage.jpg'));
    expect(keptPlace(kept, a)).toEqual(at('fichiers/Tarte aaaa.jpg'));
    expect(keptPlace(kept, b)).toEqual(at('fichiers/plage.jpg'));
    expect(keptPlace(kept, 'c'.repeat(64))).toBeNull();
    // Another repository since: the last one said is the one.
    expect(keptPlaces(withPlace(kept, b, { ...at('x.jpg'), name: 'autre' })).size).toBe(2);
    expect(keptPlace(withPlace(kept, b, { ...at('x.jpg'), name: 'autre' }), b)?.name).toBe('autre');
    // Never a way out of the repository, never a reason to stop.
    expect(keptPlaces(`${a.slice(0, 16)} github:kiki/photos:../../x\nn’importe quoi\n`).size).toBe(0);
    expect(keptPlaces(3).size).toBe(0);
  });
  it('names a picture after what shows it', () => {
    expect(repositoryPath(mediaName('Tarte aux pommes n. 2', 'image/jpeg'), HASH)).toBe('fichiers/Tarte-aux-pommes-n-2-aaaaaaaa.jpg');
    expect(mediaName('', 'image/webp')).toBe('image.webp');
    expect(mediaName('Dessin', 'image/svg+xml')).toBe('Dessin.svg');
    expect(mediaName('Acte', 'application/octet-stream')).toBe('Acte');
  });
  it('lists what can be opened, 3D first', () => {
    const tree = [
      { type: 'blob', path: 'README.md', size: 1 },
      { type: 'blob', path: 'docs/plan.pdf', size: 2 },
      { type: 'tree', path: 'pieces' },
      { type: 'blob', path: 'pieces/anneau.stl', size: 3 },
      { type: 'blob', path: 'fichiers/.vignettes/x.webp', size: 4 },
    ];
    expect(openableFiles(tree).map((f) => f.path)).toEqual(['pieces/anneau.stl', 'docs/plan.pdf']);
  });
});
