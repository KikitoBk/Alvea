import { FORMS, INVITE_PARAM, PLACE_TYPE, inviteCodeFrom, inviteLink, isPlace, placesAround, type AlvObject, type Destination, type FormKey, type Id, type Space, type SpaceKind } from '@alvea/model';
import { Check, Copy, FileText, FolderInput, ListChecks, LogOut, Shapes, Trash, UserPlus, UsersRound, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { accountsEnabled, joinWithCode, useAccount } from '../data/account';
import { asOne, say } from '../data/acts';
import { useDb, useInviteCode, useMembers, useObjects, useObjectTypes, useSpaces } from '../data/hooks';
import { eraseSpace } from '../data/move';
import { turnSpace } from '../data/placeMoves';
import { DOOR_NAMES, useHere, type Here } from '../data/places';
import { createInvite, createObject, createSpace, patchObject, removeMember, renameSpace, revokeInvite, setForm, setSpaceKind } from '../data/repo';
import { currentUserId } from '../data/user';
import { GitHubSection } from './GitHub';
import { FileStorage } from './GitHubFiles';
import { GitHubProjects } from './GitHubProjects';
import { trash } from './Trash';
import { useUi } from '../state/ui';
import { TypeIcon } from './ui';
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
  const title = dialog.mode === 'create' ? 'Nouvelle alvéole' : dialog.mode === 'join' ? 'Rejoindre une alvéole' : dialog.mode === 'github' ? 'Dépôts GitHub' : null;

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
            <CreatePlace wanted={dialog.kind} within={dialog.within} onDone={close} />
          </Shell>
        ) : dialog.mode === 'join' ? (
          <Shell title="Rejoindre une alvéole" onClose={close}>
            <JoinSpace initialCode={dialog.code} onDone={close} />
          </Shell>
        ) : dialog.mode === 'github' ? (
          <Shell title="Dépôts GitHub" onClose={close}>
            <GitHubProjects spaceId={dialog.spaceId} onDone={close} />
          </Shell>
        ) : (
          <PlaceSettings key={dialog.id} id={dialog.id} onClose={close} />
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

const KINDS: Record<SpaceKind, { label: string; hint: string }> = {
  personal: { label: DOOR_NAMES.personal, hint: 'pour toi' },
  group: { label: DOOR_NAMES.group, hint: 'avec d’autres' },
};

function KindChoice({ value, onChange }: { value: SpaceKind; onChange(kind: SpaceKind): void }) {
  return (
    <div role="radiogroup" aria-label="Pour qui" className="grid grid-cols-2 gap-1 rounded-2xl bg-well p-1">
      {(['personal', 'group'] as const).map((kind) => (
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

interface Spot {
  key: string;
  label: string;
  to: Destination;
}
/** Where a new alvéole can go: where one is, what is around, or by itself, mine or shared. */
function spotsOf({ spaces, space, inside, places }: Here): Spot[] {
  const out: Spot[] = [];
  const put = (s: Space, parentId: Id | null, label: string) => {
    if (!out.some((x) => x.key === (parentId ?? s.id))) out.push({ key: parentId ?? s.id, label, to: { spaceId: s.id, parentId } });
  };
  if (space) {
    if (inside)
      for (const id of [inside.id, ...placesAround(places, inside.id).reverse()]) {
        const o = places.objects.get(id)!;
        // A repository holds what GitHub says.
        if (o.typeId !== 'type.repository') put(space, id, o.title || 'Sans titre');
      }
    put(space, null, space.name);
  }
  // One's only alvéole is the door itself: what is mine goes in it.
  const mine = spaces.filter((s) => s.kind === 'personal');
  if (mine.length === 1) put(mine[0]!, null, mine[0]!.name);
  else out.push({ key: 'personal', label: DOOR_NAMES.personal, to: { alone: 'personal' } });
  out.push({ key: 'group', label: `${DOOR_NAMES.group}, avec ses propres membres`, to: { alone: 'group' } });
  return out;
}

/** What it is for (decision 0052): how it opens, and what one makes in it first. It can hold anything all the same. */
function FormChoice({ value, onChange }: { value: FormKey; onChange(form: FormKey): void }) {
  return (
    <div role="radiogroup" aria-label="Type d’alvéole" className="grid grid-cols-2 gap-1.5">
      {FORMS.map((f) => (
        <button
          key={f.key}
          type="button"
          role="radio"
          aria-checked={value === f.key}
          title={f.more}
          onClick={() => onChange(f.key)}
          className={`flex h-11 min-w-0 items-center gap-2.5 rounded-xl px-3 text-left ring-1 transition-colors ring-inset ${value === f.key ? 'ui-active ring-transparent' : 'text-ink-muted ring-line hover:bg-ink/[0.05] hover:text-ink'}`}
        >
          <TypeIcon name={f.icon ?? 'hexagon'} size={17} />
          <span className="min-w-0 text-[14px] leading-[1.15] font-medium">{f.name}</span>
        </button>
      ))}
    </div>
  );
}

/** A new alvéole: a name, what it is for, and where it goes, which is where one is (decision 0045). */
function CreatePlace({ wanted, within, onDone }: { wanted?: SpaceKind; within?: Id; onDone(): void }) {
  const db = useDb();
  const here = useHere();
  const types = useObjectTypes();
  const { goToSpace, enter } = useUi.getState();
  const [name, setName] = useState('');
  const [form, setChosen] = useState<FormKey>('free');
  const spots = useMemo(() => spotsOf(here), [here]);
  const kind = wanted ?? here.door;
  const [picked, setPicked] = useState<string | null>(null);
  const spot = spots.find((s) => s.key === picked) ?? (within ? spots.find((s) => 'spaceId' in s.to && s.to.spaceId === within && s.to.parentId === null) : undefined) ?? (kind ? spots.find((s) => 'alone' in s.to && s.to.alone === kind) : undefined) ?? spots[0]!;
  const { to } = spot;
  const shared = 'spaceId' in to && here.spaces.find((s) => s.id === to.spaceId)?.kind === 'group' ? spot.label : null;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const title = name.trim();
    if (!title) return;
    // For everything: what one puts in it decides, as long as nobody says (tabs.ts).
    const said = form === 'free' ? undefined : form;
    if ('alone' in to) goToSpace(await createSpace(db, title, to.alone, said));
    else {
      const type = types.byId.get(PLACE_TYPE);
      if (!type) return;
      const id = await asOne(`création de «\u00a0${title}\u00a0»`, async () => {
        const made = await createObject(db, { spaceId: to.spaceId, type, title, within: to.parentId ?? undefined });
        if (said) await setForm(db, { spaceId: to.spaceId, placeId: made }, said);
        return made;
      });
      enter({ id, spaceId: to.spaceId });
    }
    onDone();
  };

  return (
    <form onSubmit={submit} className="flex flex-col gap-3">
      <input className={FIELD} autoFocus required placeholder="Nom de l’alvéole" value={name} onChange={(e) => setName(e.target.value)} />
      <FormChoice value={form} onChange={setChosen} />
      <p className="-mt-1 px-1 text-[13px] text-ink-faint">{FORMS.find((f) => f.key === form)!.more}. Elle pourra contenir autre chose, et changer de type.</p>
      <label className="flex items-center gap-3 px-1 text-ink-muted">
        Dans
        <select aria-label="Dans" value={spot.key} onChange={(e) => setPicked(e.target.value)} className="h-10 min-w-0 flex-1 rounded-xl bg-field px-2.5 text-ink ring-1 ring-line outline-none ring-inset focus:ring-2 focus:ring-amber">
          {spots.map((s) => (
            <option key={s.key} value={s.key}>
              {s.label}
            </option>
          ))}
        </select>
      </label>
      {(shared || ('alone' in to && to.alone === 'group')) && <p className="px-1 text-[13px] text-ink-faint">{shared ? `Mêmes membres que « ${shared} ».` : 'Tu pourras y inviter du monde.'}</p>}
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

/** The settings of any alvéole, by itself or in another: the same window (decision 0045). */
function PlaceSettings({ id, onClose }: { id: Id; onClose(): void }) {
  const here = useHere();
  const space = here.spaces.find((s) => s.id === id);
  const object = here.places.objects.get(id);
  if (space) return <SpaceSettings space={space} onClose={onClose} />;
  return object && !object.deletedAt ? <InnerSettings here={here} object={object} onClose={onClose} /> : null;
}

function FormSection({ spaceId, placeId }: { spaceId: Id; placeId: Id | null }) {
  const db = useDb();
  const form = useHere().form(placeId ?? spaceId);
  return (
    <section>
      <h3 className="mb-2 text-[13px] font-semibold text-ink-muted">Type d’alvéole</h3>
      <FormChoice value={form.key} onChange={(key) => void setForm(db, { spaceId, placeId }, key)} />
      <p className="mt-2 text-[13px] text-ink-faint">Comment elle s’ouvre, et ce qu’on y crée d’abord. Rien de ce qu’elle contient ne change.</p>
    </section>
  );
}

/** One that is in another: who sees that one sees it. */
function InnerSettings({ here, object, onClose }: { here: Here; object: AlvObject; onClose(): void }) {
  const db = useDb();
  const type = useObjectTypes().of(object);
  const members = useMembers(object.spaceId);
  const space = here.spaces.find((s) => s.id === object.spaceId);
  const { setMovingPlace, setTypeDialog, openPage, select, enter, goToSpace } = useUi.getState();
  const run = (action: () => void) => () => {
    onClose();
    action();
  };
  if (!space) return null;
  const others = members.filter((m) => m.userId !== currentUserId());
  const remove = async () => {
    onClose();
    const parent = here.places.objects.get(here.places.parents.get(object.id) ?? '');
    const within = here.inside && [here.inside.id, ...placesAround(here.places, here.inside.id)].includes(object.id);
    await trash(db, object);
    // One was in it: back in what held it.
    if (!within) return;
    if (parent && isPlace(parent)) enter(parent);
    else goToSpace(space.id);
  };
  return (
    <Shell title={<NameField name={object.title} onRename={(title) => void patchObject(db, object.id, { title }, type)} fixed={type?.key === 'repository'} />} onClose={onClose}>
      <div className="flex flex-col gap-5">
        {object.typeId === PLACE_TYPE && <FormSection spaceId={space.id} placeId={object.id} />}
        <section>
          <h3 className="mb-2 text-[13px] font-semibold text-ink-muted">Qui y a accès</h3>
          <p>{others.length === 0 ? (space.kind === 'group' ? `Les membres de ${space.name} : pour l’instant, personne d’autre que toi.` : 'Personne d’autre que toi.') : `Les membres de ${space.name} : ${['toi', ...others.map((m) => m.name ?? 'quelqu’un')].join(', ')}.`}</p>
          <div className="mt-2.5 flex flex-wrap gap-2">
            {space.kind === 'group' && (
              <button type="button" onClick={() => useUi.getState().setSpaceDialog({ mode: 'settings', id: space.id })} className={PLAIN}>
                <UsersRound size={15} /> Membres de {space.name}
              </button>
            )}
            <button type="button" onClick={run(() => setMovingPlace({ id: object.id, to: { alone: 'group' } }))} className={PLAIN}>
              <UserPlus size={15} /> Lui donner ses propres membres
            </button>
          </div>
        </section>
        <section>
          <h3 className="mb-2 text-[13px] font-semibold text-ink-muted">Où vont les images et les fichiers</h3>
          <FileStorage spaceId={space.id} placeId={object.id} />
        </section>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={run(() => select(object.id))} className={PLAIN}>
            <ListChecks size={15} /> Statut, dates, relations
          </button>
          <button type="button" onClick={run(() => openPage(object.id))} className={PLAIN}>
            <FileText size={15} /> Page de présentation
          </button>
          <button type="button" onClick={run(() => setTypeDialog({ spaceId: object.spaceId }))} className={PLAIN}>
            <Shapes size={15} /> Types et propriétés
          </button>
          <button type="button" onClick={run(() => setMovingPlace({ id: object.id }))} className={PLAIN}>
            <FolderInput size={15} /> Déplacer…
          </button>
        </div>
        <div className="border-t border-line pt-4">
          <button type="button" onClick={() => void remove()} className="flex h-10 items-center gap-2 rounded-xl px-3 text-[13.5px] text-ink-muted hover:bg-danger/10 hover:text-danger">
            <Trash size={15} /> Mettre à la corbeille
          </button>
        </div>
      </div>
    </Shell>
  );
}

function SpaceSettings({ space, onClose }: { space: Space; onClose(): void }) {
  const db = useDb();
  const members = useMembers(space.id);
  const goToSpace = useUi((s) => s.goToSpace);
  const me = currentUserId();
  const mine = members.find((m) => m.userId === me);
  // Nobody in it: one left it, and it stayed on this device. It is still one's to handle.
  const isOwner = mine?.role === 'owner' || members.length === 0;
  const alone = !members.some((m) => m.userId !== me);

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
    <Shell title={<NameField name={space.name} onRename={(name) => void renameSpace(db, space.id, name)} />} onClose={onClose}>
      <div className="flex flex-col gap-5">
        <KindChoice value={space.kind} onChange={(kind) => void turnSpace(db, space, kind)} />
        <FormSection spaceId={space.id} placeId={null} />

        <section>
          <h3 className="mb-2 text-[13px] font-semibold text-ink-muted">Qui y a accès</h3>
          <ul className="flex flex-col gap-1">
            {members.map((m) => (
              <li key={m.id} className="flex items-center gap-3 rounded-xl px-3 py-2 hover:bg-ink/[0.05]">
                <span className="grid size-8 shrink-0 place-items-center rounded-full bg-ink/[0.08] font-semibold">{(m.name ?? (m.userId === me ? 'Toi' : '?')).charAt(0)}</span>
                <span className="min-w-0 flex-1 truncate">
                  {m.userId === me ? (m.name ? `${m.name} (toi)` : 'Toi') : (m.name ?? 'Nom en attente de synchro')}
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
function NameField({ name: given, onRename, fixed = false }: { name: string; onRename(name: string): void; /** GitHub names it. */ fixed?: boolean }) {
  const { draft, change, leave, cancel } = useDraft(given, (name) => (name.trim() && name.trim() !== given ? onRename(name.trim()) : false));
  return (
    <input
      aria-label="Nom de l’alvéole"
      readOnly={fixed}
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
