import { coverOf, type AlvObject, type ObjectType } from '@alvea/model';
import { useState } from 'react';
import { useObjectIndex, useMembersOf } from '../data/hooks';
import { FileThumb } from './Files';
import { TypeIcon } from './ui';

/** The picture of an object: its cover, its thumbnail, or its name on its colour. */
export function Cover({ object, type, className = '' }: { object: AlvObject; type: ObjectType | undefined; className?: string }) {
  const url = coverOf(object);
  const [broken, setBroken] = useState<string | null>(null);
  const shown = url && broken !== url;
  return (
    <span className={`cover relative block overflow-hidden ${className}`} style={{ '--cover-tone': `var(--color-type-${type?.key ?? 'file'})` } as React.CSSProperties}>
      {!shown && (
        <span className="absolute inset-0 flex flex-col justify-between p-2.5" aria-hidden>
          <TypeIcon name={type?.icon ?? 'box'} size={18} />
          <span className="font-display line-clamp-4 text-[15px] leading-[1.1] font-bold [overflow-wrap:anywhere]">{object.title || 'Sans titre'}</span>
        </span>
      )}
      {type?.key === 'collection' ? <Mosaic listId={object.id} /> : null}
      <FileThumb object={object} className="absolute inset-0 size-full" />
      {shown && <img src={url} alt="" loading="lazy" draggable={false} referrerPolicy="no-referrer" onError={() => setBroken(url)} className="absolute inset-0 size-full object-cover" />}
    </span>
  );
}

/** A list shows what it holds. */
function Mosaic({ listId }: { listId: string }) {
  const members = useMembersOf(listId);
  const index = useObjectIndex();
  const covers = [...members].flatMap((id) => {
    const o = index.get(id);
    const url = o && coverOf(o);
    return url ? [url] : [];
  }).slice(0, 4);
  if (covers.length === 0) return null;
  return (
    <span className={`absolute inset-0 grid ${covers.length > 1 ? 'grid-cols-2' : ''} ${covers.length > 2 ? 'grid-rows-2' : ''}`}>
      {covers.map((url) => (
        <img key={url} src={url} alt="" loading="lazy" draggable={false} referrerPolicy="no-referrer" className="size-full min-h-0 object-cover" />
      ))}
    </span>
  );
}
