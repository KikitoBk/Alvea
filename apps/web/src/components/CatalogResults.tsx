import type { CatalogItem, Id, MediaKind } from '@alvea/model';
import { Check, LoaderCircle, Plus } from 'lucide-react';
import { useEffect, useState } from 'react';
import { searchCatalog, sourceOf } from '../data/catalog';

/** What the catalogues know under this title, and one's own entry when they do not. Knows nothing of the database. */
export function CatalogResults({ kind, term, added, onAdd, onOpen }: { kind: MediaKind; term: string; added: ReadonlyMap<string, { id: Id; existed: boolean }>; onAdd(item: CatalogItem): void; onOpen(id: Id): void }) {
  const [found, setFound] = useState<{ items: CatalogItem[]; for: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [source, setSource] = useState('');
  const asked = `${kind}:${term}`;

  useEffect(() => {
    if (term.length < 2) return;
    const stop = new AbortController();
    const timer = setTimeout(() => {
      searchCatalog(kind, term, stop.signal).then(
        (items) => {
          if (stop.signal.aborted) return;
          setFound({ items, for: asked });
          setError(null);
        },
        (e: unknown) => {
          if (stop.signal.aborted) return;
          setFound({ items: [], for: asked });
          setError(!navigator.onLine ? 'Pas de réseau : la recherche attendra.' : e instanceof TypeError ? 'Le catalogue ne répond pas.' : e instanceof Error ? e.message : String(e));
        },
      );
      void sourceOf(kind).then((s) => !stop.signal.aborted && setSource(s));
    }, 350);
    return () => {
      clearTimeout(timer);
      stop.abort();
    };
  }, [kind, term, asked]);

  if (term.length < 2) return null;
  const ready = found?.for === asked;
  const own = `libre:${kind}:${term.toLocaleLowerCase('fr')}`;
  return (
    <div className="mt-3">
      {!ready && (
        <p className="flex items-center gap-2 px-1 py-3 text-[13.5px] text-ink-muted" role="status">
          <LoaderCircle size={14} className="animate-spin" /> Recherche…
        </p>
      )}
      {ready && error && (
        <p className="px-1 py-2 text-[13.5px] text-danger" role="alert">
          {error}
        </p>
      )}
      {ready && (
        <ul className="max-h-[46vh] overflow-y-auto" data-testid="catalog-results">
          {found.items.map((item) => (
            <Result key={item.ref} item={item} done={added.get(item.ref)} onAdd={() => onAdd(item)} onOpen={onOpen} />
          ))}
          <Result item={{ ref: own, kind, title: term, subtitle: 'Sans fiche, à remplir soi-même' }} done={added.get(own)} onAdd={() => onAdd({ ref: own, kind, title: term })} onOpen={onOpen} />
        </ul>
      )}
      {ready && !error && source && <p className="mt-2 px-1 text-[12.5px] text-ink-faint">{found.items.length === 0 ? `Rien trouvé sur ${source}.` : `Fiches : ${source}`}</p>}
    </div>
  );
}

function Result({ item, done, onAdd, onOpen }: { item: CatalogItem; done: { id: Id; existed: boolean } | undefined; onAdd(): void; onOpen(id: Id): void }) {
  const facts = [item.year, item.creator, item.subtitle].filter(Boolean).join(', ');
  return (
    <li className="flex items-center gap-3 rounded-xl px-1 py-1.5">
      <span className="relative block h-[66px] w-11 shrink-0 overflow-hidden rounded-lg bg-well">
        {item.cover && <img src={item.cover} alt="" loading="lazy" referrerPolicy="no-referrer" onError={(e) => (e.currentTarget.style.visibility = 'hidden')} className="size-full object-cover" />}
      </span>
      <span className="min-w-0 flex-1">
        <span className="line-clamp-2 leading-snug font-medium">{item.title}</span>
        <span className="block truncate text-[12.5px] text-ink-faint">{facts}</span>
      </span>
      {done ? (
        <button type="button" onClick={() => onOpen(done.id)} className="flex shrink-0 items-center gap-1.5 rounded-xl px-3 py-2 text-[13.5px] font-medium text-ink-muted hover:bg-ink/[0.06] hover:text-ink">
          <Check size={15} /> {done.existed ? 'Déjà là' : 'Ajouté'}
        </button>
      ) : (
        <button type="button" onClick={onAdd} aria-label={`Ajouter ${item.title}`} className="grid size-10 shrink-0 place-items-center rounded-full text-amber-strong transition-colors hover:bg-ink/[0.07]">
          <Plus size={19} />
        </button>
      )}
    </li>
  );
}
