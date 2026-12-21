import { baseRelationTypeId, branchNameFor, isBranchName, nextState, pageMarkdown, parseGitHubObjectId, parseRepo, repoSlug, splitList, type AlvObject, type Id, type ObjectType, type RepoRef } from '@alvea/model';
import type { PowerSyncDatabase } from '@powersync/web';
import { Check, CircleDot, Copy, ExternalLink, GitBranch, GitCommitHorizontal, GitPullRequest, KeyRound, LoaderCircle, RefreshCw, RotateCcw, Send, Tag, UserRound, X } from 'lucide-react';
import { useEffect, useRef, useState, useSyncExternalStore, type FormEvent } from 'react';
import { create } from 'zustand';
import { cachedCatalog, fetchCatalog, flushGitHubOutbox, githubToken, importRepository, linkRepository, setGithubToken, type ImportResult, type RepoCatalog } from '../data/github';
import { useDb, useGitHubOutbox, useObjectIndex, useObjects, useObjectTypes, useRelationsOf, type TypeIndex } from '../data/hooks';
import { cancelGitHubChange, requestGitHubChange, retryGitHubChange } from '../data/repo';
import type { OutboxEntry } from '../data/rows';
import { useUi } from '../state/ui';
import { SectionTitle } from './ui';

/** Import state per repository object, shared by the settings and the automatic refresh. */
interface GitHubState {
  /** Whether this device holds a token (kept in step with localStorage). */
  token: boolean;
  /** Set when « Ajouter un jeton » is chosen elsewhere: the settings open on the token form. */
  editToken: boolean;
  /** A repository being linked gets its first import from the link itself. */
  linking: boolean;
  busy: Record<Id, boolean>;
  error: Record<Id, string | undefined>;
  message: Record<Id, string | undefined>;
}
const useGitHub = create<GitHubState>(() => ({ token: Boolean(githubToken()), editToken: false, linking: false, busy: {}, error: {}, message: {} }));

const REFRESH_AFTER_MS = 15 * 60 * 1000;

/** What an import brought, in words. `empty` is said when it brought nothing. */
function summary(r: ImportResult, empty: string): string {
  const parts: string[] = [];
  if (r.created + r.updated > 0) parts.push(`${r.created} ajouté${r.created > 1 ? 's' : ''}, ${r.updated} mis à jour`);
  if (r.commits > 0) parts.push(r.commits > 1 ? `${r.commits} nouveaux commits` : '1 nouveau commit');
  const text = parts.length > 0 ? `${parts.join(', ')}.` : empty;
  return r.codeError ? `${text} Commits et branches non lus : ${r.codeError}` : text;
}

