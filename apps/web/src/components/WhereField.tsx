import { parseWhere, PLACE_KEY, sayWhere, SPOT_KEY, writeWhere, type Id, type PropertyDef, type PropertyValue, type PropertyValues } from '@alvea/model';
import { MapPin } from 'lucide-react';
import { lazy, Suspense, useState } from 'react';

const PlacePicker = lazy(() => import('../map/PlacePicker'));

/** Where something is: its name, and the window where one finds it or points at it (decision 0060). */
export function WhereField({ def, value, properties = {}, spaceId, startOpen = false, onChange }: { def: PropertyDef; value: PropertyValue | undefined; properties?: PropertyValues; spaceId: Id | null; startOpen?: boolean; onChange(value: PropertyValue): void }) {
  const [open, setOpen] = useState(startOpen);
  // Google's address is Google's: one only says where it is, and says it again when it changes there.
  const address = def.key === SPOT_KEY ? (parseWhere(properties[PLACE_KEY])?.name ?? '') : '';
  const read = parseWhere(value);
  const where = address && read?.name !== address ? null : read;
  const said = address ? (where?.at ? 'Placé' : '') : sayWhere(value);
  return (
    <>
      <button type="button" aria-label={`${def.label} : ${said || 'choisir'}`} title={said || undefined} onClick={() => setOpen(true)} className="flex min-h-7 w-full min-w-0 items-center gap-1.5 rounded-lg px-1.5 text-left transition-colors hover:bg-ink/[0.06]">
        {said ? (
          <>
            <MapPin size={14} className={`shrink-0 ${where?.at ? 'text-amber' : 'text-ink-faint'}`} aria-hidden />
            <span className="min-w-0 truncate">{said}</span>
            {!where?.at && <span className="shrink-0 text-[12.5px] text-ink-faint">à placer</span>}
          </>
        ) : (
          <span className="text-ink-faint">{address ? 'Placer cette adresse' : '—'}</span>
        )}
      </button>
      {open && (
        <Suspense fallback={null}>
          <PlacePicker
            title={def.label === 'Lieu' ? 'Où est-ce ?' : def.label}
            where={where}
            ask={address || (where && !where.at ? where.name : undefined)}
            named={address || undefined}
            spaceId={spaceId}
            onKeep={(to) => onChange(writeWhere(to))}
            onRemove={where ? () => onChange(null) : undefined}
            onClose={() => setOpen(false)}
          />
        </Suspense>
      )}
    </>
  );
}
