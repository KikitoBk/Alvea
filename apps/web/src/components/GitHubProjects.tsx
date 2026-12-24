import { parseRepo, repoSlug, type AlvObject, type Id, type RepoChoice } from '@alvea/model';
import { LoaderCircle, Lock, Plus, Search } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { connectGitHub, useAccount } from '../data/account';
import { createRepository, fetchLogin, fetchMyRepositories, githubLogin, linkRepository, setGithubToken } from '../data/github';
import { useDb, useObjects, useObjectTypes } from '../data/hooks';
import { moveTo } from '../data/move';
import { useHere } from '../data/places';
import { createRelation, createSpace } from '../data/repo';
import { keepPlace, useUi } from '../state/ui';
import { Received } from './GitHubAccess';
import { FIELD, TokenSetting, ago, useGitHub, useGitHubSignIn } from './githubShared';

/** Leaves for GitHub, and comes back connected. Shown only where that is set up. */
export function GitHubSignInButton({ label }: { label: string }) {
  const ready = useGitHubSignIn();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!ready) return null;
  return (
    <>
      <button
        type="button"
        disabled={busy}
        className="btn-amber h-11 w-full rounded-xl font-semibold disabled:opacity-60"
        onClick={() => {
          setBusy(true);
          setError(null);
          keepPlace();
          connectGitHub().catch((e: unknown) => {
            setError(e instanceof Error ? e.message : String(e));
            setBusy(false);
          });
        }}
      >
        {busy ? 'Ouverture de GitHub…' : label}
      </button>
      {error && (
        <p className="text-[13px] text-danger" role="alert">
          {error}
        </p>
      )}
    </>
  );
}

/** Back from GitHub: the project picker opens, once the account questions are settled. */
export function useGitHubReturn() {
  const back = useAccount((s) => s.github);
  const accountOpen = useAccount((s) => s.dialogOpen);
  const setSpaceDialog = useUi((s) => s.setSpaceDialog);
  useEffect(() => {
    if (back && !accountOpen) setSpaceDialog({ mode: 'github' });
  }, [back, accountOpen, setSpaceDialog]);
}

/** Connect once, then add any repository, or create one, without opening GitHub. */
export function GitHubProjects({ spaceId, onDone }: { spaceId?: Id; onDone(): void }) {
  const token = useGitHub((s) => s.token);
  const failure = useAccount((s) => s.github?.error ?? null);
  const ready = useGitHubSignIn();
  useEffect(() => () => useAccount.setState({ github: null }), []);

  return (
    <div className="flex flex-col gap-4" data-testid="github-projects">
      {failure && (
        <p className="rounded-xl bg-danger/10 p-3 text-[13px] text-danger" role="alert">
          {failure}
        </p>
      )}
      {token ? (
        <Picker spaceId={spaceId} onDone={onDone} />
      ) : (
        <>
          <p className="text-ink-muted">
            {ready
              ? 'Connecte-toi une fois : tu pourras ensuite ajouter tes dépôts, en créer, et tout gérer d’ici. GitHub te demandera d’accorder à Alvéa l’accès à tes dépôts.'
              : 'Ajoute un jeton GitHub : tu pourras ensuite ajouter tes dépôts, en créer, et tout gérer d’ici.'}
          </p>
          <GitHubSignInButton label="Se connecter avec GitHub" />
          <TokenSetting hint={ready ? 'Ou avec un jeton, limité aux dépôts de ton choix.' : undefined} />
        </>
      )}
    </div>
  );
}

/** Where to add it: in what one is in, in an alvéole (its id), or in a new one named after it. */
const HERE = 'here';
const NEW = { personal: 'new:personal', group: 'new:group' } as const;

const PICK = 'flex h-8 shrink-0 items-center gap-1.5 rounded-lg bg-ink/[0.06] px-3 text-[13px] font-medium ring-1 ring-ink/10 ring-inset hover:bg-ink/[0.1] disabled:opacity-60';

