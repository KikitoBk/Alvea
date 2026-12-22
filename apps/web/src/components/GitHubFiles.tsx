import { formatBytes, openableFiles, parseRepo, type AlvObject, type Id } from '@alvea/model';
import { Box, FileText, HardDrive, Image, LoaderCircle, Search } from 'lucide-react';
import { useState } from 'react';
import { createRepository, fetchTree, getRepositoryFile, linkRepository } from '../data/github';
import { useFiles } from '../data/files';
import { useDb, useObjects, useObjectTypes, useSpaces } from '../data/hooks';
import { setFileRepository } from '../data/repo';
import { useUi } from '../state/ui';
import { useAddFiles } from './Files';
import { CHIP, FIELD, useGitHub } from './githubShared';

const say = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** In an alvéole's settings: where its files are kept online (decision 0017). */
export function FileStorage({ spaceId }: { spaceId: Id }) {
  const db = useDb();
  const types = useObjectTypes().byKey;
  const space = useSpaces().find((s) => s.id === spaceId);
  const repos = useObjects(spaceId).filter((o) => o.typeId === 'type.repository' && parseRepo(String(o.properties.repo ?? '')));
  const token = useGitHub((s) => s.token);
  const githubError = useFiles((s) => s.githubError);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const chosen = repos.find((r) => r.properties.stores_files === true);

  const make = async () => {
    setBusy(true);
    setError(null);
    try {
      const slug = (space?.name ?? 'alvea').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\w-]+/g, '-').toLowerCase();
      const fullName = await createRepository({ name: `${slug}-fichiers`, description: `Fichiers de l’alvéole ${space?.name ?? ''}, rangés par Alvéa`, isPrivate: true });
      const { repositoryId } = await linkRepository(db, spaceId, fullName, types);
      await setFileRepository(db, spaceId, repositoryId);
    } catch (e) {
      setError(say(e));
    }
    setBusy(false);
  };

  return (
    <div className="mt-4 border-t border-line pt-4" data-testid="file-storage">
      <label className="flex items-center gap-2 text-[13px] text-ink-muted">
        <HardDrive size={14} className="shrink-0" />
        <span className="shrink-0">Ranger les fichiers dans</span>
        <select
          aria-label="Où ranger les fichiers"
          value={chosen?.id ?? ''}
          disabled={busy || types.size === 0}
          onChange={(e) => (e.target.value === 'new' ? void make() : void setFileRepository(db, spaceId, e.target.value || null))}
          className="h-9 min-w-0 flex-1 rounded-xl bg-field px-2.5 text-ink ring-1 ring-line ring-inset"
        >
          <option value="">Alvéa (1 Go en tout)</option>
          {repos.map((r) => (
            <option key={r.id} value={r.id}>
              GitHub : {String(r.properties.repo)}
            </option>
          ))}
          {token && <option value="new">un nouveau dépôt GitHub privé…</option>}
        </select>
      </label>
      <p className="mt-1.5 text-[12.5px] text-ink-faint">
        {chosen
          ? 'Les nouveaux fichiers et modèles 3D y sont ajoutés (100 Mo par fichier). Qui voit le dépôt voit les fichiers ; les membres de l’alvéole doivent y avoir accès pour les ouvrir.'
          : 'Un dépôt GitHub laisse plus de place : 100 Mo par fichier, et plusieurs Go en tout.'}
      </p>
      {(error ?? (chosen && githubError)) && (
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
