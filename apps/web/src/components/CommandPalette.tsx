import { insideOf, isAgendaOnly, matches, search, searchWords, isPlace, QUIET_TYPE_KEYS, saysWhole, type AlvObject, type Hit, type HitKind, type Mark, type SearchCache, type Space } from '@alvea/model';
import { Command } from 'cmdk';
import { Check, ChevronDown, Palette, Search } from 'lucide-react';
import { useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useAllRelations, useObjectIndex, useRelationTypes, useTreePeople, type TypeIndex } from '../data/hooks';
import { opensOnPage } from '../data/open';
import { useHere } from '../data/places';
import { THEMES, useUi } from '../state/ui';
import { usePaletteActions, type PaletteCalls } from './paletteActions';
import { Hexagon, Kbd, TypeIcon, typeColor } from './ui';

type Props = PaletteCalls & { spaces: Space[]; types: TypeIndex };

/**
 * Ctrl+K / ⌘K: find anything, go anywhere, run an action. What is found is
 * decided in the model (`search`, decision 0040); here it is shown and opened.
 */
export function CommandPalette(props: Props) {
  const open = useUi((s) => s.paletteOpen);
  const setOpen = useUi((s) => s.setPaletteOpen);
  const [value, setValue] = useState('');

  // Listening as soon as the page shows: a shortcut typed right away counts.
  useLayoutEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() === 'k' && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        setOpen(!useUi.getState().paletteOpen);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [setOpen]);

  return (
    <Command.Dialog open={open} onOpenChange={setOpen} label="Palette de commandes" shouldFilter={false} value={value} onValueChange={setValue} className="glass-strong animate-pop overflow-hidden rounded-2xl">
      <Results {...props} onFirst={setValue} />
    </Command.Dialog>
  );
}

const TITLES: Record<HitKind, string> = { named: 'Éléments', written: 'Dans le contenu', linked: 'Liés' };
const SHOWN: Record<HitKind, number> = { named: 7, written: 6, linked: 4 };

