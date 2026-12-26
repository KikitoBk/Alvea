import { PLACE_TYPE, type AlvObject, type Id } from '@alvea/model';
import { Plus } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useHere } from '../data/places';
import { useDb, useObjectTypes } from '../data/hooks';
import { createObject, createRelation } from '../data/repo';

const CHIP = 'rounded-full px-3 py-1.5 text-[13px] ring-1 ring-inset transition-colors';
/** Beyond this many, the rest waits for a click. */
const FIRST = 10;

/** The alvéoles in an alvéole one can put things in, those that hold media first when `media`, then by name. */
export function usePlacesIn(spaceId: Id, media = false): AlvObject[] {
  const { places } = useHere();
  return useMemo(() => {
    const all = [...places.objects.values()].filter((o) => o.spaceId === spaceId && !o.deletedAt && o.typeId === PLACE_TYPE);
    const holds = new Set(media ? all.filter((o) => (places.held.get(o.id) ?? []).some((id) => MEDIA.has(places.objects.get(id)?.typeId ?? '')) || o.properties.takes != null).map((o) => o.id) : []);
    return all.sort((a, b) => Number(holds.has(b.id)) - Number(holds.has(a.id)) || a.title.localeCompare(b.title, 'fr'));
  }, [places, spaceId, media]);
}
const MEDIA = new Set(['type.media_item', 'type.video', 'type.link']);

/** The alvéoles in an alvéole as toggles, and a new one in place. */
export function PlaceChips({ spaceId, chosen, onToggle, onMade, within, media = false }: { spaceId: Id; chosen: ReadonlySet<Id>; onToggle(id: Id, on: boolean): void; onMade?(id: Id): void; /** The alvéole a new one goes in; the outer one unless said. */ within?: Id; /** For games, films…: those that hold some come first. */ media?: boolean }) {
  const places = usePlacesIn(spaceId, media);
  const [whole, setWhole] = useState(false);
  const shown = whole || places.length <= FIRST + 1 ? places : places.filter((l, i) => i < FIRST || chosen.has(l.id));
  return (
    <div className="flex flex-wrap gap-1.5" role="group" aria-label="Alvéoles">
      {shown.map((l) => {
        const on = chosen.has(l.id);
        return (
          <button key={l.id} type="button" aria-pressed={on} onClick={() => onToggle(l.id, !on)} className={`${CHIP} ${on ? 'ui-active ring-transparent' : 'text-ink-muted ring-line hover:text-ink'}`}>
            {l.title || 'Sans titre'}
          </button>
        );
      })}
      {shown.length < places.length && (
        <button type="button" onClick={() => setWhole(true)} className={`${CHIP} text-ink-faint ring-line hover:text-ink`}>
          {places.length - shown.length} autres…
        </button>
      )}
      <NewPlace
        spaceId={spaceId}
        within={within}
        onMade={(id, made) => {
          if (made) onMade?.(id);
          onToggle(id, true);
        }}
      />
    </div>
  );
}

/** Names a new alvéole, right where it is wanted. One of that name is there already: that one, then. */
function NewPlace({ spaceId, within, onMade }: { spaceId: Id; within?: Id; onMade(id: Id, made: boolean): void }) {
  const db = useDb();
  const types = useObjectTypes().byId;
  const places = usePlacesIn(spaceId);
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState('');

  const make = async (typed: string) => {
    const title = typed.trim();
    const type = types.get(PLACE_TYPE);
    setNaming(false);
    setName('');
    if (!title || !type) return;
    const known = places.find((l) => l.title.toLocaleLowerCase('fr') === title.toLocaleLowerCase('fr'));
    if (known) return onMade(known.id, false);
    const id = await createObject(db, { spaceId, type, title });
    if (within) await createRelation(db, id, within, 'relation.belongs_to');
    onMade(id, true);
  };

  if (!naming)
    return (
      <button type="button" onClick={() => setNaming(true)} className={`${CHIP} inline-flex shrink-0 items-center gap-1 text-ink-faint ring-line hover:text-ink`}>
        <Plus size={13} /> Nouvelle alvéole
      </button>
    );
  return (
    <input
      autoFocus
      aria-label="Nom de la nouvelle alvéole"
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
