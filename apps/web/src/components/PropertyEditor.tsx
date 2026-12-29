import { findOption, formatPropertyValue, isTags, sayRepeat, shownValue, splitList, type CalendarItem, type Id, type PropertyValues, type PropertyDef, type PropertyValue } from '@alvea/model';
import { Star } from 'lucide-react';
import { Popover } from './Menu';
import { PickList } from './PickList';
import { TagCell, TagChip, TagEditor } from './Tags';
import { Badge } from './ui';
import { useDraft } from './useDraft';
import { WhenField } from './WhenField';
import { WhereField } from './WhereField';

/**
 * One editor per property kind, shared by every view (table cell, context
 * panel…). Changing the editor changes it everywhere.
 */
export function PropertyEditor({
  def,
  value,
  onChange,
  onAddChoice,
  properties,
  onPatch,
  item,
  spaceId,
  tight = false,
  fresh = false,
}: {
  def: PropertyDef;
  value: PropertyValue | undefined;
  onChange: (value: PropertyValue) => void;
  /** For a property of one's own: makes a choice that is not there yet, and gives it to the object. */
  onAddChoice?: (label: string) => void;
  /** For a date: the others of the object, reminders among them, and how to write several at once. */
  properties?: PropertyValues;
  onPatch?: (patch: PropertyValues) => void;
  item?: CalendarItem;
  /** Whose tags are offered. */
  spaceId?: Id;
  /** In a table: only the room of a cell. */
  tight?: boolean;
  /** Just added: one fills it in at once. */
  fresh?: boolean;
}) {
  if (def.source === 'google' && def.kind === 'date')
    return <GoogleDate def={def} value={value ?? null} properties={properties} onPatch={onPatch} />;
  if (def.source) return <SourcedValue def={def} value={value ?? null} />;
  switch (def.kind) {
    case 'select':
      return <SelectMenu def={def} value={typeof value === 'string' ? value : null} onChange={onChange} onAddChoice={onAddChoice} startOpen={fresh} />;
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
      return <WhenField def={def} value={value} properties={onPatch && properties} item={item} startOpen={fresh} onChange={(patch) => (onPatch ? onPatch(patch) : onChange(patch[def.key] ?? null))} />;
    case 'place':
      return <WhereField def={def} value={value} properties={properties} spaceId={spaceId ?? null} startOpen={fresh} onChange={onChange} />;
    case 'multiSelect':
      if (!isTags(def)) return <SelectMenu def={def} value={Array.isArray(value) ? value : []} onChange={onChange} onAddChoice={onAddChoice} startOpen={fresh} />;
      return tight ? (
        <TagCell label={def.label} field={def.key} value={Array.isArray(value) ? value : []} spaceId={spaceId ?? null} onChange={onChange} />
      ) : (
        <TagEditor label={def.label} field={def.key} value={Array.isArray(value) ? value : []} spaceId={spaceId ?? null} onChange={onChange} />
      );
    case 'number':
      return (
        <span className="flex items-center">
          <TextInput
            label={def.label}
            autoFocus={fresh}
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
          autoFocus={fresh}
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
  readOnly = false,
  autoFocus,
}: {
  value: string;
  onCommit: (value: string) => void;
  label: string;
  placeholder?: string;
  type?: string;
  className?: string;
  readOnly?: boolean;
  autoFocus?: boolean;
}) {
  const { draft, change, leave, cancel } = useDraft(value, onCommit);
  return (
    <input
      type={type}
      autoFocus={autoFocus}
      readOnly={readOnly}
      aria-label={label}
      value={draft}
      placeholder={placeholder}
      onChange={(e) => change(e.target.value)}
      onBlur={leave}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur();
        if (e.key === 'Escape') {
          cancel();
          e.currentTarget.blur();
        }
      }}
      className={`h-7 w-full min-w-0 rounded-lg bg-transparent px-1.5 transition-colors placeholder:text-ink-faint hover:bg-ink/[0.06] focus:bg-ink/[0.08] focus:ring-1 focus:ring-amber/30 focus:outline-none ${className}`}
    />
  );
}

/** Several lines: Enter goes to the next one, leaving the field saves. */
function TextArea({ value, onCommit, label }: { value: string; onCommit: (value: string) => void; label: string }) {
  const { draft, change, leave, cancel } = useDraft(value, onCommit);
  return (
    <textarea
      rows={1}
      aria-label={label}
      value={draft}
      placeholder="—"
      onChange={(e) => change(e.target.value)}
      onBlur={leave}
      onKeyDown={(e) => {
        if (e.key !== 'Escape') return;
        cancel();
        e.currentTarget.blur();
      }}
      className="field-sizing-content block max-h-60 w-full min-w-0 resize-none rounded-lg bg-transparent px-1.5 py-1 transition-colors placeholder:text-ink-faint hover:bg-ink/[0.06] focus:bg-ink/[0.08] focus:ring-1 focus:ring-amber/30 focus:outline-none"
    />
  );
}

