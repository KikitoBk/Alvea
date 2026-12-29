import { INK_WIDTHS, inkColor, type InkColor } from '@alvea/model/ink';
import { Check, CopyPlus, Eraser, Highlighter, Lasso, PenLine, Redo2, Trash2, Undo2, type LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { COLOR_NAMES } from '../notebook/colors';
import { useInkBox, type InkMode, type InkStyle } from '../state/ink';

const TOOLS: [InkMode, string, LucideIcon][] = [
  ['pen', 'Stylo', PenLine],
  ['marker', 'Surligneur', Highlighter],
  ['rubber', 'Gomme', Eraser],
  ['lasso', 'Lasso', Lasso],
];
const PEN: readonly InkColor[] = ['auto', 'stone', 'copper', 'coral', 'rose', 'violet', 'blue', 'lagoon', 'sage', 'honey', 'white'];
const MARKER: readonly InkColor[] = ['honey', 'coral', 'rose', 'violet', 'blue', 'lagoon', 'sage'];
const WIDTHS = ['Fin', 'Moyen', 'Épais'] as const;

const Colour = ({ color, auto, on, onClick }: { color: InkColor; auto: string; on: boolean; onClick(): void }) => (
  <button type="button" aria-label={color === 'auto' ? 'Encre' : COLOR_NAMES[color]} title={color === 'auto' ? 'Encre : claire sur un fond sombre' : COLOR_NAMES[color]} aria-pressed={on} onClick={onClick} className="grid h-11 w-9 shrink-0 place-items-center">
    <span className="sheet-swatch size-7 rounded-full" data-on={on || undefined} style={{ background: inkColor(color, auto) }} />
  </button>
);
const Act = ({ icon: Icon, label, onClick, disabled = false, children }: { icon: LucideIcon; label: string; onClick(): void; disabled?: boolean; children?: ReactNode }) => (
  <button type="button" aria-label={label} title={label} disabled={disabled} onClick={onClick} className="flex h-11 min-w-11 shrink-0 items-center justify-center gap-2 rounded-[14px] px-2.5 font-medium text-ink-muted transition-colors hover:bg-ink/[0.07] hover:text-ink disabled:opacity-35">
    <Icon size={18} />
    {children}
  </button>
);

/**
 * What one draws with. One bar, the colours in reach: choosing one is one touch,
 * as with pens on a table. It says so when a tool wants something first.
 */
export function InkTools({ picked, auto, onColor, onCopy, onRemove, onDone, back }: { picked: number; /** The ink one has here when one chooses none. */ auto: string; onColor(color: InkColor): void; onCopy?(): void; onRemove(): void; onDone(): void; /** Where nothing else on the screen goes back. */ back?: { undo(): void; redo(): void; canUndo: boolean; canRedo: boolean } }) {
  const box = useInkBox();
  const { mode, stylus, drawn, keep } = box;
  const style: InkStyle | null = mode === 'pen' ? box.pen : mode === 'marker' ? box.marker : null;
  const put = (some: Partial<InkStyle>) => keep(mode === 'marker' ? { marker: { ...box.marker, ...some } } : { pen: { ...box.pen, ...some } });
  const hint = mode === 'rubber' ? 'Passe sur un trait : il s’efface en entier.' : mode === 'lasso' && picked === 0 ? 'Entoure des traits pour les déplacer, les agrandir ou les recolorer.' : null;
  return (
    <div className="flex max-w-full flex-col items-center gap-2 max-lg:w-full">
      {!drawn && !hint && <p className="menu-solid rounded-full px-4 py-2 text-[13.5px]">{stylus ? 'Le stylet dessine, un doigt déplace.' : 'Un doigt dessine, deux doigts déplacent.'}</p>}
      <div role="toolbar" aria-label="Dessiner" className="menu-solid flex max-w-full flex-wrap items-center justify-center gap-x-2 gap-y-1 rounded-[22px] p-1.5 max-lg:w-full max-lg:flex-col-reverse" data-testid="ink-tools">
        <div className="flex max-w-full items-center max-lg:w-full max-lg:justify-between">
          <div className="flex items-center gap-0.5">
            {TOOLS.map(([key, label, Icon]) => (
              <button key={key} type="button" aria-label={label} title={label} aria-pressed={mode === key} onClick={() => keep({ mode: key })} className={`grid size-12 shrink-0 place-items-center rounded-[14px] transition-colors ${mode === key ? 'ui-active' : 'text-ink-muted hover:bg-ink/[0.07] hover:text-ink'}`}>
                <Icon size={20} />
              </button>
            ))}
          </div>
          <div className="flex items-center">
            {back && (
              <>
                <Act icon={Undo2} label="Annuler" disabled={!back.canUndo} onClick={back.undo} />
                <Act icon={Redo2} label="Rétablir" disabled={!back.canRedo} onClick={back.redo} />
              </>
            )}
            <button type="button" aria-label="Terminer" onClick={onDone} className={`btn-amber ml-1 flex h-11 min-w-11 items-center justify-center gap-1.5 rounded-full font-semibold lg:hidden ${back ? 'px-3 sm:px-4' : 'px-4'}`}>
              <Check size={17} /> <span className={back ? 'max-sm:hidden' : ''}>Terminer</span>
            </button>
          </div>
        </div>
        <span aria-hidden className="h-6 w-px shrink-0 bg-ink/15 max-lg:hidden" />
        <div className="flex min-h-11 max-w-full items-center gap-1 max-lg:w-full max-lg:justify-center">
          {hint && <p className="px-2 text-center text-[13.5px] text-ink-muted">{hint}</p>}
          {!hint && style && (
            <>
              {WIDTHS.map((name, i) => (
                <button key={name} type="button" aria-label={name} title={name} aria-pressed={style.width === i} onClick={() => put({ width: i as InkStyle['width'] })} className={`grid h-11 w-10 shrink-0 place-items-center rounded-[14px] ${style.width === i ? 'ui-active' : 'text-ink-muted hover:text-ink'}`}>
                  <span className="rounded-full bg-current" style={mode === 'marker' ? { width: 20, height: 3 + 4 * i } : { width: 4 + INK_WIDTHS.pen[i]! * 6, height: 4 + INK_WIDTHS.pen[i]! * 6 }} />
                </button>
              ))}
              <span aria-hidden className="mx-1 h-6 w-px shrink-0 bg-ink/15" />
            </>
          )}
          {!hint && (style || picked > 0) && (
            <div className="flex min-w-0 overflow-x-auto [scrollbar-width:none]">
              {(mode === 'marker' ? MARKER : PEN).map((c) => (
                <Colour key={c} color={c} auto={auto} on={style?.color === c} onClick={() => (style ? put({ color: c }) : onColor(c))} />
              ))}
            </div>
          )}
          {picked > 0 && mode === 'lasso' && (
            <>
              {onCopy && <Act icon={CopyPlus} label="Dupliquer" onClick={onCopy} />}
              <Act icon={Trash2} label="Supprimer" onClick={onRemove} />
            </>
          )}
        </div>
        <button type="button" onClick={onDone} className="btn-amber flex h-11 items-center gap-1.5 rounded-full px-4 font-semibold max-lg:hidden">
          <Check size={17} /> Terminer
        </button>
      </div>
    </div>
  );
}