async function refresh(db: PowerSyncDatabase, repository: AlvObject, types: ReadonlyMap<string, ObjectType>, quiet = false) {
  const id = repository.id;
  if (useGitHub.getState().busy[id]) return;
  useGitHub.setState((s) => ({ busy: { ...s.busy, [id]: true }, error: { ...s.error, [id]: undefined } }));
  try {
    const message = summary(await importRepository(db, repository, types), 'Déjà à jour.');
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
      // Never imported: its link is importing it now, or failed and says so in the settings.
      if (typeof repo.properties.synced_at !== 'string') continue;
      if (Date.now() - Date.parse(repo.properties.synced_at) > REFRESH_AFTER_MS) void refresh(db, repo, types, true);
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
      const { repositoryId, ...result } = await linkRepository(db, spaceId, input, types);
      const message = summary(result, 'Aucune issue ni pull request pour l’instant.');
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
      <p className="mb-3 text-[13px] text-ink-muted">Les issues, pull requests et commits d’un dépôt arrivent dans l’alvéole, reliés entre eux et aux tâches que tu y relies.</p>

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

/** A token is needed for private repositories, and to act on GitHub. It stays on this device. */
function TokenSetting() {
  const saved = useGitHub((s) => s.token);
  const [editing, setEditing] = useState(() => useGitHub.getState().editToken);
  const [value, setValue] = useState('');
  useEffect(() => useGitHub.setState({ editToken: false }), []);
  const save = (token: string | null) => {
    setGithubToken(token);
    useGitHub.setState({ token: Boolean(token?.trim()) });
  };

  if (!editing) {
    return (
      <p className="mt-3 flex flex-wrap items-center gap-x-2 text-[13px] text-ink-muted">
        <KeyRound size={14} aria-hidden />
        {saved ? 'Un jeton est enregistré sur cet appareil.' : 'Dépôts privés et actions sur GitHub : il faut un jeton.'}
        <button type="button" onClick={() => setEditing(true)} className="font-medium text-amber-strong hover:underline">
          {saved ? 'Changer' : 'Ajouter un jeton'}
        </button>
        {saved && (
          <button type="button" onClick={() => save(null)} className="font-medium text-ink-muted hover:text-danger">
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
        save(value);
        setValue('');
        setEditing(false);
      }}
    >
      <p className="text-[13px] text-ink-muted">
        Crée un jeton « fine-grained » limité à tes dépôts sur{' '}
        <a href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noreferrer" className="font-medium text-amber-strong hover:underline">
          github.com/settings/personal-access-tokens
        </a>
        , avec trois accès : « Issues », « Pull requests » et « Contents » (commits et branches). En lecture, pour suivre un dépôt privé ; en lecture et écriture, pour agir depuis Alvéa. Il reste sur cet appareil et ne part que vers GitHub.
      </p>
      <div className="flex gap-2">
        <input autoFocus className={FIELD} type="password" autoComplete="off" aria-label="Jeton GitHub" placeholder="github_pat_…" value={value} onChange={(e) => setValue(e.target.value)} />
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

// ---------------------------------------------------------------------------
// Acting on GitHub from an object's panel (decision 0011).

/**
 * Sends waiting changes when there is something to send, a token, and a
 * network: on start, as soon as a change is queued, and when back online.
 */
export function useGitHubSender() {
  const db = useDb();
  const types = useObjectTypes().byKey;
  const token = useGitHub((s) => s.token);
  const waiting = useGitHubOutbox().filter((e) => !e.error);
  const key = waiting.map((e) => e.id).join(',');
  const typesRef = useRef(types);
  typesRef.current = types;

  useEffect(() => {
    if (key && token && types.size > 0) void flushGitHubOutbox(db, types);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, token, types.size > 0]);

  useEffect(() => {
    const online = () => void flushGitHubOutbox(db, typesRef.current);
    window.addEventListener('online', online);
    return () => window.removeEventListener('online', online);
  }, [db]);
}

const subscribeOnline = (notify: () => void) => {
  window.addEventListener('online', notify);
  window.addEventListener('offline', notify);
  return () => {
    window.removeEventListener('online', notify);
    window.removeEventListener('offline', notify);
  };
};
const useOnline = () => useSyncExternalStore(subscribeOnline, () => navigator.onLine);

const CHIP =
  'inline-flex h-9 items-center gap-1.5 rounded-xl bg-ink/[0.06] px-3 font-medium ring-1 ring-ink/10 ring-inset transition-colors hover:bg-ink/[0.1] disabled:opacity-60';
const AREA = 'w-full resize-none rounded-xl bg-field px-3 py-2.5 ring-1 ring-ink/12 ring-inset placeholder:text-ink-faint focus:ring-2 focus:ring-amber/50 focus:outline-none';

const clip = (text: string, max = 60) => (text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text);

function describeChange(entry: OutboxEntry): string {
  const c = entry.change;
  switch (c.kind) {
    case 'state':
      return c.state === 'closed' ? 'Fermeture' : 'Réouverture';
    case 'title':
      return `Titre « ${clip(c.title)} »`;
    case 'labels':
      return `Étiquettes : ${clip(c.labels.join(', ')) || 'aucune'}`;
    case 'assignees':
      return `Assignée à : ${clip(c.assignees.join(', ')) || 'personne'}`;
    case 'comment':
      return `Commentaire « ${clip(c.body.replace(/\s+/g, ' '))} »`;
    case 'create_issue':
      return `Nouvelle issue sur ${entry.repo.owner}/${entry.repo.name}`;
    case 'create_branch':
      return `Nouvelle branche « ${c.name} »`;
    case 'create_pull':
      return `Nouvelle pull request « ${clip(c.title)} »`;
  }
}

/** Changes of this object still on their way to GitHub, with what to do when one is refused. */
function Waiting({ entries, spaceId }: { entries: OutboxEntry[]; spaceId: Id }) {
  const db = useDb();
  const types = useObjectTypes().byKey;
  const token = useGitHub((s) => s.token);
  const online = useOnline();
  if (entries.length === 0) return null;
  return (
    <ul className="mt-2 flex flex-col gap-1.5" aria-label="En attente d’envoi à GitHub">
      {entries.map((e) => (
        <li key={e.id} className="glass-lite rounded-xl px-3 py-2 text-[13px]" data-testid="github-waiting">
          <p className="font-medium">{describeChange(e)}</p>
          {e.error ? (
            <p className="text-danger" role="alert">
              {e.error}
            </p>
          ) : (
            <p className="text-ink-faint">{!token ? 'Attend un jeton pour partir sur GitHub.' : !online ? 'Attend le réseau pour partir sur GitHub.' : 'Envoi à GitHub…'}</p>
          )}
          <div className="mt-1 flex gap-3">
            {e.error && (
              <button type="button" onClick={() => void retryGitHubChange(db, e.id)} className="inline-flex items-center gap-1 font-medium text-amber-strong hover:underline">
                <RotateCcw size={12} /> Réessayer
              </button>
            )}
            {!token && <AddTokenLink spaceId={spaceId} />}
            <button type="button" onClick={() => void cancelGitHubChange(db, e.id, types)} className="inline-flex items-center gap-1 text-ink-muted hover:text-ink">
              <X size={12} /> Annuler
            </button>
          </div>
        </li>
      ))}
    </ul>
  );
}

function AddTokenLink({ spaceId }: { spaceId: Id }) {
  const setSpaceDialog = useUi((s) => s.setSpaceDialog);
  return (
    <button
      type="button"
      onClick={() => {
        useGitHub.setState({ editToken: true });
        setSpaceDialog({ mode: 'settings', spaceId });
      }}
      className="font-medium text-amber-strong hover:underline"
    >
      Ajouter un jeton
    </button>
  );
}

function TokenHint({ spaceId }: { spaceId: Id }) {
  return (
    <p className="text-[13px] text-ink-muted">
      Pour agir sur GitHub depuis Alvéa, il faut un jeton qui peut écrire. <AddTokenLink spaceId={spaceId} />
    </p>
  );
}

/** In an object's panel: what can be done on GitHub from here. */
export function GitHubPanel({ object, types }: { object: AlvObject; types: TypeIndex }) {
  const key = types.byId.get(object.typeId)?.key;
  if (key === 'issue' || key === 'pull_request') return <ItemActions key={object.id} object={object} kind={key} />;
  if (key === 'repository' || key === 'commit') return null;
  return <CreateIssue key={object.id} object={object} types={types} />;
}

function ItemActions({ object, kind }: { object: AlvObject; kind: 'issue' | 'pull_request' }) {
  const db = useDb();
  const types = useObjectTypes().byKey;
  const token = useGitHub((s) => s.token);
  const waiting = useGitHubOutbox(object.id);
  const [comment, setComment] = useState('');
  const [picking, setPicking] = useState<'labels' | 'assignees' | null>(null);
  const repo = parseGitHubObjectId(object.id)?.repo ?? null;
  const next = nextState(object.properties.state);
  const url = typeof object.properties.url === 'string' ? object.properties.url : null;
  const noun = kind === 'issue' ? 'l’issue' : 'la pull request';

  return (
    <section className="px-5 pt-1 pb-4" data-testid="github-actions">
      <SectionTitle icon={<CircleDot size={13} />}>Sur GitHub</SectionTitle>
      <div className="flex flex-wrap gap-2">
        {token && next && (
          <button type="button" className={CHIP} onClick={() => void requestGitHubChange(db, object.id, { kind: 'state', state: next }, types)}>
            {next === 'closed' ? `Fermer ${noun}` : `Rouvrir ${noun}`}
          </button>
        )}
        {token && repo && (
          <>
            <button type="button" className={CHIP} aria-expanded={picking === 'labels'} onClick={() => setPicking(picking === 'labels' ? null : 'labels')}>
              <Tag size={13} /> Étiquettes
            </button>
            <button type="button" className={CHIP} aria-expanded={picking === 'assignees'} onClick={() => setPicking(picking === 'assignees' ? null : 'assignees')}>
              <UserRound size={13} /> Personnes
            </button>
          </>
        )}
        {url && (
          <a href={url} target="_blank" rel="noreferrer" className={CHIP}>
            Ouvrir sur GitHub <ExternalLink size={13} />
          </a>
        )}
      </div>
      {picking && repo && (
        <ListPicker
          key={picking}
          kind={picking}
          repo={repo}
          selected={splitList(object.properties[picking])}
          onDone={(list) => {
            setPicking(null);
            if (list) void requestGitHubChange(db, object.id, picking === 'labels' ? { kind: 'labels', labels: list } : { kind: 'assignees', assignees: list }, types);
          }}
        />
      )}
      {kind === 'issue' && repo && <IssueWork object={object} repo={repo} waiting={waiting} />}
      {token ? (
        <form
          className="mt-2 flex flex-col gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (!comment.trim()) return;
            void requestGitHubChange(db, object.id, { kind: 'comment', body: comment.trim() }, types);
            setComment('');
          }}
        >
          <textarea rows={2} className={AREA} aria-label="Commentaire pour GitHub" placeholder="Écrire un commentaire…" value={comment} onChange={(e) => setComment(e.target.value)} />
          {comment.trim() && (
            <button type="submit" className="btn-amber inline-flex h-9 items-center gap-1.5 self-end rounded-xl px-3.5 font-semibold">
              <Send size={13} /> Commenter
            </button>
          )}
        </form>
      ) : (
        <div className="mt-2">
          <TokenHint spaceId={object.spaceId} />
        </div>
      )}
      <Waiting entries={waiting} spaceId={object.spaceId} />
    </section>
  );
}

const CATALOG_FRESH_MS = 60 * 60 * 1000;

/** The repository's labels, people and branches: the copy kept on this device at once, refreshed if old. */
function useCatalog(repo: RepoRef) {
  const [catalog, setCatalog] = useState<RepoCatalog | null>(() => cachedCatalog(repo));
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (catalog?.branches && Date.now() - Date.parse(catalog.at) < CATALOG_FRESH_MS) return;
    setLoading(true);
    fetchCatalog(repo)
      .then(setCatalog, (e: unknown) => setError(e instanceof Error ? e.message : String(e)))
      .finally(() => setLoading(false));
    // Once per opening of the picker.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return { catalog, loading, error };
}

/**
 * Picks labels or people among what the repository offers. What is already
 * set stays offered even if the catalog does not list it (yet).
 */
function ListPicker({
  kind,
  repo,
  selected,
  onDone,
}: {
  kind: 'labels' | 'assignees';
  repo: RepoRef;
  selected: string[];
  onDone: (list: string[] | null) => void;
}) {
  const { catalog, loading, error } = useCatalog(repo);
  const [picked, setPicked] = useState(selected);
  const offered =
    kind === 'labels'
      ? (catalog?.labels ?? []).map((l) => ({ name: l.name, color: l.color, hint: l.description }))
      : (catalog?.people ?? []).map((p) => ({ name: p, color: '', hint: null }));
  for (const name of selected) if (!offered.some((o) => o.name === name)) offered.push({ name, color: '', hint: null });
  const toggle = (name: string) => setPicked((list) => (list.includes(name) ? list.filter((x) => x !== name) : [...list, name]));
  const changed = picked.length !== selected.length || picked.some((x) => !selected.includes(x));

  return (
    <div className="glass-lite mt-2 rounded-2xl p-3" data-testid={`github-pick-${kind}`}>
      <p className="mb-2 text-[13px] text-ink-muted">{kind === 'labels' ? 'Étiquettes du dépôt' : 'Personnes qui peuvent être assignées'}</p>
      {offered.length === 0 && (
        <p className="text-[13px] text-ink-faint">
          {loading ? 'Chargement depuis GitHub…' : error ? error : kind === 'labels' ? 'Ce dépôt n’a pas d’étiquette.' : 'Personne à assigner dans ce dépôt.'}
        </p>
      )}
      <ul className="flex flex-wrap gap-1.5">
        {offered.map((o) => {
          const on = picked.includes(o.name);
          return (
            <li key={o.name}>
              <button
                type="button"
                aria-pressed={on}
                title={o.hint ?? undefined}
                onClick={() => toggle(o.name)}
                className={`inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-[13px] ring-1 ring-inset transition-colors ${on ? 'ui-active ring-amber/50' : 'ring-ink/12 hover:bg-ink/[0.07]'}`}
              >
                {on ? <Check size={12} /> : o.color ? <span className="size-2 rounded-full" style={{ background: `#${o.color}` }} aria-hidden /> : null}
                {o.name}
              </button>
            </li>
          );
        })}
      </ul>
      {offered.length > 0 && error && <p className="mt-2 text-[12.5px] text-ink-faint">GitHub n’a pas répondu : liste gardée sur cet appareil.</p>}
      <div className="mt-3 flex items-center justify-end gap-2">
        <button type="button" onClick={() => onDone(null)} className="h-9 rounded-xl px-3 text-ink-muted hover:text-ink">
          Annuler
        </button>
        <button type="button" disabled={!changed} onClick={() => onDone(picked)} className="btn-amber h-9 rounded-xl px-3.5 font-semibold disabled:opacity-60">
          Enregistrer
        </button>
      </div>
    </div>
  );
}

/**
 * From an issue to its code: create its branch, then open the pull request
 * that closes it. Each step shows once the one before is done.
 */
function IssueWork({ object, repo, waiting }: { object: AlvObject; repo: RepoRef; waiting: OutboxEntry[] }) {
  const db = useDb();
  const types = useObjectTypes().byKey;
  const token = useGitHub((s) => s.token);
  const objects = useObjects(object.spaceId);
  const relations = useRelationsOf(object.id);
  const [open, setOpen] = useState<'branch' | 'pull' | null>(null);
  const [copied, setCopied] = useState(false);

  const repository = objects.find((o) => isLinked(o, types) && repoSlug(parseRepo(String(o.properties.repo))!) === repoSlug(repo));
  const mainBranch = typeof repository?.properties.default_branch === 'string' ? repository.properties.default_branch : 'main';
  const branch = typeof object.properties.branch === 'string' ? object.properties.branch : null;
  const branchWaiting = waiting.some((e) => e.change.kind === 'create_branch');
  const pullWaiting = waiting.some((e) => e.change.kind === 'create_pull');
  const pullType = types.get('pull_request')?.id;
  const implementsType = baseRelationTypeId('implements');
  const hasPull = relations.some((r) => {
    if (r.toId !== object.id || r.typeId !== implementsType) return false;
    const pr = objects.find((o) => o.id === r.fromId);
    return pr?.typeId === pullType && (pr?.properties.state === 'open' || pr?.properties.state === 'draft');
  });
  const isOpen = object.properties.state === 'open';
  const canBranch = token && isOpen && !branch && !hasPull;
  const canPull = token && isOpen && branch && !branchWaiting && !pullWaiting && !hasPull;
  if (!canBranch && !canPull && !(branch && !branchWaiting)) return null;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(`git fetch && git switch ${branch}`);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard refused by the browser: the branch name is still there to read.
    }
  };

  return (
    <div className="mt-2" data-testid="github-work">
      <div className="flex flex-wrap gap-2">
        {canBranch && (
          <button type="button" className={CHIP} aria-expanded={open === 'branch'} onClick={() => setOpen(open === 'branch' ? null : 'branch')}>
            <GitBranch size={13} /> Créer une branche
          </button>
        )}
        {canPull && (
          <button type="button" className={CHIP} aria-expanded={open === 'pull'} onClick={() => setOpen(open === 'pull' ? null : 'pull')}>
            <GitPullRequest size={13} /> Ouvrir une pull request
          </button>
        )}
        {branch && !branchWaiting && (
          <button type="button" className={CHIP} title={`git fetch && git switch ${branch}`} onClick={() => void copy()}>
            {copied ? <Check size={13} /> : <Copy size={13} />} {copied ? 'Copié' : 'Copier la commande git'}
          </button>
        )}
      </div>
      {open === 'branch' && canBranch && (
        <BranchForm
          repo={repo}
          mainBranch={mainBranch}
          suggested={branchNameFor(Number(object.properties.number), object.title)}
          onDone={(change) => {
            setOpen(null);
            if (change) void requestGitHubChange(db, object.id, { kind: 'create_branch', ...change }, types);
          }}
        />
      )}
      {open === 'pull' && canPull && (
        <PullForm
          repo={repo}
          mainBranch={mainBranch}
          head={branch}
          title={object.title}
          number={Number(object.properties.number)}
          onDone={(change) => {
            setOpen(null);
            if (change) void requestGitHubChange(db, object.id, { kind: 'create_pull', head: branch, ...change }, types, repository?.id);
          }}
        />
      )}
    </div>
  );
}

/** Picks the branch to start from, or to merge into: the main one unless told otherwise. */
function BaseSelect({ label, repo, mainBranch, not, value, onChange }: { label: string; repo: RepoRef; mainBranch: string; not?: string; value: string; onChange: (branch: string) => void }) {
  const { catalog } = useCatalog(repo);
  const names = [mainBranch, ...(catalog?.branches ?? []).filter((b) => b !== mainBranch && b !== not)];
  return (
    <label className="flex items-center gap-2 text-[13px] text-ink-muted">
      <span className="shrink-0">{label}</span>
      <select value={value} onChange={(e) => onChange(e.target.value)} className="h-9 min-w-0 flex-1 rounded-xl bg-field px-2.5 text-ink ring-1 ring-ink/12 ring-inset">
        {names.map((b) => (
          <option key={b} value={b}>
            {b}
          </option>
        ))}
      </select>
    </label>
  );
}

function BranchForm({
  repo,
  mainBranch,
  suggested,
  onDone,
}: {
  repo: RepoRef;
  mainBranch: string;
  suggested: string;
  onDone: (change: { name: string; base: string } | null) => void;
}) {
  const [name, setName] = useState(suggested);
  const [base, setBase] = useState(mainBranch);
  const valid = isBranchName(name.trim());
  return (
    <form
      className="glass-lite mt-2 flex flex-col gap-2 rounded-2xl p-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (valid) onDone({ name: name.trim(), base });
      }}
    >
      <input aria-label="Nom de la branche" aria-invalid={!valid} className={`${AREA} h-10 py-0`} value={name} onChange={(e) => setName(e.target.value)} />
      {!valid && name.trim() !== '' && <p className="text-[13px] text-danger">Git n’accepte pas ce nom : pas d’espace, ni de ~ ^ : ? * [ \ ou « .. ».</p>}
      <BaseSelect label="À partir de" repo={repo} mainBranch={mainBranch} value={base} onChange={setBase} />
      <FormButtons submit="Créer la branche" disabled={!valid} onCancel={() => onDone(null)} />
    </form>
  );
}

