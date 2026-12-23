import { syncProblem, type SyncProblem } from '@alvea/model';
import { useStatus } from '@powersync/react';
import { Cloud, CloudAlert, CloudCheck, CloudOff, LoaderCircle, LogOut, RefreshCw, X } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import type { Session } from '@supabase/supabase-js';
import {
  adoptDevice,
  hasLocalContent,
  pendingChanges,
  sendAgain,
  signIn,
  signOut,
  useAccount,
} from '../data/account';
import { keepAllDesigns } from '../data/designs';
import { unsentFiles } from '../data/files';
import { useDb, useProfileNames } from '../data/hooks';
import { setMyName } from '../data/repo';
import { currentUserId } from '../data/user';
import { GitHubSignInButton } from './GitHubProjects';
import { useDraft } from './useDraft';

/** What keeps this device from sending, then from receiving: two servers, two causes. Without network, nothing is wrong. */
function useProblems(): SyncProblem[] {
  const blocked = useAccount((s) => s.blocked);
  const status = useStatus();
  const [online, setOnline] = useState(navigator.onLine);
  useEffect(() => {
    const look = () => setOnline(navigator.onLine);
    window.addEventListener('online', look);
    window.addEventListener('offline', look);
    return () => {
      window.removeEventListener('online', look);
      window.removeEventListener('offline', look);
    };
  }, []);
  if (!online) return [];
  return [blocked ?? status.uploadError?.message, status.downloadError?.message].flatMap((m) => (m ? [syncProblem(m)] : []));
}

/** In one word and one sentence: is what is on this device also on the account? */
export function useSyncState(): { kind: 'disabled' | 'local' | 'expired' | 'refused' | 'problem' | 'offline' | 'busy' | 'synced'; label: string } {
  const mode = useAccount((s) => s.mode);
  const rejected = useAccount((s) => s.rejected);
  const status = useStatus();
  const problem = useProblems().length > 0;
  const flow = status.dataFlowStatus;
  if (mode === 'disabled') return { kind: 'disabled', label: 'Sur cet appareil seulement' };
  if (mode === 'local') return { kind: 'local', label: 'Se connecter pour synchroniser' };
  if (mode === 'expired') return { kind: 'expired', label: 'Session expirée : se reconnecter' };
  if (rejected) return { kind: 'refused', label: 'Une modification a été refusée par le serveur' };
  if (problem) return { kind: 'problem', label: 'La synchro ne passe pas : voir pourquoi' };
  if (!status.connected && !status.connecting) return { kind: 'offline', label: 'Hors ligne : les modifications attendent le réseau' };
  if (flow.uploading || flow.downloading || status.connecting) return { kind: 'busy', label: 'Synchronisation…' };
  return { kind: 'synced', label: 'Synchronisé' };
}

const SYNC_LOOKS = {
  local: { icon: Cloud, tone: 'text-ink-faint' },
  expired: { icon: CloudAlert, tone: 'text-warning' },
  refused: { icon: CloudAlert, tone: 'text-danger' },
  problem: { icon: CloudAlert, tone: 'text-warning' },
  offline: { icon: CloudOff, tone: 'text-ink-muted' },
  busy: { icon: RefreshCw, tone: 'text-ink-muted' },
  synced: { icon: CloudCheck, tone: 'text-success' },
};

/**
 * Sync state at a glance, in the lens bar. Opens the account dialog.
 * Hidden when no backend is configured.
 */
export function SyncBadge() {
  const mode = useAccount((s) => s.mode);
  const open = useAccount((s) => s.setDialogOpen);
  const { kind, label } = useSyncState();
  if (kind === 'disabled') return null;
  const { icon: Icon, tone } = SYNC_LOOKS[kind];

  return (
    <button
      type="button"
      onClick={() => open(true)}
      title={label}
      aria-label={label}
      data-testid="sync-badge"
      data-mode={mode}
      // On a phone, only when something is wrong: the bell takes its place, the account is in the menu.
      className={`grid size-10 shrink-0 place-items-center rounded-full transition-colors hover:bg-ink/[0.07] ${kind === 'expired' || kind === 'refused' || kind === 'problem' ? '' : 'max-sm:hidden'} ${tone}`}
    >
      <Icon size={18} className={kind === 'busy' ? 'animate-spin [animation-duration:2s]' : ''} />
    </button>
  );
}

