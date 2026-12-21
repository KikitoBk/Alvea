import { describe, expect, it } from 'vitest';
import { diffMentions, extractMentions, pageExcerpt } from './index';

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
