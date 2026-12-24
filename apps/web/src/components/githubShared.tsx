import type { Id } from '@alvea/model';
import { KeyRound } from 'lucide-react';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { create } from 'zustand';
import { githubSignInReady } from '../data/account';
import { githubToken, onGithubTokenChange, setGithubToken } from '../data/github';
import { useUi } from '../state/ui';

/** What the GitHub panels and dialogs share: their state, their token, their looks. */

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
export const useGitHub = create<GitHubState>(() => ({ token: Boolean(githubToken()), editToken: false, linking: false, busy: {}, error: {}, message: {} }));

onGithubTokenChange(() => useGitHub.setState({ token: Boolean(githubToken()) }));

const relative = new Intl.RelativeTimeFormat('fr', { numeric: 'auto' });
export function ago(iso: unknown): string {
  if (typeof iso !== 'string') return 'jamais';
  const minutes = Math.round((Date.parse(iso) - Date.now()) / 60000);
  if (Math.abs(minutes) < 60) return relative.format(minutes, 'minute');
  if (Math.abs(minutes) < 60 * 24) return relative.format(Math.round(minutes / 60), 'hour');
  return relative.format(Math.round(minutes / 1440), 'day');
}

export const FIELD = 'h-10 w-full min-w-0 rounded-xl bg-field px-3.5 ring-1 ring-line outline-none ring-inset placeholder:text-ink-faint focus:ring-2 focus:ring-amber';

const subscribeOnline = (notify: () => void) => {
  window.addEventListener('online', notify);
  window.addEventListener('offline', notify);
  return () => {
    window.removeEventListener('online', notify);
    window.removeEventListener('offline', notify);
  };
};
export const useOnline = () => useSyncExternalStore(subscribeOnline, () => navigator.onLine);

export const CHIP =
  'inline-flex h-9 items-center gap-1.5 rounded-xl bg-ink/[0.06] px-3 font-medium ring-1 ring-ink/10 ring-inset transition-colors hover:bg-ink/[0.1] disabled:opacity-60';
export const AREA = 'w-full resize-none rounded-xl bg-field px-3 py-2.5 ring-1 ring-ink/12 ring-inset placeholder:text-ink-faint focus:ring-2 focus:ring-amber/50 focus:outline-none';

export const clip = (text: string, max = 60) => (text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text);

export function FormButtons({ submit, disabled, onCancel }: { submit: string; disabled: boolean; onCancel: () => void }) {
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

/** A token is needed for private repositories, and to act on GitHub. It stays on this device. */
export function TokenSetting({ hint = 'Dépôts privés et actions sur GitHub : il faut un jeton.' }: { hint?: string }) {
  const saved = useGitHub((s) => s.token);
  const [editing, setEditing] = useState(() => useGitHub.getState().editToken);
  const [value, setValue] = useState('');
  useEffect(() => useGitHub.setState({ editToken: false }), []);
  const save = setGithubToken;

  if (!editing) {
    return (
      <p className="mt-3 flex flex-wrap items-center gap-x-2 text-[13px] text-ink-muted">
        <KeyRound size={14} aria-hidden />
        {saved ? 'Un jeton est enregistré sur cet appareil.' : hint}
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

export function AddTokenLink({ spaceId }: { spaceId: Id }) {
  const setSpaceDialog = useUi((s) => s.setSpaceDialog);
  return (
    <button
      type="button"
      onClick={() => {
        useGitHub.setState({ editToken: true });
        setSpaceDialog({ mode: 'settings', id: spaceId });
      }}
      className="font-medium text-amber-strong hover:underline"
    >
      Ajouter un jeton
    </button>
  );
}

/** Whether « Se connecter avec GitHub » can work here (Supabase set up for it, network). null: not known yet. */
export function useGitHubSignIn(): boolean | null {
  const [ready, setReady] = useState<boolean | null>(null);
  useEffect(() => {
    let alive = true;
    void githubSignInReady().then((r) => alive && setReady(r));
    return () => {
      alive = false;
    };
  }, []);
  return ready;
}

export function TokenHint({ spaceId }: { spaceId: Id }) {
  const ready = useGitHubSignIn();
  const setSpaceDialog = useUi((s) => s.setSpaceDialog);
  return (
    <p className="text-[13px] text-ink-muted">
      {ready ? 'Pour agir sur GitHub depuis Alvéa, connecte ton compte une fois. ' : 'Pour agir sur GitHub depuis Alvéa, il faut un jeton qui peut écrire. '}
      {ready ? (
        <button type="button" onClick={() => setSpaceDialog({ mode: 'github', spaceId })} className="font-medium text-amber-strong hover:underline">
          Connecter GitHub
        </button>
      ) : (
        <AddTokenLink spaceId={spaceId} />
      )}
    </p>
  );
}
