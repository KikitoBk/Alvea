import { INVITE_PARAM, inviteCodeFrom, inviteLink, type Space } from '@alvea/model';
import { Check, Copy, LogOut, Shapes, UserPlus, X } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { accountsEnabled, joinWithCode, useAccount } from '../data/account';
import { useDb, useInviteCode, useMembers, useSpaces } from '../data/hooks';
import { createInvite, createSpace, removeMember, renameSpace, revokeInvite, setSpaceKind } from '../data/repo';
import { currentUserId } from '../data/user';
import { GitHubSection } from './GitHub';
import { GitHubProjects } from './GitHubProjects';
import { useUi } from '../state/ui';

/** Where a pending invitation waits while the person signs in. */
const PENDING_KEY = 'alvea.invite';

/**
 * Picks up an invitation link (…/Alvea/?rejoindre=CODE): the code is kept for
 * the session, removed from the address bar, and the join dialog opens — at
 * once if signed in, after signing in otherwise.
 */
export function useInviteFromLink() {
  const mode = useAccount((s) => s.mode);
  const accountOpen = useAccount((s) => s.dialogOpen);
  const setSpaceDialog = useUi((s) => s.setSpaceDialog);

  useEffect(() => {
    const url = new URL(window.location.href);
    const code = url.searchParams.get(INVITE_PARAM);
    if (!code) return;
    sessionStorage.setItem(PENDING_KEY, code);
    url.searchParams.delete(INVITE_PARAM);
    window.history.replaceState(null, '', url);
  }, []);

  useEffect(() => {
    const code = sessionStorage.getItem(PENDING_KEY);
    if (code && !accountOpen) setSpaceDialog({ mode: 'join', code });
  }, [mode, accountOpen, setSpaceDialog]);
}

export function SpaceDialog() {
  const dialog = useUi((s) => s.spaceDialog);
  const close = () => useUi.getState().setSpaceDialog(null);

  useEffect(() => {
    if (!dialog) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [dialog]);

  if (!dialog) return null;
  const title = dialog.mode === 'create' ? 'Nouvelle alvéole' : dialog.mode === 'join' ? 'Rejoindre une alvéole' : dialog.mode === 'github' ? 'Projets GitHub' : null;

  return (
    <div className="scrim fixed inset-0 z-50 grid grid-cols-[minmax(0,460px)] place-items-start justify-center overflow-y-auto px-4 py-[10vh]" onMouseDown={close}>
      <section
        role="dialog"
        aria-label={title ?? 'Réglages de l’alvéole'}
        onMouseDown={(e) => e.stopPropagation()}
        className="glass-strong animate-pop w-full max-w-[460px] rounded-[22px] p-6"
      >
        {dialog.mode === 'create' ? (
          <Shell title="Nouvelle alvéole" onClose={close}>
            <CreateSpace onDone={close} />
          </Shell>
        ) : dialog.mode === 'join' ? (
          <Shell title="Rejoindre une alvéole" onClose={close}>
            <JoinSpace initialCode={dialog.code} onDone={close} />
          </Shell>
        ) : dialog.mode === 'github' ? (
          <Shell title="Projets GitHub" onClose={close}>
            <GitHubProjects spaceId={dialog.spaceId} onDone={close} />
          </Shell>
        ) : (
          <SpaceSettings spaceId={dialog.spaceId} onClose={close} />
        )}
      </section>
    </div>
  );
}

function Shell({ title, onClose, children }: { title: ReactNode; onClose(): void; children: ReactNode }) {
  return (
    <>
      <header className="mb-5 flex items-start justify-between gap-4">
        <h2 className="font-display min-w-0 text-[26px] leading-tight font-bold">{title}</h2>
        <button type="button" onClick={onClose} aria-label="Fermer" className="rounded-full p-1.5 text-ink-muted hover:bg-ink/[0.07]">
          <X size={18} />
        </button>
      </header>
      {children}
    </>
  );
}

const FIELD = 'h-11 w-full rounded-xl bg-field px-3.5 ring-1 ring-line outline-none ring-inset placeholder:text-ink-faint focus:ring-2 focus:ring-amber';

function KindChoice({ value, onChange }: { value: Space['kind']; onChange(kind: Space['kind']): void }) {
  const options: Array<{ kind: Space['kind']; label: string; hint: string }> = [
    { kind: 'personal', label: 'Perso', hint: 'pour toi' },
    { kind: 'group', label: 'Groupe', hint: 'à partager' },
  ];
  return (
    <div role="radiogroup" aria-label="Genre d’alvéole" className="grid grid-cols-2 gap-1 rounded-2xl bg-well p-1">
      {options.map((o) => (
        <button
          key={o.kind}
          type="button"
          role="radio"
          aria-checked={value === o.kind}
          onClick={() => onChange(o.kind)}
          className={`flex flex-col items-center rounded-xl py-2 transition-colors ${value === o.kind ? 'ui-active' : 'text-ink-muted hover:text-ink'}`}
        >
          <span className="font-semibold">{o.label}</span>
          <span className="text-[12px] opacity-75">{o.hint}</span>
        </button>
      ))}
    </div>
  );
}

function CreateSpace({ onDone }: { onDone(): void }) {
  const db = useDb();
  const goToSpace = useUi((s) => s.goToSpace);
  const [name, setName] = useState('');
  const [kind, setKind] = useState<Space['kind']>('personal');
  const [library, setLibrary] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    const id = await createSpace(db, name, kind, library);
    goToSpace(id);
    onDone();
  };

  return (
    <form onSubmit={submit} className="flex flex-col gap-3">
      <input className={FIELD} autoFocus required placeholder="Nom de l’alvéole" value={name} onChange={(e) => setName(e.target.value)} />
      <KindChoice value={kind} onChange={setKind} />
      <label className="flex items-start gap-2.5 px-1 py-1">
        <input type="checkbox" className="mt-0.5 size-4 accent-amber" checked={library} onChange={(e) => setLibrary(e.target.checked)} />
        <span>
          Médiathèque
          <span className="block text-[13px] text-ink-muted">Avec les vues Jeux, Films et séries, Animes et mangas, Livres, Vidéos, Liens et Listes.</span>
        </span>
      </label>
      <button type="submit" className="btn-amber mt-1 h-11 rounded-xl font-semibold">
        Créer l’alvéole
      </button>
      <button type="button" onClick={() => useUi.getState().setSpaceDialog({ mode: 'github' })} className="self-center rounded-lg px-2 py-1 text-[13px] text-ink-muted hover:text-ink">
        Partir d’un dépôt GitHub
      </button>
    </form>
  );
}

