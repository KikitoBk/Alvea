import { parseLogin, parseRepo, planAccess, repoSlug, type AccessRow, type AlvObject, type ReceivedInvitation, type RepoAccess, type RepoRef, type RepoRole } from '@alvea/model';
import { LoaderCircle, UserPlus, X } from 'lucide-react';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { useAccount } from '../data/account';
import { answerInvitation, cancelInvitation, fetchAccess, fetchLogin, fetchReceivedInvitations, githubLogin, inviteToRepository, removeCollaborator } from '../data/github';
import { useDb, useMembers, useMembershipCount, type Member } from '../data/hooks';
import { logRepositoryAccess, setMemberGitHub, shareMyGitHub } from '../data/repo';
import { currentUserId } from '../data/user';
import { FIELD, TokenHint, useGitHub, useOnline } from './githubShared';

/**
 * Connected to GitHub, my name there reaches the other members of my shared
 * alvéoles, so they can invite me without asking. Again when someone joins.
 */
export function useShareMyGitHub() {
  const db = useDb();
  const token = useGitHub((s) => s.token);
  const online = useOnline();
  const signedIn = useAccount((s) => s.mode === 'account');
  const people = useMembershipCount();
  useEffect(() => {
    if (!token || !signedIn || people < 2) return;
    const known = githubLogin();
    if (known) void shareMyGitHub(db, known);
    else if (online) fetchLogin().then((login) => shareMyGitHub(db, login), () => undefined);
  }, [db, token, online, signedIn, people]);
}

const SMALL = 'inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg bg-ink/[0.06] px-3 text-[13px] font-medium ring-1 ring-ink/10 ring-inset hover:bg-ink/[0.1] disabled:opacity-60';

const ROLES: Record<RepoRole, string> = { pull: 'peut lire', push: 'peut écrire', admin: 'administre' };

function describe(row: AccessRow, isOrg: boolean): string {
  switch (row.state) {
    case 'owner':
      return 'propriétaire du dépôt';
    case 'access':
      return isOrg && row.role ? ROLES[row.role] : 'a accès';
    case 'invited':
      return 'invitation envoyée';
    case 'expired':
      return 'invitation expirée';
    case 'none':
      return 'pas dans le dépôt';
    case 'unknown':
      return 'GitHub pas encore relié';
  }
}

/** Who can work in a repository: the members of the alvéole first, each a click away from an invitation. */
export function RepositoryAccess({ repository }: { repository: AlvObject }) {
  const token = useGitHub((s) => s.token);
  const repo = parseRepo(String(repository.properties.repo ?? ''));
  if (!repo) return null;
  if (!token) return <TokenHint spaceId={repository.spaceId} />;
  return <Access key={repoSlug(repo)} repository={repository} repo={repo} />;
}

