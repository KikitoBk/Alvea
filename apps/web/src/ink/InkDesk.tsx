import type { Drawn, InkColor, Stroke } from '@alvea/model/ink';
import { useEffect, useMemo, useState, type ComponentProps } from 'react';
import { useInkBox } from '../state/ink';
import { InkSurface, type InkSurfaceProps } from './InkSurface';
import { InkTools } from './InkTools';

const NONE: ReadonlySet<string> = new Set();

export interface InkDeskProps extends Omit<InkSurfaceProps, 'picked' | 'onPick' | 'onMove' | 'onRub'> {
  onRub(ids: ReadonlySet<string>): void;
  /** Moved or recoloured: returns their new names, to go on holding them. */
  onChange(strokes: ReadonlyArray<{ was: string; now: Stroke }>): readonly string[];
  /** The same again, a little further; returns their names. */
  onCopy?(strokes: readonly Drawn[]): readonly string[];
  onDone(): void;
  back?: ComponentProps<typeof InkTools>['back'];
  /** Where the bar goes. */
  className?: string;
}

/** Drawing: the page under the pen, and what one draws with (decision 0058). The same on a notebook and on a canvas. */
export function InkDesk({ onChange, onCopy, onDone, back, className = '', ...surface }: InkDeskProps) {
  const [names, setNames] = useState<ReadonlySet<string>>(NONE);
  const mode = useInkBox((s) => s.mode);
  const { strokes, onRub } = surface;
  // Gone, by someone else or by going back: no longer held.
  const picked = useMemo(() => {
    const some = strokes.filter((s) => names.has(s.id));
    return some.length === names.size ? names : some.length === 0 ? NONE : new Set(some.map((s) => s.id));
  }, [strokes, names]);
  useEffect(() => {
    if (mode !== 'lasso') setNames(NONE);
  }, [mode]);
  const chosen = () => strokes.filter((s) => picked.has(s.id));
  const change = (list: ReadonlyArray<{ was: string; now: Stroke }>) => setNames(new Set(onChange(list)));
  const remove = () => {
    onRub(picked);
    setNames(NONE);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (/^(INPUT|TEXTAREA|SELECT)$/.test((e.target as HTMLElement).tagName)) return;
      if (e.key === 'Escape') {
        if (picked.size > 0) setNames(NONE);
        else onDone();
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && picked.size > 0) remove();
      else return;
      e.preventDefault();
      e.stopPropagation();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  });

  return (
    <>
      <InkSurface {...surface} picked={picked} onPick={setNames} onMove={change} />
      <div className={`pointer-events-none absolute inset-x-3 bottom-4 z-10 flex justify-center max-md:bottom-3 [&>*]:pointer-events-auto ${className}`}>
        <InkTools
          picked={picked.size}
          auto={surface.auto}
          onColor={(color: InkColor) => change(chosen().map((s) => ({ was: s.id, now: { ...s, color } })))}
          onCopy={onCopy && (() => setNames(new Set(onCopy(chosen()))))}
          onRemove={remove}
          onDone={onDone}
          back={back}
        />
      </div>
    </>
  );
}
