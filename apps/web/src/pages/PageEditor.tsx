import { BlockNoteSchema, defaultInlineContentSpecs, filterSuggestionItems, insertOrUpdateBlockForSlashMenu } from '@blocknote/core';
import { fr } from '@blocknote/core/locales';
import { BlockNoteView, type Theme } from '@blocknote/mantine';
import '@blocknote/mantine/style.css';
import { createReactInlineContentSpec, getDefaultReactSlashMenuItems, SuggestionMenuController, useCreateBlockNote, type DefaultReactSuggestionItem } from '@blocknote/react';
import { DIAGRAM_STARTERS, MENTION } from '@alvea/model';
import { Workflow } from 'lucide-react';
import { useContext, useEffect, useMemo, useRef } from 'react';
import { diagramBlocksExtension } from './diagramBlocks';
import { MentionContext, type MentionTarget } from './mentions';

/**
 * The block editor (BlockNote), loaded only when a page opens. It knows
 * nothing about the database: it receives the page and hands back blocks;
 * PageView saves them. Typing "@" lists objects to mention.
 */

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

const schema = BlockNoteSchema.create({
  inlineContentSpecs: { ...defaultInlineContentSpecs, [MENTION]: Mention },
});

/** The editor painted with the app's tokens: it follows the theme without knowing it. */
const theme: Theme = {
  textColor: {
    primary: 'var(--color-ink)',
    placeholder: 'var(--color-ink-faint)',
    menu: 'var(--color-ink)',
    tooltip: 'var(--color-ink)',
    hovered: 'var(--color-ink)',
    selected: 'var(--color-on-amber)',
    disabled: 'var(--color-ink-faint)',
    muted: 'var(--color-ink-muted)',
    secondary: 'var(--color-ink-muted)',
  },
  backgroundColor: {
    editor: 'transparent',
    menu: 'var(--menu-bg)',
    tooltip: 'var(--menu-bg)',
    hovered: 'var(--menu-hover)',
    selected: 'var(--color-amber)',
    disabled: 'transparent',
    muted: 'var(--menu-hover)',
  },
  border: { color: 'var(--color-line)', colorStrong: 'var(--color-line-strong)' },
  focusRing: { color: 'var(--color-amber)' },
  fontFamily: { default: 'var(--font-sans)' },
  radius: { small: '8px', medium: '12px', large: '16px' },
  shadow: { default: 'var(--menu-shadow)', subtle: 'none' },
  accent: { color: 'var(--color-amber)' },
};

export interface PageEditorProps {
  /** Blocks as saved, or null for an empty page. */
  initialContent: unknown;
  /** Objects that can be mentioned (the page itself excluded by the caller). */
  targets: MentionTarget[];
  onChange(blocks: unknown): void;
  /** "@nouveau titre" when nothing matches: creates the object, returns its id. */
  onCreateTarget(title: string): Promise<string | undefined>;
}

export default function PageEditor({ initialContent, targets, onChange, onCreateTarget }: PageEditorProps) {
  const editor = useCreateBlockNote({
    schema,
    extensions: [diagramBlocksExtension()],
    dictionary: { ...fr, placeholders: { ...fr.placeholders, default: 'Écris, « / » pour un bloc, « @ » pour citer un objet' } },
    initialContent: Array.isArray(initialContent) && initialContent.length > 0 ? (initialContent as never) : undefined,
  });

  // Latest props for the callbacks the editor holds on to.
  const latest = useRef({ targets, onChange, onCreateTarget });
  latest.current = { targets, onChange, onCreateTarget };

  const getMentionItems = useMemo(
    () =>
      async (query: string): Promise<DefaultReactSuggestionItem[]> => {
        const mention = (id: string, title: string) => {
          editor.insertInlineContent([{ type: MENTION, props: { id, title } }, ' ']);
        };
        const items: DefaultReactSuggestionItem[] = latest.current.targets.map((t) => ({
          title: t.title || 'Sans titre',
          subtext: t.context,
          aliases: [t.typeName],
          onItemClick: () => mention(t.id, t.title),
        }));
        const found = filterSuggestionItems(items, query).slice(0, 12);
        const wanted = query.trim();
        if (wanted && !latest.current.targets.some((t) => t.title.toLocaleLowerCase('fr') === wanted.toLocaleLowerCase('fr'))) {
          found.push({
            title: `Créer « ${wanted} »`,
            subtext: 'Nouvelle tâche, citée ici',
            onItemClick: () => {
              void latest.current.onCreateTarget(wanted).then((id) => id && mention(id, wanted));
            },
          });
        }
        return found;
      },
    [editor],
  );

  const getSlashItems = useMemo(
    () => async (query: string) => {
      const items = getDefaultReactSlashMenuItems(editor);
      const code = items.findIndex((i) => 'key' in i && i.key === 'code_block');
      items.splice(code < 0 ? items.length : code + 1, 0, {
        title: 'Diagramme PlantUML',
        subtext: 'Dessiné à partir d’un texte',
        aliases: ['plantuml', 'uml', 'schéma', 'diagramme', 'séquence', 'classes', 'états'],
        group: items[code]?.group ?? 'Avancé',
        icon: <Workflow size={18} />,
        onItemClick: () => {
          insertOrUpdateBlockForSlashMenu(editor, { type: 'codeBlock', props: { language: 'plantuml' }, content: DIAGRAM_STARTERS[0]!.source });
        },
      });
      return filterSuggestionItems(items, query);
    },
    [editor],
  );

  // Ready to write, unless one is already writing elsewhere: the title, while this was loading.
  useEffect(() => {
    if (!document.activeElement?.matches('input, textarea, select, [contenteditable="true"]')) editor.focus();
  }, [editor]);

  return (
    <BlockNoteView
      editor={editor}
      theme={theme}
      onChange={() => latest.current.onChange(editor.document)}
      slashMenu={false}
      className="alv-editor"
      data-testid="page-editor"
    >
      <SuggestionMenuController triggerCharacter="/" getItems={getSlashItems} />
      <SuggestionMenuController triggerCharacter="@" getItems={getMentionItems} />
    </BlockNoteView>
  );
}