function Access({ repository, repo }: { repository: AlvObject; repo: RepoRef }) {
  const db = useDb();
  const online = useOnline();
  const me = currentUserId();
  const members = useMembers(repository.spaceId);
  const [access, setAccess] = useState<RepoAccess | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [role, setRole] = useState<RepoRole>('push');
  const [myLogin, setMyLogin] = useState(githubLogin);
  const say = (e: unknown) => setError(e instanceof Error ? e.message : String(e));

  const load = useCallback(() => fetchAccess(repo).then(setAccess), [repo.owner, repo.name]);
  useEffect(() => {
    if (!online) return;
    load().catch(say);
    if (githubLogin() === null) fetchLogin().then(setMyLogin, () => undefined);
  }, [load, online]);

  /** Runs one change of access, then shows what GitHub says now. */
  const run = async (key: string, work: () => Promise<void>) => {
    setBusy(key);
    setError(null);
    try {
      await work();
    } catch (e) {
      say(e);
    }
    // Even after a refusal: part of the work may have gone through.
    await load().catch(() => undefined);
    setBusy(null);
  };

  const invite = async (login: string, expired: number | null = null) => {
    await inviteToRepository(repo, login, access?.isOrg ? role : null, expired);
    await logRepositoryAccess(db, repository.id, 'invited', login);
  };

  if (!access)
    return error ? (
      <p className="text-[13px] text-danger" role="alert">
        {error}
      </p>
    ) : (
      <p className="flex items-center gap-2 text-[13px] text-ink-muted">
        {online ? <LoaderCircle size={14} className="animate-spin" /> : null} {online ? 'Lecture des accès…' : 'Les accès s’afficheront avec le réseau.'}
      </p>
    );

  const rows = planAccess(
    access,
    members.map((m) => ({ userId: m.userId, name: m.name, github: m.github ?? (m.userId === me ? myLogin : null) })),
  );
  const missing = rows.filter((r) => r.userId && (r.state === 'none' || r.state === 'expired'));

  return (
    <div className="flex flex-col gap-2" data-testid="github-access">
      <Received repo={repo} onAnswered={() => void load().catch(say)} />
      <ul className="flex flex-col gap-0.5">
        {rows.map((r) => (
          <Person
            key={r.key}
            row={r}
            isMe={r.userId === me}
            isOrg={access.isOrg}
            canManage={access.canManage}
            busy={busy}
            onInvite={() => void run(r.key, () => invite(r.login!, r.state === 'expired' ? r.invitationId : null))}
            onRemove={() => {
              const who = r.name ?? r.login!;
              if (r.state === 'access' && !window.confirm(`Retirer ${who} du dépôt ${repo.owner}/${repo.name} ?`)) return;
              void run(r.key, async () => {
                if (r.state === 'access') await removeCollaborator(repo, r.login!);
                else if (r.invitationId !== null) await cancelInvitation(repo, r.invitationId, r.login!);
                await logRepositoryAccess(db, repository.id, 'removed', r.login!);
              });
            }}
            onName={(login) =>
              void run(r.key, async () => {
                const member = members.find((m: Member) => m.userId === r.userId)!;
                await invite(login);
                // Kept only once GitHub has accepted the name.
                await setMemberGitHub(db, repository.spaceId, member.userId, member.name ?? login, login);
              })
            }
          />
        ))}
      </ul>
      {error && (
        <p className="text-[13px] text-danger" role="alert">
          {error}
        </p>
      )}
      {access.canManage ? (
        <>
          {access.isOrg && (
            <label className="flex items-center gap-2 text-[13px] text-ink-muted">
              <span className="shrink-0">Les personnes invitées pourront</span>
              <select aria-label="Droits des personnes invitées" value={role} onChange={(e) => setRole(e.target.value as RepoRole)} className="h-8 min-w-0 flex-1 rounded-lg bg-field px-2 text-ink ring-1 ring-ink/12 ring-inset">
                <option value="pull">lire</option>
                <option value="push">écrire</option>
                <option value="admin">administrer</option>
              </select>
            </label>
          )}
          {missing.length > 1 && (
            <button
              type="button"
              disabled={busy !== null}
              className="btn-amber inline-flex h-9 items-center justify-center gap-1.5 rounded-xl px-3.5 font-semibold disabled:opacity-60"
              onClick={() =>
                void run('all', async () => {
                  for (const r of missing) await invite(r.login!, r.state === 'expired' ? r.invitationId : null);
                })
              }
            >
              <UserPlus size={14} /> Inviter les {missing.length} absents
            </button>
          )}
          <NameForm label="Inviter quelqu’un d’autre" placeholder="Nom GitHub d’une autre personne" busy={busy !== null} onSubmit={(login) => void run('other', () => invite(login))} />
        </>
      ) : (
        <p className="text-[13px] text-ink-faint">Seul un administrateur du dépôt peut y inviter.</p>
      )}
    </div>
  );
}

function Person({
  row,
  isMe,
  isOrg,
  canManage,
  busy,
  onInvite,
  onRemove,
  onName,
}: {
  row: AccessRow;
  isMe: boolean;
  isOrg: boolean;
  canManage: boolean;
  busy: string | null;
  onInvite(): void;
  onRemove(): void;
  onName(login: string): void;
}) {
  const [naming, setNaming] = useState(false);
  const name = row.name ?? row.login ?? 'Membre';
  const working = busy === row.key || (busy === 'all' && row.userId !== null && (row.state === 'none' || row.state === 'expired'));
  const removable = canManage && !isMe && (row.state === 'access' || row.state === 'invited');
  return (
    <li className="py-1">
      <div className="flex items-center gap-2">
        <span className="min-w-0 flex-1">
          <span className="block truncate font-medium">
            {name}
            {isMe && ' (toi)'}
          </span>
          <span className="block truncate text-[12.5px] text-ink-faint">
            {row.login && row.name ? `${row.login}, ` : ''}
            {describe(row, isOrg)}
          </span>
        </span>
        {working && <LoaderCircle size={14} className="shrink-0 animate-spin" aria-label="En cours" />}
        {canManage && (row.state === 'none' || row.state === 'expired') && (
          <button type="button" disabled={busy !== null} aria-label={`Inviter ${name}`} onClick={onInvite} className={SMALL}>
            <UserPlus size={13} /> {row.state === 'expired' ? 'Réinviter' : 'Inviter'}
          </button>
        )}
        {canManage && row.state === 'unknown' && !isMe && !naming && (
          <button type="button" aria-label={`Donner le nom GitHub de ${name}`} onClick={() => setNaming(true)} className={SMALL}>
            Donner son nom
          </button>
        )}
        {removable && (
          <button
            type="button"
            disabled={busy !== null}
            aria-label={row.state === 'access' ? `Retirer ${name} du dépôt` : `Annuler l’invitation de ${name}`}
            title={row.state === 'access' ? 'Retirer du dépôt' : 'Annuler l’invitation'}
            onClick={onRemove}
            className="shrink-0 rounded-full p-1.5 text-ink-faint hover:bg-ink/[0.08] hover:text-danger"
          >
            <X size={14} />
          </button>
        )}
      </div>
      {naming && row.state === 'unknown' && (
        <div className="mt-1.5">
          <p className="mb-1.5 text-[12.5px] text-ink-faint">Son nom apparaîtra tout seul dès que GitHub sera relié dans son Alvéa. Tu peux aussi le donner toi-même.</p>
          <NameForm label={`Nom GitHub de ${name}`} placeholder="Son nom GitHub" busy={busy !== null} onSubmit={onName} />
        </div>
      )}
    </li>
  );
}