function JoinSpace({ initialCode, onDone }: { initialCode?: string; onDone(): void }) {
  const mode = useAccount((s) => s.mode);
  const openAccount = useAccount((s) => s.setDialogOpen);
  const goToSpace = useUi((s) => s.goToSpace);
  const spaces = useSpaces();
  const [input, setInput] = useState(initialCode ?? '');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [joined, setJoined] = useState<string | null>(null);

  // The alvéole arrives by sync a moment after joining: open it then.
  useEffect(() => {
    if (joined && spaces.some((s) => s.id === joined)) {
      sessionStorage.removeItem(PENDING_KEY);
      goToSpace(joined);
      onDone();
    }
  }, [joined, spaces, goToSpace, onDone]);

  if (!accountsEnabled) return <p className="text-ink-muted">Cette installation d’Alvéa n’a pas de serveur : rien à rejoindre.</p>;

  if (mode !== 'account') {
    return (
      <div className="flex flex-col gap-3">
        <p className="text-ink-muted">Rejoindre une alvéole demande un compte. Connecte-toi ou crée-le : l’invitation t’attendra.</p>
        <button
          type="button"
          className="btn-amber h-11 rounded-xl font-semibold"
          onClick={() => {
            const code = inviteCodeFrom(input);
            if (code) sessionStorage.setItem(PENDING_KEY, code);
            useUi.getState().setSpaceDialog(null);
            openAccount(true);
          }}
        >
          Se connecter
        </button>
      </div>
    );
  }

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const code = inviteCodeFrom(input);
    if (!code) return setError('Colle le lien d’invitation reçu, ou son code.');
    setBusy(true);
    setError(null);
    try {
      setJoined(await joinWithCode(code));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="flex flex-col gap-3">
      <p className="text-ink-muted">Colle le lien d’invitation qu’on t’a envoyé, ou son code.</p>
      <input className={FIELD} autoFocus placeholder="Lien ou code d’invitation" value={input} onChange={(e) => setInput(e.target.value)} />
      {error && (
        <p className="text-[13px] text-danger" role="alert">
          {error}
        </p>
      )}
      <button type="submit" disabled={busy} className="btn-amber mt-1 h-11 rounded-xl font-semibold disabled:opacity-60">
        {joined ? 'Arrivée de l’alvéole…' : busy ? 'Un instant…' : 'Rejoindre'}
      </button>
      <button
        type="button"
        className="self-center rounded-lg px-2 py-1 text-[13px] text-ink-muted hover:text-ink"
        onClick={() => {
          sessionStorage.removeItem(PENDING_KEY);
          onDone();
        }}
      >
        Ignorer cette invitation
      </button>
    </form>
  );
}