type Step = { kind: 'form' } | { kind: 'choose'; session: Session } | { kind: 'working'; label: string };

/** Sign in, create an account, choose what happens to this device's data, sign out. */
export function AccountDialog() {
  const open = useAccount((s) => s.dialogOpen);
  const setOpen = useAccount((s) => s.setDialogOpen);
  const mode = useAccount((s) => s.mode);
  const [step, setStep] = useState<Step>({ kind: 'form' });

  useEffect(() => {
    if (!open) return;
    // Back from GitHub on a device with its own data: straight to the question.
    const { arriving } = useAccount.getState();
    setStep(arriving ? { kind: 'choose', session: arriving } : { kind: 'form' });
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, setOpen]);

  if (!open || mode === 'disabled') return null;

  return (
    <div className="scrim fixed inset-0 z-50 grid place-items-start justify-center px-4 pt-[14vh]" onMouseDown={() => setOpen(false)}>
      <section
        role="dialog"
        aria-label="Compte"
        onMouseDown={(e) => e.stopPropagation()}
        className="glass-strong animate-pop w-full max-w-[440px] rounded-[22px] p-6"
      >
        <header className="mb-5 flex items-start justify-between gap-4">
          <h2 className="font-display text-[26px] leading-tight font-bold">
            {mode === 'account' ? 'Ton compte' : step.kind === 'choose' ? 'Et les données de cet appareil ?' : 'Synchroniser Alvéa'}
          </h2>
          <button type="button" onClick={() => setOpen(false)} aria-label="Fermer" className="rounded-full p-1.5 text-ink-muted hover:bg-ink/[0.07]">
            <X size={18} />
          </button>
        </header>

        {step.kind === 'working' ? (
          <p className="flex items-center gap-2.5 py-6 text-ink-muted">
            <LoaderCircle size={18} className="animate-spin" /> {step.label}
          </p>
        ) : mode === 'account' ? (
          <AccountSummary onWorking={(label) => setStep({ kind: 'working', label })} />
        ) : step.kind === 'choose' ? (
          <ChooseLocalData session={step.session} onWorking={(label) => setStep({ kind: 'working', label })} />
        ) : (
          <SignInForm onChoose={(session) => setStep({ kind: 'choose', session })} onWorking={(label) => setStep({ kind: 'working', label })} />
        )}
      </section>
    </div>
  );
}

