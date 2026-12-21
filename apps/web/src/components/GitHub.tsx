import { parseRepo, type AlvObject, type Id, type ObjectType } from '@alvea/model';
import type { PowerSyncDatabase } from '@powersync/web';
import { ExternalLink, KeyRound, LoaderCircle, RefreshCw } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { create } from 'zustand';
import { githubToken, importRepository, linkRepository, setGithubToken } from '../data/github';
import { useDb, useObjects, useObjectTypes } from '../data/hooks';

/** Import state per repository object, shared by the settings and the automatic refresh. */
interface GitHubState {
  /** A repository being linked gets its first import from the link itself. */
  linking: boolean;
  busy: Record<Id, boolean>;
  error: Record<Id, string | undefined>;
  message: Record<Id, string | undefined>;
}
const useGitHub = create<GitHubState>(() => ({ linking: false, busy: {}, error: {}, message: {} }));

const REFRESH_AFTER_MS = 15 * 60 * 1000;

const summary = (created: number, updated: number) => `${created} ajouté${created > 1 ? 's' : ''}, ${updated} mis à jour.`;

async function refresh(db: PowerSyncDatabase, repository: AlvObject, types: ReadonlyMap<string, ObjectType>, quiet = false) {
  const id = repository.id;
  if (useGitHub.getState().busy[id]) return;
  useGitHub.setState((s) => ({ busy: { ...s.busy, [id]: true }, error: { ...s.error, [id]: undefined } }));
  try {
    const { created, updated } = await importRepository(db, repository, types);
    const message = created + updated === 0 ? 'Déjà à jour.' : summary(created, updated);
    useGitHub.setState((s) => ({ message: { ...s.message, [id]: message } }));
  } catch (e) {
    if (!quiet) useGitHub.setState((s) => ({ error: { ...s.error, [id]: e instanceof Error ? e.message : String(e) } }));
  } finally {
    useGitHub.setState((s) => ({ busy: { ...s.busy, [id]: false } }));
  }
}

const isLinked = (o: AlvObject, types: ReadonlyMap<string, ObjectType>) =>
  o.typeId === types.get('repository')?.id && parseRepo(String(o.properties.repo ?? '')) !== null;

/**
 * Opening an alvéole brings its GitHub repositories up to date, quietly, when
 * the last import is old and the network is there. Errors wait for the
 * settings, where a manual refresh shows them.
 */