function SpaceSettings({ spaceId, onClose }: { spaceId: string; onClose(): void }) {
  const db = useDb();
  const space = useSpaces().find((s) => s.id === spaceId);
  const members = useMembers(spaceId);
  const goToSpace = useUi((s) => s.goToSpace);
  const me = currentUserId();
  const mine = members.find((m) => m.userId === me);
  const isOwner = mine?.role === 'owner';

  if (!space) return null;

  const leave = async () => {
    if (!mine) return;
    const others = members.filter((m) => m.userId !== me);
    const lastOwner = isOwner && !others.some((m) => m.role === 'owner');
    const question =
      others.length === 0
        ? 'Quitter cette alvéole ? Tu en es le seul membre : plus personne n’y aura accès.'
        : lastOwner
          ? 'Quitter cette alvéole ? Tu en es le seul propriétaire : plus personne ne pourra y inviter.'
          : 'Quitter cette alvéole ? Elle disparaîtra de tes appareils.';
    if (!window.confirm(question)) return;
    await removeMember(db, mine.id);
    goToSpace(null);
    onClose();
  };

  return (
    <Shell title={<NameField space={space} />} onClose={onClose}>
      <div className="flex flex-col gap-5">
        <KindChoice value={space.kind} onChange={(kind) => void setSpaceKind(db, space.id, kind)} />

        <section>
          <h3 className="mb-2 text-[13px] font-semibold text-ink-muted">Membres</h3>
          <ul className="flex flex-col gap-1">
            {members.map((m) => (
              <li key={m.id} className="flex items-center gap-3 rounded-xl px-3 py-2 hover:bg-ink/[0.05]">
                <span className="grid size-8 shrink-0 place-items-center rounded-full bg-ink/[0.08] font-semibold">{(m.name ?? (m.userId === me ? 'Toi' : '?')).charAt(0)}</span>
                <span className="min-w-0 flex-1 truncate">
                  {m.userId === me ? `${m.name ?? 'Toi'} (toi)` : (m.name ?? 'Nom en attente de synchro')}
                </span>
                {m.role === 'owner' && <span className="text-[12px] text-ink-faint">propriétaire</span>}
                {isOwner && m.userId !== me && (
                  <button
                    type="button"
                    aria-label={`Retirer ${m.name ?? 'ce membre'}`}
                    title="Retirer de l’alvéole"
                    className="rounded-full p-1 text-ink-faint hover:bg-ink/[0.08] hover:text-danger"
                    onClick={() => {
                      if (window.confirm(`Retirer ${m.name ?? 'ce membre'} de l’alvéole ?`)) void removeMember(db, m.id);
                    }}
                  >
                    <X size={15} />
                  </button>
                )}
              </li>
            ))}
          </ul>
        </section>

        <Invite space={space} canManage={isOwner} />

        <GitHubSection spaceId={space.id} />

        <button
          type="button"
          onClick={() => {
            onClose();
            useUi.getState().setTypeDialog({ spaceId: space.id });
          }}
          className="flex h-10 items-center gap-2 self-start rounded-xl px-3.5 font-medium text-ink-muted ring-1 ring-line transition-colors ring-inset hover:bg-ink/[0.06] hover:text-ink"
        >
          <Shapes size={15} /> Types et propriétés
        </button>

        <button type="button" onClick={leave} className="flex h-10 items-center justify-center gap-2 self-start rounded-xl px-3 text-[13px] text-ink-muted hover:bg-ink/[0.07] hover:text-danger">
          <LogOut size={15} /> Quitter l’alvéole
        </button>
      </div>
    </Shell>
  );
}