function Results({ spaces, types, onFirst, ...calls }: Props & { onFirst(value: string): void }) {
  const here = useHere();
  const objects = useObjectIndex();
  const relations = useAllRelations();
  const relationTypes = useRelationTypes();
  const people = useTreePeople();
  const actions = usePaletteActions(types, calls);
  const theme = useUi((s) => s.theme);
  const { setPaletteOpen, setTheme, goToSpace, enter, openPage, select } = useUi.getState();
  const [typed, setTyped] = useState('');
  const query = useDeferredValue(typed);
  const asked = searchWords(query).length > 0;
  const [typeKey, setTypeKey] = useState<string | null>(null);
  const [only, setOnly] = useState(false);
  const [whole, setWhole] = useState<ReadonlySet<HitKind>>(new Set());
  const cache = useRef<SearchCache>(new Map());
  const spaceById = useMemo(() => new Map(spaces.map((s) => [s.id, s])), [spaces]);
  useKeyboardHeight();

  // Only where one is: an alvéole with all it holds, or those behind a door.
  const { space, inside, door, places } = here;
  const wanted = useMemo(() => {
    if (!only) return undefined;
    if (inside) {
      const held = insideOf(places, inside.id);
      return (o: AlvObject) => o.id === inside.id || held.has(o.id);
    }
    const ids = new Set(space ? [space.id] : spaces.filter((s) => s.kind === door).map((s) => s.id));
    return (o: AlvObject) => ids.has(o.spaceId);
  }, [only, inside, space, door, places, spaces]);

  const hits = useMemo(
    () => search({ objects, relations, relationTypes, typeOf: (o) => types.of(o), spaceName: (id) => spaceById.get(id)?.name, people }, query, { cache: cache.current, wanted }),
    [objects, relations, relationTypes, types, spaceById, people, query, wanted],
  );

  // What there is, by type, the most common first.
  const kinds = useMemo(() => {
    const count = new Map<string, { key: string; name: string; n: number }>();
    for (const { object } of hits) {
      const type = types.of(object);
      if (!type) continue;
      const k = count.get(type.key) ?? { key: type.key, name: type.pluralName || type.name, n: 0 };
      k.n++;
      count.set(type.key, k);
    }
    return [...count.values()].sort((a, b) => b.n - a.n);
  }, [hits, types]);
  // The type one chose has nothing left: all of them again.
  const chosen = kinds.some((k) => k.key === typeKey) ? typeKey : null;
  const kept = useMemo(() => (chosen ? hits.filter((h) => types.of(h.object)?.key === chosen) : hits), [hits, chosen, types]);
  const by = (kind: HitKind) => kept.filter((h) => h.kind === kind);

  const recent = useMemo(() => {
    if (asked) return [];
    const quiet = (o: AlvObject) => QUIET_TYPE_KEYS.has(types.of(o)?.key ?? '') || o.typeId === 'type.component' || o.typeId === 'type.person' || o.id.startsWith('github:') || isAgendaOnly(o);
    return [...objects.values()].filter((o) => !quiet(o)).sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1)).slice(0, 5);
  }, [asked, objects, types]);

  const run = (action: () => void | Promise<void>) => {
    setPaletteOpen(false);
    void action();
  };
  const open = (o: AlvObject, hit?: Hit) =>
    run(() => {
      // Read in the page: one opens it there, whatever it is.
      if (hit?.passage?.block) return openPage(o.id, o.spaceId, { block: hit.passage.block, words: searchWords(query) });
      if (isPlace(o)) {
        enter(o);
        // What one does with a repository is in its panel.
        if (o.typeId === 'type.repository') select(o.id);
        return;
      }
      if (opensOnPage(o, types.of(o))) return openPage(o.id, o.spaceId);
      goToSpace(o.spaceId);
      select(o.id);
    });

  /** Where it is, as one would say it: the alvéole it is in, the nearest one. */
  const whereIs = (o: AlvObject) => {
    const parent = places.objects.get(places.parents.get(o.id) ?? '');
    return isPlace(parent) && parent!.title ? parent!.title : spaceById.get(o.spaceId)?.name;
  };
  const line = (o: AlvObject, hit?: Hit) => {
    const type = types.of(o);
    return (
      <Command.Item key={o.id} value={`object:${o.id}`} onSelect={() => open(o, hit)} className="flex cursor-default items-start gap-2.5 rounded-xl px-3 py-2.5">
        <span className="mt-[3px] shrink-0" style={{ color: typeColor(type) }}>
          <TypeIcon name={type?.icon ?? 'box'} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex items-baseline gap-3">
            <span className="truncate">{o.title ? <Marked text={o.title} marks={hit?.title ?? []} /> : 'Sans titre'}</span>
            <span data-hint className="ml-auto max-w-[45%] shrink-0 truncate text-[11.5px] text-ink-faint opacity-70">
              {[type?.name, whereIs(o)].filter(Boolean).join(', ')}
            </span>
          </span>
          {hit?.passage && (
            <span className="mt-0.5 line-clamp-2 text-[13px] leading-snug text-ink-muted [overflow-wrap:anywhere]">
              {hit.passage.label && <span className="text-ink-faint">{hit.passage.label} : </span>}
              <Marked text={hit.passage.text} marks={hit.passage.marks} />
            </span>
          )}
        </span>
      </Command.Item>
    );
  };
  const group = (kind: HitKind) => {
    const all = by(kind);
    if (all.length === 0) return null;
    const shown = whole.has(kind) ? all.slice(0, 200) : all.slice(0, SHOWN[kind]);
    return (
      <Command.Group key={kind} heading={TITLES[kind]}>
        {shown.map((h) => line(h.object, h))}
        {!whole.has(kind) && all.length > shown.length && (
          <Item value={`more:${kind}`} onSelect={() => setWhole((w) => new Set(w).add(kind))}>
            <ChevronDown size={14} className="text-ink-faint" /> <span className="text-ink-muted">Voir les {all.length - shown.length} autres</span>
          </Item>
        )}
      </Command.Group>
    );
  };

  // A type or a place is chosen: then one looks for things, not for what to do.
  const narrowed = asked && (chosen !== null || only);
  const doing = narrowed ? [] : actions.filter((a) => matches(`${a.words} ${a.label}`, query) > 0);
  const looks = narrowed ? [] : THEMES.filter((t) => matches(`thème apparence couleurs ${t.name}`, query) > 0);
  const alveoles = narrowed ? [] : spaces.filter((s) => matches(`${s.name} alvéole`, query) > 0);
  const groups: ReactNode[] = [];
  const act = (doing.length > 0 || looks.length > 0) && [
    doing.length > 0 && (
      <Command.Group key="actions" heading="Actions">
        {doing.map((a) => (
          <Item key={a.label} value={`action:${a.label}`} onSelect={() => run(a.run)}>
            {a.icon} {a.label}
          </Item>
        ))}
      </Command.Group>
    ),
    looks.length > 0 && (
      <Command.Group key="looks" heading="Apparence">
        {looks.map((t) => (
          <Item key={t.id} value={`theme:${t.id}`} onSelect={() => run(() => setTheme(t.id))}>
            <Palette size={14} className="text-ink-muted" /> Thème {t.name}
            {t.id === theme && <Check size={14} className="ml-auto text-amber" aria-label="actif" />}
          </Item>
        ))}
      </Command.Group>
    ),
  ];
  const cells = alveoles.length > 0 && (
    <Command.Group key="spaces" heading="Alvéoles">
      {alveoles.map((s) => (
        <Item key={s.id} value={`space:${s.id}`} onSelect={() => run(() => goToSpace(s.id))}>
          <Hexagon size={18}>{s.icon}</Hexagon> {s.name}
        </Item>
      ))}
    </Command.Group>
  );
  if (!asked) {
    groups.push(
      recent.length > 0 && (
        <Command.Group key="recent" heading="Modifiés récemment">
          {recent.map((o) => line(o))}
        </Command.Group>
      ),
      act,
      cells,
    );
  } else {
    // A name one is writing comes before what one could do; the rest after.
    const named = by('named');
const start = named[0]?.title[0]?.[0];
    const sure = start !== undefined && (start === 0 || !/[\p{L}\p{N}]/u.test(named[0]!.object.title[start - 1]!));
    // "ail" is written on a page, when all that can be done with it is to move something "ailleurs".
    const written = by('written');
    const said = !sure && written.some((h) => h.passage && saysWhole(h.passage.text, query)) && !doing.some((a) => saysWhole(`${a.words} ${a.label}`, query));
    const called = alveoles.some((s) => matches(s.name, query) === 1);
    groups.push(...(called ? [cells] : []), ...(said ? [group('written')] : []), ...(sure ? [group('named'), act] : [act, group('named')]), ...(called ? [] : [cells]), ...(said ? [] : [group('written')]), group('linked'));
  }

  // The first line is the one Enter opens, as the list changes; what is read from the database comes a moment after the window.
  const read = objects.size > 0;
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    onFirst(list.current?.querySelector('[cmdk-item]')?.getAttribute('data-value') ?? '');
    list.current?.scrollTo({ top: 0 });
  }, [query, chosen, only, read, onFirst]);

  return (
    <>
      <div className="flex items-center gap-2.5 border-b border-line px-4">
        <Search size={17} className="shrink-0 text-amber" />
        <Command.Input
          autoFocus
          value={typed}
          onValueChange={(v) => {
            setTyped(v);
            setWhole(new Set());
          }}
          placeholder="Chercher un nom, un mot écrit quelque part, une action…"
          className="h-14 min-w-0 flex-1 bg-transparent text-[16px] placeholder:text-ink-faint focus:outline-none"
        />
        <span className="max-sm:hidden">
          <Kbd>Échap</Kbd>
        </span>
      </div>
      {asked && (kinds.length > 1 || (here.path.length > 0 && (hits.length > 0 || only))) && (
        <div role="group" aria-label="Filtrer les résultats" className="flex gap-1.5 overflow-x-auto border-b border-line px-3 py-2 [scrollbar-width:none]">
          {here.path.length > 0 && (
            <Chip on={only} onClick={() => setOnly((o) => !o)}>
              Dans {here.name}
            </Chip>
          )}
          {kinds.length > 1 &&
            kinds.map((k) => (
              <Chip key={k.key} on={chosen === k.key} onClick={() => setTypeKey(chosen === k.key ? null : k.key)}>
                {k.name} <span className="tabular-nums opacity-65">{k.n}</span>
              </Chip>
            ))}
        </div>
      )}
      <Command.List ref={list} className="palette-list overflow-y-auto overscroll-contain p-2">
        {asked && hits.length + doing.length + looks.length + alveoles.length === 0 && (
          <p role="status" className="px-3 py-6 text-center text-ink-faint">
            Rien trouvé{only ? ` dans ${here.name}` : ''}.
          </p>
        )}
        {groups}
      </Command.List>
    </>
  );
}

