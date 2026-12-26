import { Check, Plus } from 'lucide-react';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';

export interface Choice {
  value: string;
  label: string;
  /** Instead of its name. */
  look?: ReactNode;
  icon?: ReactNode;
  hint?: ReactNode;
}

const read = (text: string) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('fr').trim();

/** Those that hold what one typed, the exact one first; and what one typed when there is none so. */
export function among(choices: readonly Choice[], text: string): { choices: Choice[]; made: string | null } {
  const wanted = read(text);
  if (!wanted) return { choices: [...choices], made: null };
  const at = (c: Choice) => (read(c.label) === wanted ? 0 : read(c.label).startsWith(wanted) ? 1 : 2);
  const found = choices.filter((c) => read(c.label).includes(wanted)).sort((a, b) => at(a) - at(b));
  return { choices: found, made: found.some((c) => at(c) === 0) ? null : text.trim() };
}

/**
 * What one picks from, one or several, in a small panel: the same everywhere
 * (decision 0053). The arrows move, Enter takes, and what one types is either
 * found or made. Escape closes the panel it is in.
 */
export function PickList({
  label,
  choices,
  offer = (text) => among(choices ?? [], text),
  held = [],
  several = false,
  search,
  make = (text) => `Ajouter « ${text} »`,
  onPick,
  onMake,
  empty,
}: {
  label: string;
  choices?: readonly Choice[];
  /** What to show for what one typed, and what would be made of it. */
  offer?(text: string): { choices: Choice[]; made: string | null };
  held?: readonly string[];
  /** Stays open: one takes several, and takes them off the same way. */
  several?: boolean;
  /** What to write in the field one types in; without it, there is none. */
  search?: string;
  make?(text: string): ReactNode;
  onPick(value: string): void;
  onMake?(text: string): void;
  empty?: ReactNode;
}) {
  const [text, setText] = useState('');
  const [at, setAt] = useState<number | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const id = useId();
  const { choices: shown, made } = offer(text);
  const adds = onMake ? made : null;
  // One that starts so is most often the one meant; else what one typed comes first, and Enter makes it.
  const meant = shown.some((c) => read(c.label).startsWith(read(text)));
  const making = adds ? [{ make: adds }] : [];
  const lines: ({ make: string } | Choice)[] = meant ? [...shown, ...making] : [...making, ...shown];
  const first = !several && held.length > 0 && !text ? shown.findIndex((c) => held.includes(c.value)) : -1;
  const on = Math.min(at ?? (text ? 0 : first), lines.length - 1);

  // A finger would bring the keyboard over the list: only when there is nothing to pick.
  const [types] = useState(() => search !== undefined && (!window.matchMedia('(pointer: coarse)').matches || shown.length === 0));
  useEffect(() => {
    if (!types) box.current?.focus({ preventScroll: true });
  }, [types]);
  useEffect(() => {
    if (on >= 0) document.getElementById(`${id}-${on}`)?.scrollIntoView({ block: 'nearest' });
  }, [id, on]);

  const take = (line: { make: string } | Choice | undefined) => {
    if (!line) return;
    if ('make' in line) onMake?.(line.make);
    else onPick(line.value);
    setText('');
    setAt(null);
  };
  const onKeyDown = (e: React.KeyboardEvent) => {
    const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (step && lines.length > 0) {
      e.preventDefault();
      setAt((((on < 0 && step < 0 ? 0 : on) + step) % lines.length + lines.length) % lines.length);
    } else if (e.key === 'Enter' || (e.key === ' ' && search === undefined)) {
      e.preventDefault();
      take(lines[on]);
    } else if (e.key === 'Backspace' && !text && several && held.length > 0 && search !== undefined) onPick(held.at(-1)!);
  };

  return (
    <div
      ref={box}
      tabIndex={-1}
      onKeyDown={onKeyDown}
      // A click on a line leaves the hands where they were: one goes on writing.
      onMouseDown={(e) => !(e.target instanceof HTMLInputElement) && e.preventDefault()}
      className="outline-none"
    >
      {search !== undefined && (
        <input
          autoFocus={types}
          role="combobox"
          aria-expanded
          aria-controls={id}
          aria-activedescendant={on >= 0 ? `${id}-${on}` : undefined}
          aria-label={search}
          placeholder={search}
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setAt(null);
          }}
          className="mb-1.5 h-10 w-full rounded-xl bg-field px-3 ring-1 ring-line outline-none ring-inset placeholder:text-ink-faint focus:ring-2 focus:ring-amber"
        />
      )}
      <ul id={id} role="listbox" aria-label={label} aria-multiselectable={several || undefined} className="max-h-72 overflow-y-auto overscroll-contain">
        {lines.map((line, i) => {
          const look = `flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left transition-colors ${i === on ? 'bg-ink/[0.09]' : 'hover:bg-ink/[0.06]'}`;
          if ('make' in line)
            return (
              <li key="make" role="presentation">
                <button type="button" id={`${id}-${i}`} role="option" aria-selected={false} tabIndex={-1} onClick={() => take(line)} className={look}>
                  <Plus size={15} className="shrink-0 text-amber" />
                  <span className="min-w-0 flex-1 truncate font-medium">{make(line.make)}</span>
                  {i === on && <span className="shrink-0 text-[12px] text-ink-faint pointer-coarse:hidden">Entrée</span>}
                </button>
              </li>
            );
          const taken = held.includes(line.value);
          return (
            <li key={line.value} role="presentation">
              <button type="button" id={`${id}-${i}`} role="option" aria-selected={taken} aria-label={line.label} tabIndex={-1} onClick={() => take(line)} className={look}>
                {line.icon && <span className="grid w-[18px] shrink-0 place-items-center text-ink-muted">{line.icon}</span>}
                <span className="min-w-0 flex-1 truncate">{line.look ?? <span className="font-medium">{line.label}</span>}</span>
                {line.hint !== undefined && <span className="shrink-0 text-[12.5px] text-ink-faint tabular-nums">{line.hint}</span>}
                <Check size={15} className={`shrink-0 text-amber ${taken ? '' : 'invisible'}`} aria-hidden />
              </button>
            </li>
          );
        })}
      </ul>
      {lines.length === 0 && empty}
    </div>
  );
}
