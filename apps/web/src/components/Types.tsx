import {
  archiveProperty,
  baseTypeId,
  canChangeType,
  COMMON_PROPERTIES,
  editProperty,
  KIND_LABELS,
  moveProperty,
  newProperty,
  pluralOf,
  QUIET_TYPE_KEYS,
  TYPE_COLORS,
  withOption,
  withProperty,
  type Id,
  type ObjectType,
  type OptionTone,
  type PropertyDef,
  type PropertyKind,
  type SelectOption,
} from '@alvea/model';
import { ArrowDown, ArrowLeft, ArrowUp, CalendarDays, ChevronDown, CircleChevronDown, Hash, Link, ListChecks, Plus, SquareCheck, Star, Table2, TextCursorInput, Trash, Undo2, X, type LucideIcon } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { useDb, useObjects, useSpaces, useViews, type TypeIndex } from '../data/hooks';
import { createType, createView, deleteType, editTypeProperties, previewKind, setPropertyKind, updateType, type TypeLook } from '../data/repo';
import { useUi } from '../state/ui';
import { Badge, Hexagon, ICON_CHOICES, TONE_LABELS, ToneDot, typeColor, TypeIcon } from './ui';

/**
 * The types and properties of an alvéole (decision 0026): those one makes, and
 * what one adds to the built-in ones. Changes apply as they are made.
 */

export const KIND_ICONS: Record<PropertyKind, LucideIcon> = {
  text: TextCursorInput,
  number: Hash,
  select: CircleChevronDown,
  multiSelect: ListChecks,
  checkbox: SquareCheck,
  date: CalendarDays,
  url: Link,
  rating: Star,
};
const KINDS = Object.keys(KIND_LABELS) as PropertyKind[];

const FIELD = 'h-10 w-full min-w-0 rounded-xl bg-field px-3 ring-1 ring-line outline-none ring-inset placeholder:text-ink-faint focus:ring-2 focus:ring-amber';
const LABEL = 'mb-1.5 block text-[13px] font-semibold text-ink-muted';
const PILL = 'flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[13px] ring-1 ring-inset transition-colors';

/** Built-in types one has no reason to add properties to. */
const CLOSED = new Set(['component']);