function Marked({ text, marks }: { text: string; marks: readonly Mark[] }) {
  if (marks.length === 0) return text;
  const out: ReactNode[] = [];
  let at = 0;
  for (const [start, end] of marks) {
    out.push(text.slice(at, start), <mark key={start}>{text.slice(start, end)}</mark>);
    at = end;
  }
  return [...out, text.slice(at)];
}

function Chip({ on, onClick, children }: { on: boolean; onClick(): void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      // The field keeps the hand: one goes on typing, and a phone its keyboard.
      onPointerDown={(e) => e.preventDefault()}
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
      className={`h-8 shrink-0 rounded-full px-3 text-[13px] whitespace-nowrap transition-colors ${on ? 'ui-active' : 'text-ink-muted ring-1 ring-line ring-inset hover:bg-ink/[0.06] hover:text-ink'}`}
    >
      {children}
    </button>
  );
}

function Item({ value, onSelect, children }: { value: string; onSelect: () => void; children: ReactNode }) {
  return (
    <Command.Item value={value} onSelect={onSelect} className="flex cursor-default items-center gap-2.5 rounded-xl px-3 py-2.5">
      {children}
    </Command.Item>
  );
}

/** A phone's keyboard covers the page without saying so to the styles: the list ends above it. */
function useKeyboardHeight() {
  useLayoutEffect(() => {
    const seen = window.visualViewport;
    if (!seen) return;
    const root = document.documentElement;
    const read = () => root.style.setProperty('--seen-height', `${seen.height}px`);
    read();
    seen.addEventListener('resize', read);
    return () => {
      seen.removeEventListener('resize', read);
      root.style.removeProperty('--seen-height');
    };
  }, []);
}
