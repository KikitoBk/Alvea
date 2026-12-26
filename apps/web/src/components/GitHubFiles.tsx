import { FILES_IN, ON_ACCOUNT, formatBytes, openableFiles, parseRepo, type AlvObject, type Id } from '@alvea/model';
import { Box, FileText, HardDrive, Image, LoaderCircle, Search } from 'lucide-react';
import { useState } from 'react';
import { createRepository, fetchTree, getRepositoryFile, linkRepository } from '../data/github';
import { sendFiles, useGitHubError } from '../data/files';
import { useDb, useObjects, useObjectTypes } from '../data/hooks';
import { useFileChoice, useHere } from '../data/places';
import { setFileRepository, setPlaceFiles } from '../data/repo';
import { useUi } from '../state/ui';
import { useAddFiles } from './Files';
import { CHIP, FIELD, useGitHub } from './githubShared';

const ACCOUNT = 'Alvéa (1 Go en tout)';
const say = (e: unknown) => (e instanceof Error ? e.message : String(e));

/**
 * In an alvéole's settings: where its files and pictures are kept online
 * (decisions 0017, 0050). `placeId`: one that is in it, which goes along with
 * those around it as long as it has no choice of its own.
 */
export function FileStorage({ spaceId, placeId = null }: { spaceId: Id; placeId?: Id | null }) {
  const db = useDb();
  const types = useObjectTypes().byKey;
  const { places, spaces } = useHere();
  const space = spaces.find((s) => s.id === spaceId);
  const repos = useObjects(spaceId).filter((o) => o.typeId === 'type.repository' && parseRepo(String(o.properties.repo ?? '')));
  const token = useGitHub((s) => s.token);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const place = placeId ? places.objects.get(placeId) : undefined;
  const name = (place ? place.title : space?.name) || 'cette alvéole';
  const { repository: chosen, at } = useFileChoice(spaceId, placeId);
  const around = useFileChoice(spaceId, placeId && (places.parents.get(placeId) ?? null));
  const githubError = useGitHubError(chosen);
  const own = place ? at === place.id : chosen !== null;
  const open = chosen?.properties.is_private === false;
  // It was chosen here, but did not come along, or was taken away since.
  const said = place?.properties[FILES_IN];
  const lost = place && !own && typeof said === 'string' ? said : null;

  // What waited for a place leaves at once.
  const choose = (value: string) =>
    (place ? setPlaceFiles(db, place.id, value === ON_ACCOUNT ? ON_ACCOUNT : String(places.objects.get(value)?.properties.repo ?? '') || null) : setFileRepository(db, spaceId, value || null)).then(() => sendFiles(db));
  const make = async () => {
    setBusy(true);
    setError(null);
    try {
      const slug = name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\w-]+/g, '-').replace(/^-+|-+$/g, '').toLowerCase();
      const fullName = await createRepository({ name: `${slug || 'alvea'}-fichiers`, description: `Fichiers de l’alvéole ${name}, rangés par Alvéa`, isPrivate: true });
      const { repositoryId } = await linkRepository(db, spaceId, fullName, types);
      await (place ? setPlaceFiles(db, place.id, fullName) : setFileRepository(db, spaceId, repositoryId));
      void sendFiles(db);
    } catch (e) {
      setError(say(e));
    }
    setBusy(false);
  };

  return (
    <div className={place ? '' : 'mt-4 border-t border-line pt-4'} data-testid="file-storage">
      <label className="flex items-center gap-2 text-[13px] text-ink-muted">
        <HardDrive size={14} className="shrink-0" />
        <span className="shrink-0">{place ? 'Dans' : 'Ranger images et fichiers dans'}</span>
        <select
          aria-label="Où ranger les images et les fichiers"
          value={!own ? '' : (chosen?.id ?? ON_ACCOUNT)}
          disabled={busy}
          onChange={(e) => void (e.target.value === 'new' ? make() : choose(e.target.value))}
          className="h-9 min-w-0 flex-1 rounded-xl bg-field px-2.5 text-ink ring-1 ring-line ring-inset"
        >
          <option value="">{place ? `Comme ${(around.at && places.objects.get(around.at)?.title) || space?.name || 'le reste'} : ${around.repository ? String(around.repository.properties.repo) : 'Alvéa'}` : ACCOUNT}</option>
          {place && (around.repository || (own && !chosen)) && <option value={ON_ACCOUNT}>{ACCOUNT}</option>}
          {repos.map((r) => (
            <option key={r.id} value={r.id}>
              GitHub : {String(r.properties.repo)}
            </option>
          ))}
          {token && <option value="new">un nouveau dépôt GitHub privé…</option>}
        </select>
      </label>
      {lost && (
        <p className="mt-1.5 text-[13px]">
          Le dépôt {lost} n’est pas relié à {space?.name} : en attendant, tout va au même endroit que le reste.
        </p>
      )}
      <p className="mt-1.5 text-[12.5px] text-ink-faint">
        {!chosen
          ? 'Un dépôt GitHub laisse plus de place : 100 Mo par fichier, et plusieurs Go en tout.'
          : open
            ? 'Les nouveaux fichiers et modèles 3D y sont ajoutés (100 Mo par fichier).'
            : 'Tout ce qui s’ajoute y va : images des carnets, photos, fichiers, modèles 3D (100 Mo par fichier). Les membres de l’alvéole doivent avoir accès au dépôt pour les voir. Ce qui est déjà en ligne reste où c’est.'}
        {own ? ' Vaut aussi pour les alvéoles qui sont dedans, sauf celles qui ont leur propre choix.' : place && chosen ? ` Un autre choix ici ne vaudrait que pour ${name}.` : ''}
      </p>
      {open && (
        <p className="mt-1.5 text-[13px]">
          Ce dépôt est public : tout le monde voit ce qui y est rangé. Les images des carnets et les photos des arbres restent donc sur Alvéa ; un dépôt privé les prendrait aussi.
        </p>
      )}
      {chosen && !token && <p className="mt-1.5 text-[13px]">GitHub n’est pas connecté sur cet appareil : d’ici, les images des carnets et les photos des arbres vont sur Alvéa, et les fichiers attendent.</p>}
      {place && !token && (
        <button type="button" onClick={() => useUi.getState().setSpaceDialog({ mode: 'github', spaceId })} className={`${CHIP} mt-2.5`}>
          {chosen ? 'Connecter GitHub' : 'Choisir ou créer un dépôt'}
        </button>
      )}
      {(error ?? githubError) && (
        <p className="mt-1.5 text-[13px] text-danger" role="alert">
          {error ?? githubError}
        </p>
      )}
    </div>
  );
}

