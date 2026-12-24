import { PLACE_TYPE, placeRows, type Id, type SpaceKind } from '@alvea/model';
import { ArrowUpRight, LoaderCircle, RefreshCw } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { say } from '../data/acts';
import { connectGoogle, disconnectGoogle, followAgenda, moveAgenda, syncAgendas, unfollowAgenda, useAgenda, type Agenda, type Destination } from '../data/agenda';
import { useDb } from '../data/hooks';
import { here as address } from '../data/leaving';
import { useHere } from '../data/places';
import { secretsPage, services, useServices } from '../data/relay';
import { Copied } from './Copied';
import { ago, CHIP } from './githubShared';

/** Google Agenda, among the accounts (decision 0046): signing in, which agendas, and where each goes. */
export function GoogleAgenda() {
  const db = useDb();
  const clientId = useServices((s) => s.google);
  const { linked, busy, working, error } = useAgenda();
  const [failed, setFailed] = useState<string | null>(null);
  const said = error ?? failed;
  const connect = () => {
    setFailed(null);
    connectGoogle(clientId!).catch((e: unknown) => setFailed(e instanceof Error ? e.message : String(e)));
  };
  const some = Object.values(working).some(Boolean);
  return (
    <section className="border-t border-line py-4" data-testid="account-google">
      <h3 className="font-display text-[18px] font-bold">Google Agenda</h3>
      <p className="text-[13.5px] text-ink-muted">Tes événements dans le calendrier d’Alvéa. Alvéa les lit, sans rien changer chez Google.</p>
      {linked ? (
        <>
          <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
            <span className="min-w-0 basis-full text-[13.5px] [overflow-wrap:anywhere]">
              <strong>{linked.name}</strong>
              {linked.at && !busy && <span className="text-ink-faint">, à jour {ago(linked.at)}</span>}
            </span>
            {linked.expired && clientId ? (
              <button type="button" onClick={connect} className={CHIP}>
                Se reconnecter
              </button>
            ) : (
              <button type="button" disabled={busy || some} onClick={() => void syncAgendas(db, true)} className={CHIP}>
                <RefreshCw size={13} className={busy ? 'animate-spin' : ''} /> {busy ? 'Mise à jour…' : 'Mettre à jour'}
              </button>
            )}
            <button type="button" onClick={disconnectGoogle} className={CHIP}>
              Déconnecter
            </button>
          </div>
          {linked.agendas.length > 0 && (
            <div role="group" aria-label="Agendas à montrer" className="mt-3 rounded-2xl bg-well p-3.5">
              <p className="mb-1 text-[13.5px] font-medium">Quels agendas montrer ?</p>
              <ul>
                {linked.agendas.map((a) => (
                  <AgendaRow key={a.key} agenda={a} />
                ))}
              </ul>
              <p className="mt-2 text-[12.5px] text-ink-faint">Décocher un agenda enlève ses événements d’Alvéa, jamais de Google. Déconnecter les laisse là.</p>
            </div>
          )}
        </>
      ) : busy ? (
        <p className="mt-2.5 flex items-center gap-2 text-[13.5px] text-ink-muted">
          <LoaderCircle size={14} className="animate-spin" /> Connexion…
        </p>
      ) : clientId ? (
        <button type="button" onClick={connect} className={`${CHIP} mt-2.5`}>
          Se connecter avec Google
        </button>
      ) : (
        <GoogleKeys />
      )}
      {said && (
        <p className="mt-2 text-[13px] text-danger" role="alert">
          {said}
        </p>
      )}
    </section>
  );
}

function AgendaRow({ agenda }: { agenda: Agenda }) {
  const db = useDb();
  const { places, spaces, space, inside } = useHere();
  const followed = useAgenda((s) => s.linked?.followed.find((f) => f.key === agenda.key));
  const busy = useAgenda((s) => Boolean(s.working[agenda.key]));
  // Where one is, if it is one's own: what is shared is only chosen by name.
  const mine = space?.kind === 'personal' ? { spaceId: space.id, placeId: inside?.typeId === PLACE_TYPE ? inside.id : null } : null;
  const first = spaces.find((s) => s.kind === 'personal');
  const usual: Destination | null = mine ?? (first ? { spaceId: first.id, placeId: null } : null);
  const [asking, setAsking] = useState(false);
  // Unticked at once: its events go meanwhile.
  const [going, setGoing] = useState(false);
  const at = followed ? (followed.placeId ?? followed.spaceId) : '';

  const choose = (id: Id) => {
    const place = places.objects.get(id);
    const to: Destination = place ? { spaceId: place.spaceId, placeId: id } : { spaceId: id, placeId: null };
    setAsking(false);
    void (followed ? moveAgenda(db, agenda.key, to) : followAgenda(db, agenda, to));
  };
  const toggle = (on: boolean) => {
    if (on && usual) void followAgenda(db, agenda, usual);
    else if (on) setAsking(true);
    else {
      setAsking(false);
      setGoing(true);
      void unfollowAgenda(db, agenda.key)
        .then((done) => done && say(told(done)))
        .finally(() => setGoing(false));
    }
  };
  return (
    <li className="flex min-h-9 flex-wrap items-center gap-x-3 gap-y-1 py-1">
      <label className="flex min-w-0 flex-1 basis-40 items-center gap-2.5">
        <input type="checkbox" className="size-4 shrink-0 accent-amber" checked={(Boolean(followed) && !going) || asking} disabled={busy || spaces.length === 0} onChange={(e) => toggle(e.target.checked)} />
        <span className="min-w-0 truncate" title={agenda.name}>
          {agenda.name}
        </span>
        {busy && <LoaderCircle size={14} className="shrink-0 animate-spin text-ink-faint" aria-label="En cours" />}
      </label>
      {((followed && !going) || asking) && (
        <label className="flex min-w-0 items-center gap-1.5 text-[13px] text-ink-muted max-sm:ml-6.5">
          dans
          <select aria-label={`Alvéole de ${agenda.name}`} value={at} disabled={busy} onChange={(e) => choose(e.target.value)} className="h-8 w-[180px] min-w-0 rounded-xl bg-field px-2 text-ink ring-1 ring-line ring-inset">
            {!at && (
              <option value="" disabled>
                Choisis une alvéole
              </option>
            )}
            {(['personal', 'group'] as const).map((kind) => (
              <PlaceOptions key={kind} kind={kind} />
            ))}
          </select>
        </label>
      )}
    </li>
  );
}