function PullForm({
  repo,
  mainBranch,
  head,
  title: initialTitle,
  number,
  onDone,
}: {
  repo: RepoRef;
  mainBranch: string;
  head: string;
  title: string;
  number: number;
  onDone: (change: { title: string; body: string; base: string; draft: boolean } | null) => void;
}) {
  const [title, setTitle] = useState(initialTitle);
  const [body, setBody] = useState(`Fixes #${number}`);
  const [base, setBase] = useState(mainBranch);
  const [draft, setDraft] = useState(false);
  return (
    <form
      className="glass-lite mt-2 flex flex-col gap-2 rounded-2xl p-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (title.trim()) onDone({ title: title.trim(), body: body.trim(), base, draft });
      }}
    >
      <p className="text-[13px] break-words text-ink-muted">Depuis la branche {head}. «&nbsp;Fixes #{number}&nbsp;» ferme l’issue à la fusion.</p>
      <input aria-label="Titre de la pull request" className={`${AREA} h-10 py-0`} value={title} onChange={(e) => setTitle(e.target.value)} />
      <textarea rows={4} aria-label="Description de la pull request" className={AREA} value={body} onChange={(e) => setBody(e.target.value)} />
      <BaseSelect label="À fusionner dans" repo={repo} mainBranch={mainBranch} not={head} value={base} onChange={setBase} />
      <label className="flex items-center gap-2 text-[13px] text-ink-muted">
        <input type="checkbox" checked={draft} onChange={(e) => setDraft(e.target.checked)} className="accent-(--color-amber)" /> Brouillon, pas encore à relire
      </label>
      <FormButtons submit="Ouvrir la pull request" disabled={!title.trim()} onCancel={() => onDone(null)} />
    </form>
  );
}

