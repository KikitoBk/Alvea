import { isEmptyValue, parseWhere, PLACE_KEY, placedAt, type AlvObject, type ObjectType } from '@alvea/model';
import { MapPin } from 'lucide-react';
import { lazy, Suspense, useMemo, useState } from 'react';
import { useDb } from '../data/hooks';
import { patchObject } from '../data/repo';
import { usePhotoFacts } from './photos';

const PlacePicker = lazy(() => import('./PlacePicker'));

/** A photo whose file says where it was taken: offered, never written by itself. */
export default function PhotoPlace({ object, type }: { object: AlvObject; type: ObjectType | undefined }) {
  const db = useDb();
  const [open, setOpen] = useState(false);
  const placed = Boolean(parseWhere(object.properties[PLACE_KEY]));
  const { id, title, properties } = object;
  const facts = usePhotoFacts(useMemo(() => (placed ? [] : [object]), [placed, id, properties.hash, title])).get(id); // eslint-disable-line react-hooks/exhaustive-deps
  if (placed || !facts?.at) return null;
  const taken = facts.taken && isEmptyValue(properties.date) ? facts.taken : undefined;
  return (
    <div data-testid="photo-place" className="mx-5 mb-4 flex items-center gap-3 rounded-2xl bg-well py-2 pr-2 pl-3.5 ring-1 ring-ink/10 ring-inset">
      <MapPin size={16} className="shrink-0 text-amber" aria-hidden />
      <p className="min-w-0 flex-1 text-[13.5px] leading-snug">Cette photo sait où elle a été prise.</p>
      <button type="button" onClick={() => setOpen(true)} className="h-9 shrink-0 rounded-xl px-3 font-semibold text-amber-strong ring-1 ring-line ring-inset hover:bg-ink/[0.06]">
        Voir le lieu
      </button>
      {open && (
        <Suspense fallback={null}>
          <PlacePicker
            title="Prise ici ?"
            where={{ name: '', at: facts.at }}
            taken={taken}
            spaceId={object.spaceId}
            onKeep={(where, dated) => void patchObject(db, id, { properties: { ...placedAt(object, where), ...(dated && taken ? { date: taken } : {}) } }, type)}
            onClose={() => setOpen(false)}
          />
        </Suspense>
      )}
    </div>
  );
}
