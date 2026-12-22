import { fileOf, followedKind, formatMinutes, formatWhen, MEDIA_KINDS, oneMore, youtubeId, type AlvObject, type ObjectType, type WatchOffer } from '@alvea/model';
import { Bell, BellOff, BookOpen, ExternalLink, Gamepad2, ListVideo, Play, Plus, Search, Tv } from 'lucide-react';
import { useEffect, useState } from 'react';
import { whereToWatch, type Watch } from '../data/catalog';
import { useDb, useObjectIndex, useObjectTypes, useRelationsOf } from '../data/hooks';
import { createRelation, deleteRelation, patchObject } from '../data/repo';
import { useUi } from '../state/ui';
import { PosterGrid } from '../views/GalleryView';
import { Cover } from './Cover';
import { CHIP } from './githubShared';
import { ListChips } from './Lists';
import { SectionTitle } from './ui';

/** What the library adds to an object's panel: its cover, where to see it, and its lists. */
export default function MediaPanel({ object, type }: { object: AlvObject; type: ObjectType }) {
  return (
    <>
      {type.key === 'media_item' && <Work object={object} type={type} />}
      {type.key === 'media_item' && WATCHED.has(String(object.properties.media_kind)) && <WhereToWatch key={object.id} object={object} />}
      {type.key === 'video' && <Video object={object} type={type} />}
      {type.key === 'link' && <LinkButton object={object} />}
      {type.key === 'collection' ? <ListItems object={object} /> : <InLists object={object} />}
    </>
  );
}