function FormButtons({ submit, disabled, onCancel }: { submit: string; disabled: boolean; onCancel: () => void }) {
  return (
    <div className="flex items-center justify-end gap-2">
      <button type="button" onClick={onCancel} className="h-9 rounded-xl px-3 text-ink-muted hover:text-ink">
        Annuler
      </button>
      <button type="submit" disabled={disabled} className="btn-amber h-9 rounded-xl px-3.5 font-semibold disabled:opacity-60">
        {submit}
      </button>
    </div>
  );
}

const COMMITS_SHOWN = 5;

/** Commits linked to an object: a repository's history, the work behind an issue, a pull request or a task. */
export function CommitsSection({ object, types }: { object: AlvObject; types: TypeIndex }) {
  const select = useUi((s) => s.select);
  const relations = useRelationsOf(object.id);
  const index = useObjectIndex();
  const [shown, setShown] = useState(COMMITS_SHOWN);
  const commitType = types.byKey.get('commit')?.id;
  const ids = new Set(relations.map((r) => (r.fromId === object.id ? r.toId : r.fromId)));
  const commits = [...ids]
    .map((id) => index.get(id))
    .filter((o): o is AlvObject => o !== undefined && o.typeId === commitType)
    .sort((a, b) => String(b.properties.date ?? '').localeCompare(String(a.properties.date ?? '')));
  if (commits.length === 0) return null;
  return (
    <section className="px-5 pt-1 pb-4" data-testid="commits">
      <SectionTitle icon={<GitCommitHorizontal size={13} />}>
        {commits.length > 1 ? `${commits.length} commits` : '1 commit'}
      </SectionTitle>
      <ul className="flex flex-col gap-0.5">
        {commits.slice(0, shown).map((c) => (
          <li key={c.id}>
            <button type="button" onClick={() => select(c.id)} className="w-full rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-ink/[0.05]">
              <span className="block truncate">{c.title}</span>
              <span className="flex gap-2 text-[12.5px] text-ink-faint">
                <code>{String(c.properties.sha ?? '')}</code>
                <span className="min-w-0 truncate">{String(c.properties.author ?? '')}</span>
                <span className="ml-auto shrink-0">{ago(c.properties.date)}</span>
              </span>
            </button>
          </li>
        ))}
      </ul>
      {commits.length > shown && (
        <button type="button" onClick={() => setShown(shown + 20)} className="mt-1 rounded-lg px-2 py-1.5 text-ink-faint transition-colors hover:bg-ink/[0.05] hover:text-amber-strong">
          Afficher plus
        </button>
      )}
    </section>
  );
}

