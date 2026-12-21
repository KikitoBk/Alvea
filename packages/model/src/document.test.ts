import { describe, expect, it } from 'vitest';
import { diffMentions, extractMentions, pageExcerpt, pageMarkdown } from './index';

const page = [
  {
    id: 'b1',
    type: 'paragraph',
    content: [
      { type: 'text', text: 'Voir ', styles: {} },
      { type: 'mention', props: { id: 'o1', title: 'Ancien titre' } },
      { type: 'text', text: ' et ', styles: {} },
      { type: 'link', href: 'https://x', content: [{ type: 'text', text: 'un lien', styles: {} }] },
    ],
    children: [{ id: 'b2', type: 'paragraph', content: [{ type: 'mention', props: { id: 'o2', title: 'B' } }], children: [] }],
  },
  {
    id: 'b3',
    type: 'table',
    content: { type: 'tableContent', rows: [{ cells: [[{ type: 'mention', props: { id: 'o1', title: 'A' } }], [{ type: 'text', text: 'cellule', styles: {} }]] }] },
    children: [],
  },
];

describe('pages', () => {
  it('finds every mention once, nested blocks and tables included', () => {
    expect(extractMentions(page)).toEqual(['o1', 'o2']);
    expect(extractMentions(null)).toEqual([]);
  });

  it('keeps the mentions relations in step, never to itself', () => {
    const existing = [
      { id: 'r1', toId: 'o1' },
      { id: 'r9', toId: 'gone' },
    ];
    expect(diffMentions('page', ['o1', 'o2', 'page'], existing)).toEqual({ add: ['o2'], remove: ['r9'] });
    expect(diffMentions('page', [], existing)).toEqual({ add: [], remove: ['r1', 'r9'] });
  });

  it('makes a plain-text excerpt with current titles', () => {
    expect(pageExcerpt(page, (id) => (id === 'o1' ? 'Tâche A' : undefined))).toBe('Voir @Tâche A et un lien @B @Tâche A cellule');
    expect(pageExcerpt(page, () => 'X', 12)).toBe('Voir @X et…');
  });
});

describe('page as Markdown', () => {
  it('keeps the structure GitHub understands, mentions as plain titles', () => {
    const blocks = [
      { type: 'heading', props: { level: 2 }, content: [{ type: 'text', text: 'Contexte', styles: {} }], children: [] },
      { type: 'paragraph', content: [{ type: 'text', text: 'Voir ', styles: {} }, { type: 'mention', props: { id: 'o1' } }, { type: 'text', text: ' vite', styles: { bold: true } }], children: [] },
      { type: 'numberedListItem', content: [{ type: 'text', text: 'un', styles: {} }], children: [{ type: 'bulletListItem', content: [{ type: 'text', text: 'détail', styles: {} }], children: [] }] },
      { type: 'numberedListItem', content: [{ type: 'text', text: 'deux', styles: {} }], children: [] },
      { type: 'checkListItem', props: { checked: true }, content: [{ type: 'link', href: 'https://x.y', content: [{ type: 'text', text: 'lien', styles: {} }] }], children: [] },
      { type: 'paragraph', content: [{ type: 'text', text: 'Fin', styles: { code: true } }], children: [] },
    ];
    expect(pageMarkdown(blocks, (id) => (id === 'o1' ? 'Le graphe' : undefined))).toBe(
      '## Contexte\n\nVoir Le graphe **vite**\n\n1. un\n  - détail\n2. deux\n- [x] [lien](https://x.y)\n\n`Fin`',
    );
  });
});
