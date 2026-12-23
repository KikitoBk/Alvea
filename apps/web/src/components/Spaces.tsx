import { INVITE_PARAM, inviteCodeFrom, inviteLink, type Space } from '@alvea/model';
import { Check, Copy, FolderInput, LogOut, Shapes, Trash, UserPlus, X } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { accountsEnabled, joinWithCode, useAccount } from '../data/account';
import { say } from '../data/acts';
import { useDb, useInviteCode, useMembers, useObjects, useObjectTypes, useSpaces } from '../data/hooks';
import { eraseSpace } from '../data/move';
import { turnSpace } from '../data/placeMoves';
import { useHere } from '../data/places';
import { createInvite, createObject, createRelation, createSpace, removeMember, renameSpace, revokeInvite, setSpaceKind } from '../data/repo';
import { currentUserId } from '../data/user';
import { GitHubSection } from './GitHub';
import { GitHubProjects } from './GitHubProjects';
import { useUi, type PlaceKind } from '../state/ui';
import { useDraft } from './useDraft';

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
    window.history.replaceState(window.history.state, '', url);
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
            <CreatePlace wanted={dialog.kind} onDone={close} />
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

const KINDS: Record<PlaceKind, { label: string; hint: string }> = {
  project: { label: 'Projet', hint: 'pages, tâches, fichiers' },
  collection: { label: 'Liste', hint: 'films, jeux, livres…' },
  personal: { label: 'Perso', hint: 'pour toi' },
  group: { label: 'Groupe', hint: 'à partager' },
};

function KindChoice<K extends PlaceKind>({ value, kinds, onChange }: { value: K; kinds: readonly K[]; onChange(kind: K): void }) {
  return (
    <div role="radiogroup" aria-label="Genre d’alvéole" className="grid grid-cols-2 gap-1 rounded-2xl bg-well p-1">
      {kinds.map((kind) => (
        <button
          key={kind}
          type="button"
          role="radio"
          aria-checked={value === kind}
          onClick={() => onChange(kind)}
          className={`flex flex-col items-center rounded-xl py-2 transition-colors ${value === kind ? 'ui-active' : 'text-ink-muted hover:text-ink'}`}
        >
          <span className="font-semibold">{KINDS[kind].label}</span>
          <span className="text-[12px] opacity-75">{KINDS[kind].hint}</span>
        </button>
      ))}
    </div>
  );
}
const SPACE_KINDS = ['personal', 'group'] as const;

/** A new alvéole: a project or a list where one is, or one that stands by itself, with its own members (decision 0038). */
function CreatePlace({ wanted, onDone }: { wanted?: PlaceKind; onDone(): void }) {
  const db = useDb();
  const here = useHere();
  const types = useObjectTypes();
  const { goToSpace, enter } = useUi.getState();
  const [name, setName] = useState('');
  const [kind, setKind] = useState<PlaceKind>(wanted ?? (here.space ? 'project' : (here.door ?? 'personal')));
  const [library, setLibrary] = useState(false);
  const within = kind === 'project' || kind === 'collection';

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const title = name.trim();
    if (!title) return;
    if (within) {
      const type = types.byKey.get(kind);
      const spaceId = here.space?.id;
      if (!type || !spaceId) return;
      const id = await createObject(db, { spaceId, type, title });
      if (here.inside) await createRelation(db, id, here.inside.id, 'relation.belongs_to');
      onDone();
      enter({ id, spaceId });
      return;
    }
    goToSpace(await createSpace(db, title, kind, library));
    onDone();
  };

  return (
    <form onSubmit={submit} className="flex flex-col gap-3">
      <input className={FIELD} autoFocus required placeholder="Nom de l’alvéole" value={name} onChange={(e) => setName(e.target.value)} />
      <KindChoice value={kind} kinds={here.space ? (['project', 'collection', ...SPACE_KINDS] as const) : SPACE_KINDS} onChange={setKind} />
      {within ? (
        <p className="px-1 text-ink-muted">
          Dans {here.name}{here.space?.kind === 'group' ? ', avec les mêmes membres.' : '.'}
        </p>
      ) : (
        <label className="flex items-start gap-2.5 px-1 py-1">
          <input type="checkbox" className="mt-0.5 size-4 accent-amber" checked={library} onChange={(e) => setLibrary(e.target.checked)} />
          <span>
            Médiathèque
            <span className="block text-[13px] text-ink-muted">Avec les vues Jeux, Films et séries, Animes et mangas, Livres, Vidéos, Liens et Listes.</span>
          </span>
        </label>
      )}
      <button type="submit" className="btn-amber mt-1 h-11 rounded-xl font-semibold">
        Créer l’alvéole
      </button>
      <button type="button" onClick={() => useUi.getState().setSpaceDialog({ mode: 'github', spaceId: here.space?.id })} className="self-center rounded-lg px-2 py-1 text-[13px] text-ink-muted hover:text-ink">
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

const PLAIN = 'flex h-10 items-center gap-2 rounded-xl px-3.5 font-medium text-ink-muted ring-1 ring-line transition-colors ring-inset hover:bg-ink/[0.06] hover:text-ink';

function SpaceSettings({ spaceId, onClose }: { spaceId: string; onClose(): void }) {
  const db = useDb();
  const space = useSpaces().find((s) => s.id === spaceId);
  const members = useMembers(spaceId);
  const goToSpace = useUi((s) => s.goToSpace);
  const me = currentUserId();
  const mine = members.find((m) => m.userId === me);
  // Nobody in it: one left it, and it stayed on this device. It is still one's to handle.
  const isOwner = mine?.role === 'owner' || members.length === 0;
  const alone = !members.some((m) => m.userId !== me);

  if (!space) return null;

  const leave = async () => {
    if (!mine) return;
    const others = members.filter((m) => m.userId !== me);
    const lastOwner = isOwner && !others.some((m) => m.role === 'owner');
    const question =
      lastOwner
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
        <KindChoice value={space.kind} kinds={SPACE_KINDS} onChange={(kind) => void turnSpace(db, space, kind)} />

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

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => {
              onClose();
              useUi.getState().setTypeDialog({ spaceId: space.id });
            }}
            className={PLAIN}
          >
            <Shapes size={15} /> Types et propriétés
          </button>
          <button
            type="button"
            onClick={() => {
              onClose();
              useUi.getState().setMovingPlace({ id: space.id });
            }}
            className={PLAIN}
          >
            <FolderInput size={15} /> Déplacer…
          </button>
        </div>

        <div className="flex flex-col items-start gap-1 border-t border-line pt-4">
          {!alone && mine && (
            <button type="button" onClick={leave} className="flex h-10 items-center gap-2 rounded-xl px-3 text-[13.5px] text-ink-muted hover:bg-ink/[0.07] hover:text-danger">
              <LogOut size={15} /> Quitter l’alvéole
            </button>
          )}
          {isOwner && <DeleteSpace space={space} alone={alone} onDone={onClose} />}
        </div>
      </div>
    </Shell>
  );
}

