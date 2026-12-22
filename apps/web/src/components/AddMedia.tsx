import { MEDIA_KINDS, findUrl, linkRef, mediaProperties, siteOf, youtubeId, type CatalogItem, type Id, type MediaKind, type PropertyValues } from '@alvea/model';
import { Check, ExternalLink, LoaderCircle, Plus, Search, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { searchCatalog, sourceOf, videoFacts } from '../data/catalog';
import { useDb, useSpaces } from '../data/hooks';
import { addEntry, moveObjects, type NewEntry } from '../data/repo';
import { rememberSpace } from '../shared';
import { useUi, type AddKind, type AddRequest } from '../state/ui';
import { FIELD } from './githubShared';
import { ListChips } from './Lists';

const KINDS: ReadonlyArray<{ kind: AddKind; label: string }> = [...MEDIA_KINDS.map(({ kind, label }) => ({ kind, label })), { kind: 'video', label: 'Vidéo' }, { kind: 'link', label: 'Lien' }];
const KIND_KEY = 'alvea.add.kind';
function lastKind(): AddKind {
  const saved = sessionStorage.getItem(KIND_KEY);
  return KINDS.find((k) => k.kind === saved)?.kind ?? 'game';
}

/**
 * One way in for everything in the library: look for a title in the
 * catalogues, or paste an address. Lists and tags chosen once go to each
 * thing added, so filling a list is a click per title.
 */
export default function AddMedia({ request, defaultSpaceId }: { request: AddRequest; defaultSpaceId: Id | null }) {
  const db = useDb();
  const spaces = useSpaces();
  const close = () => useUi.getState().setAddDialog(null);
  const select = useUi((s) => s.select);
  // Opened by a share, the dialog comes before the alvéoles are read.
  const [picked, setSpaceId] = useState<Id | null>(null);
  const wanted = picked ?? request.spaceId;
  const spaceId = spaces.some((s) => s.id === wanted) ? wanted! : defaultSpaceId;
  const [kind, setKind] = useState<AddKind>(request.kind ?? lastKind());
  const [text, setText] = useState(request.text ?? '');
  const [lists, setLists] = useState<ReadonlySet<Id>>(new Set(request.listId ? [request.listId] : []));
  /** Lists made from here: chosen for another alvéole, they go there too. */
  const [mine, setMine] = useState<readonly Id[]>([]);
  const [tags, setTags] = useState('');
  const [added, setAdded] = useState<ReadonlyMap<string, { id: Id; existed: boolean }>>(new Map());
  const url = findUrl(text);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  useEffect(() => sessionStorage.setItem(KIND_KEY, kind), [kind]);

  const add = async (typeId: NewEntry['typeId'], title: string, properties: PropertyValues) => {
    if (!spaceId) return;
    const own = tags
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean);
    const made = await addEntry(db, { spaceId, typeId, title, properties: { ...properties, ...(own.length ? { tags: own } : {}) }, lists: [...lists] });
    rememberSpace(spaceId);
    setAdded((m) => new Map(m).set(String(properties.ref), made));
    return made;
  };

  return (
    <div className="scrim fixed inset-0 z-50 grid grid-cols-[minmax(0,620px)] place-items-start justify-center overflow-y-auto px-3 py-[7vh] max-md:py-3" onMouseDown={close}>
      <section role="dialog" aria-label="Ajouter à la médiathèque" onMouseDown={(e) => e.stopPropagation()} className="glass-strong animate-pop w-full rounded-[22px] p-5" data-testid="add-media">
        <header className="mb-3 flex items-center justify-between gap-3">
          <h2 className="font-display text-[26px] leading-tight font-bold">Ajouter</h2>
          {spaces.length > 1 && (
            <select
              aria-label="Dans quelle alvéole"
              value={spaceId ?? ''}
              onChange={(e) => {
                const next = e.target.value;
                // A list just named, with nothing in it yet, was meant for there.
                const along = added.size === 0 ? mine.filter((id) => lists.has(id)) : [];
                setSpaceId(next);
                setLists(new Set(along));
                if (along.length > 0) void moveObjects(db, along, next);
              }}
              className="ml-auto h-9 max-w-[45%] min-w-0 rounded-xl bg-field px-2.5 text-[13.5px] ring-1 ring-line ring-inset"
            >
              {spaces.map((s) => (
                <option key={s.id} value={s.id}>
                  dans {s.name}
                </option>
              ))}
            </select>
          )}
          <button type="button" onClick={close} aria-label="Fermer" className="shrink-0 rounded-full p-1.5 text-ink-muted hover:bg-ink/[0.07]">
            <X size={18} />
          </button>
        </header>

        <label className="relative block">
          <Search size={17} className="absolute top-1/2 left-3.5 -translate-y-1/2 text-ink-faint" aria-hidden />
          <input
            autoFocus
            aria-label="Titre ou adresse"
            placeholder={kind === 'video' || kind === 'link' ? 'Colle une adresse' : 'Un titre, ou une adresse à coller'}
            value={text}
            onChange={(e) => setText(e.target.value)}
            className="h-12 w-full rounded-2xl bg-field pr-3 pl-10 text-[16px] ring-1 ring-line outline-none ring-inset placeholder:text-ink-faint focus:ring-2 focus:ring-amber"
          />
        </label>

        {!url && (
          <div role="radiogroup" aria-label="Quoi" className="mt-3 flex flex-wrap gap-1">
            {KINDS.map((k) => (
              <button key={k.kind} type="button" role="radio" aria-checked={kind === k.kind} onClick={() => setKind(k.kind)} className={`rounded-full px-3 py-1.5 text-[13.5px] font-medium transition-colors ${kind === k.kind ? 'ui-active' : 'text-ink-muted hover:bg-ink/[0.06] hover:text-ink'}`}>
                {k.label}
              </button>
            ))}
          </div>
        )}

        {spaceId && (
          <div className="mt-3 flex flex-col gap-2 rounded-2xl bg-well p-3">
            <ListChips
              key={spaceId}
              spaceId={spaceId}
              chosen={lists}
              onMade={(id) => setMine((m) => [...m, id])}
              onToggle={(id, on) =>
                setLists((s) => {
                  const next = new Set(s);
                  if (on) next.add(id);
                  else next.delete(id);
                  return next;
                })
              }
            />
            <input aria-label="Tags" placeholder="Tags, séparés par des virgules" value={tags} onChange={(e) => setTags(e.target.value)} className={`${FIELD} h-9 text-[13.5px]`} />
          </div>
        )}

        {url ? (
          <Address
            key={url}
            url={url}
            title={request.title}
            done={added.get(linkRef(url))}
            onAdd={async (typeId, title, properties) => {
              const made = await add(typeId, title, properties);
              if (!made) return;
              close();
              select(made.id);
            }}
          />
        ) : kind === 'video' || kind === 'link' ? (
          <p className="mt-4 text-[13.5px] text-ink-muted">
            {kind === 'video' ? 'Colle l’adresse d’une vidéo YouTube.' : 'Colle l’adresse d’une page.'} Sur téléphone, « Partager » puis « Alvéa » l’envoie directement ici, une fois l’app installée.
            {kind === 'video' && text.trim() && (
              <a href={`https://www.youtube.com/results?search_query=${encodeURIComponent(text.trim())}`} target="_blank" rel="noreferrer" className="mt-2 flex w-fit items-center gap-1.5 font-medium text-amber-strong hover:underline">
                <ExternalLink size={14} /> Chercher « {text.trim()} » sur YouTube
              </a>
            )}
          </p>
        ) : (
          <Results
            kind={kind}
            term={text.trim()}
            added={added}
            onAdd={(item) => void add('type.media_item', item.title, { status: 'wishlist', ...mediaProperties(item) })}
            onOpen={(id) => {
              close();
              select(id);
            }}
          />
        )}
      </section>
    </div>
  );
}