function SignInForm({ onChoose, onWorking }: { onChoose(session: Session): void; onWorking(label: string): void }) {
  const db = useDb();
  const mode = useAccount((s) => s.mode);
  const setOpen = useAccount((s) => s.setDialogOpen);
  const [creating, setCreating] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const result = await signIn(db, email.trim(), password, creating);
      if (result.kind === 'ready') return setOpen(false);
      // Nothing on this device to keep: take the account's data directly.
      if (!(await hasLocalContent(db))) {
        onWorking('Récupération de ton compte…');
        await adoptDevice(db, result.session.user.id, false);
        return setOpen(false);
      }
      onChoose(result.session);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const field = 'h-11 w-full rounded-xl bg-field px-3.5 ring-1 ring-line outline-none ring-inset placeholder:text-ink-faint focus:ring-2 focus:ring-amber';
  return (
    <form onSubmit={submit} className="flex flex-col gap-3">
      <p className="mb-1 text-ink-muted">
        {mode === 'expired'
          ? 'Ta session a expiré. Reconnecte-toi : tes modifications sont gardées sur cet appareil et partiront ensuite.'
          : 'Retrouve tes alvéoles sur tous tes appareils et partage-les. Sans compte, tout reste sur cet appareil.'}
      </p>
      <input className={field} type="email" autoComplete="email" required placeholder="E-mail" value={email} onChange={(e) => setEmail(e.target.value)} />
      <input
        className={field}
        type="password"
        autoComplete={creating ? 'new-password' : 'current-password'}
        required
        minLength={6}
        placeholder="Mot de passe"
        value={password}
        onChange={(e) => setPassword(e.target.value)}
      />
      {error && <p className="text-[13px] text-danger" role="alert">{error}</p>}
      <button type="submit" disabled={busy} className="btn-amber mt-1 h-11 rounded-xl font-semibold disabled:opacity-60">
        {busy ? 'Un instant…' : creating ? 'Créer le compte' : 'Se connecter'}
      </button>
      <button type="button" onClick={() => setCreating((c) => !c)} className="self-center rounded-lg px-2 py-1 text-[13px] text-ink-muted hover:text-ink">
        {creating ? "J'ai déjà un compte" : 'Créer un compte'}
      </button>
      <GitHubSignInButton label="Continuer avec GitHub" />
    </form>
  );
}