/** The title, editable in place. */
function NameField({ space }: { space: Space }) {
  const db = useDb();
  const [value, setValue] = useState(space.name);
  useEffect(() => setValue(space.name), [space.name]);
  const save = () => {
    if (value.trim() && value.trim() !== space.name) void renameSpace(db, space.id, value);
    else setValue(space.name);
  };
  return (
    <input
      aria-label="Nom de l’alvéole"
      value={value}
      onChange={(e) => setValue(e.target.value)}
      onBlur={save}
      onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
      className="font-display -mx-2 w-full min-w-0 rounded-lg bg-transparent px-2 text-[26px] font-bold outline-none hover:bg-ink/[0.05] focus:bg-ink/[0.07]"
    />
  );
}

function Invite({ space, canManage }: { space: Space; canManage: boolean }) {
  const db = useDb();
  const mode = useAccount((s) => s.mode);
  const openAccount = useAccount((s) => s.setDialogOpen);
  const code = useInviteCode(space.id);
  const [copied, setCopied] = useState(false);
  const timer = useRef<number | undefined>(undefined);

  if (!accountsEnabled) return null;
  if (mode !== 'account') {
    return (
      <section className="rounded-2xl bg-well p-4">
        <p className="mb-3 text-ink-muted">Pour partager cette alvéole, connecte-toi : elle sera envoyée sur ton compte, puis tu pourras inviter.</p>
        <button
          type="button"
          className="btn-amber h-10 rounded-xl px-4 font-semibold"
          onClick={() => {
            useUi.getState().setSpaceDialog(null);
            openAccount(true);
          }}
        >
          Se connecter
        </button>
      </section>
    );
  }

  const link = code ? inviteLink(window.location.href, code) : null;
  const copy = async () => {
    if (!link) return;
    await navigator.clipboard.writeText(link);
    setCopied(true);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setCopied(false), 1800);
  };

  return (
    <section className="rounded-2xl bg-well p-4">
      <h3 className="mb-1 font-semibold">Inviter quelqu’un</h3>
      {link ? (
        <>
          <p className="mb-3 text-[13px] text-ink-muted">Envoie ce lien. Il donne accès à l’alvéole à toute personne qui l’ouvre avec un compte, jusqu’à ce que tu le révoques.</p>
          <div className="flex gap-2">
            <input readOnly value={link} aria-label="Lien d’invitation" onFocus={(e) => e.target.select()} className={`${FIELD} h-10 text-[13px]`} />
            <button type="button" onClick={copy} className="btn-amber flex h-10 shrink-0 items-center gap-1.5 rounded-xl px-3.5 font-semibold">
              {copied ? <Check size={15} /> : <Copy size={15} />} {copied ? 'Copié' : 'Copier'}
            </button>
          </div>
          {canManage && (
            <button
              type="button"
              className="mt-2 rounded-lg px-1 py-1 text-[13px] text-ink-muted hover:text-danger"
              onClick={() => {
                if (window.confirm('Révoquer ce lien ? Il ne permettra plus d’entrer. Les membres actuels restent.')) void revokeInvite(db, code!);
              }}
            >
              Révoquer le lien
            </button>
          )}
        </>
      ) : canManage ? (
        <>
          <p className="mb-3 text-[13px] text-ink-muted">Crée un lien à envoyer : la personne l’ouvre, se connecte et entre dans l’alvéole.</p>
          <button
            type="button"
            className="btn-amber flex h-10 items-center gap-2 rounded-xl px-4 font-semibold"
            onClick={async () => {
              await createInvite(db, space.id);
              if (space.kind === 'personal') await setSpaceKind(db, space.id, 'group');
            }}
          >
            <UserPlus size={16} /> Créer un lien d’invitation
          </button>
        </>
      ) : (
        <p className="text-[13px] text-ink-muted">Seuls les propriétaires de l’alvéole peuvent inviter.</p>
      )}
    </section>
  );
}
