import { createExtension } from '@blocknote/core';
import { diagramsIn, isPlantUml } from '@alvea/model';
import { Plugin, PluginKey, TextSelection, type EditorState } from 'prosemirror-state';
import { Decoration, DecorationSet, type EditorView } from 'prosemirror-view';
import { errorText, pictureUrl } from '../components/Diagrams';
import { drawDiagram } from '../diagrams/render';
import { useUi } from '../state/ui';

/**
 * PlantUML in a page (decision 0027): an ordinary code block whose language is
 * "plantuml", so the page stays readable anywhere. The drawing sits under it,
 * and takes its place until one comes back to change the text.
 */

const key = new PluginKey<ReadonlySet<string>>('plantuml');

interface Found {
  id: string;
  pos: number;
  size: number;
  source: string;
}
function diagramBlocks(state: EditorState): Found[] {
  const found: Found[] = [];
  state.doc.descendants((node, pos, parent) => {
    if (node.type.name === 'codeBlock' && isPlantUml(String(node.attrs.language)))
      found.push({ id: String(parent?.attrs.id ?? pos), pos, size: node.nodeSize, source: node.textContent });
    return !node.isTextblock;
  });
  return found;
}

/** The drawings of one page. Kept apart from the document, so a key pressed never makes them blink. */
class Figures {
  private figures = new Map<string, { dom: HTMLElement; source: string | null; theme: string; timer: number | undefined }>();
  private stopTheme: () => void;
  constructor(private view: EditorView) {
    this.update();
    this.stopTheme = useUi.subscribe((s, before) => {
      if (s.theme !== before.theme) this.update();
    });
  }

  element(id: string): HTMLElement {
    const known = this.figures.get(id);
    if (known) return known.dom;
    const dom = document.createElement('div');
    dom.className = 'puml-figure';
    dom.contentEditable = 'false';
    dom.setAttribute('role', 'button');
    dom.setAttribute('aria-label', 'Modifier le diagramme');
    dom.addEventListener('mousedown', (e) => {
      e.preventDefault();
      this.edit(id);
    });
    this.figures.set(id, { dom, source: null, theme: '', timer: undefined });
    return dom;
  }

  private edit(id: string) {
    const block = diagramBlocks(this.view.state).find((b) => b.id === id);
    if (!block) return;
    this.view.dispatch(this.view.state.tr.setSelection(TextSelection.create(this.view.state.doc, block.pos + block.size - 1)));
    this.view.focus();
  }

  update() {
    const theme = useUi.getState().theme;
    const blocks = diagramBlocks(this.view.state);
    for (const { id, source } of blocks) {
      const dom = this.element(id);
      const figure = this.figures.get(id)!;
      if (figure.source === source && figure.theme === theme) continue;
      const first = figure.source === null;
      Object.assign(figure, { source, theme });
      window.clearTimeout(figure.timer);
      figure.timer = window.setTimeout(() => void this.draw(id, dom, source, theme), first ? 0 : 300);
    }
    for (const [id, figure] of this.figures)
      if (!blocks.some((b) => b.id === id)) {
        window.clearTimeout(figure.timer);
        this.figures.delete(id);
      }
  }

  private async draw(id: string, dom: HTMLElement, source: string, theme: 'ambre' | 'miel') {
    const parts = diagramsIn(source);
    const results = await Promise.all(parts.map((p) => drawDiagram(p.source, theme)));
    const figure = this.figures.get(id);
    if (!figure || figure.source !== source || figure.theme !== theme || this.view.isDestroyed) return;
    const failed = results.findIndex((r) => r.error);
    const ok = results.length > 0 && failed < 0;
    const said = document.createElement('p');
    if (ok) {
      dom.replaceChildren(
        ...results.map((r) => {
          const img = document.createElement('img');
          img.alt = 'Diagramme';
          img.width = r.drawn!.width;
          img.height = r.drawn!.height;
          img.className = r.drawn!.paper ? 'diagram-paper' : '';
          img.src = pictureUrl(r.drawn!.svg);
          return img;
        }),
      );
    } else {
      // The last good drawing stays, faded, above what is wrong.
      said.textContent = failed < 0 ? 'Écris le texte du diagramme.' : errorText(results[failed]!.error!, parts[failed]!.offset);
      dom.querySelector('p')?.remove();
      dom.append(said);
    }
    dom.toggleAttribute('data-stale', !ok);
    const drawn = key.getState(this.view.state) ?? new Set<string>();
    if (drawn.has(id) === ok) return;
    const next = new Set(drawn);
    if (ok) next.add(id);
    else next.delete(id);
    this.view.dispatch(this.view.state.tr.setMeta(key, next).setMeta('addToHistory', false));
  }

  destroy() {
    this.stopTheme();
    for (const f of this.figures.values()) window.clearTimeout(f.timer);
  }
}

export const diagramBlocksExtension = createExtension(() => {
  let figures: Figures | null = null;
  return {
    key: 'plantuml',
    prosemirrorPlugins: [
      new Plugin<ReadonlySet<string>>({
        key,
        /** Which blocks have a drawing to show in place of their text. */
        state: {
          init: () => new Set<string>(),
          apply: (tr, drawn) => (tr.getMeta(key) as ReadonlySet<string> | undefined) ?? drawn,
        },
        view: (view) => {
          figures = new Figures(view);
          // The drawings are asked for once the page knows them.
          queueMicrotask(() => !view.isDestroyed && view.dispatch(view.state.tr.setMeta(key, new Set<string>())));
          return {
            update: () => figures?.update(),
            destroy: () => {
              figures?.destroy();
              figures = null;
            },
          };
        },
        props: {
          decorations(state) {
            const drawn = key.getState(state);
            const { from, to } = state.selection;
            return DecorationSet.create(
              state.doc,
              diagramBlocks(state).flatMap(({ id, pos, size }) => {
                const editing = from > pos && to < pos + size;
                return [
                  Decoration.node(pos, pos + size, { class: 'puml-code', ...(drawn?.has(id) ? { 'data-drawn': '' } : {}), ...(editing ? { 'data-editing': '' } : {}) }),
                  ...(figures ? [Decoration.widget(pos + size, () => figures!.element(id), { key: `plantuml-${id}`, side: -1, ignoreSelection: true, stopEvent: () => true })] : []),
                ];
              }),
            );
          },
        },
      }),
    ],
  };
});
