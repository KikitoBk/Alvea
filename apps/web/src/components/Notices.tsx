import { formatWhen, momentOf, type AlvObject } from '@alvea/model';
import { Bell, BellOff, BellRing, CalendarClock, Download, Sparkles, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useDb, useNotices, type NoticeLine, type TypeIndex } from '../data/hooks';
import { allowNotifications, noticesOf, setQuiet, useNotifier } from '../data/notices';
import { tryPush, usePush } from '../data/push';
import { readNotices } from '../data/repo';
import { usePwa } from '../pwa';
import { useUi } from '../state/ui';
import { Popover } from './Menu';

const WEEK = 7 * 86_400_000;
const relative = new Intl.RelativeTimeFormat('fr', { numeric: 'auto' });
function ago(iso: string): string {
  const s = (Date.parse(iso) - Date.now()) / 1000;
  if (s > -60) return 'à l’instant';
  if (s > -3600) return relative.format(Math.round(s / 60), 'minute');
  if (s > -86_400) return relative.format(Math.round(s / 3600), 'hour');
  return relative.format(Math.round(s / 86_400), 'day');
}

/** The bell: what rang on this device, what comes next, and whether it may speak up. */
export function NoticeBell({ objects, types }: { objects: AlvObject[]; types: TypeIndex }) {
  const db = useDb();
  const lines = useNotices();
  const unread = lines.filter((l) => !l.read).length;
  // Opening reads them all; which were new still shows until it closes.
  const [fresh, setFresh] = useState<ReadonlySet<string>>(new Set());
  return (
    <Popover
      label="Notifications"
      buttonLabel={unread > 0 ? `Notifications, ${unread} non lue${unread > 1 ? 's' : ''}` : 'Notifications'}
      buttonTitle="Notifications"
      width={390}
      align="right"
      onOpen={() => {
        setFresh(new Set(lines.filter((l) => !l.read).map((l) => l.id)));
        void readNotices(db);
      }}
      buttonClass="relative grid size-10 shrink-0 place-items-center rounded-full text-ink-muted transition-colors hover:bg-ink/[0.07] hover:text-ink"
      button={
        <>
          <Bell size={17} />
          {unread > 0 && (
            <span className="absolute top-1 right-0.5 grid h-[17px] min-w-[17px] place-items-center rounded-full bg-danger px-1 text-[10.5px] leading-none font-bold text-(--badge-ink) tabular-nums" data-testid="unread">
              {unread > 9 ? '9+' : unread}
            </span>
          )}
        </>
      }
    >
      {(close) => <Panel lines={lines} fresh={fresh} objects={objects} types={types} close={close} />}
    </Popover>
  );
}

