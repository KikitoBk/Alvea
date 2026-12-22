import type { Id } from '@alvea/model';
import { Plus } from 'lucide-react';
import { useState } from 'react';
import { useDb, useObjects, useObjectTypes } from '../data/hooks';
import { createObject } from '../data/repo';

const CHIP = 'rounded-full px-3 py-1.5 text-[13px] ring-1 ring-inset transition-colors';

/** The lists of an alvéole as toggles, and a new one in place. */
export function ListChips({ spaceId, chosen, onToggle, onMade }: { spaceId: Id; chosen: ReadonlySet<Id>; onToggle(id: Id, on: boolean): void; onMade?(id: Id): void }) {
  const lists = useObjects(spaceId)
    .filter((o) => o.typeId === 'type.collection')
    .sort((a, b) => a.title.localeCompare(b.title, 'fr'));
  return (
    <div className="flex flex-wrap gap-1.5" role="group" aria-label="Listes">
      {lists.map((l) => {
        const on = chosen.has(l.id);
        return (
          <button key={l.id} type="button" aria-pressed={on} onClick={() => onToggle(l.id, !on)} className={`${CHIP} ${on ? 'ui-active ring-transparent' : 'text-ink-muted ring-line hover:text-ink'}`}>
            {l.title || 'Sans titre'}
          </button>
        );
      })}
      <NewList spaceId={spaceId} className={`${CHIP} text-ink-faint ring-line hover:text-ink`} onMade={(id, made) => {
        if (made) onMade?.(id);
        onToggle(id, true);
      }} />
    </div>
  );
}

/** Names a new list, right where it is wanted. One of that name is there already: that one, then. */
export function NewList({ spaceId, className, onMade }: { spaceId: Id; className: string; onMade(id: Id, made: boolean): void }) {
  const db = useDb();
  const types = useObjectTypes().byKey;
  const lists = useObjects(spaceId).filter((o) => o.typeId === 'type.collection');
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState('');

  const make = async (typed: string) => {
    const title = typed.trim();
    const type = types.get('collection');
    setNaming(false);
    setName('');
    if (!title || !type) return;
    const known = lists.find((l) => l.title.toLocaleLowerCase('fr') === title.toLocaleLowerCase('fr'));
    if (known) onMade(known.id, false);
    else onMade(await createObject(db, { spaceId, type, title }), true);
  };

  if (!naming)
    return (
      <button type="button" onClick={() => setNaming(true)} className={`${className} inline-flex shrink-0 items-center gap-1`}>
        <Plus size={13} /> Nouvelle liste
      </button>
    );
  return (
    <input
      autoFocus
      aria-label="Nom de la nouvelle liste"
      placeholder="Nom, puis Entrée"
      value={name}
      onChange={(e) => setName(e.target.value)}
      onBlur={(e) => void make(e.currentTarget.value)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          e.currentTarget.blur();
        }
        if (e.key === 'Escape') {
          e.stopPropagation();
          setName('');
          setNaming(false);
        }
      }}
      className="h-8 w-40 shrink-0 rounded-full bg-field px-3 text-[13px] ring-1 ring-line outline-none ring-inset focus:ring-2 focus:ring-amber"
    />
  );
}