export default function TypesDialog({ types, defaultSpaceId }: { types: TypeIndex; defaultSpaceId: Id | null }) {
  const request = useUi((s) => s.typeDialog)!;
  const set = useUi((s) => s.setTypeDialog);
  const spaces = useSpaces();
  const spaceId = request.spaceId ?? defaultSpaceId ?? '';
  const close = () => set(null);
  useEffect(() => {
    // A field being changed keeps its Escape: the dialog closes with the next one.
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !e.defaultPrevented && set(null);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [set]);

  const list = types.in(spaceId).list;
  const own = list.filter((t) => t.spaceId !== null);
  const builtIn = list.filter((t) => t.spaceId === null && !QUIET_TYPE_KEYS.has(t.key) && !CLOSED.has(t.key));
  const type = list.find((t) => t.id === request.typeId);
  const inside = Boolean(type || request.create);

  return (
    <div className="scrim fixed inset-0 z-50 grid grid-cols-[minmax(0,880px)] place-items-start justify-center overflow-y-auto px-4 py-[7vh] max-md:px-0 max-md:py-0" onMouseDown={close}>
      <section role="dialog" aria-label="Types et propriétés" onMouseDown={(e) => e.stopPropagation()} className="glass-strong animate-pop flex h-[min(86vh,760px)] w-full flex-col rounded-[22px] max-md:h-dvh max-md:rounded-none">
        <header className="flex items-center gap-3 px-6 pt-5 pb-4">
          {inside && (
            <button type="button" aria-label="Tous les types" onClick={() => set({ spaceId })} className="-ml-2 rounded-full p-1.5 text-ink-muted hover:bg-ink/[0.07] md:hidden">
              <ArrowLeft size={18} />
            </button>
          )}
          <h2 className="font-display min-w-0 flex-1 text-[26px] leading-tight font-bold">Types et propriétés</h2>
          {spaces.length > 1 && (
            <select aria-label="Alvéole" value={spaceId} onChange={(e) => set({ spaceId: e.target.value })} className="h-9 max-w-44 rounded-xl bg-field px-2.5 text-[13.5px] ring-1 ring-line outline-none ring-inset focus:ring-2 focus:ring-amber max-sm:max-w-28">
              {spaces.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          )}
          <button type="button" onClick={close} aria-label="Fermer" className="rounded-full p-1.5 text-ink-muted hover:bg-ink/[0.07]">
            <X size={18} />
          </button>
        </header>
        <div className="flex min-h-0 flex-1 border-t border-line">
          <nav aria-label="Types" className={`w-[248px] shrink-0 overflow-y-auto border-r border-line p-3 max-md:w-full max-md:border-r-0 ${inside ? 'max-md:hidden' : ''}`}>
            <button type="button" onClick={() => set({ spaceId, create: true })} className="btn-amber mb-4 flex h-10 w-full items-center justify-center gap-2 rounded-xl font-semibold">
              <Plus size={16} /> Nouveau type
            </button>
            {own.length > 0 && (
              <TypeList title="Créés ici">
                {own.map((t) => (
                  <TypeLine key={t.id} type={t} active={t.id === type?.id} onClick={() => set({ spaceId, typeId: t.id })} />
                ))}
              </TypeList>
            )}
            <TypeList title="Fournis avec Alvéa">
              {builtIn.map((t) => (
                <TypeLine key={t.id} type={t} active={t.id === type?.id} added={t.properties.filter((d) => d.owner).length} onClick={() => set({ spaceId, typeId: t.id })} />
              ))}
            </TypeList>
          </nav>
          <div className={`min-w-0 flex-1 overflow-y-auto p-6 max-md:px-4 ${inside ? '' : 'max-md:hidden'}`}>
            {request.create ? (
              <NewType key={spaceId} spaceId={spaceId} count={own.length} />
            ) : type ? (
              <TypeSettings key={`${spaceId}/${type.id}`} spaceId={spaceId} type={type} types={types.in(spaceId)} adding={request.add ?? false} />
            ) : (
              <div className="grid h-full place-items-center text-center">
                <div className="max-w-[34ch] text-ink-muted">
                  <Hexagon size={52}>
                    <TypeIcon name="puzzle" size={20} />
                  </Hexagon>
                  <p className="font-display mt-3 text-[20px] leading-tight font-bold text-ink">Personnages, recettes, clients… ce que tu veux suivre</p>
                  <p className="mt-2">Crée un type, ou choisis-en un pour lui ajouter des propriétés. Toutes les vues savent s’en servir.</p>
                </div>
              </div>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}

function TypeList({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mb-4">
      <h3 className="mb-1 px-2.5 text-[12.5px] font-semibold text-ink-faint">{title}</h3>
      <ul>{children}</ul>
    </section>
  );
}

function TypeLine({ type, active, added = 0, onClick }: { type: ObjectType; active: boolean; added?: number; onClick(): void }) {
  return (
    <li>
      <button type="button" aria-current={active || undefined} onClick={onClick} className={`flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left transition-colors ${active ? 'ui-active' : 'hover:bg-ink/[0.06]'}`}>
        <span className="shrink-0" style={active ? undefined : { color: typeColor(type) }}>
          <TypeIcon name={type.icon} size={16} />
        </span>
        <span className="truncate font-medium">{type.name}</span>
        {added > 0 && (
          <span className={`ml-auto text-[12px] tabular-nums ${active ? '' : 'text-ink-faint'}`} title={`${added} propriété${added > 1 ? 's' : ''} ajoutée${added > 1 ? 's' : ''}`}>
            +{added}
          </span>
        )}
      </button>
    </li>
  );
}

// ---------------------------------------------------------------------------
// Making a type

const STARTS = ['status', 'priority', 'due', 'tags'];

function NewType({ spaceId, count }: { spaceId: Id; count: number }) {
  const db = useDb();
  const set = useUi((s) => s.setTypeDialog);
  const openView = useUi((s) => s.openView);
  const [look, setLook] = useState<TypeLook>({ name: '', pluralName: '', icon: 'star', color: TYPE_COLORS[count % TYPE_COLORS.length]! });
  const [plural, setPlural] = useState<string | null>(null);
  const [starts, setStarts] = useState<string[]>([]);
  const [withView, setWithView] = useState(true);
  const [busy, setBusy] = useState(false);
  const pluralName = plural ?? pluralOf(look.name);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!look.name.trim() || busy) return;
    setBusy(true);
    const id = await createType(db, spaceId, { ...look, pluralName }, COMMON_PROPERTIES.filter((d) => starts.includes(d.key)));
    if (withView) openView(spaceId, await createView(db, spaceId, { name: pluralName, renderer: 'table', query: { typeKeys: [`own.${id}`] }, config: {} }));
    // Closed in the meantime: it stays closed.
    if (useUi.getState().typeDialog) set({ spaceId, typeId: id, add: true });
  };

  return (
    <form onSubmit={submit} className="flex flex-col gap-5">
      <div className="flex items-end gap-3">
        <LookPicker look={look} onChange={(p) => setLook({ ...look, ...p })} />
        <label className="min-w-0 flex-1">
          <span className={LABEL}>Nom du type</span>
          <input autoFocus required className={`${FIELD} font-display !h-12 text-[20px] font-bold`} placeholder="Personnage" value={look.name} onChange={(e) => setLook({ ...look, name: e.target.value })} />
        </label>
      </div>
      <label>
        <span className={LABEL}>Au pluriel</span>
        <input className={FIELD} placeholder="Personnages" value={pluralName} onChange={(e) => setPlural(e.target.value)} />
      </label>
      <div role="group" aria-label="Propriétés pour commencer">
        <span className={LABEL}>Propriétés pour commencer</span>
        <div className="flex flex-wrap gap-1.5">
          {COMMON_PROPERTIES.filter((d) => STARTS.includes(d.key)).map((d) => {
            const on = starts.includes(d.key);
            return (
              <button key={d.key} type="button" aria-pressed={on} onClick={() => setStarts(on ? starts.filter((k) => k !== d.key) : [...starts, d.key])} className={`${PILL} ${on ? 'ui-active ring-transparent' : 'text-ink-muted ring-line hover:text-ink'}`}>
                {d.label}
              </button>
            );
          })}
        </div>
        <p className="mt-2 text-[13px] text-ink-faint">Les mêmes que celles des tâches. Tu ajouteras les tiennes juste après.</p>
      </div>
      <label className="flex items-center gap-2.5">
        <input type="checkbox" className="size-4 accent-amber" checked={withView} onChange={(e) => setWithView(e.target.checked)} />
        Lui faire une vue en tableau
      </label>
      <button type="submit" disabled={!look.name.trim() || busy} className="btn-amber h-11 self-start rounded-xl px-6 font-semibold disabled:opacity-50">
        Créer le type
      </button>
    </form>
  );
}

/** The icon of a type in its colour; a click changes either. */
function LookPicker({ look, onChange }: { look: Pick<TypeLook, 'icon' | 'color'>; onChange(patch: Partial<TypeLook>): void }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useOutside(ref, open, () => setOpen(false));
  const color = (c: string) => `var(--type-${c})`;
  return (
    <div ref={ref} className="relative">
      <button type="button" aria-label="Icône et couleur" aria-expanded={open} onClick={() => setOpen(!open)} className="grid size-12 place-items-center rounded-2xl bg-field ring-1 ring-line transition-shadow ring-inset hover:ring-2 hover:ring-amber" style={{ color: color(look.color) }}>
        <TypeIcon name={look.icon} size={22} />
      </button>
      {open && (
        <div className="menu-solid animate-pop absolute top-14 left-0 z-20 w-[min(332px,80vw)] rounded-2xl p-3">
          <div role="radiogroup" aria-label="Couleur" className="mb-2.5 flex justify-between">
            {TYPE_COLORS.map((c) => (
              <button key={c} type="button" role="radio" aria-checked={look.color === c} aria-label={c} title={c} onClick={() => onChange({ color: c })} className={`grid size-8 place-items-center rounded-full ring-inset ${look.color === c ? 'ring-2 ring-ink' : 'hover:ring-1 hover:ring-line-strong'}`}>
                <span className="size-5 rounded-full" style={{ background: color(c) }} />
              </button>
            ))}
          </div>
          <div role="radiogroup" aria-label="Icône" className="grid max-h-52 grid-cols-8 overflow-y-auto">
            {ICON_CHOICES.map((icon) => (
              <button key={icon} type="button" role="radio" aria-checked={look.icon === icon} aria-label={icon} onClick={() => onChange({ icon })} className={`grid aspect-square place-items-center rounded-lg ${look.icon === icon ? 'ui-active' : 'text-ink-muted hover:bg-ink/[0.08] hover:text-ink'}`}>
                <TypeIcon name={icon} size={17} />
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function useOutside(ref: React.RefObject<HTMLElement | null>, active: boolean, close: () => void) {
  useEffect(() => {
    if (!active) return;
    const onDown = (e: PointerEvent) => !ref.current?.contains(e.target as Node) && close();
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      close();
    };
    window.addEventListener('pointerdown', onDown, true);
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('pointerdown', onDown, true);
      window.removeEventListener('keydown', onKey, true);
    };
  });
}

// ---------------------------------------------------------------------------
// A type and its properties

function TypeSettings({ spaceId, type, types, adding }: { spaceId: Id; type: ObjectType; types: TypeIndex; adding: boolean }) {
  const db = useDb();
  const own = type.spaceId !== null;
  const mine = type.properties.filter((d) => d.owner);
  const given = type.properties.filter((d) => !d.owner && !d.hidden);
  const [open, setOpen] = useState<string | null>(null);
  const [add, setAdd] = useState(adding);
  const edit = (change: (defs: PropertyDef[]) => PropertyDef[]) => editTypeProperties(db, spaceId, type, change);

  return (
    <div className="flex flex-col gap-6">
      {own ? (
        <Identity type={type} />
      ) : (
        <div className="flex items-center gap-3">
          <span className="grid size-12 shrink-0 place-items-center rounded-2xl bg-field ring-1 ring-line ring-inset" style={{ color: typeColor(type) }}>
            <TypeIcon name={type.icon} size={22} />
          </span>
          <div className="min-w-0">
            <p className="font-display text-[22px] leading-tight font-bold">{type.name}</p>
            <p className="text-[13px] text-ink-muted">Ce que tu ajoutes ici ne vaut que pour cette alvéole.</p>
          </div>
        </div>
      )}

      <section aria-label="Propriétés">
        <h3 className={LABEL}>Propriétés</h3>
        {given.length > 0 && <p className="mb-2 text-[13.5px] text-ink-faint">Déjà là : {given.map((d) => d.label).join(', ')}.</p>}
        {mine.length > 0 && (
          <ul className="mb-2 flex flex-col gap-1.5">
            {mine.map((def, i) => (
              <PropertyRow
                key={def.key}
                spaceId={spaceId}
                type={type}
                def={def}
                open={open === def.key}
                onToggle={() => setOpen(open === def.key ? null : def.key)}
                onEdit={(patch) => void edit((defs) => editProperty(defs, def.key, patch))}
                onUp={i > 0 ? () => void edit((defs) => moveProperty(defs, def.key, mine[i - 1]!.key)) : undefined}
                onDown={i < mine.length - 1 ? () => void edit((defs) => moveProperty(defs, def.key, mine[i + 2]?.key ?? null)) : undefined}
                onRemove={() => void edit((defs) => archiveProperty(defs, def.key))}
              />
            ))}
          </ul>
        )}
        {add ? (
          <AddProperty
            type={type}
            onAdd={(def) => {
              void edit((defs) => withProperty(defs, def));
              // A choice needs its choices: they are what one writes next.
              if ((def.options && def.key.startsWith('p_')) || !own) setOpen(def.key);
              if (def.options && def.key.startsWith('p_')) setAdd(false);
            }}
            onClose={() => setAdd(false)}
          />
        ) : (
          <button type="button" onClick={() => setAdd(true)} className="flex h-10 items-center gap-2 rounded-xl px-3 font-medium text-amber-strong transition-colors hover:bg-ink/[0.06]">
            <Plus size={16} /> Ajouter une propriété
          </button>
        )}
      </section>

      <ShowThem spaceId={spaceId} type={type} />
      {own && <DeleteType type={type} types={types} />}
    </div>
  );
}

function Identity({ type }: { type: ObjectType }) {
  const db = useDb();
  const stored: TypeLook = { name: type.name, pluralName: type.pluralName, icon: type.icon, color: type.color ?? 'miel' };
  const save = (patch: Partial<TypeLook>) => void updateType(db, type.id, { ...stored, ...patch });
  return (
    <div className="flex flex-wrap items-end gap-3">
      <LookPicker look={stored} onChange={save} />
      <label className="min-w-0 flex-[2] basis-48">
        <span className={LABEL}>Nom</span>
        <Draft label="Nom du type" className={`${FIELD} !h-12 font-display text-[20px] font-bold`} value={type.name} onCommit={(name) => save({ name, ...(type.pluralName === pluralOf(type.name) ? { pluralName: pluralOf(name) } : {}) })} />
      </label>
      <label className="min-w-0 flex-1 basis-36">
        <span className={LABEL}>Au pluriel</span>
        <Draft label="Nom au pluriel" className={`${FIELD} !h-12`} value={type.pluralName} onCommit={(pluralName) => save({ pluralName })} />
      </label>
    </div>
  );
}

/** Saved when one leaves it; never left empty. */
function Draft({ value, onCommit, label, className, placeholder }: { value: string; onCommit(value: string): void; label: string; className: string; placeholder?: string }) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  return (
    <input
      aria-label={label}
      className={className}
      placeholder={placeholder}
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => {
        if (draft.trim() && draft.trim() !== value) onCommit(draft.trim());
        else setDraft(value);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur();
        if (e.key === 'Escape') {
          e.preventDefault();
          setDraft(value);
        }
      }}
    />
  );
}

function PropertyRow({
  spaceId,
  type,
  def,
  open,
  onToggle,
  onEdit,
  onUp,
  onDown,
  onRemove,
}: {
  spaceId: Id;
  type: ObjectType;
  def: PropertyDef;
  open: boolean;
  onToggle(): void;
  onEdit(patch: Partial<PropertyDef>): void;
  onUp?: () => void;
  onDown?: () => void;
  onRemove(): void;
}) {
  const db = useDb();
  const Icon = KIND_ICONS[def.kind];
  const choices = def.kind === 'select' || def.kind === 'multiSelect';
  const changeKind = async (kind: PropertyKind) => {
    const { lost } = await previewKind(db, spaceId, type, def, kind);
    if (lost > 0 && !window.confirm(`${lost} valeur${lost > 1 ? 's' : ''} ne se li${lost > 1 ? 'sent' : 't'} pas comme « ${KIND_LABELS[kind]} » et ser${lost > 1 ? 'ont effacées' : 'a effacée'}. Continuer ?`)) return;
    await setPropertyKind(db, spaceId, type, def, kind);
  };
  return (
    <li className="rounded-2xl bg-well ring-1 ring-ink/10 ring-inset" data-testid="own-property">
      <button type="button" aria-expanded={open} onClick={onToggle} className="flex w-full items-center gap-3 rounded-2xl px-3.5 py-2.5 text-left hover:bg-ink/[0.04]">
        <Icon size={16} className="shrink-0 text-ink-faint" />
        <span className="font-medium">{def.label}</span>
        <span className="flex min-w-0 flex-1 justify-end gap-1 overflow-hidden text-[13px] text-ink-faint">
          {choices && def.options?.length ? def.options.slice(0, 4).map((o) => <Badge key={o.value} tone={o.tone}>{o.label}</Badge>) : KIND_LABELS[def.kind]}
        </span>
        <ChevronDown size={15} className={`shrink-0 text-ink-faint transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <div className="flex flex-col gap-3 px-3.5 pt-1 pb-3.5">
          <div className="grid grid-cols-2 gap-2.5 max-sm:grid-cols-1">
            <label>
              <span className={LABEL}>Nom</span>
              <Draft label="Nom de la propriété" className={FIELD} value={def.label} onCommit={(label) => onEdit({ label })} />
            </label>
            <label>
              <span className={LABEL}>Sorte</span>
              <select aria-label="Sorte de propriété" className={FIELD} value={def.kind} onChange={(e) => void changeKind(e.target.value as PropertyKind)}>
                {KINDS.map((k) => (
                  <option key={k} value={k}>
                    {KIND_LABELS[k]}
                  </option>
                ))}
              </select>
            </label>
          </div>
          {choices && <Choices options={def.options ?? []} free={def.kind === 'multiSelect' && def.key === 'tags'} onChange={(options) => onEdit({ options })} />}
          {def.kind === 'text' && (
            <label className="flex items-center gap-2.5">
              <input type="checkbox" className="size-4 accent-amber" checked={def.multiline ?? false} onChange={(e) => onEdit({ multiline: e.target.checked || undefined })} /> Sur plusieurs lignes
            </label>
          )}
          {def.kind === 'number' && (
            <label>
              <span className={LABEL}>Unité, écrite après le nombre</span>
              <input
                aria-label="Unité"
                className={`${FIELD} max-w-40`}
                placeholder="€, PV, km…"
                defaultValue={def.suffix ?? ''}
                onBlur={(e) => e.target.value.trim() !== (def.suffix ?? '') && onEdit({ suffix: e.target.value.trim() || undefined })}
                onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
              />
            </label>
          )}
          {def.kind === 'rating' && (
            <label>
              <span className={LABEL}>Sur combien</span>
              <select className={`${FIELD} max-w-40`} value={def.max ?? 5} onChange={(e) => onEdit({ max: Number(e.target.value) })}>
                {[3, 4, 5, 6, 7, 8, 9, 10].map((n) => (
                  <option key={n}>{n}</option>
                ))}
              </select>
            </label>
          )}
          <div className="flex items-center gap-1 border-t border-line pt-2.5 text-[13px]">
            <Small label="Monter" disabled={!onUp} onClick={onUp}>
              <ArrowUp size={14} />
            </Small>
            <Small label="Descendre" disabled={!onDown} onClick={onDown}>
              <ArrowDown size={14} />
            </Small>
            <button type="button" onClick={onRemove} title="Les objets gardent leurs valeurs : on peut la remettre" className="ml-auto flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-ink-muted hover:bg-danger/10 hover:text-danger">
              <Trash size={14} /> Retirer
            </button>
          </div>
        </div>
      )}
    </li>
  );
}

function Small({ label, disabled, onClick, children }: { label: string; disabled: boolean; onClick?: () => void; children: ReactNode }) {
  return (
    <button type="button" aria-label={label} title={label} disabled={disabled} onClick={onClick} className="grid size-8 place-items-center rounded-lg text-ink-muted hover:bg-ink/[0.07] hover:text-ink disabled:opacity-35 disabled:hover:bg-transparent">
      {children}
    </button>
  );
}

const TONES = Object.keys(TONE_LABELS) as OptionTone[];

function Choices({ options, free, onChange }: { options: SelectOption[]; free: boolean; onChange(options: SelectOption[]): void }) {
  const [text, setText] = useState('');
  const [picking, setPicking] = useState<string | null>(null);
  // Several added quickly build on each other, not on the row not yet read back.
  const latest = useRef(options);
  useEffect(() => {
    latest.current = options;
  }, [options]);
  const save = (next: SelectOption[]) => {
    latest.current = next;
    onChange(next);
  };
  const patch = (value: string, p: Partial<SelectOption>) => save(latest.current.map((o) => (o.value === value ? { ...o, ...p } : o)));
  const add = () => {
    if (!text.trim()) return;
    save(withOption(latest.current, text).options);
    setText('');
  };
  return (
    <div role="group" aria-label="Choix">
      <span className={LABEL}>Choix</span>
      {free && options.length === 0 && <p className="mb-2 text-[13px] text-ink-faint">Sans choix écrit ici, chacun met les tags qu’il veut.</p>}
      <ul className="flex flex-col gap-1">
        {options.map((o) => (
          <li key={o.value} className="flex flex-wrap items-center gap-2">
            <button type="button" aria-label={`Couleur de ${o.label}`} aria-expanded={picking === o.value} onClick={() => setPicking(picking === o.value ? null : o.value)} className="grid size-8 shrink-0 place-items-center rounded-lg hover:bg-ink/[0.07]">
              <ToneDot tone={o.tone} />
            </button>
            <Draft label={`Choix ${o.label}`} className="h-8 min-w-0 flex-1 rounded-lg bg-transparent px-2 outline-none hover:bg-ink/[0.05] focus:bg-ink/[0.08]" value={o.label} onCommit={(label) => patch(o.value, { label })} />
            <button type="button" aria-label={`Retirer ${o.label}`} onClick={() => save(latest.current.filter((x) => x.value !== o.value))} className="grid size-8 place-items-center rounded-lg text-ink-faint hover:bg-ink/[0.07] hover:text-danger">
              <X size={14} />
            </button>
            {picking === o.value && (
              <span role="radiogroup" aria-label="Couleur" className="flex basis-full gap-1 pb-1 pl-1">
                {TONES.map((t) => (
                  <button
                    key={t}
                    type="button"
                    role="radio"
                    aria-checked={(o.tone ?? 'neutral') === t}
                    aria-label={TONE_LABELS[t]}
                    title={TONE_LABELS[t]}
                    onClick={() => {
                      patch(o.value, { tone: t });
                      setPicking(null);
                    }}
                    className={`grid size-8 place-items-center rounded-lg ${(o.tone ?? 'neutral') === t ? 'bg-ink/[0.12]' : 'hover:bg-ink/[0.07]'}`}
                  >
                    <ToneDot tone={t} />
                  </button>
                ))}
              </span>
            )}
          </li>
        ))}
      </ul>
      <div className="mt-1.5 flex gap-2">
        <input
          aria-label="Nouveau choix"
          className={`${FIELD} !h-9`}
          placeholder="Ajouter un choix"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== 'Enter') return;
            e.preventDefault();
            add();
          }}
          onBlur={add}
        />
      </div>
    </div>
  );
}

function AddProperty({ type, onAdd, onClose }: { type: ObjectType; onAdd(def: PropertyDef): void; onClose(): void }) {
  const [label, setLabel] = useState('');
  const [kind, setKind] = useState<PropertyKind>('text');
  const input = useRef<HTMLInputElement>(null);
  const taken = new Set([...type.properties, ...(type.archived ?? [])].map((d) => d.key));
  const common = COMMON_PROPERTIES.filter((d) => !taken.has(d.key));
  const removed = type.archived ?? [];
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!label.trim()) return input.current?.focus();
    onAdd(newProperty(kind, label));
    setLabel('');
    input.current?.focus();
  };
  return (
    <form onSubmit={submit} className="rounded-2xl bg-well p-3.5 ring-1 ring-ink/10 ring-inset" aria-label="Nouvelle propriété">
      <div className="mb-3 flex items-center gap-2">
        <input ref={input} autoFocus aria-label="Nom de la nouvelle propriété" className={FIELD} placeholder="Nom : Camp, Prix, Date de sortie…" value={label} onChange={(e) => setLabel(e.target.value)} />
        <button type="button" onClick={onClose} aria-label="Ne pas ajouter" className="shrink-0 rounded-full p-1.5 text-ink-muted hover:bg-ink/[0.07]">
          <X size={16} />
        </button>
      </div>
      <div role="radiogroup" aria-label="Sorte" className="mb-3 grid grid-cols-[repeat(auto-fill,minmax(132px,1fr))] gap-1.5">
        {KINDS.map((k) => {
          const Icon = KIND_ICONS[k];
          return (
            <button key={k} type="button" role="radio" aria-checked={kind === k} onClick={() => setKind(k)} className={`flex items-center gap-2 rounded-xl px-2.5 py-2 text-left text-[13.5px] whitespace-nowrap transition-colors ${kind === k ? 'ui-active' : 'text-ink-muted hover:bg-ink/[0.06] hover:text-ink'}`}>
              <Icon size={15} className="shrink-0" /> {KIND_LABELS[k]}
            </button>
          );
        })}
      </div>
      <button type="submit" className="btn-amber h-10 rounded-xl px-5 font-semibold">
        Ajouter
      </button>
      {common.length > 0 && (
        <p className="mt-3.5 flex flex-wrap items-center gap-1.5 text-[13px] text-ink-faint">
          Toutes prêtes
          {common.map((d) => (
            <button key={d.key} type="button" onClick={() => onAdd(d)} className={`${PILL} text-ink-muted ring-line hover:text-ink`}>
              {d.label}
            </button>
          ))}
        </p>
      )}
      {removed.length > 0 && (
        <p className="mt-2 flex flex-wrap items-center gap-1.5 text-[13px] text-ink-faint">
          Retirées, à remettre avec leurs valeurs
          {removed.map((d) => (
            <button key={d.key} type="button" onClick={() => onAdd(d)} className={`${PILL} text-ink-muted ring-line hover:text-ink`}>
              <Undo2 size={13} /> {d.label}
            </button>
          ))}
        </p>
      )}
    </form>
  );
}

/** The way to the objects of the type: its view, made if there is none. */
function ShowThem({ spaceId, type }: { spaceId: Id; type: ObjectType }) {
  const db = useDb();
  const openView = useUi((s) => s.openView);
  const close = useUi((s) => s.setTypeDialog);
  const views = useViews(spaceId);
  const count = useObjects(spaceId).filter((o) => o.typeId === type.id).length;
  const view = views.find((v) => v.query.typeKeys?.length === 1 && v.query.typeKeys[0] === type.key);
  const go = async () => {
    openView(spaceId, view?.id ?? (await createView(db, spaceId, { name: type.pluralName, renderer: 'table', query: { typeKeys: [type.key] }, config: {} })));
    close(null);
  };
  return (
    <button type="button" onClick={() => void go()} className="flex h-10 items-center gap-2 self-start rounded-xl px-3.5 font-medium text-ink-muted ring-1 ring-line transition-colors ring-inset hover:bg-ink/[0.06] hover:text-ink">
      <Table2 size={15} /> {view ? `Ouvrir « ${view.name} »` : 'Lui faire une vue'}
      <span className="text-[13px] font-normal text-ink-faint tabular-nums">{count === 0 ? 'aucun objet' : count === 1 ? '1 objet' : `${count} objets`}</span>
    </button>
  );
}

function DeleteType({ type, types }: { type: ObjectType; types: TypeIndex }) {
  const db = useDb();
  const set = useUi((s) => s.setTypeDialog);
  const [asking, setAsking] = useState(false);
  const count = useObjects(type.spaceId).filter((o) => o.typeId === type.id).length;
  const others = types.list.filter((t) => t.id !== type.id && canChangeType(t));
  const [to, setTo] = useState(baseTypeId('document'));
  const remove = async () => {
    await deleteType(db, type, others.find((t) => t.id === to) ?? null);
    set({ spaceId: type.spaceId! });
  };
  if (!asking)
    return (
      <button type="button" onClick={() => setAsking(true)} className="flex h-9 items-center gap-2 self-start rounded-xl px-3 text-[13px] text-ink-muted hover:bg-danger/10 hover:text-danger">
        <Trash size={14} /> Supprimer ce type
      </button>
    );
  return (
    <div role="group" aria-label="Supprimer ce type" className="rounded-2xl p-4 ring-1 ring-danger/40 ring-inset">
      <p className="font-medium">Supprimer le type « {type.name} » ?</p>
      <label className="mt-2 flex flex-wrap items-center gap-2 text-ink-muted">
        {count > 1 ? `Ses ${count} objets restent, et deviennent des` : count === 1 ? 'Son objet reste, et rejoint les' : 'Il n’a aucun objet. Ce qui serait dans la corbeille rejoint les'}
        <select aria-label="Devient" className={`${FIELD} !h-9 !w-auto`} value={to} onChange={(e) => setTo(e.target.value)}>
          {others.map((t) => (
            <option key={t.id} value={t.id}>
              {t.pluralName.toLocaleLowerCase('fr')}
            </option>
          ))}
        </select>
      </label>
      <div className="mt-3 flex gap-2">
        <button type="button" onClick={() => void remove()} className="h-9 rounded-xl bg-danger px-4 font-semibold text-[var(--panel-bg)]">
          Supprimer le type
        </button>
        <button type="button" onClick={() => setAsking(false)} className="h-9 rounded-xl px-3 text-ink-muted hover:bg-ink/[0.07]">
          Garder
        </button>
      </div>
    </div>
  );
}