/** For good, after saying what goes with it. */
function DeleteSpace({ space, alone, onDone }: { space: Space; alone: boolean; onDone(): void }) {
  const db = useDb();
  const count = useObjects(space.id).length;
  const last = useSpaces().length < 2;
  const goToSpace = useUi((s) => s.goToSpace);
  const [asked, setAsked] = useState(false);
  const [busy, setBusy] = useState(false);
  if (!asked)
    return (
      <button type="button" onClick={() => setAsked(true)} className="flex h-10 items-center gap-2 rounded-xl px-3 text-[13.5px] text-ink-muted hover:bg-danger/10 hover:text-danger">
        <Trash size={15} /> Supprimer l’alvéole…
      </button>
    );
  if (last) return <p className="px-3 py-2 text-ink-muted">C’est ta seule alvéole : crées-en une autre avant de supprimer celle-ci.</p>;
  const erase = async () => {
    setBusy(true);
    await eraseSpace(db, space.id);
    goToSpace(null);
    useUi.getState().select(null);
    onDone();
    say(`${space.name} est supprimée.`);
  };
  return (
    <div className="w-full rounded-2xl bg-danger/10 p-4" role="group" aria-label="Supprimer l’alvéole">
      <p className="font-semibold">Supprimer {space.name} pour de bon ?</p>
      <p className="mt-0.5 text-[13.5px] text-ink-muted">
        {count === 0 ? 'Elle est vide.' : `${count > 1 ? `Ses ${count} éléments partent` : 'Son élément part'} avec elle, sans passer par la corbeille. Pour en garder, déplace-les d’abord, ou fais une sauvegarde.`}
        {!alone && ' Elle disparaît aussi pour les autres membres.'}
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" autoFocus disabled={busy} onClick={() => setAsked(false)} className="h-9 rounded-xl px-3 font-medium ring-1 ring-line ring-inset hover:bg-ink/[0.07]">
          Garder
        </button>
        {count > 0 && (
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              onDone();
              useUi.getState().setBackupOpen(true);
            }}
            className="h-9 rounded-xl px-3 font-medium ring-1 ring-line ring-inset hover:bg-ink/[0.07]"
          >
            Sauvegarder d’abord
          </button>
        )}
        <button type="button" disabled={busy} onClick={() => void erase()} className="h-9 rounded-xl bg-danger/15 px-3 font-semibold text-danger ring-1 ring-danger/30 ring-inset hover:bg-danger/25">
          {busy ? 'Suppression…' : 'Supprimer'}
        </button>
      </div>
    </div>
  );
}

/** The title, editable in place. */
function NameField({ space }: { space: Space }) {
  const db = useDb();
  const { draft, change, leave, cancel } = useDraft(space.name, (name) => (name.trim() && name.trim() !== space.name ? void renameSpace(db, space.id, name) : false));
  return (
    <input
      aria-label="Nom de l’alvéole"
      value={draft}
      onChange={(e) => change(e.target.value)}
      onBlur={leave}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur();
        // The dialog closes with it.
        if (e.key === 'Escape') cancel();
      }}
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
    try {
      await navigator.clipboard.writeText(link);
    } catch {
      return; // Refused by the browser: the link is still there to select.
    }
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