/** One choice, or several: the same list, that stays open while one picks several. */
function SelectMenu({
  def,
  value,
  onChange,
  onAddChoice,
  startOpen,
}: {
  def: PropertyDef;
  value: string | string[] | null;
  onChange: (value: PropertyValue) => void;
  onAddChoice?: (label: string) => void;
  startOpen?: boolean;
}) {
  const several = Array.isArray(value);
  const held = several ? value : value === null ? [] : [value];
  const current = held.map((v) => findOption(def, v)).filter((o) => o !== undefined);
  return (
    <Popover
      label={def.label}
      startOpen={startOpen}
      width={onAddChoice ? 260 : 208}
      buttonClass="flex min-h-7 w-full flex-wrap items-center gap-1 rounded-lg px-1 py-0.5 text-left transition-colors hover:bg-ink/[0.06]"
      button={
        current.length > 0 ? (
          current.map((o) => (
            <Badge key={o.value} tone={o.tone}>
              {o.label}
            </Badge>
          ))
        ) : (
          <span className="px-0.5 text-ink-faint">—</span>
        )
      }
    >
      {(close) => (
        <div className="p-2">
          <PickList
            label={def.label}
            several={several}
            held={held}
            choices={(def.options ?? []).map((o) => ({ value: o.value, label: o.label, look: <Badge tone={o.tone}>{o.label}</Badge> }))}
            search={onAddChoice && (def.options?.length ? 'Chercher ou ajouter' : 'Écrire un premier choix')}
            onPick={(option) => {
              if (several) return onChange(held.includes(option) ? held.filter((v) => v !== option) : [...held, option]);
              onChange(option);
              close();
            }}
            onMake={
              onAddChoice &&
              ((label) => {
                onAddChoice(label);
                if (!several) close();
              })
            }
            empty={onAddChoice ? <p className="px-2.5 pt-1 pb-2 text-[13px] leading-snug text-ink-muted">Écris-le, puis Entrée : il servira aussi aux autres.</p> : undefined}
          />
          {held.length > 0 && (
            <button
              type="button"
              className="mt-1 h-9 w-full rounded-xl border-t border-line px-2.5 text-left text-[13px] text-ink-muted hover:bg-ink/[0.06] hover:text-ink"
              onClick={() => {
                onChange(several ? [] : null);
                close();
              }}
            >
              Effacer
            </button>
          )}
        </div>
      )}
    </Popover>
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

const FROM_GOOGLE = 'Vient de Google Agenda : se modifie dans Google Agenda';

/** When an event of Google's is: its next time when it happens again. Only its reminders are one's own. */
function GoogleDate({ def, value, properties = {}, onPatch }: { def: PropertyDef; value: PropertyValue; properties?: PropertyValues; onPatch?: (patch: PropertyValues) => void }) {
  const again = sayRepeat(properties);
  const shown = shownValue({ properties: { ...properties, [def.key]: value } }, def.key);
  if (!onPatch) return <SourcedValue def={def} value={shown ?? null} />;
  return (
    <div title={FROM_GOOGLE}>
      <WhenField def={def} value={shown} properties={properties} fixed onChange={onPatch} />
      {again && <p className="px-1.5 pb-1 text-[12.5px] leading-snug text-ink-faint">{again}</p>}
    </div>
  );
}

/** Text with its addresses to click on: a visio, a map. */
function Linked({ text }: { text: string }) {
  return text.split(/(https?:\/\/[^\s<>"]*[^\s<>".,;:!?)\]])/).map((part, i) =>
    i % 2 ? (
      <a key={i} href={part} target="_blank" rel="noreferrer" className="text-amber-strong underline-offset-2 [overflow-wrap:anywhere] hover:underline">
        {part.replace(/^https?:\/\/(www\.)?/, '')}
      </a>
    ) : (
      part
    ),
  );
}

/**
 * A copy of outside data (GitHub…): shown, never edited here. It changes on
 * the next import; a link opens the original.
 */
function SourcedValue({ def, value }: { def: PropertyDef; value: PropertyValue }) {
  const title = def.source === 'github' ? 'Vient de GitHub : se modifie sur GitHub' : def.source === 'google' ? FROM_GOOGLE : undefined;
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
  if (def.key === 'labels' || def.key === 'assignees') {
    const list = splitList(value);
    return (
      <span title={title} className="flex min-h-7 flex-wrap items-center gap-1 px-1 py-0.5">
        {list.length === 0 && <span className="px-0.5 text-ink-faint">—</span>}
        {list.map((x) => (def.key === 'labels' ? <TagChip key={x}>{x}</TagChip> : <span key={x} className="text-ink-muted">{x}</span>))}
      </span>
    );
  }
  const text = formatPropertyValue(def, value);
  if (def.multiline)
    return (
      <p title={title} className="max-h-60 overflow-y-auto px-1.5 py-1 leading-snug whitespace-pre-line text-ink-muted [overflow-wrap:anywhere]">
        <Linked text={text} />
      </p>
    );
  return (
    <span title={title} className="block truncate px-1.5 text-ink-muted tabular-nums">
      {def.key === 'number' && text ? `#${text}` : text}
    </span>
  );
}
