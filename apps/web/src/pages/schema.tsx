import { BlockNoteSchema, defaultBlockSpecs, defaultInlineContentSpecs } from '@blocknote/core';
import { createReactBlockSpec, createReactInlineContentSpec } from '@blocknote/react';
import { MENTION, PAGE_VIEW, SUBPAGE, readPageView } from '@alvea/model';
import { useContext, type ReactNode } from 'react';
import { MentionContext } from './mentions';
import { PageBlocksContext } from './pageBlocks';

/** What a page can hold: BlockNote's blocks, mentions of objects, sub-pages and views. */

const Mention = createReactInlineContentSpec(
  {
    type: MENTION,
    propSchema: { id: { default: '' }, title: { default: '' } },
    content: 'none',
  },
  {
    render: function MentionChip({ inlineContent }) {
      const { titleOf, open } = useContext(MentionContext);
      const { id, title } = inlineContent.props;
      const current = titleOf(id);
      return (
        <span
          className="mention-chip"
          data-mention-id={id}
          data-missing={current === undefined || undefined}
          role="link"
          tabIndex={-1}
          onClick={() => current !== undefined && open(id)}
        >
          @{current ?? title}
        </span>
      );
    },
  },
);

/** What is in the text without being text: the editor leaves it its keys, clicks and drags. */
const Inset = ({ children }: { children: ReactNode }) => (
  <div contentEditable={false} className="page-inset">
    {children}
  </div>
);

const SubPage = createReactBlockSpec(
  { type: SUBPAGE, propSchema: { page: { default: '' }, title: { default: '' } }, content: 'none' },
  {
    render: function SubPageBlock({ block }) {
      const blocks = useContext(PageBlocksContext);
      return <Inset>{blocks ? blocks.subpage(block.props) : <p>{block.props.title || 'Sans titre'}</p>}</Inset>;
    },
  },
);

const DataView = createReactBlockSpec(
  { type: PAGE_VIEW, propSchema: { def: { default: '' }, view: { default: '' } }, content: 'none' },
  {
    render: function DataViewBlock({ block, editor }) {
      const blocks = useContext(PageBlocksContext);
      return (
        <Inset>
          {blocks ? (
            blocks.view({
              id: block.id,
              ...block.props,
              onDef: (def) => void editor.updateBlock(block.id, { props: { def } }),
              onRemove: () => void editor.removeBlocks([block.id]),
            })
          ) : (
            <p>{readPageView(block.props.def)?.name || 'Vue'}</p>
          )}
        </Inset>
      );
    },
  },
);

/** The editor would take a click in a table for a click on its block, and select it whole. */
function leftAlone<S extends ReturnType<typeof SubPage> | ReturnType<typeof DataView>>(spec: S): S {
  const render = spec.implementation.render as (this: { renderType?: string }, ...args: unknown[]) => object;
  spec.implementation.render = function (this: { renderType?: string }, ...args: unknown[]) {
    const view = render.apply(this, args);
    if (this.renderType === 'nodeView') Object.assign(view, { stopEvent: (e: Event) => !e.type.startsWith('drag') && e.type !== 'drop' });
    return view;
  } as never;
  return spec;
}

export const schema = BlockNoteSchema.create({
  blockSpecs: { ...defaultBlockSpecs, [SUBPAGE]: leftAlone(SubPage()), [PAGE_VIEW]: leftAlone(DataView()) },
  inlineContentSpecs: { ...defaultInlineContentSpecs, [MENTION]: Mention },
});
