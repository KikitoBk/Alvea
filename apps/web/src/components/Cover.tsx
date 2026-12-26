import { PLACE_TYPE, coverOf, type AlvObject, type ObjectType } from '@alvea/model';
import { useState } from 'react';
import { useObjectIndex, useMembersOf } from '../data/hooks';
import { FileThumb } from './Files';
import { TypeIcon, typeColor } from './ui';

/** The picture of an object: its cover, its thumbnail, or its name on its colour. */
export function Cover({ object, type, named, className = '' }: { object: AlvObject; type: ObjectType | undefined; /** Its name is written beside it already. */ named?: boolean; className?: string }) {
  const url = coverOf(object);
  const [broken, setBroken] = useState<string | null>(null);
  const shown = url && broken !== url;
  return (
    <span className={`cover relative block overflow-hidden ${className}`} style={{ '--cover-tone': typeColor(type) } as React.CSSProperties}>
      {!shown && named && (
        <span className="absolute inset-0 grid place-items-center" aria-hidden>
          <TypeIcon name={type?.icon ?? 'box'} size={30} />
        </span>
      )}
      {!shown && !named && (
        <span className="absolute inset-0 flex flex-col justify-between p-2.5" aria-hidden>
          <TypeIcon name={type?.icon ?? 'box'} size={18} />
          <span className="font-display line-clamp-4 text-[15px] leading-[1.1] font-bold [overflow-wrap:anywhere]">{object.title || 'Sans titre'}</span>
        </span>
      )}
      {object.typeId === PLACE_TYPE && <Mosaic id={object.id} />}
      <FileThumb object={object} className="absolute inset-0 size-full" />
      {shown && <img src={url} alt="" loading="lazy" draggable={false} referrerPolicy="no-referrer" onError={() => setBroken(url)} className="absolute inset-0 size-full object-cover" />}
    </span>
  );
}

/** An alvéole shows what it holds. */
function Mosaic({ id }: { id: string }) {
  const members = useMembersOf(id);
  const index = useObjectIndex();
  const urls = [...members].flatMap((m) => {
    const o = index.get(m);
    return (o && coverOf(o)) ?? [];
  });
  return <Covers urls={urls.slice(0, 4)} />;
}

/** Up to four pictures as one. */
export function Covers({ urls }: { urls: readonly string[] }) {
  if (urls.length === 0) return null;
  return (
    <span className={`absolute inset-0 grid ${urls.length > 1 ? 'grid-cols-2' : ''} ${urls.length > 2 ? 'grid-rows-2' : ''}`}>
      {urls.map((url) => (
        <img key={url} src={url} alt="" loading="lazy" draggable={false} referrerPolicy="no-referrer" className="size-full min-h-0 object-cover" />
      ))}
    </span>
  );
}