function Results({ kind, term, added, onAdd, onOpen }: { kind: MediaKind; term: string; added: ReadonlyMap<string, { id: Id; existed: boolean }>; onAdd(item: CatalogItem): void; onOpen(id: Id): void }) {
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

/** "exemple.fr/ma-page-utile" → "Ma page utile": a title to start from. */
function titleFrom(url: string): string {
  const { pathname } = new URL(url);
  const last = decodeURIComponent(pathname.split('/').filter(Boolean).at(-1) ?? '').replace(/\.\w+$/, '').replace(/[-_+]+/g, ' ').trim();
  return last && /[a-z]{3}/i.test(last) && last.length < 80 ? last.charAt(0).toLocaleUpperCase('fr') + last.slice(1) : siteOf(url);
}

function Address({ url, title: given, done, onAdd }: { url: string; title?: string; done: { id: Id } | undefined; onAdd(typeId: NewEntry['typeId'], title: string, properties: PropertyValues): Promise<void> }) {
  const video = youtubeId(url) !== null;
  const [title, setTitle] = useState(given?.trim() || (video ? '' : titleFrom(url)));
  const [facts, setFacts] = useState<{ creator?: string; cover?: string } | null>(video ? null : {});
  const [important, setImportant] = useState(false);
  const touched = useRef(false);

  useEffect(() => {
    if (!video) return;
    let alive = true;
    void videoFacts(url).then((f) => {
      if (!alive) return;
      setFacts(f);
      if (f.title && !touched.current) setTitle(f.title);
    });
    return () => {
      alive = false;
    };
  }, [url, video]);

  const submit = () => {
    const ref = linkRef(url);
    if (video) return onAdd('type.video', title || 'Vidéo', { ref, url: `https://www.youtube.com/watch?v=${youtubeId(url)!}`, status: 'todo', ...facts });
    return onAdd('type.link', title || siteOf(url), { ref, url, site: siteOf(url), ...(important ? { important: true } : {}) });
  };

  return (
    <form
      className="mt-4 flex flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <div className="flex gap-3.5 max-sm:flex-col">
        {facts?.cover && <img src={facts.cover} alt="" referrerPolicy="no-referrer" className="aspect-video w-44 shrink-0 rounded-xl object-cover" />}
        <div className="min-w-0 flex-1">
          <input
            aria-label="Titre"
            placeholder="Titre"
            value={title}
            onChange={(e) => {
              touched.current = true;
              setTitle(e.target.value);
            }}
            className={FIELD}
          />
          <p className="mt-1.5 truncate px-1 text-[12.5px] text-ink-faint">{facts?.creator ?? siteOf(url)}</p>
          {!video && (
            <label className="mt-2 flex items-center gap-2 px-1 text-[13.5px]">
              <input type="checkbox" className="size-4 accent-amber" checked={important} onChange={(e) => setImportant(e.target.checked)} /> Lien important
            </label>
          )}
        </div>
      </div>
      <button type="submit" disabled={facts === null || Boolean(done)} className="btn-amber h-11 rounded-2xl font-semibold disabled:opacity-60">
        {facts === null ? 'Lecture de la vidéo…' : video ? 'Ajouter la vidéo' : 'Ajouter le lien'}
      </button>
    </form>
  );
}
