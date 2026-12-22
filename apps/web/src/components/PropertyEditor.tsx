import { findOption, formatPropertyValue, type PropertyDef, type PropertyValue } from '@alvea/model';
import { Check, Plus, Star } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Badge } from './ui';

/**
 * One editor per property kind, shared by every view (table cell, context
 * panel…). Changing the editor changes it everywhere.
 */
export function PropertyEditor({
  def,
  value,
  onChange,
  onAddChoice,
}: {
  def: PropertyDef;
  value: PropertyValue | undefined;
  onChange: (value: PropertyValue) => void;
  /** For a property of one's own: makes a choice that is not there yet, and gives it to the object. */
  onAddChoice?: (label: string) => void;
}) {
  if (def.source) return <SourcedValue def={def} value={value ?? null} />;
  switch (def.kind) {
    case 'select':
      return <SelectMenu def={def} value={typeof value === 'string' ? value : null} onChange={onChange} onAddChoice={onAddChoice} />;
    case 'rating':
      return <RatingInput max={def.max ?? 5} value={typeof value === 'number' ? value : 0} onChange={onChange} />;
    case 'checkbox':
      return (
        <input
          type="checkbox"
          className="size-3.5 accent-amber"
          checked={value === true}
          onChange={(e) => onChange(e.target.checked)}
          aria-label={def.label}
        />
      );
    case 'date':
      return (
        <input
          type="date"
          aria-label={def.label}
          // An empty date shows nothing until hovered or focused, instead of "mm/dd/yyyy" on every row.
          data-empty={typeof value !== 'string' || value === ''}
          className="h-7 w-full min-w-0 rounded-lg bg-transparent px-1.5 text-ink-muted transition-colors hover:bg-ink/[0.06] focus:bg-ink/[0.08] focus:outline-none data-[empty=true]:text-transparent data-[empty=true]:hover:text-ink-faint data-[empty=true]:focus:text-ink-muted"
          value={typeof value === 'string' ? value : ''}
          onChange={(e) => onChange(e.target.value || null)}
        />
      );
    case 'multiSelect':
      // Free tags are typed; choices are picked.
      if (def.options?.length || (def.owner && def.key !== 'tags')) return <SelectMenu def={def} value={Array.isArray(value) ? value : []} onChange={onChange} onAddChoice={onAddChoice} />;
      return (
        <TextInput
          label={def.label}
          value={Array.isArray(value) ? value.join(', ') : ''}
          placeholder="tag, tag…"
          onCommit={(text) =>
            onChange(
              text
                .split(',')
                .map((s) => s.trim())
                .filter(Boolean),
            )
          }
        />
      );
    case 'number':
      return (
        <span className="flex items-center">
          <TextInput
            label={def.label}
            type="number"
            value={typeof value === 'number' ? String(value) : ''}
            onCommit={(text) => onChange(text === '' ? null : Number(text))}
            className={def.suffix ? '!w-auto field-sizing-content min-w-8 [appearance:textfield]' : ''}
          />
          {def.suffix && typeof value === 'number' && <span className="text-ink-muted">{def.suffix}</span>}
        </span>
      );
    default:
      if (def.multiline) return <TextArea label={def.label} value={typeof value === 'string' ? value : ''} onCommit={(text) => onChange(text || null)} />;
      return (
        <TextInput
          label={def.label}
          type={def.kind === 'url' ? 'url' : 'text'}
          value={typeof value === 'string' ? value : ''}
          onCommit={(text) => onChange(text || null)}
        />
      );
  }
}

/** Commits on blur or Enter, so typing doesn't write to the database on every key. */
export function TextInput({
  value,
  onCommit,
  label,
  placeholder = '—',
  type = 'text',
  className = '',
}: {
  value: string;
  onCommit: (value: string) => void;
  label: string;
  placeholder?: string;
  type?: string;
  className?: string;
}) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  const commit = () => {
    if (draft !== value) onCommit(draft);
  };
  return (
    <input
      type={type}
      aria-label={label}
      value={draft}
      placeholder={placeholder}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur();
        if (e.key === 'Escape') {
          setDraft(value);
          e.currentTarget.blur();
        }
      }}
      className={`h-7 w-full min-w-0 rounded-lg bg-transparent px-1.5 transition-colors placeholder:text-ink-faint hover:bg-ink/[0.06] focus:bg-ink/[0.08] focus:ring-1 focus:ring-amber/30 focus:outline-none ${className}`}
    />
  );
}

/** Several lines: Enter goes to the next one, leaving the field saves. */
function TextArea({ value, onCommit, label }: { value: string; onCommit: (value: string) => void; label: string }) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  return (
    <textarea
      rows={1}
      aria-label={label}
      value={draft}
      placeholder="—"
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => draft !== value && onCommit(draft)}
      onKeyDown={(e) => {
        if (e.key !== 'Escape') return;
        setDraft(value);
        e.currentTarget.blur();
      }}
      className="field-sizing-content block max-h-60 w-full min-w-0 resize-none rounded-lg bg-transparent px-1.5 py-1 transition-colors placeholder:text-ink-faint hover:bg-ink/[0.06] focus:bg-ink/[0.08] focus:ring-1 focus:ring-amber/30 focus:outline-none"
    />
  );
}