const ICONS = { model3d: Box, image: Image } as Record<string, typeof Box>;

/** In a repository's panel: brings in 3D models, pictures and documents it already holds. */
export function RepositoryFiles({ repository }: { repository: AlvObject }) {
  const add = useAddFiles();
  const select = useUi((s) => s.select);
  const objects = useObjects(repository.spaceId);
  const [files, setFiles] = useState<ReturnType<typeof openableFiles> | null>(null);
  const [search, setSearch] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const repo = parseRepo(String(repository.properties.repo ?? ''));
  if (!repo) return null;

  const read = async () => {
    setBusy('list');
    setError(null);
    try {
      setFiles(openableFiles(await fetchTree(repo, String(repository.properties.default_branch ?? 'main'))));
    } catch (e) {
      setError(say(e));
    }
    setBusy(null);
  };
  const bring = async (path: string) => {
    setBusy(path);
    setError(null);
    try {
      const place = { ...repo, path };
      const [id] = await add([new File([await getRepositoryFile(place)], path.split('/').at(-1)!)], { spaceId: repository.spaceId, stored: place });
      if (id) select(id);
    } catch (e) {
      setError(`« ${path} » n’a pas pu être lu : ${say(e)}.`);
    }
    setBusy(null);
  };
  const here = new Set(objects.map((o) => String(o.properties.stored ?? '').split(':').slice(2).join(':')));
  const shown = (files ?? []).filter((f) => f.path.toLowerCase().includes(search.trim().toLowerCase())).slice(0, 60);

  return (
    <div className="mt-3" data-testid="repository-files">
      {!files && (
        <button type="button" disabled={busy !== null} onClick={() => void read()} className={CHIP}>
          {busy ? <LoaderCircle size={13} className="animate-spin" /> : <Box size={13} />} Parcourir ses modèles 3D et fichiers
        </button>
      )}
      {files && files.length === 0 && <p className="text-[13px] text-ink-faint">Aucun modèle 3D, image, PDF ou livre dans ce dépôt.</p>}
      {files && files.length > 0 && (
        <>
          <label className="relative block">
            <Search size={14} className="absolute top-1/2 left-3 -translate-y-1/2 text-ink-faint" aria-hidden />
            <input className={`${FIELD} pl-9`} aria-label="Chercher dans le dépôt" placeholder={`Chercher parmi ${files.length} fichiers`} value={search} onChange={(e) => setSearch(e.target.value)} />
          </label>
          <ul className="mt-1.5 max-h-64 overflow-y-auto">
            {shown.map((f) => {
              const Icon = ICONS[f.kind] ?? FileText;
              return (
                <li key={f.path} className="flex items-center gap-2 py-1">
                  <Icon size={14} className="shrink-0 text-ink-faint" />
                  <span className="min-w-0 flex-1 truncate text-[13px]" title={f.path}>
                    {f.path}
                  </span>
                  <span className="shrink-0 text-[12px] text-ink-faint">{formatBytes(f.size)}</span>
                  <button type="button" disabled={busy !== null || here.has(f.path)} aria-label={`Ajouter ${f.path}`} onClick={() => void bring(f.path)} className="shrink-0 rounded-lg px-2 py-1 text-[13px] font-medium text-amber-strong hover:bg-ink/[0.06] disabled:text-ink-faint">
                    {busy === f.path ? '…' : here.has(f.path) ? 'Ajouté' : 'Ajouter'}
                  </button>
                </li>
              );
            })}
          </ul>
        </>
      )}
      {error && (
        <p className="mt-1.5 text-[13px] text-danger" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