function NameForm({ label, placeholder, busy, onSubmit }: { label: string; placeholder: string; busy: boolean; onSubmit(login: string): void }) {
  const [text, setText] = useState('');
  const login = parseLogin(text);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!login) return;
    onSubmit(login);
    setText('');
  };
  return (
    <form onSubmit={submit} className="flex flex-col gap-1">
      <div className="flex gap-2">
        <input className={FIELD} aria-label={label} placeholder={placeholder} autoCapitalize="none" autoCorrect="off" value={text} onChange={(e) => setText(e.target.value)} />
        <button type="submit" disabled={!login || busy} className={SMALL.replace('h-8', 'h-10')}>
          Inviter
        </button>
      </div>
      {text.trim() !== '' && !login && <p className="text-[12.5px] text-danger">Ce n’est pas un nom GitHub : il va sans espace ni accent, et ce n’est pas un e-mail.</p>}
    </form>
  );
}

/** Invitations I received on GitHub, answered from here. With `repo`, only the one for it. */
export function Received({ repo, onAnswered }: { repo?: RepoRef; onAnswered?(): void }) {
  const online = useOnline();
  const [list, setList] = useState<ReceivedInvitation[]>([]);
  const [busy, setBusy] = useState<number | null>(null);
  const [failed, setFailed] = useState<{ id: number; message: string } | null>(null);
  useEffect(() => {
    // Extra: some tokens cannot read them, and nothing is said then.
    if (online) fetchReceivedInvitations().then(setList, () => undefined);
  }, [online]);

  const answer = async (i: ReceivedInvitation, accept: boolean) => {
    setBusy(i.id);
    setFailed(null);
    try {
      await answerInvitation(i.id, accept);
      setList((l) => l.filter((x) => x.id !== i.id));
      onAnswered?.();
    } catch (e) {
      setFailed({ id: i.id, message: e instanceof Error ? e.message : String(e) });
    }
    setBusy(null);
  };

  const shown = repo ? list.filter((i) => i.repo.toLowerCase() === repoSlug(repo)) : list;
  if (shown.length === 0) return null;
  return (
    <ul className="flex flex-col gap-2" aria-label="Invitations reçues">
      {shown.map((i) => (
        <li key={i.id} className="glass-lite rounded-xl px-3 py-2.5">
          <p>
            <span className="font-medium">{i.from || 'Quelqu’un'}</span> t’invite dans <span className="font-medium">{i.repo}</span>
          </p>
          <div className="mt-2 flex items-center gap-2">
            <button type="button" disabled={busy !== null} aria-label={`Accepter l’invitation dans ${i.repo}`} onClick={() => void answer(i, true)} className="btn-amber h-8 rounded-lg px-3 text-[13px] font-semibold disabled:opacity-60">
              {busy === i.id ? 'Un instant…' : 'Accepter'}
            </button>
            <button type="button" disabled={busy !== null} aria-label={`Refuser l’invitation dans ${i.repo}`} onClick={() => void answer(i, false)} className="h-8 rounded-lg px-3 text-[13px] text-ink-muted hover:text-ink">
              Refuser
            </button>
          </div>
          {failed?.id === i.id && (
            <p className="mt-1.5 text-[13px] text-danger" role="alert">
              {failed.message}{' '}
              {i.url && (
                <a href={i.url} target="_blank" rel="noreferrer" className="font-medium underline underline-offset-2">
                  Ouvrir l’invitation
                </a>
              )}
            </p>
          )}
        </li>
      ))}
    </ul>
  );
}
