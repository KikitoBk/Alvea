import { cleanTag, offerTags, tagsIn, withTagsTyped, type Id, type TagCount } from '@alvea/model';
import { ArrowLeft, Pencil, Plus, Trash, X } from 'lucide-react';
import { useMemo, useState, type ReactNode } from 'react';
import { useDb, useObjects } from '../data/hooks';
import { renameTag } from '../data/repo';
import { Popover } from './Menu';
import { PickList, type Choice } from './PickList';
import { useAhead } from './useAhead';
import { useDraft } from './useDraft';

/** Words one puts on anything (decision 0053): shown, chosen and changed the same way everywhere. */

export function TagChip({ children, onRemove, removeLabel, color, plain = false }: { children: string; /** A name, not a word one sorts by. */ plain?: boolean; onRemove?(): void; removeLabel?: string; /** What a label of GitHub's has. */ color?: string }) {
  return (
    <span className={`inline-flex h-[24px] max-w-full items-center rounded-full bg-ink/[0.07] text-[12.5px] leading-none font-medium text-ink ring-1 ring-ink/10 ring-inset ${onRemove ? 'pl-2.5' : 'px-2.5'}`}>
      {color ? <span className="mr-1.5 size-2 shrink-0 rounded-full" style={{ background: color }} aria-hidden /> : !plain && <span className="mr-px text-ink-faint">#</span>}
      <span className="truncate py-1">{children}</span>
      {onRemove && (
        <button type="button" aria-label={removeLabel ?? `Retirer ${children}`} onClick={onRemove} className="ml-0.5 grid size-6 shrink-0 place-items-center rounded-full text-ink-faint transition-colors hover:bg-ink/[0.08] hover:text-danger">
          <X size={12} />
        </button>
      )}
    </span>
  );
}

interface Editing {
  label: string;
  value: readonly string[];
  onChange(tags: string[]): void;
  /** Whose tags are offered: those of this alvéole. */
  spaceId: Id | null;
  /** The property they are kept under. */
  field?: string;
}

/** Those a thing has, each with its cross, and the way to put others. */
export function TagEditor({ add, ...props }: Editing & { /** What the button says while there is none. */ add?: string }) {
  const [json, setJson] = useAhead(JSON.stringify(props.value));
  const tags = JSON.parse(json) as string[];
  const change = (next: string[]) => {
    setJson(JSON.stringify(next));
    props.onChange(next);
  };
  const one = props.field === undefined || props.field === 'tags';
  return (
    <div role="group" aria-label={props.label} className="flex min-h-7 min-w-0 flex-wrap items-center gap-1 py-0.5">
      {tags.map((t) => (
        <TagChip key={t} onRemove={() => change(tags.filter((x) => x !== t))}>
          {t}
        </TagChip>
      ))}
      <TagPopover
        {...props}
        value={tags}
        onChange={change}
        buttonLabel={one ? 'Ajouter un tag' : `Ajouter : ${props.label}`}
        buttonClass="inline-flex h-7 items-center gap-1 rounded-full px-2 text-[13px] text-ink-faint transition-colors hover:bg-ink/[0.07] hover:text-ink"
        button={
          <>
            <Plus size={13} />
            {tags.length === 0 && (add ?? 'Ajouter')}
          </>
        }
      />
    </div>
  );
}

/** In a cell, there is only room to read them: a click opens the rest. */
export function TagCell(props: Editing) {
  const [json, setJson] = useAhead(JSON.stringify(props.value));
  const tags = JSON.parse(json) as string[];
  return (
    <TagPopover
      {...props}
      value={tags}
      onChange={(next) => {
        setJson(JSON.stringify(next));
        props.onChange(next);
      }}
      buttonLabel={`${props.label} : ${tags.join(', ') || 'aucun'}`}
      buttonClass="flex min-h-7 w-full min-w-24 flex-wrap items-center gap-1 rounded-lg px-1 py-0.5 text-left transition-colors hover:bg-ink/[0.06]"
      button={tags.length > 0 ? tags.map((t) => <TagChip key={t}>{t}</TagChip>) : <span className="px-0.5 text-ink-faint">—</span>}
    />
  );
}

export function TagPopover({ buttonLabel, buttonTitle, buttonClass, button, align, foot, ...props }: Editing & { /** What else there is to say of it. */ foot?(close: () => void): ReactNode; buttonLabel: string; buttonTitle?: string; buttonClass: string; button: ReactNode; align?: 'left' | 'right' }) {
  return (
    <Popover label={props.label} buttonLabel={buttonLabel} buttonTitle={buttonTitle} buttonClass={buttonClass} button={button} align={align} width={276}>
      {(close) => (
        <>
          <TagPicker {...props} />
          {foot?.(close)}
        </>
      )}
    </Popover>
  );
}

export function TagPicker({ label, value, onChange, spaceId, field = 'tags' }: Editing) {
  const objects = useObjects(spaceId);
  const known = useMemo(() => tagsIn(objects, field), [objects, field]);
  const [tidying, setTidying] = useState(false);
  if (tidying && spaceId) return <TidyTags known={known} spaceId={spaceId} field={field} onBack={() => setTidying(false)} />;
  const offer = (text: string): { choices: Choice[]; made: string | null } => {
    // Several at once, as one is used to write them.
    if (/[,;]/.test(text)) return { choices: [], made: text };
    const { tags, made } = offerTags(known, value, text);
    return { choices: tags.map((t) => ({ value: t.tag, label: t.tag, look: <Word>{t.tag}</Word>, hint: t.count || undefined })), made };
  };
  return (
    <div className="p-2">
      <PickList
        label={label}
        several
        search="Chercher ou écrire un tag"
        held={value}
        offer={offer}
        make={(text) => <>Créer {withTagsTyped([], text).map((t) => `#${t}`).join(', ')}</>}
        onPick={(tag) => onChange(value.includes(tag) ? value.filter((t) => t !== tag) : [...value, tag])}
        onMake={(text) => onChange(withTagsTyped(value, text, known))}
        empty={<p className="px-2.5 pt-1 pb-2 text-[13px] leading-snug text-ink-muted">Un tag est un mot posé sur ce que tu veux retrouver ensemble. Écris-en un, puis Entrée.</p>}
      />
      {known.length > 0 && spaceId && (
        <button type="button" onClick={() => setTidying(true)} className="mt-1 flex h-9 w-full items-center gap-2.5 rounded-xl border-t border-line px-2.5 text-[13px] text-ink-muted hover:bg-ink/[0.06] hover:text-ink">
          <Pencil size={13} className="mx-0.5 shrink-0" /> Renommer, supprimer
        </button>
      )}
    </div>
  );
}

const Word = ({ children }: { children: string }) => (
  <span className="font-medium">
    <span className="mr-px text-ink-faint">#</span>
    {children}
  </span>
);

/** The tags of the alvéole: another word for one, on all that has it, or none. */
export function TidyTags({ known, spaceId, field = 'tags', onBack }: { known: readonly TagCount[]; spaceId: Id; field?: string; onBack?(): void }) {
  const db = useDb();
  return (
    <div className="p-2" role="group" aria-label="Renommer, supprimer des tags">
      <div className="mb-1 flex items-center gap-1.5">
        {onBack && (
          <button type="button" aria-label="Revenir au choix" onClick={onBack} className="grid size-8 place-items-center rounded-full text-ink-muted hover:bg-ink/[0.07]">
            <ArrowLeft size={15} />
          </button>
        )}
        <p className="text-[13px] font-semibold text-ink-muted">Tags de l’alvéole</p>
      </div>
      <ul className="flex max-h-72 flex-col overflow-y-auto">
        {known.map((t) => (
          <li key={t.tag} className="flex items-center gap-1 pl-2.5">
            <span className="text-ink-faint">#</span>
            <Rename tag={t.tag} onCommit={(to) => void renameTag(db, spaceId, field, t.tag, to)} />
            <span className="shrink-0 px-1 text-[12.5px] text-ink-faint tabular-nums" title={`Sur ${t.count} élément${t.count > 1 ? 's' : ''}`}>
              {t.count}
            </span>
            <button type="button" aria-label={`Supprimer le tag ${t.tag}`} title="Le retirer partout" onClick={() => void renameTag(db, spaceId, field, t.tag, null)} className="grid size-8 shrink-0 place-items-center rounded-lg text-ink-faint hover:bg-danger/10 hover:text-danger">
              <Trash size={14} />
            </button>
          </li>
        ))}
      </ul>
      {known.length === 0 && <p className="px-2.5 py-1.5 text-[13px] text-ink-muted">Il n’y a plus de tag.</p>}
    </div>
  );
}

function Rename({ tag, onCommit }: { tag: string; onCommit(to: string): void }) {
  const { draft, change, leave, cancel } = useDraft(tag, (text) => (cleanTag(text) && cleanTag(text) !== tag ? onCommit(cleanTag(text)) : false));
  return (
    <input
      aria-label={`Nom du tag ${tag}`}
      value={draft}
      onChange={(e) => change(e.target.value)}
      onBlur={leave}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur();
        if (e.key === 'Escape') cancel();
      }}
      className="h-8 min-w-0 flex-1 rounded-lg bg-transparent px-1 font-medium outline-none hover:bg-ink/[0.05] focus:bg-ink/[0.08]"
    />
  );
}
