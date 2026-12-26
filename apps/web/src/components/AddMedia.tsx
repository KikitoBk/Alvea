import { MEDIA_KINDS, findUrl, kindKey, linkRef, mediaProperties, siteOf, titleFromUrl, youtubeId, type Id, type PropertyValues } from '@alvea/model';
import { ChevronDown, ExternalLink, Hexagon as HexIcon, Search, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { videoFacts } from '../data/catalog';
import { useDb, useSpaces } from '../data/hooks';
import { useHere } from '../data/places';
import { addEntry, moveObjects, type NewEntry } from '../data/repo';
import { rememberSpace } from '../shared';
import { useUi, type AddKind, type AddRequest } from '../state/ui';
import { CatalogResults } from './CatalogResults';
import { FIELD } from './githubShared';
import { PlaceChips } from './InPlaces';
import { Popover } from './Menu';
import { TagEditor } from './Tags';

const KINDS: ReadonlyArray<{ kind: AddKind; label: string }> = [...MEDIA_KINDS.map(({ kind, label }) => ({ kind, label })), { kind: 'video', label: 'Vidéo' }, { kind: 'link', label: 'Lien' }];
const KIND_KEY = 'alvea.add.kind';
function lastKind(): AddKind {
  const saved = sessionStorage.getItem(KIND_KEY);
  return KINDS.find((k) => k.kind === saved)?.kind ?? 'game';
}

/**
 * One way in for games, films, books, videos and links: look for a title in
 * the catalogues, or paste an address. The alvéoles and tags chosen once go to
 * each thing added, so filling one is a click per title.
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
  const [places, setPlaces] = useState<ReadonlySet<Id>>(new Set(request.placeId ? [request.placeId] : []));
  /** Alvéoles made from here: chosen for another alvéole, they go there too. */
  const [mine, setMine] = useState<readonly Id[]>([]);
  const [tags, setTags] = useState<string[]>([]);
  const [added, setAdded] = useState<ReadonlyMap<string, { id: Id; existed: boolean }>>(new Map());
  const url = findUrl(text);
  const { places: known } = useHere();
  const into = [...places].flatMap((id) => known.objects.get(id)?.title ?? []).join(', ') || spaces.find((s) => s.id === spaceId)?.name || '';

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  useEffect(() => sessionStorage.setItem(KIND_KEY, kind), [kind]);

  const add = async (typeId: NewEntry['typeId'], title: string, properties: PropertyValues) => {
    if (!spaceId) return;
    const made = await addEntry(db, { spaceId, typeId, title, properties: { ...properties, ...(tags.length ? { tags } : {}) }, lists: [...places] });
    rememberSpace(spaceId);
    useUi.getState().showMade(kindKey(typeId.slice('type.'.length), properties));
    setAdded((m) => new Map(m).set(String(properties.ref), made));
    return made;
  };

  return (
    <div className="scrim fixed inset-0 z-50 grid grid-cols-[minmax(0,620px)] place-items-start justify-center overflow-y-auto px-3 py-[7vh] max-md:py-3" onMouseDown={close}>
      <section role="dialog" aria-label="Ajouter un jeu, un film, un lien…" onMouseDown={(e) => e.stopPropagation()} className="glass-strong animate-pop w-full rounded-[22px] p-5" data-testid="add-media">
        <header className="mb-3 flex items-center justify-between gap-3">
          <h2 className="font-display text-[26px] leading-tight font-bold">Ajouter</h2>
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

        {/* Said, and changed when it is not that: what one looks for has the room. */}
        {spaceId && (
          <div className="mt-2.5 flex flex-wrap items-center gap-1 border-t border-line pt-2">
            <Popover
              label="Où l’ajouter"
              buttonLabel={`Va dans ${into} : changer`}
              width={340}
              buttonClass="inline-flex h-8 max-w-full items-center gap-1.5 rounded-full px-2.5 text-[13.5px] text-ink-muted transition-colors hover:bg-ink/[0.07] hover:text-ink"
              button={
                <>
                  <HexIcon size={14} className="shrink-0 text-amber" />
                  <span className="truncate">
                    Va dans <strong className="font-semibold text-ink">{into}</strong>
                  </span>
                  <ChevronDown size={13} className="shrink-0" />
                </>
              }
            >
              {() => (
                <div className="flex flex-col gap-3 p-3.5">
                  {spaces.length > 1 && (
                    <select
                      aria-label="Dans quelle alvéole"
                      value={spaceId}
                      onChange={(e) => {
                        const next = e.target.value;
                        // An alvéole just named, with nothing in it yet, was meant for there.
                        const along = added.size === 0 ? mine.filter((id) => places.has(id)) : [];
                        setSpaceId(next);
                        setPlaces(new Set(along));
                        setTags([]);
                        if (along.length > 0) void moveObjects(db, along, next);
                      }}
                      className="h-10 w-full rounded-xl bg-field px-2.5 ring-1 ring-line ring-inset"
                    >
                      {spaces.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                        </option>
                      ))}
                    </select>
                  )}
                  <PlaceChips
                    media
                    key={spaceId}
                    spaceId={spaceId}
                    chosen={places}
                    within={spaceId === request.spaceId || !request.spaceId ? request.placeId : undefined}
                    onMade={(id) => setMine((m) => [...m, id])}
                    onToggle={(id, on) =>
                      setPlaces((s) => {
                        const next = new Set(s);
                        if (on) next.add(id);
                        else next.delete(id);
                        return next;
                      })
                    }
                  />
                </div>
              )}
            </Popover>
            <TagEditor label="Tags" add="Tag" value={tags} spaceId={spaceId} onChange={setTags} />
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
          <CatalogResults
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

function Address({ url, title: given, done, onAdd }: { url: string; title?: string; done: { id: Id } | undefined; onAdd(typeId: NewEntry['typeId'], title: string, properties: PropertyValues): Promise<void> }) {
  const video = youtubeId(url) !== null;
  const [title, setTitle] = useState(given?.trim() || (video ? '' : titleFromUrl(url)));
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