/** Said before one chooses: in a shared alvéole, the others read what one puts there. */
function PlaceOptions({ kind }: { kind: SpaceKind }) {
  const { places, spaces } = useHere();
  const mine = spaces.filter((s) => s.kind === kind);
  if (mine.length === 0) return null;
  return (
    <optgroup label={kind === 'personal' ? 'Personnel' : 'Partagé : ses membres verront ces événements'}>
      {mine.flatMap((s) => [
        <option key={s.id} value={s.id}>
          {s.name}
        </option>,
        ...placeRows(places, s.id, '').map(({ object, depth }) => (
          <option key={object.id} value={object.id}>
            {`${'\u2003'.repeat(depth + 1)}${object.title || 'Sans titre'}`}
          </option>
        )),
      ])}
    </optgroup>
  );
}

function told({ removed, kept }: { removed: number; kept: number }): string {
  const n = (count: number) => (count > 1 ? `${count} événements` : `${count} événement`);
  if (removed + kept === 0) return 'Cet agenda n’est plus suivi.';
  const gone = `${n(removed)} de Google ${removed > 1 ? 'enlevés' : 'enlevé'} d’Alvéa.`;
  return kept === 0 ? gone : `${removed > 0 ? `${gone} ` : ''}${n(kept)} où tu avais ajouté quelque chose : ${kept > 1 ? 'ils attendent' : 'il attend'} dans la corbeille.`;
}

/** Google only lets in an app it knows: free, made once, by whoever put Alvéa online. */
function GoogleKeys() {
  const old = useServices((s) => s.google === undefined);
  const [state, setState] = useState<'idle' | 'busy' | 'absent'>('idle');
  return (
    <div className="mt-2.5 rounded-2xl bg-well p-4 text-[13.5px]" data-testid="google-keys">
      <p className="text-ink-muted">Google doit d’abord connaître Alvéa : gratuit, à faire une seule fois (environ 10 min), par la personne qui a mis Alvéa en ligne.</p>
      <ol className="mt-2.5 flex list-decimal flex-col gap-1.5 pl-5 marker:text-ink-faint">
        {old && (
          <li>
            Dans Supabase, mets à jour la fonction <Copied text="alvea" /> : <Way to="https://github.com/KikitoBk/Alvea/blob/main/docs/mise-en-ligne.md#google-agenda--10-min-une-seule-fois">comment faire</Way>.
          </li>
        )}
        <li>
          Sur Google Cloud, <Way to="https://console.cloud.google.com/projectcreate">crée un projet</Way>, puis <Way to="https://console.cloud.google.com/apis/library/calendar-json.googleapis.com">active l’API Google Calendar</Way>.
        </li>
        <li>
          <Way to="https://console.cloud.google.com/auth/overview">Présente Alvéa à Google</Way> : un nom, ton e-mail, audience « Externe ».
        </li>
        <li>
          Dans <Way to="https://console.cloud.google.com/auth/audience">Audience</Way>, clique sur « Publier l’application ». Sinon Google te déconnecte tous les 7 jours.
        </li>
        <li>
          Dans <Way to="https://console.cloud.google.com/auth/clients">Clients</Way>, crée un client « Application Web », avec cet URI de redirection : <Copied text={address()} />
        </li>
        <li>
          Dans Supabase, <Way to={secretsPage()}>ajoute deux secrets</Way> : <Copied text="GOOGLE_CLIENT_ID" /> et <Copied text="GOOGLE_CLIENT_SECRET" />, avec ce que Google vient de te donner.
        </li>
      </ol>
      <button
        type="button"
        disabled={state === 'busy'}
        className={`${CHIP} mt-3`}
        onClick={() => {
          setState('busy');
          void services(true).then((s) => setState(s.google ? 'idle' : 'absent'));
        }}
      >
        <RefreshCw size={13} className={state === 'busy' ? 'animate-spin' : ''} /> C’est fait
      </button>
      {state === 'absent' && (
        <p className="mt-2 text-[13px] text-ink-muted" role="status">
          {old ? 'La fonction « alvea » de Supabase est encore l’ancienne : elle ne connaît pas Google Agenda.' : 'Les deux secrets ne sont pas encore dans Supabase. Vérifie leurs noms, puis réessaie dans une minute.'}
        </p>
      )}
    </div>
  );
}

function Way({ to, children }: { to: string; children: ReactNode }) {
  return (
    <a href={to} target="_blank" rel="noreferrer" className="font-medium text-amber-strong hover:underline">
      {children}
      <ArrowUpRight size={12} className="ml-0.5 inline align-[-1px]" aria-hidden />
    </a>
  );
}
