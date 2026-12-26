import { filterSuggestionItems, insertOrUpdateBlockForSlashMenu } from '@blocknote/core';
import { fr } from '@blocknote/core/locales';
import { withCollaboration } from '@blocknote/core/yjs';
import { BlockNoteView, type Theme } from '@blocknote/mantine';
import '@blocknote/mantine/style.css';
import { getDefaultReactSlashMenuItems, SuggestionMenuController, useCreateBlockNote, type DefaultReactSuggestionItem } from '@blocknote/react';
import { DIAGRAM_STARTERS, MENTION, type SharedState } from '@alvea/model';
import { Workflow } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Awareness } from 'y-protocols/awareness';
import { LIVE, joinPage } from '../data/live';
import { diagramBlocksExtension } from './diagramBlocks';
import { absorb, blocksOf, fragmentOf, isSaved, readPage, receive, stateOf } from './liveDoc';
import { TypeIcon } from '../components/ui';
import type { MentionTarget } from './mentions';
import type { PageInsert } from './pageBlocks';
import { schema } from './schema';

/**
 * The block editor (BlockNote), loaded only when a page opens. It knows
 * nothing about the database: it receives the page and hands back blocks;
 * PageView saves them. Typing "@" lists objects to mention.
 *
 * It writes in a shared document (decision 0033): what changes elsewhere,
 * saved or live, comes in without touching what is being written here.
 */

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

/** The page as it is now. `known`: the last saved version that is in it. */
export interface Written {
  blocks: unknown;
  shared: SharedState;
  known: unknown;
}

export interface Person {
  name: string;
  color: string;
}

/** What others wrote is saved here too, if after this long their own device has not. */
const THEIRS = 8000;
const SAVED = Symbol('saved');

export interface PageEditorProps {
  pageId: string;
  /** The page as saved, now: when it changes, the change comes in. */
  content: unknown;
  /** Who writes here, for the others. Null without an account: nobody else can be there. */
  me: Person | null;
  /** The others who have this page open. */
  onPeople(people: Person[]): void;
  /** Objects that can be mentioned (the page itself excluded by the caller). */
  targets: MentionTarget[];
  /** Something to save. `read` gives it when the time comes; `mine` is false for what someone else wrote. */
  onChange(read: () => Written, mine: boolean): void;
  /** What the "/" menu adds to the editor's own blocks. */
  inserts: PageInsert[];
  /** "@nouveau titre" when nothing matches: creates the object, returns its id. */
  onCreateTarget(title: string): Promise<string | undefined>;
}