export function useGitHubAutoRefresh(spaceId: Id | null) {
  const db = useDb();
  const types = useObjectTypes().byKey;
  const objects = useObjects(spaceId);
  const repos = spaceId ? objects.filter((o) => isLinked(o, types)) : [];
  const key = repos.map((r) => `${r.id}@${String(r.properties.synced_at ?? '')}`).join('|');

  useEffect(() => {
    if (!navigator.onLine || useGitHub.getState().linking) return;
    for (const repo of repos) {
      const last = typeof repo.properties.synced_at === 'string' ? Date.parse(repo.properties.synced_at) : 0;
      if (Date.now() - last > REFRESH_AFTER_MS) void refresh(db, repo, types, true);
    }
    // Keyed on the repositories and their last import, not on every object change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
}

const relative = new Intl.RelativeTimeFormat('fr', { numeric: 'auto' });
function ago(iso: unknown): string {
  if (typeof iso !== 'string') return 'jamais';
  const minutes = Math.round((Date.parse(iso) - Date.now()) / 60000);
  if (Math.abs(minutes) < 60) return relative.format(minutes, 'minute');
  if (Math.abs(minutes) < 60 * 24) return relative.format(Math.round(minutes / 60), 'hour');
  return relative.format(Math.round(minutes / 1440), 'day');
}

const FIELD = 'h-10 w-full min-w-0 rounded-xl bg-field px-3.5 ring-1 ring-line outline-none ring-inset placeholder:text-ink-faint focus:ring-2 focus:ring-amber';

/** In an alvéole's settings: its GitHub repositories, and this device's token. */
export function GitHubSection({ spaceId }: { spaceId: Id }) {
  const db = useDb();
  const types = useObjectTypes().byKey;
  const repos = useObjects(spaceId).filter((o) => isLinked(o, types));
  const { busy, error, message } = useGitHub();
  const [input, setInput] = useState('');
  const [linking, setLinking] = useState(false);
  const [linkError, setLinkError] = useState<string | null>(null);

  const link = async (e: FormEvent) => {
    e.preventDefault();
    setLinking(true);
    useGitHub.setState({ linking: true });
    setLinkError(null);
    try {
      const { repositoryId, created, updated } = await linkRepository(db, spaceId, input, types);
      const message = created + updated === 0 ? 'Aucune issue ni pull request pour l’instant.' : summary(created, updated);
      useGitHub.setState((s) => ({ message: { ...s.message, [repositoryId]: message } }));
      setInput('');
    } catch (err) {
      setLinkError(err instanceof Error ? err.message : String(err));
    } finally {
      setLinking(false);
      useGitHub.setState({ linking: false });
    }
  };

  return (
    <section className="rounded-2xl bg-well p-4" data-testid="github-section">
      <h3 className="mb-1 font-semibold">GitHub</h3>
      <p className="mb-3 text-[13px] text-ink-muted">Les issues et pull requests d’un dépôt arrivent dans l’alvéole, reliées au dépôt et aux tâches que tu y relies.</p>

      {repos.length > 0 && (
        <ul className="mb-3 flex flex-col gap-2">
          {repos.map((r) => (
            <li key={r.id} className="glass-lite rounded-xl px-3 py-2.5">
              <div className="flex items-center gap-2">
                <span className="min-w-0 flex-1 truncate font-medium">{String(r.properties.repo)}</span>
                {typeof r.properties.url === 'string' && (
                  <a href={r.properties.url} target="_blank" rel="noreferrer" aria-label="Ouvrir sur GitHub" className="rounded-full p-1.5 text-ink-muted hover:bg-ink/[0.07] hover:text-ink">
                    <ExternalLink size={15} />
                  </a>
                )}
                <button
                  type="button"
                  disabled={busy[r.id]}
                  onClick={() => void refresh(db, r, types)}
                  className="flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-[13px] text-ink-muted hover:bg-ink/[0.07] hover:text-ink disabled:opacity-60"
                >
                  <RefreshCw size={14} className={busy[r.id] ? 'animate-spin' : ''} /> Mettre à jour
                </button>
              </div>
              <p className="text-[12.5px] text-ink-faint">
                Dernière mise à jour {ago(r.properties.synced_at)}
                {message[r.id] && !error[r.id] ? `. ${message[r.id]}` : ''}
              </p>
              {error[r.id] && (
                <p className="mt-1 text-[13px] text-danger" role="alert">
                  {error[r.id]}
                </p>
              )}
            </li>
          ))}
        </ul>
      )}

      <form onSubmit={link} className="flex gap-2">
        <input className={FIELD} placeholder="propriétaire/dépôt, ou son adresse" aria-label="Dépôt GitHub à relier" value={input} onChange={(e) => setInput(e.target.value)} />
        <button type="submit" disabled={linking || !input.trim()} className="btn-amber flex h-10 shrink-0 items-center gap-1.5 rounded-xl px-3.5 font-semibold disabled:opacity-60">
          {linking && <LoaderCircle size={15} className="animate-spin" />} Relier
        </button>
      </form>
      {linkError && (
        <p className="mt-2 text-[13px] text-danger" role="alert">
          {linkError}
        </p>
      )}

      <TokenSetting />
    </section>
  );
}

/** Private repositories need a token. It stays on this device. */
function TokenSetting() {
  const [saved, setSaved] = useState(() => Boolean(githubToken()));
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState('');

  if (!editing) {
    return (
      <p className="mt-3 flex flex-wrap items-center gap-x-2 text-[13px] text-ink-muted">
        <KeyRound size={14} aria-hidden />
        {saved ? 'Un jeton est enregistré sur cet appareil.' : 'Dépôts privés : il faut un jeton GitHub.'}
        <button type="button" onClick={() => setEditing(true)} className="font-medium text-amber-strong hover:underline">
          {saved ? 'Changer' : 'Ajouter un jeton'}
        </button>
        {saved && (
          <button
            type="button"
            onClick={() => {
              setGithubToken(null);
              setSaved(false);
            }}
            className="font-medium text-ink-muted hover:text-danger"
          >
            Retirer
          </button>
        )}
      </p>
    );
  }

  return (
    <form
      className="mt-3 flex flex-col gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        setGithubToken(value);
        setSaved(Boolean(value.trim()));
        setValue('');
        setEditing(false);
      }}
    >
      <p className="text-[13px] text-ink-muted">
        Crée un jeton « fine-grained » limité à tes dépôts, avec l’accès en lecture aux issues et aux pull requests, sur{' '}
        <a href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noreferrer" className="font-medium text-amber-strong hover:underline">
          github.com/settings/personal-access-tokens
        </a>
        . Il reste sur cet appareil : il n’est ni synchronisé ni envoyé ailleurs qu’à GitHub.
      </p>
      <div className="flex gap-2">
        <input className={FIELD} type="password" autoComplete="off" aria-label="Jeton GitHub" placeholder="github_pat_…" value={value} onChange={(e) => setValue(e.target.value)} />
        <button type="submit" className="btn-amber h-10 shrink-0 rounded-xl px-3.5 font-semibold">
          Enregistrer
        </button>
      </div>
      <button type="button" onClick={() => setEditing(false)} className="self-start text-[13px] text-ink-muted hover:text-ink">
        Annuler
      </button>
    </form>
  );
}
