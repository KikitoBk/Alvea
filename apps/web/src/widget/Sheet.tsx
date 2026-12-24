import { MEDIA_KINDS, mediaProperties, type CatalogItem, type Id, type MediaKind } from '@alvea/model';
import { ArrowUpRight, LoaderCircle, Minus, Plus, Search, X } from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { CatalogResults } from '../components/CatalogResults';
import { useDraft } from '../components/useDraft';
import { ask, relayFrom, whenBack, type Choice, type Opening, type PhoneItem } from './phone';

const STATES = [
  { value: 'in_progress', label: 'En cours' },
  { value: 'wishlist', label: 'À découvrir' },
  { value: 'done', label: 'Terminé' },
  { value: 'paused', label: 'En pause' },
  { value: 'dropped', label: 'Abandonné' },
];
const OF_VIDEOS = [
  { value: 'todo', label: 'À regarder' },
  { value: 'done', label: 'Vue' },
];
const CHIP = 'shrink-0 rounded-full px-4 py-2.5 text-[15px] font-medium ring-1 ring-inset transition-colors';
const FIELD = 'h-[52px] w-full rounded-2xl bg-field px-4 text-[17px] ring-1 ring-line outline-none ring-inset placeholder:text-ink-faint focus:ring-2 focus:ring-amber';
const ROUND = 'grid size-12 shrink-0 place-items-center rounded-full disabled:opacity-40';
const close = () => void ask('close', {});

export function Sheet() {
  const [open, setOpen] = useState<Opening | null>(null);
  /** An entry just added, opened from the results: closed, a late answer does not open it again. */
  const [item, setItem] = useState<PhoneItem | null>(null);
  const take = useCallback((o: Opening) => {
    relayFrom(o);
    document.documentElement.dataset.theme = o.choice?.theme === 'miel' ? 'miel' : 'ambre';
    setOpen(o);
  }, []);

  useEffect(() => {
    const read = () => void ask('open', {}).then(take);
    whenBack(read);
    read();
  }, [take]);

  if (!open) return null;
  const shown = item ?? open.item;
  const body =
    open.account !== 'in' && open.screen !== 'item' ? (
      <SignIn open={open} onDone={take} />
    ) : item || open.screen === 'item' ? (
      shown ? <Entry key={shown.id} item={shown} onChange={(next) => (item ? setItem((now) => now && next) : setOpen((o) => o && { ...o, item: next }))} onBack={item ? () => setItem(null) : undefined} /> : <Gone />
    ) : open.screen === 'choose' && open.choice ? (
      <Choose open={open} choice={open.choice} onChoose={(choice) => take({ ...open, choice })} />
    ) : open.screen === 'home' ? (
      <Home open={open} onDone={take} />
    ) : null;

  return (
    <div className="fixed inset-0 flex items-end justify-center" onClick={close}>
      <section role="dialog" aria-label="Alvéa" onClick={(e) => e.stopPropagation()} className="sheet animate-pop flex max-h-[94dvh] w-full max-w-[600px] flex-col overflow-y-auto rounded-t-[28px] p-5 pb-[calc(20px+var(--below,0px))]">
        {body}
        {/* Kept while one looks at what was just added: the search is there again after. */}
        {open.account === 'in' && open.screen === 'add' && (
          <div hidden={item !== null}>
            <Add open={open} onOpen={(id) => void ask('item', { id }).then((found) => found && setItem(found))} />
          </div>
        )}
      </section>
    </div>
  );
}

function Title({ children, onBack }: { children: ReactNode; onBack?: () => void }) {
  return (
    <header className="mb-4 flex items-start gap-3">
      <h1 className="font-display min-w-0 flex-1 text-[27px] leading-[1.12] font-bold break-words">{children}</h1>
      <button type="button" onClick={onBack ?? close} aria-label={onBack ? 'Revenir à l’ajout' : 'Fermer'} className="-mt-1 -mr-2 grid size-11 shrink-0 place-items-center rounded-full text-ink-muted active:bg-ink/[0.08]">
        <X size={21} />
      </button>
    </header>
  );
}

