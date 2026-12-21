import { findOption, formatPropertyValue, type PropertyDef, type PropertyValue } from '@alvea/model';
import { Star } from 'lucide-react';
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
}: {
  def: PropertyDef;
  value: PropertyValue | undefined;
  onChange: (value: PropertyValue) => void;
}) {
  if (def.source) return <SourcedValue def={def} value={value ?? null} />;
  switch (def.kind) {
    case 'select':
      return <SelectMenu def={def} value={typeof value === 'string' ? value : null} onChange={onChange} />;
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
        <TextInput
          label={def.label}
          type="number"
          value={typeof value === 'number' ? String(value) : ''}
          onCommit={(text) => onChange(text === '' ? null : Number(text))}
        />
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

function SelectMenu({
  def,
  value,
  onChange,
}: {
  def: PropertyDef;
  value: string | null;
  onChange: (value: PropertyValue) => void;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const current = findOption(def, value);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);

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
        className="flex h-7 w-full items-center rounded-lg px-1 transition-colors hover:bg-ink/[0.06]"
      >
        {current ? <Badge tone={current.tone}>{current.label}</Badge> : <span className="text-ink-faint">—</span>}
      </button>
      {open && (
        <ul
          role="listbox"
          className="glass-strong absolute top-8 left-0 z-30 min-w-44 animate-pop rounded-xl p-1.5"
        >
          {def.options?.map((o) => (
            <li key={o.value}>
              <button
                type="button"
                role="option"
                aria-selected={o.value === value}
                className={`flex w-full items-center rounded-lg px-2 py-1.5 text-left hover:bg-ink/[0.07] ${o.value === value ? 'bg-ink/[0.07]' : ''}`}
                onClick={(e) => {
                  e.stopPropagation();
                  onChange(o.value);
                  setOpen(false);
                }}
              >
                <Badge tone={o.tone}>{o.label}</Badge>
              </button>
            </li>
          ))}
          {value !== null && (
            <li className="mt-1 border-t border-line pt-1">
              <button
                type="button"
                className="w-full rounded-lg px-2 py-1.5 text-left text-ink-muted hover:bg-ink/[0.07]"
                onClick={(e) => {
                  e.stopPropagation();
                  onChange(null);
                  setOpen(false);
                }}
              >
                Effacer
              </button>
            </li>
          )}
        </ul>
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
