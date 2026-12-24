import type { Id } from '@alvea/model';
import { ArrowUpRight, Copy, LoaderCircle, RefreshCw, X } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { useAccount } from '../data/account';
import { useDb, useSpaces } from '../data/hooks';
import { connectMal, connectSteam, connectTmdb, disconnect, signInSteam, STEAM_HIDDEN, syncAccount, useMediaAccounts, type AccountName } from '../data/mediaAccounts';
import { secretsPage, services, useServices } from '../data/relay';
import { useUi } from '../state/ui';
import { ago, CHIP, FIELD } from './githubShared';

/** Steam, MyAnimeList and TMDB: each optional, each in one step. */
export default function MediaAccounts({ defaultSpaceId }: { defaultSpaceId: Id | null }) {
  const close = () => {
    useMediaAccounts.setState({ returned: false });
    useUi.getState().setAccountsOpen(false);
  };
  const signedIn = useAccount((s) => s.mode === 'account');
  const openAccount = useAccount((s) => s.setDialogOpen);
  const on = useServices();
  const spaces = useSpaces();
  // The one chosen before leaving for a service, or where another account already goes.
  const before = useMediaAccounts((s) => s.chosen ?? s.steam?.spaceId ?? s.mal?.spaceId ?? s.tmdb?.spaceId ?? null);
  const [picked, setSpaceId] = useState<Id | null>(null);
  const spaceId = picked ?? spaces.find((s) => s.id === before)?.id ?? defaultSpaceId;
  useEffect(() => {
    if (signedIn) void services();
  }, [signedIn]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <div className="scrim fixed inset-0 z-50 grid grid-cols-[minmax(0,500px)] place-items-start justify-center overflow-y-auto px-3 py-[8vh]" onMouseDown={close}>
      <section role="dialog" aria-label="Comptes de jeux, films et animes" onMouseDown={(e) => e.stopPropagation()} className="glass-strong animate-pop w-full rounded-[22px] p-6" data-testid="media-accounts">
        <header className="mb-2 flex items-start justify-between gap-4">
          <h2 className="font-display text-[26px] leading-tight font-bold">Comptes reliés</h2>
          <button type="button" onClick={close} aria-label="Fermer" className="rounded-full p-1.5 text-ink-muted hover:bg-ink/[0.07]">
            <X size={18} />
          </button>
        </header>
        <p className="mb-4 text-ink-muted">Tous facultatifs : la médiathèque marche sans.</p>

        {!signedIn ? (
          <>
            <p className="mb-3 text-ink-muted">Ces services passent par un relais réservé aux comptes Alvéa.</p>
            <button
              type="button"
              className="btn-amber h-11 w-full rounded-2xl font-semibold"
              onClick={() => {
                close();
                openAccount(true);
              }}
            >
              Se connecter à Alvéa
            </button>
          </>
        ) : on.state === 'unknown' ? (
          <p className="flex items-center gap-2 text-ink-muted">
            <LoaderCircle size={15} className="animate-spin" /> Vérification…
          </p>
        ) : on.state === 'absent' ? (
          <p className="rounded-2xl bg-well p-4 text-ink-muted">
            Le relais ne répond pas : il n’est pas encore installé dans Supabase, ou le réseau manque.{' '}
            <a href="https://github.com/KikitoBk/Alvea/blob/main/docs/mise-en-ligne.md" target="_blank" rel="noreferrer" className="font-medium text-amber-strong hover:underline">
              Comment l’installer
            </a>
          </p>
        ) : (
          <>
            {spaces.length > 1 && (
              <label className="mb-3 flex items-center gap-2 text-[13.5px] text-ink-muted">
                Ranger dans
                <select aria-label="Alvéole des comptes" value={spaceId ?? ''} onChange={(e) => setSpaceId(e.target.value)} className="h-9 min-w-0 flex-1 rounded-xl bg-field px-2.5 text-ink ring-1 ring-line ring-inset">
                  {spaces.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <Service name="steam" title="Steam" on={on.steam} gives="Tes jeux, heures jouées et succès." missing={<SteamKey />}>
              {spaceId && <SteamSignIn spaceId={spaceId} />}
            </Service>
            <Service name="mal" title="MyAnimeList" on={on.mal !== null} gives="Tes animes et mangas, dans les deux sens : statut, avancement et note.">
              {spaceId && (
                <button type="button" onClick={() => connectMal(on.mal!, spaceId)} className={CHIP}>
                  Se connecter avec MyAnimeList
                </button>
              )}
            </Service>
            <Service name="tmdb" title="TMDB" on={on.tmdb} gives="Ta liste de films et séries à voir et tes notes, dans les deux sens.">
              {spaceId && <TmdbButton spaceId={spaceId} />}
            </Service>
            {on.tmdb && <p className="mt-4 text-[12px] text-ink-faint">This product uses the TMDB API but is not endorsed or certified by TMDB.</p>}
          </>
        )}
      </section>
    </div>
  );
}

function Service({ name, title, gives, on, missing, children }: { name: AccountName; title: string; gives: string; on: boolean; missing?: ReactNode; children: ReactNode }) {
  const db = useDb();
  const linked = useMediaAccounts((s) => s[name]);
  const busy = useMediaAccounts((s) => s.busy[name]);
  const error = useMediaAccounts((s) => s.error[name]);
  const space = useSpaces().find((s) => s.id === linked?.spaceId);
  return (
    <section className="border-t border-line py-4" data-testid={`account-${name}`}>
      <h3 className="font-display text-[18px] font-bold">{title}</h3>
      <p className="text-[13.5px] text-ink-muted">{gives}</p>
      {linked ? (
        <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
          <span className="mr-auto min-w-0 text-[13.5px]">
            <strong>{linked.name}</strong>
            {space && ` dans ${space.name}`}
            {linked.at && !busy && <span className="text-ink-faint">, à jour {ago(linked.at)}</span>}
          </span>
          <button type="button" disabled={busy} onClick={() => void syncAccount(db, name)} className={CHIP}>
            <RefreshCw size={13} className={busy ? 'animate-spin' : ''} /> {busy ? 'Mise à jour…' : 'Mettre à jour'}
          </button>
          <button type="button" onClick={() => disconnect(name)} className={CHIP}>
            Déconnecter
          </button>
        </div>
      ) : busy ? (
        <p className="mt-2.5 flex items-center gap-2 text-[13.5px] text-ink-muted">
          <LoaderCircle size={14} className="animate-spin" /> Connexion…
        </p>
      ) : on ? (
        <div className="mt-2.5">{children}</div>
      ) : (
        (missing ?? <p className="mt-1.5 text-[13px] text-ink-faint">Pas encore activé : il manque sa clé dans le relais.</p>)
      )}
      {error && (
        <p className="mt-2 text-[13px] text-danger" role="alert">
          {error}
        </p>
      )}
      {error === STEAM_HIDDEN && (
        <a href="https://steamcommunity.com/my/edit/settings" target="_blank" rel="noreferrer" className={`${CHIP} mt-2`}>
          Ouvrir « Confidentialité » sur Steam <ArrowUpRight size={13} />
        </a>
      )}
    </section>
  );
}

/** On Steam's own page, as with GitHub. The address of a profile still works, for who would rather not sign in. */
function SteamSignIn({ spaceId }: { spaceId: Id }) {
  const db = useDb();
  const [byHand, setByHand] = useState(false);
  const [value, setValue] = useState('');
  const [unplayed, setUnplayed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="flex flex-col items-start gap-2.5">
      <label className="flex items-center gap-2 text-[13.5px] text-ink-muted">
        <input type="checkbox" className="size-4 accent-amber" checked={unplayed} onChange={(e) => setUnplayed(e.target.checked)} /> Aussi les jeux jamais lancés
      </label>
      <div className="flex flex-wrap items-center gap-1.5">
        <button type="button" onClick={() => signInSteam(spaceId, unplayed)} className={CHIP}>
          Se connecter avec Steam
        </button>
        {!byHand && (
          <button type="button" onClick={() => setByHand(true)} className="px-1 py-1 text-[13px] text-ink-muted hover:text-ink hover:underline">
            ou avec l’adresse de ton profil
          </button>
        )}
      </div>
      {byHand && (
        <form
          className="flex w-full gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            setBusy(true);
            setError(null);
            connectSteam(db, value, spaceId, unplayed)
              .catch((err: unknown) => setError(err instanceof Error ? err.message : String(err)))
              .finally(() => setBusy(false));
          }}
        >
          <input required autoFocus aria-label="Profil Steam" placeholder="Adresse de ton profil Steam" value={value} onChange={(e) => setValue(e.target.value)} className={FIELD} />
          <button type="submit" disabled={busy} className="btn-amber h-10 shrink-0 rounded-xl px-3.5 font-semibold disabled:opacity-60">
            Relier
          </button>
        </form>
      )}
      {error && (
        <p className="text-[13px] text-danger" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

/** Steam only says what a profile holds to who has a key: free, made once, by whoever put Alvéa online. */
function SteamKey() {
  const [state, setState] = useState<'idle' | 'busy' | 'absent'>('idle');
  const step = 'font-medium text-amber-strong hover:underline';
  return (
    <div className="mt-2.5 rounded-2xl bg-well p-4 text-[13.5px]" data-testid="steam-key">
      <p className="text-ink-muted">Il manque la clé Steam d’Alvéa : gratuite, à créer une seule fois, par la personne qui a mis Alvéa en ligne.</p>
      <ol className="mt-2.5 flex list-decimal flex-col gap-1.5 pl-5 marker:text-ink-faint">
        <li>
          Sur Steam,{' '}
          <a href="https://steamcommunity.com/dev/apikey" target="_blank" rel="noreferrer" className={step}>
            crée la clé
          </a>{' '}
          avec le domaine <Copied text={window.location.hostname} />.
        </li>
        <li>
          Dans Supabase,{' '}
          <a href={secretsPage()} target="_blank" rel="noreferrer" className={step}>
            ajoute un secret
          </a>{' '}
          nommé <Copied text="STEAM_KEY" />, avec la clé pour valeur.
        </li>
      </ol>
      <button
        type="button"
        disabled={state === 'busy'}
        className={`${CHIP} mt-3`}
        onClick={() => {
          setState('busy');
          void services(true).then((s) => setState(s.steam ? 'idle' : 'absent'));
        }}
      >
        <RefreshCw size={13} className={state === 'busy' ? 'animate-spin' : ''} /> C’est fait
      </button>
      {state === 'absent' && (
        <p className="mt-2 text-[13px] text-ink-muted" role="status">
          Pas encore de clé dans Supabase. Vérifie le nom du secret, puis réessaie dans une minute.
        </p>
      )}
    </div>
  );
}

function Copied({ text }: { text: string }) {
  const [done, setDone] = useState(false);
  return (
    <button type="button" aria-label={`Copier ${text}`} onClick={() => void navigator.clipboard.writeText(text).then(() => setDone(true), () => undefined)} className="inline-flex items-center gap-1 rounded-md bg-field px-1.5 py-0.5 font-medium ring-1 ring-line ring-inset">
      {text} <Copy size={11} className="text-ink-faint" />
      {done && <span className="text-[12px] text-ink-faint">copié</span>}
    </button>
  );
}

function TmdbButton({ spaceId }: { spaceId: Id }) {
  const [error, setError] = useState<string | null>(null);
  return (
    <>
      <button type="button" onClick={() => void connectTmdb(spaceId).catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)))} className={CHIP}>
        Se connecter avec TMDB
      </button>
      {error && (
        <p className="mt-2 text-[13px] text-danger" role="alert">
          {error}
        </p>
      )}
    </>
  );
}
