import { BlockNoteSchema, defaultInlineContentSpecs } from '@blocknote/core';
import { createReactInlineContentSpec } from '@blocknote/react';
import { MENTION } from '@alvea/model';
import { useContext } from 'react';
import { MentionContext } from './mentions';

/** What a page can hold: BlockNote's blocks, and mentions of objects. */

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

export const schema = BlockNoteSchema.create({
  inlineContentSpecs: { ...defaultInlineContentSpecs, [MENTION]: Mention },
});
