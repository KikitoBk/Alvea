import type { Id } from '@alvea/model';
import { Plus } from 'lucide-react';
import { useState } from 'react';
import { useDb, useObjects, useObjectTypes } from '../data/hooks';
import { createObject } from '../data/repo';

/** The lists of an alvéole as toggles, and a new one in place. */
export function ListChips({ spaceId, chosen, onToggle }: { spaceId: Id; chosen: ReadonlySet<Id>; onToggle(id: Id, on: boolean): void }) {
  const db = useDb();
  const types = useObjectTypes().byKey;
  const lists = useObjects(spaceId)
    .filter((o) => o.typeId === 'type.collection')
    .sort((a, b) => a.title.localeCompare(b.title, 'fr'));
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState('');

  const make = async (typed: string) => {
    const title = typed.trim();
    const type = types.get('collection');
    setNaming(false);
    setName('');
    if (!title || !type) return;
    const known = lists.find((l) => l.title.toLocaleLowerCase('fr') === title.toLocaleLowerCase('fr'));
    onToggle(known?.id ?? (await createObject(db, { spaceId, type, title })), true);
  };

  const CHIP = 'rounded-full px-3 py-1.5 text-[13px] ring-1 ring-inset transition-colors';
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
      {naming ? (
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
          className="h-8 w-40 rounded-full bg-field px-3 text-[13px] ring-1 ring-line outline-none ring-inset focus:ring-2 focus:ring-amber"
        />
      ) : (
        <button type="button" onClick={() => setNaming(true)} className={`${CHIP} inline-flex items-center gap-1 text-ink-faint ring-line hover:text-ink`}>
          <Plus size={13} /> Nouvelle liste
        </button>
      )}
    </div>
  );
}