/** What each block is for, in fewer words than the editor's own. */
const SAID: Record<string, string> = {
  heading: 'Une grande partie',
  heading_2: 'Une partie',
  heading_3: 'Une petite partie',
  toggle_heading: 'Une partie qui se replie',
  toggle_heading_2: 'Une partie qui se replie',
  toggle_heading_3: 'Une partie qui se replie',
  quote: 'Un passage de quelqu’un',
  toggle_list: 'Des lignes à déplier',
  numbered_list: 'Un, deux, trois',
  bullet_list: 'Des points, sans ordre',
  check_list: 'Des cases à cocher',
  paragraph: 'Du texte, tout simplement',
  code_block: 'Du code, avec ses couleurs',
  divider: 'Un trait entre deux parties',
  table: 'Des cases à remplir',
  image: 'Une photo, un dessin',
  video: 'Un film à lire ici',
  audio: 'Un son à écouter ici',
  file: 'Un fichier joint',
  emoji: 'Un emoji',
};
const plain = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase('fr');
/** What starts by what one types comes before what only holds it, or is said to be like it. */
function nearest<T extends DefaultReactSuggestionItem>(items: T[], query: string): T[] {
  const wanted = plain(query.trim());
  if (!wanted) return items;
  const far = (title: string) => (plain(title).startsWith(wanted) ? 0 : plain(title).split(/[\s’']+/).some((w) => w.startsWith(wanted)) ? 1 : 2);
  // Sorted, they are no longer by group: its title would come back again and again.
  return items.map((i) => ({ ...i, group: undefined, far: far(i.title) })).sort((a, b) => a.far - b.far).map(({ far: _, ...i }) => i as unknown as T);
}

export default function PageEditor({ pageId, content, me, onPeople, targets, inserts, onChange, onCreateTarget }: PageEditorProps) {
  const [{ doc, awareness }] = useState(() => {
    const doc = readPage(content, pageId);
    return { doc, awareness: new Awareness(doc) };
  });
  const editor = useCreateBlockNote(
    withCollaboration({
      collaboration: { fragment: fragmentOf(doc), user: { name: me?.name ?? '', color: me?.color ?? '#000000' }, provider: { awareness } },
      schema,
      extensions: [diagramBlocksExtension()],
      dictionary: { ...fr, placeholders: { ...fr.placeholders, default: 'Écris, « / » pour un bloc, « @ » pour citer un objet' } },
    }),
  );

  // Latest props for the callbacks the editor holds on to.
  const latest = useRef({ targets, inserts, onChange, onCreateTarget, onPeople });
  latest.current = { targets, inserts, onChange, onCreateTarget, onPeople };

  // What is saved, here or elsewhere, comes in. Its own echo changes nothing.
  const known = useRef(content);
  const check = useRef(() => {});
  useEffect(() => {
    if (content == null || JSON.stringify(content) === JSON.stringify(known.current)) return;
    absorb(doc, content, pageId, SAVED, known.current);
    known.current = content;
    // It may lack what was written here meanwhile: two windows, or a version from the server.
    check.current();
  }, [doc, content, pageId]);

  useEffect(() => {
    let timer = 0;
    const read = () => {
      const blocks = blocksOf(doc);
      return { blocks, shared: stateOf(doc, blocks), known: known.current };
    };
    const onUpdate = (_: Uint8Array, origin: unknown) => {
      if (origin === SAVED) return;
      if (origin !== LIVE) return latest.current.onChange(read, true);
      check.current();
    };
    const saveMissing = () => {
      if (!isSaved(doc, known.current, pageId)) latest.current.onChange(read, false);
    };
    check.current = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(saveMissing, THEIRS);
    };
    doc.on('update', onUpdate);
    return () => {
      window.clearTimeout(timer);
      doc.off('update', onUpdate);
      if (timer) saveMissing();
    };
  }, [doc, pageId]);

  // My name may be read after the page.
  useEffect(() => {
    if (me) awareness.setLocalStateField('user', me);
  }, [awareness, me]);
  const closing = useRef(0);
  useEffect(() => {
    window.clearTimeout(closing.current);
    return () => void (closing.current = window.setTimeout(() => awareness.destroy()));
  }, [awareness]);

  const signedIn = me !== null;
  useEffect(() => {
    if (!signedIn) return;
    const people = () =>
      latest.current.onPeople([...awareness.getStates()].flatMap(([id, state]) => (id !== doc.clientID && state.user ? [state.user as Person] : [])));
    awareness.on('change', people);
    const leave = joinPage(pageId, doc, awareness, (update) => receive(doc, update, pageId, LIVE));
    return () => {
      leave();
      awareness.off('change', people);
      latest.current.onPeople([]);
    };
  }, [doc, awareness, pageId, signedIn]);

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
          icon: (
            <span style={{ color: t.color }}>
              <TypeIcon name={t.icon} size={18} />
            </span>
          ),
          onItemClick: () => mention(t.id, t.title),
        }));
        const found = nearest(filterSuggestionItems(items, query), query).slice(0, 12);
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
      const items = getDefaultReactSlashMenuItems(editor).map((i) => ({ ...i, subtext: ('key' in i && SAID[i.key as string]) || i.subtext }));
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
      const mine: DefaultReactSuggestionItem[] = latest.current.inserts.map(({ block, then, ...item }) => ({
        ...item,
        onItemClick: () =>
          void block().then((made) => {
            if (!made) return;
            const { id } = insertOrUpdateBlockForSlashMenu(editor, made as never);
            then?.({ ...made, id });
          }),
      }));
      // Text comes first: that is what a page is made of.
      return nearest(filterSuggestionItems([...items, ...mine], query), query);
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
      slashMenu={false}
      className="alv-editor"
      data-testid="page-editor"
    >
      <SuggestionMenuController triggerCharacter="/" getItems={getSlashItems} />
      <SuggestionMenuController triggerCharacter="@" getItems={getMentionItems} />
    </BlockNoteView>
  );
}