/** One choice, or several: the same menu, that stays open while one picks several. */
function SelectMenu({
  def,
  value,
  onChange,
  onAddChoice,
}: {
  def: PropertyDef;
  value: string | string[] | null;
  onChange: (value: PropertyValue) => void;
  onAddChoice?: (label: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const ref = useRef<HTMLDivElement>(null);
  const several = Array.isArray(value);
  const held = several ? value : value === null ? [] : [value];
  const current = held.map((v) => findOption(def, v)).filter((o) => o !== undefined);
  const wanted = text.trim().toLocaleLowerCase('fr');
  const options = (def.options ?? []).filter((o) => o.label.toLocaleLowerCase('fr').includes(wanted));
  const isNew = wanted !== '' && !def.options?.some((o) => o.label.toLocaleLowerCase('fr') === wanted);

  useEffect(() => {
    if (!open) return setText('');
    const close = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);

  const pick = (option: string) => {
    if (several) onChange(held.includes(option) ? held.filter((v) => v !== option) : [...held, option]);
    else {
      onChange(option);
      setOpen(false);
    }
    setText('');
  };
  const make = () => {
    onAddChoice?.(text.trim());
    setText('');
    if (!several) setOpen(false);
  };

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        aria-label={def.label}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={(e) => {
          e.stopPropagation();
          setOpen((o) => !o);
        }}
        className="flex min-h-7 w-full flex-wrap items-center gap-1 rounded-lg px-1 py-0.5 transition-colors hover:bg-ink/[0.06]"
      >
        {current.length > 0 ? (
          current.map((o) => (
            <Badge key={o.value} tone={o.tone}>
              {o.label}
            </Badge>
          ))
        ) : (
          <span className="text-ink-faint">—</span>
        )}
      </button>
      {open && (
        <div className="glass-strong absolute top-8 left-0 z-30 min-w-44 animate-pop rounded-xl p-1.5" onClick={(e) => e.stopPropagation()}>
          {onAddChoice && (
            <input
              autoFocus
              aria-label={`Chercher ou ajouter : ${def.label}`}
              placeholder={def.options?.length ? 'Chercher ou ajouter…' : 'Premier choix…'}
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') setOpen(false);
                if (e.key !== 'Enter' || !wanted) return;
                e.preventDefault();
                if (isNew) make();
                else if (options[0]) pick(options.find((o) => o.label.toLocaleLowerCase('fr') === wanted)?.value ?? options[0].value);
              }}
              className="mb-1 h-8 w-full rounded-lg bg-field px-2 outline-none placeholder:text-ink-faint"
            />
          )}
          <ul role="listbox" aria-multiselectable={several || undefined} className="max-h-64 overflow-y-auto">
            {options.map((o) => {
              const on = held.includes(o.value);
              return (
                <li key={o.value}>
                  <button type="button" role="option" aria-selected={on} className={`flex w-full items-center rounded-lg px-2 py-1.5 text-left hover:bg-ink/[0.07] ${on ? 'bg-ink/[0.07]' : ''}`} onClick={() => pick(o.value)}>
                    <Badge tone={o.tone}>{o.label}</Badge>
                    {several && on && <Check size={14} className="ml-auto text-amber" />}
                  </button>
                </li>
              );
            })}
          </ul>
          {onAddChoice && isNew && (
            <button type="button" onClick={make} className="flex w-full items-center gap-1.5 rounded-lg px-2 py-1.5 text-left hover:bg-ink/[0.07]">
              <Plus size={14} className="text-amber" /> Ajouter « {text.trim()} »
            </button>
          )}
          {held.length > 0 && (
            <div className="mt-1 border-t border-line pt-1">
              <button
                type="button"
                className="w-full rounded-lg px-2 py-1.5 text-left text-ink-muted hover:bg-ink/[0.07]"
                onClick={() => {
                  onChange(several ? [] : null);
                  setOpen(false);
                }}
              >
                Effacer
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function RatingInput({ max, value, onChange }: { max: number; value: number; onChange: (v: PropertyValue) => void }) {
  return (
    <div className="flex h-7 items-center gap-0.5 px-1.5">
      {Array.from({ length: max }, (_, i) => i + 1).map((n) => (
        <button
          key={n}
          type="button"
          aria-label={`${n} sur ${max}`}
          onClick={(e) => {
            e.stopPropagation();
            onChange(n === value ? null : n);
          }}
          className="text-ink-faint hover:text-amber"
        >
          <Star size={13} className={n <= value ? 'fill-amber text-amber' : ''} />
        </button>
      ))}
    </div>
  );
}

/**
 * A copy of outside data (GitHub…): shown, never edited here. It changes on
 * the next import; a link opens the original.
 */
function SourcedValue({ def, value }: { def: PropertyDef; value: PropertyValue }) {
  const title = def.source === 'github' ? 'Vient de GitHub : se modifie sur GitHub' : undefined;
  if (def.kind === 'select') {
    const option = findOption(def, value);
    return option ? (
      <span title={title}>
        <Badge tone={option.tone}>{option.label}</Badge>
      </span>
    ) : null;
  }
  if (def.kind === 'url' && typeof value === 'string' && value) {
    return (
      <a href={value} target="_blank" rel="noreferrer" title={title} className="block truncate px-1.5 text-amber-strong underline-offset-2 hover:underline">
        {value.replace(/^https?:\/\/(www\.)?/, '')}
      </a>
    );
  }
  const text = def.kind === 'date' && typeof value === 'string' && value.length > 10 ? new Date(value).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' }) : formatPropertyValue(def, value);
  return (
    <span title={title} className="block truncate px-1.5 text-ink-muted tabular-nums">
      {def.key === 'number' && text ? `#${text}` : text}
    </span>
  );
}
