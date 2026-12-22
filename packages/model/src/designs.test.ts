import { describe, expect, it } from 'vitest';
import { anchorOf, copyToOpen, designOf, designPath, designPieces, elementKind, elementObjectId, exportFileName, formatAnchor, pictureScale, withDesignId } from './index';

const A = 'a'.repeat(64);
const B = 'b'.repeat(64);

describe('designs', () => {
  it('reads what is kept, and nothing of another type', () => {
    const properties = { hash: A, media: `${B} pas-une-empreinte`, boards: 2, stored: 'github:k/d:designs/x.json.gz' };
    expect(designOf({ typeId: 'type.design', properties })).toEqual({ hash: A, media: [B], boards: 2, stored: { owner: 'k', name: 'd', path: 'designs/x.json.gz' } });
    expect(designOf({ typeId: 'type.file', properties })).toBeNull();
    expect(designOf({ typeId: 'type.design', properties: {} })).toBeNull();
  });
  it('sends pictures before the drawing that needs them', () => {
    const path = designPath('Écran d’accueil', A);
    expect(path).toBe('designs/Ecran-d-accueil-aaaaaaaa.json.gz');
    expect(designPieces({ hash: A, media: [B] }, path).map((p) => p.path)).toEqual([expect.stringContaining('.vignettes'), `designs/images/${B}`, path]);
  });
  it('opens the copy that loses nothing', () => {
    const kept = { base: A, changedAt: 5, keptAt: 5 };
    const edited = { base: A, changedAt: 9, keptAt: 5 };
    expect(copyToOpen(null, null)).toBe('new');
    expect(copyToOpen(null, A)).toBe('online');
    expect(copyToOpen(kept, A)).toBe('here');
    expect(copyToOpen(kept, B)).toBe('online');
    expect(copyToOpen(edited, A)).toBe('here');
    expect(copyToOpen(edited, B)).toBe('conflict');
    expect(copyToOpen({ base: null, changedAt: 1, keptAt: 0 }, null)).toBe('here');
  });
  it('copies under another id', () => {
    expect(withDesignId('["~u1-a","1-a/p/f"]', '1-a', '2-b')).toBe('["~u2-b","2-b/p/f"]');
  });
});

describe('elements of a design', () => {
  const anchor = { design: 'd1', page: 'p1', shape: 's1' };

  it('an anchor is written and read back, and only on what has one', () => {
    const properties = { anchor: formatAnchor(anchor) };
    expect(anchorOf({ typeId: 'type.component', properties })).toEqual(anchor);
    expect(anchorOf({ typeId: 'type.file', properties })).toEqual(anchor);
    expect(anchorOf({ typeId: 'type.task', properties })).toBeNull();
    for (const bad of ['', 'd1/p1', 'd1//s1', 'a/b/c/d', null]) expect(anchorOf({ typeId: 'type.component', properties: { anchor: bad } })).toBeNull();
  });

  it('two devices linking the same element make the same object', () => {
    expect(elementObjectId('d1', 's1')).toBe(elementObjectId('d1', 's1'));
    expect(elementObjectId('d1', 's1')).not.toBe(elementObjectId('d2', 's1'));
  });

  it('pictures fit a card, whatever the size drawn', () => {
    expect(pictureScale(240, 100)).toBe(2);
    expect(pictureScale(4800, 100)).toBe(0.1);
    expect(pictureScale(10, 10)).toBe(4);
    expect(pictureScale(0, 0)).toBe(1);
  });

  it('exports have a name a disk accepts', () => {
    expect(exportFileName('Bouton / Valider', 'png')).toBe('Bouton - Valider.png');
    expect(exportFileName('  ', 'svg')).toBe('element.svg');
    expect(exportFileName(undefined, 'pdf')).toBe('element.pdf');
  });

  it('kinds read in French, unknown ones too', () => {
    expect(elementKind('board')).toBe('Planche');
    expect(elementKind('something-new')).toBe('Élément');
  });
});