function Picker({ spaceId, onDone }: { spaceId?: Id; onDone(): void }) {
  const db = useDb();
  const types = useObjectTypes().byKey;
  const objects = useObjects(null);
  const goToSpace = useUi((s) => s.goToSpace);
  const [login, setLogin] = useState(githubLogin);
  const here = useHere();
  // Those already on screen: read again here, they would come a moment later, and a quick click would miss them.
  const { spaces } = here;
  const inside = here.inside && (!spaceId || spaceId === here.space?.id) ? here.inside : null;
  const [chosen, setChosen] = useState<string | null>(null);
  // Read each time: back from GitHub, the alvéoles come after this dialog.
  const target = chosen ?? (inside ? HERE : (spaceId ?? here.space?.id ?? NEW[here.door ?? 'personal']));
  const targetSpace = target === HERE ? here.space! : spaces.find((s) => s.id === target);
  const [creating, setCreating] = useState(false);
  const [repos, setRepos] = useState<RepoChoice[] | null>(null);
  const [search, setSearch] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const say = (e: unknown) => setError(e instanceof Error ? e.message : String(e));

  useEffect(() => {
    let alive = true;
    fetchMyRepositories().then(
      (r) => alive && setRepos(r),
      (e: unknown) => alive && say(e),
    );
    if (login === null) fetchLogin().then((l) => alive && setLogin(l), () => undefined);
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Where each repository already is.
  const placed = new Map<string, AlvObject>();
  for (const o of objects) {
    const ref = o.typeId === types.get('repository')?.id ? parseRepo(String(o.properties.repo ?? '')) : null;
    // In two of them, the one it would be added to counts.
    if (ref && placed.get(repoSlug(ref))?.spaceId !== targetSpace?.id) placed.set(repoSlug(ref), o);
  }

  const add = async (fullName: string) => {
    setBusy(fullName);
    setError(null);
    useGitHub.setState({ linking: true });
    try {
      const fresh = target === NEW.group ? 'group' : target === NEW.personal ? 'personal' : null;
      if (!fresh && !targetSpace) throw new Error('Cette alvéole n’existe plus : choisis où l’ajouter.');
      const space = targetSpace?.id ?? (await createSpace(db, fullName.split('/')[1] ?? fullName, fresh!));
      // A failure from here on is said in the new alvéole's settings, where it can be tried again.
      if (!targetSpace) setChosen(space);
      const { repositoryId } = await linkRepository(db, space, fullName, types);
      if (target === HERE && inside) await createRelation(db, repositoryId, inside.id, 'relation.belongs_to');
      else goToSpace(space);
      onDone();
    } catch (e) {
      say(e);
      setBusy(null);
    } finally {
      useGitHub.setState({ linking: false });
    }
  };

  /** It was added elsewhere: with its issues, pull requests and commits, it comes here. */
  const bring = async (repository: AlvObject, fullName: string) => {
    if (!targetSpace) return;
    setBusy(fullName);
    const moved = await moveTo(db, repository.id, targetSpace);
    if (moved && target === HERE && inside) await createRelation(db, repository.id, inside.id, 'relation.belongs_to');
    setBusy(null);
    if (!moved) return;
    if (target !== HERE) goToSpace(targetSpace.id);
    onDone();
  };

  const needle = search.trim().toLowerCase();
  const matches = (repos ?? []).filter((r) => r.fullName.toLowerCase().includes(needle) || r.description?.toLowerCase().includes(needle));

  return (
    <>
      <p className="flex items-center gap-2 text-[13px] text-ink-muted">
        Connecté à GitHub{login ? ` : ${login}` : ''}
        <button type="button" onClick={() => setGithubToken(null)} className="ml-auto text-ink-muted hover:text-danger">
          Déconnecter GitHub
        </button>
      </p>
      <Received onAnswered={() => fetchMyRepositories().then(setRepos, say)} />
      <label className="flex items-center gap-2 text-[13px] text-ink-muted">
        <span className="shrink-0">Ajouter dans</span>
        <select value={target} onChange={(e) => setChosen(e.target.value)} className="h-10 min-w-0 flex-1 rounded-xl bg-field px-2.5 text-ink ring-1 ring-line ring-inset">
          {inside && (
            <option value={HERE}>
              {here.space!.name} › {inside.title || 'Sans titre'}
            </option>
          )}
          {spaces.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
          <option value={NEW.group}>une nouvelle alvéole partagée, au nom du dépôt</option>
          <option value={NEW.personal}>une nouvelle alvéole personnelle, au nom du dépôt</option>
        </select>
      </label>

      {creating ? (
        <NewRepository
          busy={busy !== null}
          onCancel={() => setCreating(false)}
          onCreate={async (input) => {
            setBusy(input.name);
            setError(null);
            try {
              const fullName = await createRepository(input);
              setCreating(false);
              // From here the repository exists: list it, so a failed import can be tried again.
              setRepos((r) => [{ fullName, description: input.description || null, isPrivate: input.isPrivate, pushedAt: new Date().toISOString() }, ...(r ?? [])]);
              await add(fullName);
            } catch (e) {
              say(e);
              setBusy(null);
            }
          }}
        />
      ) : (
        <button type="button" onClick={() => setCreating(true)} className="glass-lite flex h-11 items-center gap-2 rounded-xl px-3.5 font-semibold transition-colors hover:!border-(--card-hover-border)">
          <Plus size={16} className="text-amber" /> Nouveau dépôt
        </button>
      )}
      {error && (
        <p className="text-[13px] text-danger" role="alert">
          {error}
        </p>
      )}

      {!creating && (
        <div>
          <label className="relative block">
            <Search size={15} className="absolute top-1/2 left-3 -translate-y-1/2 text-ink-faint" aria-hidden />
            <input className={`${FIELD} pl-9`} placeholder="Chercher parmi tes dépôts" aria-label="Chercher parmi tes dépôts" value={search} onChange={(e) => setSearch(e.target.value)} />
          </label>
          <ul className="mt-2 flex max-h-[38vh] flex-col gap-0.5 overflow-y-auto" aria-label="Tes dépôts">
            {repos === null && !error && (
              <li className="flex items-center gap-2 px-2 py-3 text-ink-muted">
                <LoaderCircle size={15} className="animate-spin" /> Lecture de tes dépôts…
              </li>
            )}
            {repos !== null && matches.length === 0 && <li className="px-2 py-3 text-ink-faint">{needle ? 'Aucun dépôt ne correspond.' : 'Aucun dépôt pour l’instant : crée le premier.'}</li>}
            {matches.map((r) => {
              const ref = parseRepo(r.fullName);
              const known = ref ? placed.get(repoSlug(ref)) : undefined;
              const at = spaces.find((s) => s.id === known?.spaceId);
              return (
                <li key={r.fullName} className="flex items-center gap-2 rounded-xl px-2 py-2 hover:bg-ink/[0.05]">
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-1.5">
                      <span className="truncate font-medium">{r.fullName}</span>
                      {r.isPrivate && <Lock size={12} className="shrink-0 text-ink-faint" aria-label="privé" />}
                    </span>
                    <span className="block truncate text-[12.5px] text-ink-faint">{at ? `Déjà dans ${at.name}` : (r.description ?? `Actif ${ago(r.pushedAt)}`)}</span>
                  </span>
                  {known && at && targetSpace && at.id !== targetSpace.id && (
                    <button type="button" disabled={busy !== null} aria-label={`Déplacer ${r.fullName} dans ${targetSpace.name}`} title={`Le déplacer dans ${targetSpace.name}`} onClick={() => void bring(known, r.fullName)} className={PICK}>
                      {busy === r.fullName && <LoaderCircle size={13} className="animate-spin" />} Déplacer ici
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={busy !== null || spaces.length === 0}
                    aria-label={`${at ? 'Ouvrir' : 'Ajouter'} ${r.fullName}`}
                    onClick={() => {
                      if (!at) return void add(r.fullName);
                      goToSpace(at.id);
                      onDone();
                    }}
                    className={PICK}
                  >
                    {busy === r.fullName && !at && <LoaderCircle size={13} className="animate-spin" />} {at ? 'Ouvrir' : 'Ajouter'}
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </>
  );
}

function NewRepository({ busy, onCreate, onCancel }: { busy: boolean; onCreate(input: { name: string; description: string; isPrivate: boolean }): void; onCancel(): void }) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [isPrivate, setPrivate] = useState(true);
  // GitHub keeps letters without accents, digits, dots, dashes and underscores.
  const slug = name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .replace(/[^\w.-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (slug) onCreate({ name: slug, description: description.trim(), isPrivate });
  };
  return (
    <form onSubmit={submit} className="glass-lite flex flex-col gap-2.5 rounded-2xl p-3.5">
      <input autoFocus className={FIELD} aria-label="Nom du dépôt" placeholder="Nom du dépôt" value={name} onChange={(e) => setName(e.target.value)} />
      {slug !== name.trim() && slug && <p className="text-[13px] text-ink-muted">Il s’appellera « {slug} » sur GitHub.</p>}
      <input className={FIELD} aria-label="Description du dépôt" placeholder="Description (facultative)" value={description} onChange={(e) => setDescription(e.target.value)} />
      <label className="flex items-center gap-2 text-[13px] text-ink-muted">
        <input type="checkbox" checked={isPrivate} onChange={(e) => setPrivate(e.target.checked)} className="accent-(--color-amber)" /> Privé : visible de toi et de ceux que tu invites sur GitHub
      </label>
      <div className="flex justify-end gap-2">
        <button type="button" onClick={onCancel} className="h-10 rounded-xl px-3 text-ink-muted hover:text-ink">
          Annuler
        </button>
        <button type="submit" disabled={!slug || busy} className="btn-amber h-10 rounded-xl px-3.5 font-semibold disabled:opacity-60">
          {busy ? 'Création…' : 'Créer et ajouter'}
        </button>
      </div>
    </form>
  );
}