function Chips<T extends string | null>({ label, of, value, onPick, wrap = false }: { label: string; of: ReadonlyArray<{ value: T; label: string }>; value: T; onPick(value: T): void; wrap?: boolean }) {
  return (
    <div role="radiogroup" aria-label={label} className={`flex gap-2 ${wrap ? 'flex-wrap' : 'slide -mx-5 px-5'}`}>
      {of.map((o) => (
        <button key={o.value ?? ''} type="button" role="radio" aria-checked={value === o.value} onClick={() => onPick(o.value)} className={`${CHIP} ${value === o.value ? 'ui-active ring-transparent' : 'text-ink-muted ring-line-strong'}`}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

const Heading = ({ children }: { children: ReactNode }) => <h2 className="mt-5 mb-2 text-[14px] font-semibold text-ink-muted">{children}</h2>;
const Wrong = ({ children }: { children: ReactNode }) => (
  <p role="alert" className="mt-3 text-[15px] text-danger">
    {children}
  </p>
);

function Gone() {
  return (
    <>
      <Title>Ce n’est plus là</Title>
      <p className="text-[16px] text-ink-muted">Quelqu’un l’a supprimé ou déplacé depuis Alvéa.</p>
    </>
  );
}

// ---------------------------------------------------------------------------
// One film, one manga…

const num = (v: unknown) => (typeof v === 'number' && v > 0 ? v : null);

function Entry({ item, onChange, onBack }: { item: PhoneItem; onChange(next: PhoneItem): void; onBack?: () => void }) {
  const p = item.properties;
  const kind = MEDIA_KINDS.find((k) => k.kind === p.media_kind);
  const show = (next: PhoneItem | null) => next && onChange(next);
  const cover = typeof p.cover === 'string' && p.cover.startsWith('https://') ? p.cover : null;
  return (
    <>
      <Title onBack={onBack}>{item.title}</Title>
      <div className="flex items-center gap-4">
        {cover && <img src={cover} alt="" referrerPolicy="no-referrer" onError={(e) => (e.currentTarget.style.display = 'none')} className="h-[108px] w-[72px] shrink-0 rounded-xl object-cover" />}
        <div className="min-w-0 flex-1">
          <p className="text-[15px] text-ink-muted">{[kind?.label, p.creator, p.year].filter(Boolean).join(', ')}</p>
          {kind?.unit && <Counter unit={kind.unit} at={num(p.progress) ?? 0} total={num(p.total)} out={num(p.chapters_out)} onPick={(at) => void ask('progress', { id: item.id, at }).then(show)} />}
        </div>
      </div>
      {kind?.unit && kind.unit !== 'page' && <Next unit={kind.unit} at={num(p.progress) ?? 0} total={num(p.total)} out={num(p.chapters_out)} onPick={(at) => void ask('progress', { id: item.id, at }).then(show)} />}
      <Heading>État</Heading>
      <Chips label="État" of={item.type === 'type.video' ? OF_VIDEOS : STATES} value={String(p.status ?? '')} onPick={(status) => void ask('state', { id: item.id, status }).then(show)} wrap />
    </>
  );
}

interface Counting {
  unit: string;
  at: number;
  total: number | null;
  /** Chapters that are out, of one still going on. */
  out: number | null;
  onPick(at: number): void;
}

/** Where one is: one more, one less, or typed. */
function Counter({ unit, at, total, onPick }: Counting) {
  const { draft, change, leave } = useDraft(String(at), (text) => {
    const n = Number(text.replace(',', '.'));
    if (!text.trim() || !Number.isFinite(n) || n < 0) return false;
    onPick(total ? Math.min(n, total) : n);
  });
  return (
    <div className="mt-2 flex items-center gap-2">
      <button type="button" aria-label={`Un ${unit} de moins`} disabled={at <= 0} onClick={() => onPick(Math.max(0, at - 1))} className={`${ROUND} ring-1 ring-line-strong ring-inset`}>
        <Minus size={20} />
      </button>
      <label className="flex min-w-0 flex-1 flex-col items-center">
        <span className="text-[13px] text-ink-muted first-letter:uppercase">{unit}</span>
        <span className="flex items-baseline gap-1.5">
          <input
            inputMode="decimal"
            enterKeyHint="done"
            aria-label={`${unit[0]!.toUpperCase()}${unit.slice(1)} où j’en suis`}
            value={draft}
            onFocus={(e) => e.currentTarget.select()}
            onChange={(e) => change(e.target.value)}
            onBlur={leave}
            onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
            style={{ width: `${Math.max(2, draft.length) + 0.6}ch` }}
            className="font-display rounded-lg bg-field text-center text-[28px] leading-[1.25] font-bold tabular-nums outline-none focus:ring-2 focus:ring-amber"
          />
          {total && <span className="text-[15px] text-ink-muted tabular-nums">sur {total}</span>}
        </span>
      </label>
      <button type="button" aria-label={`Un ${unit} de plus`} disabled={total !== null && at >= total} onClick={() => onPick(at + 1)} className={`btn-amber ${ROUND}`}>
        <Plus size={22} strokeWidth={2.5} />
      </button>
    </div>
  );
}

/** The chapters around the one reached, to go to another in one tap. */
function Next({ unit, at, total, out, onPick }: Counting) {
  const reached = useRef<HTMLButtonElement>(null);
  const [from] = useState(Math.floor(at));
  const last = total ?? out;
  const first = Math.max(1, from - 8);
  const end = Math.min(last !== null && last >= from ? Math.floor(last) : Infinity, from + 40);
  const all = Array.from({ length: Math.max(0, end - first + 1) }, (_, i) => first + i);
  // Once: it does not move under the finger after. (In braces: newer browsers return something, which React would call.)
  useLayoutEffect(() => {
    reached.current?.scrollIntoView({ inline: 'center', block: 'nearest' });
  }, []);
  const done = Math.floor(at);
  return (
    <>
      <div role="radiogroup" aria-label={`Choisir : ${unit}`} className="slide -mx-5 mt-4 flex gap-1.5 px-5">
        {all.map((n) => (
          <button
            key={n}
            ref={n === Math.max(from, first) ? reached : undefined}
            type="button"
            role="radio"
            aria-checked={n === done}
            onClick={() => onPick(n)}
            className={`h-11 min-w-11 shrink-0 rounded-xl px-2.5 text-[16px] font-medium tabular-nums transition-colors ${n === done ? 'ui-active' : n < done ? 'text-ink-faint' : 'bg-surface-2 text-ink'}`}
          >
            {n}
          </button>
        ))}
      </div>
      {last !== null && last - at >= 2 && (
        <button type="button" onClick={() => onPick(last)} className="mt-3 self-start text-[15px] font-medium text-amber-strong underline decoration-line-strong underline-offset-4">
          {total ? `Tout ${unit === 'chapitre' ? 'lu' : 'vu'}, jusqu’au ${last}` : `Au dernier ${unit} sorti, le ${last}`}
        </button>
      )}
    </>
  );
}

// ---------------------------------------------------------------------------
// Adding

const LAST_KIND = 'alvea.widget.kind';

function Add({ open, onOpen }: { open: Opening; onOpen(id: Id): void }) {
  const { lists, spaces, choice } = open;
  const list = lists.find((l) => `list:${l.id}` === choice?.from);
  const [space, setSpace] = useState(list?.space ?? spaces.find((s) => `space:${s.id}` === choice?.from)?.id ?? spaces[0]?.id ?? '');
  const [chosen, setChosen] = useState<readonly Id[]>(list ? [list.id] : []);
  const [kind, setKind] = useState<MediaKind>(() => MEDIA_KINDS.find((k) => k.kind === (choice?.kind ?? localStorage.getItem(LAST_KIND)))?.kind ?? 'manga');
  const [text, setText] = useState('');
  const [added, setAdded] = useState<ReadonlyMap<string, { id: Id; existed: boolean }>>(new Map());
  const [wrong, setWrong] = useState<string | null>(null);
  const here = lists.filter((l) => l.space === space);
  const pick = (next: MediaKind) => {
    setKind(next);
    localStorage.setItem(LAST_KIND, next);
  };
  const add = (item: CatalogItem) =>
    ask('add', { space, type: 'type.media_item', title: item.title, properties: { status: 'wishlist', ...mediaProperties(item) }, lists: [...chosen] }).then(
      (made) => setAdded((m) => new Map(m).set(item.ref, made)),
      (e: Error) => setWrong(e.message),
    );
  if (!space)
    return (
      <>
        <Title>Ajouter</Title>
        <p className="text-[16px] text-ink-muted">Tes alvéoles ne sont pas encore arrivées sur ce téléphone. Réessaie avec du réseau.</p>
      </>
    );
  return (
    <>
      <Title>Ajouter</Title>
      <label className="relative mb-3 block">
        <Search size={18} className="absolute top-1/2 left-4 -translate-y-1/2 text-ink-faint" aria-hidden />
        <input autoFocus type="search" enterKeyHint="search" aria-label="Titre" placeholder="Un titre" value={text} onChange={(e) => setText(e.target.value)} className={`${FIELD} pl-11`} />
      </label>
      <Chips label="Quoi" of={MEDIA_KINDS.map((k) => ({ value: k.kind, label: k.label }))} value={kind} onPick={pick} />
      <div hidden={spaces.length < 2 && here.length === 0} className="mt-3 flex items-center gap-2">
        <span className="shrink-0 text-[14px] text-ink-muted">Dans</span>
        {spaces.length > 1 && (
          <select
            aria-label="Dans quelle alvéole"
            value={space}
            onChange={(e) => {
              setSpace(e.target.value);
              setChosen([]);
            }}
            className="h-10 max-w-[42%] min-w-0 shrink-0 rounded-xl bg-field px-2.5 text-[15px] ring-1 ring-line ring-inset"
          >
            {spaces.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        )}
        <div role="group" aria-label="Listes" className="slide -mr-5 flex min-w-0 flex-1 gap-1.5 pr-5">
          {here.map((l) => {
            const on = chosen.includes(l.id);
            return (
              <button key={l.id} type="button" aria-pressed={on} onClick={() => setChosen(on ? chosen.filter((id) => id !== l.id) : [...chosen, l.id])} className={`h-10 shrink-0 rounded-full px-3.5 text-[14.5px] ring-1 ring-inset ${on ? 'ui-active ring-transparent' : 'text-ink-muted ring-line-strong'}`}>
                {l.name}
              </button>
            );
          })}
        </div>
      </div>
      {wrong && <Wrong>{wrong}</Wrong>}
      <CatalogResults kind={kind} term={text.trim()} added={added} onAdd={(item) => void add(item)} onOpen={onOpen} />
    </>
  );
}

// ---------------------------------------------------------------------------
// What the widget shows

const KINDS: ReadonlyArray<{ value: string | null; label: string }> = [{ value: null, label: 'Tout' }, ...MEDIA_KINDS.map((k) => ({ value: k.kind, label: k.plural })), { value: 'video', label: 'Vidéos' }];
const ANY_STATE: ReadonlyArray<{ value: string | null; label: string }> = [...STATES, { value: null, label: 'Tous' }];
const THEMES: ReadonlyArray<{ value: Choice['theme']; label: string }> = [
  { value: 'ambre', label: 'Ambre vivant' },
  { value: 'miel', label: 'Miel brut' },
];

function Choose({ open, choice, onChoose }: { open: Opening; choice: Choice; onChoose(choice: Choice): void }) {
  // Written at each tap: the widget behind shows it at once.
  const set = (part: Partial<Choice>) => {
    const next = { ...choice, ...part };
    onChoose(next);
    void ask('choose', { choice: next });
  };
  const places = [{ value: null as string | null, label: 'Ma médiathèque' }, ...open.spaces.map((s) => ({ value: `space:${s.id}`, label: s.name }))];
  return (
    <>
      <Title>Ce que montre le widget</Title>
      <h2 className="mb-2 text-[14px] font-semibold text-ink-muted">D’où</h2>
      <Chips label="D’où" of={places} value={choice.from} onPick={(from) => set({ from })} wrap />
      {open.lists.length > 0 && (
        <>
          <Heading>Ou une liste</Heading>
          <Chips label="Une liste" of={open.lists.map((l) => ({ value: `list:${l.id}` as string | null, label: l.name }))} value={choice.from} onPick={(from) => set({ from })} wrap />
        </>
      )}
      <Heading>Quoi</Heading>
      <Chips label="Quoi" of={KINDS} value={choice.kind} onPick={(kind) => set({ kind })} wrap />
      <Heading>État</Heading>
      <Chips label="État" of={ANY_STATE} value={choice.status} onPick={(status) => set({ status })} wrap />
      <Heading>Couleurs</Heading>
      <Chips label="Couleurs" of={THEMES} value={choice.theme} onPick={(theme) => set({ theme })} wrap />
      <button type="button" onClick={close} className="btn-amber mt-6 h-[52px] shrink-0 rounded-2xl text-[17px] font-semibold">
        C’est bon
      </button>
    </>
  );
}

// ---------------------------------------------------------------------------
// The account

function SignIn({ open, onDone }: { open: Opening; onDone(next: Opening): void }) {
  const [email, setEmail] = useState(open.email ?? '');
  const [password, setPassword] = useState('');
  const [wrong, setWrong] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        setBusy(true);
        setWrong(null);
        ask('signIn', { email, password })
          .then(onDone, (e: Error) => setWrong(e.message))
          .finally(() => setBusy(false));
      }}
    >
      <Title>{open.account === 'expired' ? 'Reconnecte-toi' : 'Connecte ton compte Alvéa'}</Title>
      <p className="mb-4 text-[16px] text-ink-muted">{open.account === 'expired' ? 'Ta session est finie. Ce que tu as changé depuis attend sur ce téléphone.' : 'Le même que dans l’app : le widget montre tes listes et y écrit.'}</p>
      <div className="flex flex-col gap-2.5">
        <input required type="email" autoComplete="username" aria-label="Adresse e-mail" placeholder="Adresse e-mail" value={email} onChange={(e) => setEmail(e.target.value)} className={FIELD} />
        <input required type="password" autoComplete="current-password" aria-label="Mot de passe" placeholder="Mot de passe" value={password} onChange={(e) => setPassword(e.target.value)} className={FIELD} />
      </div>
      {wrong && <Wrong>{wrong}</Wrong>}
      <button type="submit" disabled={busy} className="btn-amber mt-4 flex h-[52px] w-full items-center justify-center gap-2 rounded-2xl text-[17px] font-semibold disabled:opacity-60">
        {busy && <LoaderCircle size={18} className="animate-spin" />} Se connecter
      </button>
      <button type="button" onClick={() => void ask('gitHub', {}).catch((e: Error) => setWrong(e.message))} className="mt-2 h-[52px] w-full rounded-2xl text-[16px] font-medium text-ink-muted ring-1 ring-line-strong ring-inset">
        Se connecter avec GitHub
      </button>
    </form>
  );
}

function Home({ open, onDone }: { open: Opening; onDone(next: Opening): void }) {
  const [leaving, setLeaving] = useState(false);
  return (
    <>
      <Title>Alvéa, sur l’écran d’accueil</Title>
      <p className="text-[16px] text-ink-muted">Connecté avec {open.email}.</p>
      {open.refused && <Wrong>Un changement a été refusé par le serveur : {open.refused}</Wrong>}
      <div className="mt-5 flex flex-col gap-2">
        {open.canPlace ? (
          <button type="button" onClick={() => void ask('place', {})} className="btn-amber h-[52px] rounded-2xl text-[17px] font-semibold">
            Placer le widget
          </button>
        ) : (
          <p className="text-[16px]">Pour le placer : garde le doigt sur ton écran d’accueil, puis Widgets, puis Alvéa.</p>
        )}
        <button type="button" onClick={() => void ask('site', {})} className="flex h-[52px] items-center justify-center gap-2 rounded-2xl text-[16px] font-medium ring-1 ring-line-strong ring-inset">
          Ouvrir Alvéa <ArrowUpRight size={18} />
        </button>
        <button type="button" onClick={() => (leaving || open.waiting === 0 ? void ask('signOut', {}).then(onDone) : setLeaving(true))} className="h-[52px] rounded-2xl text-[16px] text-ink-muted">
          {leaving ? `Se déconnecter et perdre ${open.waiting > 1 ? `${open.waiting} changements` : 'un changement'}` : 'Se déconnecter'}
        </button>
        {leaving && <p className="text-center text-[14.5px] text-ink-muted">Ils ne sont pas encore envoyés : avec du réseau, ils partent en quelques instants.</p>}
      </div>
    </>
  );
}