/** Any other object can become an issue of a repository linked to its alvéole. */
function CreateIssue({ object, types }: { object: AlvObject; types: TypeIndex }) {
  const db = useDb();
  const token = useGitHub((s) => s.token);
  const repos = useObjects(object.spaceId).filter((o) => isLinked(o, types.byKey));
  const relations = useRelationsOf(object.id);
  const index = useObjectIndex();
  const waiting = useGitHubOutbox(object.id);
  const [open, setOpen] = useState(false);
  const [repoId, setRepoId] = useState('');
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');

  const tracked = relations.some((r) => r.fromId === object.id && r.typeId === baseRelationTypeId('tracked_in'));
  if (repos.length === 0 || (tracked && waiting.length === 0)) return null;

  const start = () => {
    setRepoId(repos[0]!.id);
    setTitle(object.title);
    setBody(pageMarkdown(object.content, (id) => index.get(id)?.title));
    setOpen(true);
  };

  return (
    <section className="px-5 pt-1 pb-4" data-testid="github-create">
      <SectionTitle icon={<CircleDot size={13} />}>GitHub</SectionTitle>
      {waiting.length === 0 && !open && (
        <button type="button" className={CHIP} onClick={start}>
          Créer une issue sur GitHub
        </button>
      )}
      {open && !token && <TokenHint spaceId={object.spaceId} />}
      {open && token && (
        <form
          className="glass-lite flex flex-col gap-2 rounded-2xl p-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (!title.trim()) return;
            void requestGitHubChange(db, object.id, { kind: 'create_issue', title: title.trim(), body: body.trim() }, types.byKey, repoId);
            setOpen(false);
          }}
        >
          {repos.length > 1 && (
            <select aria-label="Dépôt" value={repoId} onChange={(e) => setRepoId(e.target.value)} className="h-9 rounded-xl bg-field px-2.5 ring-1 ring-ink/12 ring-inset">
              {repos.map((r) => (
                <option key={r.id} value={r.id}>
                  {String(r.properties.repo)}
                </option>
              ))}
            </select>
          )}
          {repos.length === 1 && <p className="text-[13px] text-ink-muted">Sur {String(repos[0]!.properties.repo)}, visible de tous ceux qui voient le dépôt.</p>}
          <input aria-label="Titre de l’issue" className={`${AREA} h-10 py-0`} value={title} onChange={(e) => setTitle(e.target.value)} />
          <textarea rows={5} aria-label="Description de l’issue" placeholder="Description (facultative)" className={AREA} value={body} onChange={(e) => setBody(e.target.value)} />
          <div className="flex items-center justify-end gap-2">
            <button type="button" onClick={() => setOpen(false)} className="h-9 rounded-xl px-3 text-ink-muted hover:text-ink">
              Annuler
            </button>
            <button type="submit" disabled={!title.trim()} className="btn-amber h-9 rounded-xl px-3.5 font-semibold disabled:opacity-60">
              Créer l’issue
            </button>
          </div>
        </form>
      )}
      <Waiting entries={waiting} spaceId={object.spaceId} />
    </section>
  );
}