function ChooseLocalData({ session, onWorking }: { session: Session; onWorking(label: string): void }) {
  const db = useDb();
  const setOpen = useAccount((s) => s.setDialogOpen);
  const [error, setError] = useState<string | null>(null);

  const choose = async (keep: boolean) => {
    if (!keep && !window.confirm('Effacer les données de cet appareil et ne garder que celles du compte ?')) return;
    onWorking(keep ? 'Envoi de tes alvéoles vers le compte…' : 'Récupération de ton compte…');
    try {
      await adoptDevice(db, session.user.id, keep);
      setOpen(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const option = 'glass-lite flex flex-col items-start gap-1 rounded-2xl p-4 text-left transition-colors hover:!border-(--card-hover-border)';
  return (
    <div className="flex flex-col gap-3">
      <p className="mb-1 text-ink-muted">Connecté en tant que {session.user.email}. Cet appareil a déjà des alvéoles.</p>
      <button type="button" className={option} onClick={() => choose(true)}>
        <span className="font-semibold">Les ajouter à mon compte</span>
        <span className="text-[13px] text-ink-muted">Pour le premier appareil : elles seront envoyées et retrouvées partout.</span>
      </button>
      <button type="button" className={option} onClick={() => choose(false)}>
        <span className="font-semibold">Ne garder que celles du compte</span>
        <span className="text-[13px] text-ink-muted">Cet appareil est vidé, puis reçoit les alvéoles du compte.</span>
      </button>
      {error && <p className="text-[13px] text-danger" role="alert">{error}</p>}
    </div>
  );
}

function AccountSummary({ onWorking }: { onWorking(label: string): void }) {
  const db = useDb();
  const email = useAccount((s) => s.email);
  const rejected = useAccount((s) => s.rejected);
  const setOpen = useAccount((s) => s.setDialogOpen);
  const status = useStatus();
  const [pending, setPending] = useState<number | null>(null);
  const problems = useProblems();
  const [resend, setResend] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    const tick = () => void pendingChanges(db).then((n) => alive && setPending(n));
    tick();
    const timer = window.setInterval(tick, 1500);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, [db]);

  const out = async () => {
    const n = await pendingChanges(db);
    const warning =
      n > 0
        ? `${n} modification${n > 1 ? 's' : ''} n'${n > 1 ? 'ont' : 'a'} pas encore été envoyée${n > 1 ? 's' : ''} et ser${n > 1 ? 'ont' : 'a'} perdue${n > 1 ? 's' : ''}. Se déconnecter quand même ?`
        : 'Se déconnecter ? Cet appareil oubliera les données du compte (elles restent sur le serveur).';
    await keepAllDesigns(db);
    const files = await unsentFiles(db);
    const lost = files > 0 ? `\n\n${files > 1 ? `${files} fichiers ne sont` : '1 fichier n’est'} que sur cet appareil et ser${files > 1 ? 'ont effacés' : 'a effacé'}.` : '';
    if (!window.confirm(warning + lost)) return;
    onWorking('Déconnexion…');
    await signOut(db);
    setOpen(false);
  };

  const last = status.lastSyncedAt;
  return (
    <div className="flex flex-col gap-4">
      <MyName />
      <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 rounded-2xl bg-well p-4">
        <dt className="text-ink-faint">Compte</dt>
        <dd className="truncate">{email ?? '…'}</dd>
        <dt className="text-ink-faint">Serveur</dt>
        <dd>{status.connected ? 'Connecté' : status.connecting ? 'Connexion…' : 'Hors ligne'}</dd>
        <dt className="text-ink-faint">En attente</dt>
        <dd>{pending === null ? '…' : pending === 0 ? 'Rien' : `${pending} modification${pending > 1 ? 's' : ''}`}</dd>
        <dt className="text-ink-faint">Dernière synchro</dt>
        <dd>{last ? last.toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' }) : 'Pas encore'}</dd>
      </dl>
      {rejected && (
        <p className="rounded-xl bg-danger/10 p-3 text-[13px] text-danger" role="alert">
          Le serveur a refusé une modification : {rejected}
        </p>
      )}
      {rejected && (
        <button
          type="button"
          disabled={resend === 'Envoi…'}
          onClick={() => {
            setResend('Envoi…');
            void sendAgain(db).then(
              (n) => setResend(n === 0 ? 'Le serveur a tout ce qui est sur cet appareil.' : `${n} élément${n > 1 ? 's' : ''} toujours refusé${n > 1 ? 's' : ''} : ${n > 1 ? 'ils restent' : 'il reste'} sur cet appareil.`),
              (e: unknown) => setResend(syncProblem(String((e as { message?: string })?.message ?? e)).text),
            );
          }}
          className="flex h-11 items-center justify-center rounded-xl font-medium ring-1 ring-line ring-inset hover:bg-ink/[0.07]"
        >
          Renvoyer ce que le serveur n’a pas
        </button>
      )}
      {resend && <p className="text-[13px] text-ink-muted" role="status">{resend}</p>}
      {problems.map((problem) => (
        <div key={problem.text} className="rounded-xl bg-warning/10 p-3 text-[13px]" role="alert" data-testid="sync-problem">
          <p>{problem.text}</p>
          {problem.detail && <p className="mt-1.5 text-[12px] break-words text-ink-faint select-text">{problem.detail}</p>}
        </div>
      ))}
      <button type="button" onClick={out} className="flex h-11 items-center justify-center gap-2 rounded-xl ring-1 ring-line ring-inset hover:bg-ink/[0.07]">
        <LogOut size={16} /> Se déconnecter
      </button>
    </div>
  );
}

/** The name others see in shared alvéoles and their history. */
function MyName() {
  const db = useDb();
  const saved = useProfileNames().get(currentUserId()) ?? '';
  const { draft, change, leave, cancel } = useDraft(saved, (name) => (name.trim() && name.trim() !== saved ? void setMyName(db, name) : false));
  return (
    <label className="flex flex-col gap-1.5">
      <span className="text-[13px] text-ink-muted">Ton nom, tel que les membres de tes alvéoles le voient</span>
      <input
        value={draft}
        placeholder="Ton nom"
        onChange={(e) => change(e.target.value)}
        onBlur={leave}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur();
          if (e.key === 'Escape') cancel();
        }}
        className="h-11 w-full rounded-xl bg-field px-3.5 ring-1 ring-line outline-none ring-inset placeholder:text-ink-faint focus:ring-2 focus:ring-amber"
      />
    </label>
  );
}
