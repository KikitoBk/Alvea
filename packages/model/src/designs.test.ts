import { describe, expect, it } from 'vitest';
import { copyToOpen, designOf, designPath, designPieces, withDesignId } from './index';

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
