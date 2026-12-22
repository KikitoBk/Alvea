import type { Id } from '@alvea/model';
import { LoaderCircle, RefreshCw, X } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { useAccount } from '../data/account';
import { useDb, useSpaces } from '../data/hooks';
import { connectMal, connectSteam, connectTmdb, disconnect, syncAccount, useMediaAccounts, type AccountName } from '../data/mediaAccounts';
import { services, useServices } from '../data/relay';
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
  const [picked, setSpaceId] = useState<Id | null>(null);
  const spaceId = picked ?? defaultSpaceId;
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
            <Service name="steam" title="Steam" on={on.steam} gives="Tes jeux, heures jouées et succès.">
              {spaceId && <SteamForm spaceId={spaceId} />}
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

function Service({ name, title, gives, on, children }: { name: AccountName; title: string; gives: string; on: boolean; children: ReactNode }) {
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
        <p className="mt-1.5 text-[13px] text-ink-faint">Pas encore activé : il manque sa clé dans le relais.</p>
      )}
      {error && (
        <p className="mt-2 text-[13px] text-danger" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}

function SteamForm({ spaceId }: { spaceId: Id }) {
  const db = useDb();
  const [value, setValue] = useState('');
  const [unplayed, setUnplayed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <form
      className="flex flex-col gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        setBusy(true);
        setError(null);
        connectSteam(db, value, spaceId, unplayed)
          .catch((err: unknown) => setError(err instanceof Error ? err.message : String(err)))
          .finally(() => setBusy(false));
      }}
    >
      <div className="flex gap-2">
        <input required aria-label="Profil Steam" placeholder="Adresse de ton profil Steam" value={value} onChange={(e) => setValue(e.target.value)} className={FIELD} />
        <button type="submit" disabled={busy} className="btn-amber h-10 shrink-0 rounded-xl px-3.5 font-semibold disabled:opacity-60">
          Relier
        </button>
      </div>
      <label className="flex items-center gap-2 text-[13.5px] text-ink-muted">
        <input type="checkbox" className="size-4 accent-amber" checked={unplayed} onChange={(e) => setUnplayed(e.target.checked)} /> Aussi les jeux jamais lancés
      </label>
      {error && (
        <p className="text-[13px] text-danger" role="alert">
          {error}
        </p>
      )}
    </form>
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
