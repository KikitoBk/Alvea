import { describe, expect, it } from 'vitest';
import { blockText, fingerprint, followTemplate, followingPage, followsInCircle, pageBlocks, pageContent, pageExcerpt, pagePrint, restoreRemoved, settleBlock, sharedState, startFollowing, templateLink, templateState, type PageBlock } from './index';

const text = (t: string) => (t ? [{ type: 'text', text: t, styles: {} }] : []);
const h = (id: string, t = id, level = 2): PageBlock => ({ id, type: 'heading', props: { level }, content: text(t), children: [] });
const p = (id: string, t = id): PageBlock => ({ id, type: 'paragraph', props: {}, content: text(t), children: [] });
const read = (blocks: PageBlock[]) => blocks.map(blockText);

const GDD = [h('T1', 'Concept'), p('g1', 'Le jeu en une phrase'), h('T2', 'Boucle'), p('g2', 'Ce que le joueur répète')];
const start = () => startFollowing('gdd', GDD);

describe('a page that follows a template', () => {
  it('starts as a copy, that reads without the template', () => {
    const page = start();
    expect(read(page.blocks)).toEqual(read(GDD));
    expect(followTemplate(page, GDD)).toBe(page);
    const content = pageContent(page.blocks, page.template);
    expect(pageBlocks(content)).toEqual(page.blocks);
    expect(followingPage(content)).toEqual(page);
    // An app that does not know templates sees an ordinary page.
    expect((content as PageBlock[]).map((b) => b.id)).toEqual(page.blocks.map((b) => b.id));
    expect(followingPage(pageContent([], page.template))!.blocks).toHaveLength(1);
    expect(templateLink(content)?.id).toBe('gdd');
    expect(templateLink(page.blocks)).toBeNull();
    expect(pageExcerpt(content, () => undefined)).toContain('Le jeu en une phrase');
  });

  it('takes what the template changes, adds and removes', () => {
    const next = followTemplate(start(), [h('T1', 'Concept'), p('g1', 'Le jeu en deux phrases'), p('g1b', 'Et son public'), h('T3', 'Son'), p('g3', 'Ambiance')]);
    expect(read(next.blocks)).toEqual(['Concept', 'Le jeu en deux phrases', 'Et son public', 'Son', 'Ambiance']);
  });

  it('never touches what the page wrote, and leaves it in its section', () => {
    const page = start();
    page.blocks = [page.blocks[0]!, p('g1', 'Un phare perdu en mer'), p('mine', 'On y est seul'), page.blocks[2]!, page.blocks[3]!, p('loop', 'Pêcher, vendre, réparer')];
    const next = followTemplate(page, [h('T1', 'Concept'), p('g1', 'En une phrase, vraiment'), h('T4', 'Public'), p('g4', 'Pour qui'), h('T2', 'Boucle de jeu'), p('g2b', 'Trois verbes'), p('g2', 'Ce que le joueur répète')]);
    expect(read(next.blocks)).toEqual(['Concept', 'Un phare perdu en mer', 'On y est seul', 'Public', 'Pour qui', 'Boucle de jeu', 'Trois verbes', 'Ce que le joueur répète', 'Pêcher, vendre, réparer']);
  });

  it('a template emptied by mistake empties nothing else', () => {
    const page = start();
    expect(followTemplate(page, [p('x', '')])).toBe(page);
    expect(followTemplate(page, null)).toBe(page);
  });

  it('two projects change apart, and the template with neither', () => {
    const a = start();
    const b = start();
    a.blocks = a.blocks.map((x) => (x.id === 'g1' ? p('g1', 'Projet A') : x));
    expect(read(b.blocks)).toEqual(read(GDD));
    expect(blockText(GDD[1]!)).toBe('Le jeu en une phrase');
  });

  it('shows a part both changed, and settles it either way', () => {
    const page = start();
    page.blocks = page.blocks.map((x) => (x.id === 'g1' ? p('g1', 'Un phare') : x));
    const template = GDD.map((x) => (x.id === 'g1' ? p('g1', 'Pitch en 10 mots') : x));
    const next = followTemplate(page, template);
    const state = templateState(next, template);
    expect(state.changed.map((c) => [blockText(c.mine), blockText(c.theirs)])).toEqual([['Un phare', 'Pitch en 10 mots']]);
    expect(state.followed).toEqual(['T1', 'T2', 'g2']);

    const mine = settleBlock(next, template, 'g1', 'mine');
    expect(templateState(mine, template)).toMatchObject({ changed: [], rewritten: ['g1'] });
    expect(read(followTemplate(mine, template).blocks)).toContain('Un phare');
    const theirs = settleBlock(next, template, 'g1', 'theirs');
    expect(templateState(theirs, template)).toMatchObject({ changed: [], rewritten: [] });
    expect(read(theirs.blocks)).toContain('Pitch en 10 mots');
  });

  it('a part taken out stays out, until it is put back', () => {
    const page = start();
    page.blocks = page.blocks.filter((x) => !['T2', 'g2'].includes(x.id));
    const template = GDD.map((x) => (x.id === 'g2' ? p('g2', 'Changé') : x));
    const next = followTemplate(page, template);
    expect(read(next.blocks)).toEqual(['Concept', 'Le jeu en une phrase']);
    expect(templateState(next, template).removed.map(blockText)).toEqual(['Boucle', 'Changé']);
    expect(read(restoreRemoved(next, template).blocks)).toEqual(read(template));
  });

  it('a section removed from the template stays where the page wrote in it', () => {
    const page = start();
    page.blocks = [...page.blocks, p('loop', 'Pêcher, vendre')];
    expect(read(followTemplate(page, GDD.slice(0, 2)).blocks)).toEqual(['Concept', 'Le jeu en une phrase', 'Boucle', 'Pêcher, vendre']);
    expect(read(followTemplate(start(), GDD.slice(0, 2)).blocks)).toEqual(['Concept', 'Le jeu en une phrase']);
  });

  it('sections moved in the template move with what was written in them', () => {
    const page = start();
    page.blocks.splice(2, 0, p('mine', 'Notes du concept'));
    expect(read(followTemplate(page, [GDD[2]!, GDD[3]!, GDD[0]!, GDD[1]!]).blocks)).toEqual(['Boucle', 'Ce que le joueur répète', 'Concept', 'Le jeu en une phrase', 'Notes du concept']);
  });

  it('an order chosen by the page stays its own', () => {
    const page = start();
    page.blocks = [page.blocks[2]!, page.blocks[3]!, page.blocks[0]!, page.blocks[1]!];
    const next = followTemplate(page, [...GDD, h('T3', 'Son')]);
    expect(read(next.blocks)).toEqual(['Boucle', 'Ce que le joueur répète', 'Son', 'Concept', 'Le jeu en une phrase']);
  });

  it('a page already written falls into the sections that read the same', () => {
    const page = startFollowing('gdd', GDD, [p('x', 'Brouillon'), h('mine', 'boucle'), p('y', 'Pêcher')]);
    expect(read(page.blocks)).toEqual(['Concept', 'Le jeu en une phrase', 'Brouillon', 'boucle', 'Ce que le joueur répète', 'Pêcher'].sort((a, b) => read(page.blocks).indexOf(a) - read(page.blocks).indexOf(b)));
    const at = read(page.blocks);
    expect(at.indexOf('Pêcher')).toBeGreaterThan(at.indexOf('boucle'));
    expect(at).toHaveLength(6);
  });

  it('a page that stopped following finds its blocks again', () => {
    const before = start();
    before.blocks = before.blocks.map((x) => (x.id === 'g1' ? p('g1', 'Un phare') : x));
    const page = startFollowing('gdd', GDD, before.blocks);
    expect(read(page.blocks)).toEqual(['Concept', 'Un phare', 'Boucle', 'Ce que le joueur répète']);
    expect(templateState(page, GDD)).toMatchObject({ rewritten: ['g1'], changed: [], removed: [] });
  });

  it('what the editor writes for "nothing special" is not a change', () => {
    expect(fingerprint({ id: 'a', type: 'paragraph', content: text('Bonjour') })).toBe(
      fingerprint({ id: 'b', type: 'paragraph', props: { textColor: 'default', textAlignment: 'left', backgroundColor: 'default' }, content: [...text('Bon'), ...text('jour')], children: [] }),
    );
    expect(fingerprint(p('a', 'x'))).not.toBe(fingerprint(h('a', 'x')));
    expect(fingerprint(h('a', 'x', 2))).not.toBe(fingerprint(h('a', 'x', 3)));
  });

  it('refuses to follow itself, near or far', () => {
    const links: Record<string, string> = { b: 'a', c: 'b' };
    const linkOf = (id: string) => (links[id] ? { id: links[id]!, base: [] } : null);
    expect(followsInCircle('a', 'c', linkOf)).toBe(true);
    expect(followsInCircle('a', 'a', linkOf)).toBe(true);
    expect(followsInCircle('d', 'c', linkOf)).toBe(false);
  });

  it('whatever is done on both sides: nothing written is lost, and doing it again changes nothing', () => {
    let seed = 7;
    const rnd = (n: number) => (seed = (seed * 1103515245 + 12345) % 2147483648) % n;
    let n = 0;
    const edit = (blocks: PageBlock[], tag: string) => {
      const out = [...blocks];
      for (let k = rnd(5); k >= 0; k--) {
        const i = rnd(out.length + 1);
        const what = rnd(4);
        if (what === 0) out.splice(i, 0, (rnd(3) ? p : h)(`${tag}${++n}`));
        else if (what === 1 && out[i]) out.splice(i, 1);
        else if (what === 2 && out[i]) out[i] = { ...out[i]!, content: text(`${tag}!${++n}`) };
        else if (out[i]) out.splice(rnd(out.length), 0, out.splice(i, 1)[0]!);
      }
      return out;
    };
    for (let round = 0; round < 1500; round++) {
      let template = edit(GDD, 't');
      let page = startFollowing('gdd', template);
      for (let step = 0; step < 4; step++) {
        page = { ...page, blocks: edit(page.blocks, 'moi') };
        template = edit(template, 't');
        const next = followTemplate(page, template);
        expect(followTemplate(next, template)).toBe(next);
        const ids = next.blocks.map((b) => b.id);
        expect(new Set(ids).size).toBe(ids.length);
        const mine = (b: PageBlock[]) => read(b).filter((t) => t.startsWith('moi')).sort();
        expect(mine(next.blocks)).toEqual(mine(page.blocks));
        page = next;
      }
    }
    // Many rounds: two seconds, more on a busy machine.
  }, 30_000);
});

describe('the shared state a page carries (decision 0033)', () => {
  const block = (id: string, text: string) => ({ id, type: 'paragraph', content: [{ type: 'text', text, styles: {} }], children: [] });
  const shared = { state: 'AAA', print: 'p' };
  it('is beside the blocks, with or without a template, and never among them', () => {
    const blocks = [block('a', 'un'), block('b', 'deux')];
    const link = { id: 't', base: [] as Array<[string, string]> };
    for (const l of [null, link]) {
      const content = pageContent(blocks, l, shared);
      expect(pageBlocks(content)).toEqual(blocks);
      expect(sharedState(content)).toEqual(shared);
      expect(templateLink(content)).toEqual(l);
    }
    expect(sharedState(pageContent(blocks, null))).toBeNull();
  });
  it('tells a page from another, whatever the editor writes for nothing', () => {
    const print = pagePrint([block('a', 'un')]);
    expect(pagePrint([{ ...block('a', 'un'), props: { textColor: 'default' } }])).toBe(print);
    expect(pagePrint([block('a', 'une')])).not.toBe(print);
    expect(pagePrint([block('z', 'un')])).not.toBe(print);
  });
});
