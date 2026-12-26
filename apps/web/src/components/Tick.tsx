import { tickOf, type AlvObject, type ObjectType } from '@alvea/model';
import { Check } from 'lucide-react';
import { useDb } from '../data/hooks';
import { patchObject } from '../data/repo';

/** Done, or not after all, from where it is listed. Nothing for what is not ticked (`tickOf`). */
export function Tick({ object, type }: { object: AlvObject; type: ObjectType | undefined }) {
  const db = useDb();
  const tick = tickOf(type);
  if (!tick) return null;
  const done = object.properties.status === tick.done;
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={done}
      aria-label={`${object.title || 'Sans titre'} : fait`}
      title={done ? 'Fait' : 'Marquer comme fait'}
      onClick={(e) => {
        e.stopPropagation();
        void patchObject(db, object.id, { properties: { status: done ? tick.back : tick.done } }, type);
      }}
      className="group/tick -m-2 grid size-9 shrink-0 place-items-center rounded-lg"
    >
      <span className={`grid size-[19px] place-items-center rounded-[6px] transition-colors ${done ? 'btn-amber' : 'ring-[1.5px] ring-ink/35 ring-inset group-hover/tick:ring-amber'}`}>
        <Check size={13} strokeWidth={3} className={done ? '' : 'opacity-0 group-hover/tick:opacity-60'} />
      </span>
    </button>
  );
}