function Panel({ lines, fresh, objects, types, close }: { lines: NoticeLine[]; fresh: ReadonlySet<string>; objects: AlvObject[]; types: TypeIndex; close(): void }) {
  const select = useUi((s) => s.select);
  const quiet = useNotifier((s) => s.quiet);
  const permission = useNotifier((s) => s.permission);
  const alive = useMemo(() => new Set(objects.map((o) => o.id)), [objects]);
  const told = lines.filter((l) => alive.has(l.objectId));
  const next = useMemo(() => {
    const now = Date.now();
    return noticesOf(objects, types).filter((n) => n.at.getTime() > now && n.at.getTime() < now + WEEK).slice(0, 8);
  }, [objects, types]);
  const open = (id: string) => {
    close();
    select(id);
  };
  return (
    <div className="flex flex-col p-2.5">
      <div className="flex items-center justify-between px-2.5 pt-1 pb-2">
        <h2 className="font-display text-[20px] font-bold">Notifications</h2>
        {(quiet || permission !== 'default') && (
          <button type="button" aria-pressed={quiet} onClick={() => setQuiet(!quiet)} title={quiet ? 'Cet appareil ne prévient plus' : 'Ne plus prévenir sur cet appareil'} className="flex h-8 items-center gap-1.5 rounded-lg px-2 text-[13px] text-ink-muted hover:bg-ink/[0.07] hover:text-ink">
            {quiet ? <BellOff size={14} /> : <BellRing size={14} />} {quiet ? 'En silence' : permission === 'granted' ? 'Actives ici' : 'Dans l’app seulement'}
          </button>
        )}
      </div>
      {!quiet && <Permission />}
      {!quiet && permission === 'granted' && <WhenClosed />}
      {told.length === 0 && next.length === 0 && <p className="px-2.5 pt-1 pb-3 text-ink-muted">Rien pour l’instant. Ajoute un rappel depuis la date d’un élément ; les sorties de tes séries, films et jeux arrivent toutes seules.</p>}
      {told.length > 0 && (
        <ul aria-label="Reçues">
          {told.map((l) => (
            <li key={l.id}>
              <Line icon={l.kind === 'release' ? Sparkles : Bell} title={l.title} body={l.body} when={ago(l.at)} fresh={fresh.has(l.id)} onClick={() => open(l.objectId)} />
            </li>
          ))}
        </ul>
      )}
      {next.length > 0 && (
        <section aria-label="À venir" className={told.length > 0 ? 'mt-1.5 border-t border-line pt-1.5' : ''}>
          <h3 className="px-2.5 pt-1 pb-0.5 text-[12.5px] font-semibold text-ink-faint">Dans les sept jours</h3>
          <ul>
            {next.map((n) => (
              <li key={n.id}>
                <Line icon={CalendarClock} title={n.title} body={n.kind === 'release' ? n.body.replace(/ (est sorti|sont sortis|aujourd’hui)$/, '') : `Rappel : ${n.body}`} when={formatWhen(momentOf(n.at))} onClick={() => open(n.objectId)} />
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

function Line({ icon: Icon, title, body, when, fresh = false, onClick }: { icon: typeof Bell; title: string; body: string; when: string; fresh?: boolean; onClick(): void }) {
  return (
    <button type="button" onClick={onClick} className="flex w-full items-start gap-3 rounded-xl px-2.5 py-2 text-left transition-colors hover:bg-ink/[0.07]">
      <Icon size={15} className={`mt-1 shrink-0 ${fresh ? 'text-amber' : 'text-ink-faint'}`} />
      <span className="min-w-0 flex-1">
        <span className={`block truncate ${fresh ? 'font-semibold' : 'font-medium'}`}>{title}</span>
        <span className="block truncate text-[13px] text-ink-muted">{body}</span>
      </span>
      <span className="mt-0.5 shrink-0 text-[12.5px] text-ink-faint">{when}</span>
    </button>
  );
}

/** Whether they come with the app closed, and the way to see it for oneself. */
function WhenClosed() {
  const on = usePush((s) => s.on);
  const [asked, setAsked] = useState<'no' | 'yes' | 'failed'>('no');
  if (!on) return <p className="px-2.5 pb-2 text-[13px] text-ink-faint">Alvéa fermée, elles attendent que tu l’ouvres.</p>;
  return (
    <div className="flex items-center gap-3 px-2.5 pb-2 text-[13px] text-ink-faint" data-testid="when-closed">
      <p className="min-w-0 flex-1" aria-live="polite">
        {asked === 'yes' ? 'C’est parti : elle arrive dans la minute. Tu peux fermer Alvéa.' : asked === 'failed' ? 'Pas de réseau : réessaie plus tard.' : 'Elles arrivent aussi quand Alvéa est fermée.'}
      </p>
      {asked !== 'yes' && (
        <button type="button" onClick={() => void tryPush().then(() => setAsked('yes'), () => setAsked('failed'))} className="h-8 shrink-0 rounded-lg px-2.5 font-medium text-ink-muted ring-1 ring-line ring-inset hover:bg-ink/[0.07] hover:text-ink">
          Essayer
        </button>
      )}
    </div>
  );
}

/** What this browser allows, said plainly, with the way to more. */
function Permission() {
  const permission = useNotifier((s) => s.permission);
  const installed = usePwa((s) => s.installed);
  const openInstall = usePwa((s) => s.setInstallDialog);
  if (permission === 'granted') return null;
  return (
    <div className="mx-1 mb-2 rounded-2xl bg-well p-3.5 text-[13.5px]">
      {permission === 'default' ? (
        <>
          <p className="text-ink-muted">Pour être prévenu même quand tu regardes autre chose.</p>
          <button type="button" onClick={() => void allowNotifications()} className="btn-amber mt-2.5 flex h-9 items-center gap-2 rounded-xl px-3.5 font-semibold">
            <BellRing size={15} /> Autoriser les notifications
          </button>
        </>
      ) : permission === 'denied' ? (
        <p className="text-ink-muted">Ce navigateur bloque les notifications d’Alvéa : autorise-les dans les réglages du site (l’icône à gauche de l’adresse), et sur un téléphone, aussi dans ceux du navigateur ou de l’app. Une fenêtre privée les bloque toujours. En attendant, elles s’affichent ici.</p>
      ) : (
        <>
          <p className="text-ink-muted">Ce navigateur n’envoie pas de notifications{installed ? '' : ' ; sur iPhone et iPad, il faut d’abord installer l’app'}. Elles s’affichent ici.</p>
          {!installed && (
            <button type="button" onClick={() => openInstall(true)} className="mt-2 flex h-9 items-center gap-2 rounded-xl px-3 font-medium ring-1 ring-line ring-inset hover:bg-ink/[0.06]">
              <Download size={15} /> Installer l’app
            </button>
          )}
        </>
      )}
    </div>
  );
}

/** What just rang, in the app itself: seen even without the browser's leave. */
export function NoticeToast() {
  const toast = useNotifier((s) => s.toast);
  const select = useUi((s) => s.select);
  const close = () => useNotifier.setState({ toast: [] });
  useEffect(() => {
    if (toast.length === 0) return;
    const t = window.setTimeout(close, 12_000);
    return () => window.clearTimeout(t);
  }, [toast]);
  const [n, ...more] = toast;
  if (!n) return null;
  return (
    <div role="alert" className="glass-strong animate-pop fixed top-[84px] left-1/2 z-[55] flex w-[min(440px,calc(100vw-32px))] -translate-x-1/2 items-center gap-3 rounded-2xl py-3 pr-3 pl-4" data-testid="notice-toast">
      {n.kind === 'release' ? <Sparkles size={18} className="shrink-0 text-amber" /> : <BellRing size={18} className="shrink-0 text-amber" />}
      <button
        type="button"
        onClick={() => {
          close();
          select(n.objectId);
        }}
        className="min-w-0 flex-1 text-left"
      >
        <span className="block truncate font-semibold">{n.title}</span>
        <span className="block truncate text-[13.5px] text-ink-muted">{more.length > 0 ? `${n.body}, et ${more.length} autre${more.length > 1 ? 's' : ''}` : n.body}</span>
      </button>
      <button type="button" aria-label="Fermer" onClick={close} className="rounded-full p-1.5 text-ink-muted hover:bg-ink/[0.07]">
        <X size={16} />
      </button>
    </div>
  );
}