const WATCHED = new Set(['movie', 'series', 'anime']);
const web = (value: unknown) => (typeof value === 'string' && /^https?:\/\//i.test(value) ? value : null);

function Work({ object, type }: { object: AlvObject; type: ObjectType }) {
  const db = useDb();
  const p = object.properties;
  const kind = MEDIA_KINDS.find((k) => k.kind === p.media_kind);
  const progress = typeof p.progress === 'number' ? p.progress : 0;
  const total = typeof p.total === 'number' && p.total > 0 ? p.total : null;
  const facts = [p.year, p.creator].filter(Boolean).join(', ');
  return (
    <section className="flex gap-4 px-5 pb-4" data-testid="media-work">
      <Cover object={object} type={type} className="aspect-2/3 w-[116px] shrink-0 self-start rounded-xl" />
      <div className="flex min-w-0 flex-1 flex-col items-start gap-2">
        {facts && <p className="text-ink-muted">{facts}</p>}
        {typeof p.genres === 'string' && <p className="line-clamp-2 text-[13px] text-ink-faint">{p.genres}</p>}
        {typeof p.playtime === 'number' && p.playtime > 0 && (
          <p className="text-[13.5px]">
            <strong className="font-display text-[20px] font-bold">{formatMinutes(p.playtime)}</strong> de jeu
          </p>
        )}
        {typeof p.achievements === 'string' && <p className="text-[13.5px] text-ink-muted">{p.achievements} succès</p>}
        <ComingOut object={object} type={type} />
        {kind?.unit && (
          <div className="mt-auto flex w-full items-center gap-2">
            <span className="min-w-0 flex-1 text-[13.5px] text-ink-muted first-letter:uppercase">
              {kind.unit} <strong className="text-ink tabular-nums">{progress}</strong>
              {total && ` sur ${total}`}
            </span>
            {kind.unit !== 'page' && (total === null || progress < total) && (
              <button type="button" aria-label={`Un ${kind.unit} de plus`} onClick={() => void patchObject(db, object.id, { properties: oneMore(p) }, type)} className="btn-amber flex h-8 items-center gap-0.5 rounded-full px-3 text-[13.5px] font-semibold">
                <Plus size={14} strokeWidth={2.5} />1
              </button>
            )}
          </div>
        )}
        <Actions object={object} />
      </div>
    </section>
  );
}

/** Who says when: some ask to be named, all deserve it. */
const SAID_BY: Record<string, [name: string, url: string]> = {
  anime: ['AniList', 'https://anilist.co'],
  manga: ['MangaBaka et ses sources', 'https://mangabaka.org'],
  series: ['TVmaze', 'https://www.tvmaze.com'],
  movie: ['Wikidata ou TMDB', 'https://www.wikidata.org'],
  game: ['Steam ou Wikidata', 'https://www.wikidata.org'],
};

/** What comes out next, or just did, and whether to hear about it (decision 0031). */
function ComingOut({ object, type }: { object: AlvObject; type: ObjectType }) {
  const db = useDb();
  const p = object.properties;
  const kind = followedKind(object);
  if (!kind) return null;
  const source = kind === 'series' && !String(p.ref).startsWith('tvmaze:') ? (['TMDB', 'https://www.themoviedb.org'] as const) : SAID_BY[kind]!;
  const out = typeof p.released === 'string' ? `${String(p.released_label)}, ${formatWhen(p.released)}` : typeof p.chapters_out === 'number' ? `${p.chapters_out} chapitres sortis` : null;
  const muted = p.release_mute === true;
  return (
    <div className="flex w-full items-start gap-2 text-[13.5px]" data-testid="coming-out">
      <div className="min-w-0 flex-1">
        {typeof p.release === 'string' && (
          <p>
            <strong className="font-semibold">{String(p.release_label ?? 'Prochaine sortie')}</strong> <span className="text-ink-muted">{formatWhen(p.release)}</span>
          </p>
        )}
        {out && <p className="text-ink-faint">{out}</p>}
        {(out || typeof p.release === 'string') && (
          <p className="text-[12.5px] text-ink-faint">
            d’après{' '}
            <a href={source[1]} target="_blank" rel="noreferrer" className="underline decoration-line underline-offset-2 hover:text-ink">
              {source[0]}
            </a>
          </p>
        )}
      </div>
      <button
        type="button"
        aria-pressed={!muted}
        aria-label={muted ? 'Me prévenir des sorties' : 'Ne plus me prévenir des sorties'}
        title={muted ? 'Me prévenir des sorties' : 'Tu seras prévenu des sorties. Clique pour ne plus l’être.'}
        onClick={() => void patchObject(db, object.id, { properties: { release_mute: muted ? null : true } }, type)}
        className={`grid size-8 shrink-0 place-items-center rounded-full transition-colors hover:bg-ink/[0.07] ${muted ? 'text-ink-faint' : 'text-amber'}`}
      >
        {muted ? <BellOff size={15} /> : <Bell size={15} />}
      </button>
    </div>
  );
}

function Actions({ object }: { object: AlvObject }) {
  const p = object.properties;
  const book = useBook(object);
  const read = useUi((s) => s.read);
  const mihon = p.media_kind === 'manga' && typeof navigator.share === 'function';
  return (
    <div className="flex flex-wrap gap-1.5">
      {typeof p.steam_id === 'number' && (
        <a href={`steam://run/${p.steam_id}`} className={CHIP}>
          <Gamepad2 size={13} /> Lancer sur Steam
        </a>
      )}
      {mihon && (
        // Mihon and its forks take a shared text as a search in every source.
        <button type="button" onClick={() => void navigator.share({ text: object.title }).catch(() => undefined)} className={CHIP}>
          <Search size={13} /> Chercher dans Mihon
        </button>
      )}
      {book && (
        <button type="button" onClick={() => read(book.id)} className={CHIP}>
          <BookOpen size={13} /> Lire
        </button>
      )}
      {p.media_kind === 'book' && !book && (
        <a href={`https://www.gutenberg.org/ebooks/search/?query=${encodeURIComponent(object.title)}`} target="_blank" rel="noreferrer" className={CHIP}>
          <Search size={13} /> EPUB gratuit (domaine public)
        </a>
      )}
    </div>
  );
}

/** The EPUB attached to a book. */
function useBook(object: AlvObject): AlvObject | null {
  const relations = useRelationsOf(object.id);
  const index = useObjectIndex();
  for (const r of relations) {
    const o = r.toId === object.id ? index.get(r.fromId) : undefined;
    if (o && fileOf(o)?.kind === 'epub') return o;
  }
  return null;
}

const HOW: Record<WatchOffer['how'], string> = { subscription: 'abonnement', free: 'gratuit', rent: 'location', buy: 'achat', unknown: '' };

function WhereToWatch({ object }: { object: AlvObject }) {
  const [watch, setWatch] = useState<Watch | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    let alive = true;
    whereToWatch(object).then(
      (w) => alive && setWatch(w),
      () => alive && setError(true),
    );
    return () => {
      alive = false;
    };
    // Once per object: its catalogue id does not change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [object.id]);
  const search = `https://www.justwatch.com/fr/recherche?q=${encodeURIComponent(object.title)}`;
  const place = watch?.country ? new Intl.DisplayNames('fr', { type: 'region' }).of(watch.country) : null;
  return (
    <section className="px-5 pt-1 pb-4" data-testid="where-to-watch">
      <SectionTitle icon={<Tv size={13} />}>Où regarder</SectionTitle>
      {!watch && !error && navigator.onLine && <p className="text-[13px] text-ink-faint">Recherche…</p>}
      {watch && watch.offers.length > 0 && (
        <ul className="mb-2 flex flex-wrap gap-1.5">
          {watch.offers.map((o) => (
            <li key={o.name}>
              <a href={o.url} target="_blank" rel="noreferrer" className="glass-lite flex items-center gap-2 rounded-xl py-1.5 pr-3 pl-1.5 text-[13.5px] font-medium transition-colors hover:!border-(--card-hover-border)">
                {o.logo ? <img src={o.logo} alt="" referrerPolicy="no-referrer" className="size-7 rounded-lg" /> : <Play size={14} className="ml-1.5 text-amber-strong" />}
                {o.name}
                {HOW[o.how] && <span className="font-normal text-ink-faint">{HOW[o.how]}</span>}
              </a>
            </li>
          ))}
        </ul>
      )}
      <p className="text-[12.5px] text-ink-faint">
        {watch && watch.offers.length === 0 && (watch.country ? `Aucune offre légale connue en ce moment (${place}). ` : 'Aucune page officielle connue. ')}
        {watch && watch.offers.length > 0 && (watch.country ? `Offres en ${place}, d’après JustWatch. ` : 'Pages officielles : selon le pays, le titre peut ne pas y être. ')}
        <a href={search} target="_blank" rel="noreferrer" className="font-medium text-ink-muted hover:text-ink hover:underline">
          Voir sur JustWatch
        </a>
      </p>
    </section>
  );
}

function Video({ object, type }: { object: AlvObject; type: ObjectType }) {
  const db = useDb();
  const id = youtubeId(String(object.properties.url ?? ''));
  const [playing, setPlaying] = useState(false);
  useEffect(() => setPlaying(false), [object.id]);
  const url = web(object.properties.url);
  return (
    <section className="px-5 pb-4" data-testid="video">
      {id && playing ? (
        <iframe
          title={object.title}
          src={`https://www.youtube-nocookie.com/embed/${id}?autoplay=1`}
          allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
          allowFullScreen
          referrerPolicy="strict-origin-when-cross-origin"
          className="aspect-video w-full rounded-2xl"
        />
      ) : (
        <button type="button" onClick={() => setPlaying(true)} disabled={!id} aria-label="Regarder ici" className="group relative block w-full">
          <Cover object={object} type={type} className="aspect-video rounded-2xl" />
          {id && (
            <span className="absolute inset-0 grid place-items-center">
              <span className="btn-amber grid size-14 place-items-center rounded-full transition-transform group-hover:scale-105">
                <Play size={22} fill="currentColor" />
              </span>
            </span>
          )}
        </button>
      )}
      <div className="mt-2.5 flex flex-wrap gap-1.5">
        {object.properties.status !== 'done' && (
          <button type="button" onClick={() => void patchObject(db, object.id, { properties: { status: 'done' } }, type)} className={CHIP}>
            Marquer comme vue
          </button>
        )}
        {url && (
          <a href={url} target="_blank" rel="noreferrer" className={CHIP}>
            <ExternalLink size={13} /> Ouvrir sur YouTube
          </a>
        )}
      </div>
    </section>
  );
}

function LinkButton({ object }: { object: AlvObject }) {
  const url = web(object.properties.url);
  if (!url) return null;
  return (
    <section className="px-5 pb-4">
      <a href={url} target="_blank" rel="noreferrer" className="btn-amber inline-flex h-10 items-center gap-2 rounded-2xl px-4 font-semibold">
        <ExternalLink size={16} /> Ouvrir le lien
      </a>
    </section>
  );
}

function InLists({ object }: { object: AlvObject }) {
  const db = useDb();
  const index = useObjectIndex();
  const mine = useRelationsOf(object.id).filter((r) => r.fromId === object.id && r.typeId === 'relation.belongs_to' && index.get(r.toId)?.typeId === 'type.collection');
  return (
    <section className="px-5 pt-1 pb-4" data-testid="in-lists">
      <SectionTitle icon={<ListVideo size={13} />}>Listes</SectionTitle>
      <ListChips
        spaceId={object.spaceId}
        chosen={new Set(mine.map((r) => r.toId))}
        onToggle={(id, on) => {
          const relation = mine.find((r) => r.toId === id);
          if (on) void createRelation(db, object.id, id, 'relation.belongs_to');
          else if (relation) void deleteRelation(db, relation.id);
        }}
      />
    </section>
  );
}

/** What a list holds, in its panel and on its page. */
export function ListItems({ object, large = false }: { object: AlvObject; large?: boolean }) {
  const index = useObjectIndex();
  const types = useObjectTypes();
  const setAddDialog = useUi((s) => s.setAddDialog);
  const items = useRelationsOf(object.id)
    .filter((r) => r.toId === object.id && r.typeId === 'relation.belongs_to')
    .flatMap((r) => index.get(r.fromId) ?? []);
  return (
    <section className={large ? 'px-[54px] pb-8 max-md:px-0' : 'px-5 pt-1 pb-4'} data-testid="list-items">
      {!large && <SectionTitle icon={<ListVideo size={13} />}>Dans cette liste</SectionTitle>}
      {items.length > 0 ? <PosterGrid objects={items} types={types} /> : <p className="text-ink-faint">Cette liste est vide.</p>}
      <button type="button" onClick={() => setAddDialog({ spaceId: object.spaceId, listId: object.id })} className={`${CHIP} mt-3`}>
        <Plus size={13} /> Ajouter à cette liste
      </button>
    </section>
  );
}
