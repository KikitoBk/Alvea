import {
  atLevel,
  changePulses,
  closingPulses,
  commitPulses,
  coverOf,
  hasPicture,
  levelOf,
  LEVELS,
  LINES,
  momentsOf,
  opening,
  readPeriod,
  reliefOf,
  sayPeriod,
  seeing,
  sliceAt,
  stand,
  stepFor,
  thingsOf,
  type AlvObject,
  type Crowd,
  type Id,
  type Moment,
  type Sight,
  type Space,
  type ViewDef,
} from '@alvea/model';
import { CalendarSearch, Minus, Plus } from 'lucide-react';
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Cover } from '../../components/Cover';
import { MenuAt, MenuItem, Popover } from '../../components/Menu';
import { useNarrow } from '../../components/narrow';
import { TypeIcon, typeColor } from '../../components/ui';
import { useChangesByHour, type TypeIndex } from '../../data/hooks';
import { useUi } from '../../state/ui';
import { stagePadding } from '../stage';
import { useViewObjects } from '../viewModel';
import { markAt, Names, paintGround, readInks, TUBE, type Inks, type Stage } from './ground';
import { Eye, useHands } from './hands';

const HOUR = 3_600_000;
/** From the line of time to the first line of things: the counts are on it. */
const LIFT = 25;
/** Kept on each side of what one sees, so that nothing comes in late. */
const BESIDE = 0.35;

/** Where one was in each timeline, for as long as the app is open. */
const places = new Map<Id, Sight>();

// ---------------------------------------------------------------------------
// How wide the names are

const FONTS = { line: '500 13px "Instrument Sans Variable"', title: '600 14px "Instrument Sans Variable"', more: '400 12.5px "Instrument Sans Variable"' };
const known = new Map<string, number>();
let pen: CanvasRenderingContext2D | null = null;
function measure(text: string, as: keyof typeof FONTS): number {
  const key = `${as} ${text}`;
  let w = known.get(key);
  if (w === undefined) {
    pen ??= document.createElement('canvas').getContext('2d')!;
    pen.font = FONTS[as];
    known.set(key, (w = Math.ceil(pen.measureText(text).width) + 1));
  }
  return w;
}
/** Names are measured once their typeface is there. */
function useLettering(): boolean {
  const [ready, setReady] = useState(() => Object.values(FONTS).every((f) => document.fonts.check(f)));
  useEffect(() => {
    if (ready) return;
    void Promise.all([...Object.values(FONTS), '800 100px "Bricolage Grotesque Variable"'].map((f) => document.fonts.load(f))).finally(() => {
      known.clear();
      setReady(true);
    });
  }, [ready]);
  return ready;
}

/** The minute it is: today moves on while the app stays open. */
function useNow(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(t);
  }, []);
  return now;
}

/** A finger needs more room than a pointer. */
const useCoarse = () => useState(() => window.matchMedia('(pointer: coarse)').matches)[0];

// ---------------------------------------------------------------------------

/**
 * All that has a date, on one line of time, from the century to the hour
 * (decision 0056). It is read from what there is, each time: where one looks is
 * the only thing of its own, and it is not kept.
 */
export function TimelineView({ view, objects, types }: { view: ViewDef; objects: AlvObject[]; types: TypeIndex; spaces: Map<string, Space>; showSpace: boolean }) {
  const rows = useViewObjects(view, objects, types);
  // Commits are not things one goes through: they are told by how many there are.
  const commits = useViewObjects(
    useMemo(() => ({ ...view, query: { ...view.query, typeKeys: view.query.typeKeys?.length ? ['-'] : ['commit'] } }), [view]),
    objects,
    types,
  );
  const history = useChangesByHour(view.spaceId);
  const now = useNow();
  const today = new Date(now).toDateString();
  const lettered = useLettering();
  const coarse = useCoarse();
  const line = coarse ? 38 : 32;

  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const sky = useRef<HTMLDivElement>(null);
  const beads = useRef<HTMLDivElement>(null);
  const said = useRef<HTMLSpanElement>(null);
  const stage = useStageOf(box);
  const count = Math.max(3, Math.floor((stage.ground - LIFT - stage.top - stage.sky) / line));

  const moments = useMemo(() => momentsOf(rows, types.of, new Date()), [rows, types, today]);
  const things = useMemo(() => thingsOf(moments, measure, count), [moments, count, lettered]);
  const standing = useMemo(() => stand(things, count), [things, count]);
  const changes = useMemo(() => reliefOf(changePulses(rows, history)), [rows, history]);
  const closed = useMemo(() => closingPulses(rows), [rows]);
  const done = useMemo(() => reliefOf([...commitPulses(commits), ...closed].sort((a, b) => a.at - b.at)), [commits, closed]);
  const closings = useMemo(() => reliefOf(closed), [closed]);

  /** What is drawn: which step of the scale, and between which moments. */
  const [part, setPart] = useState({ step: 0, from: 0, to: 0 });
  const [level, setLevel] = useState<string>('');
  /** What was done around where one points, under the line of time. */
  const [slice, setSlice] = useState<ReturnType<typeof sliceAt> | null>(null);
  const [crowd, setCrowd] = useState<{ of: Crowd; x: number; y: number } | null>(null);

  const theme = useUi((s) => s.theme);
  const inks = useRef<Inks | null>(null);
  const names = useRef(new Names());
  // The last of everything, for what is painted between two renders.
  // In the order of time, for the keyboard and what reads the screen.
  const seen = useMemo(() => standing.seen(part.step, part.from, part.to).sort((a, b) => things[a]!.start - things[b]!.start || a - b), [standing, things, part]);
  const groups = useMemo(() => standing.groups(part.step).filter((g) => g.to >= part.from && g.from <= part.to), [standing, part]);
  const latest = useRef({ stage, things, moments, standing, seen, groups, part, now, changes, done, slice, types, line });
  latest.current = { stage, things, moments, standing, seen, groups, part, now, changes, done, slice, types, line };

  const paint = useCallback(() => {
    const at = eye.current!;
    const { stage, part, now, changes, done, slice } = latest.current;
    const ctx = canvas.current?.getContext('2d');
    if (!ctx || !stage.width) return;
    // Out of what is drawn, or nearer: the rest is asked for, and what is there goes on meanwhile.
    const step = stepFor(at.sight.scale);
    const [from, to] = [at.when(0), at.when(stage.width)];
    const more = (to - from) * BESIDE;
    if (step !== part.step || from < part.from || to > part.to) setPart({ step, from: from - more, to: to + more });
    const stems = place(at);
    inks.current ??= readInks(box.current!);
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const naming = names.current.step(at.sight.scale, performance.now());
    paintGround(ctx, at, stage, inks.current, names.current, dpr, now, changes, done, stems, slice);
    if (said.current) {
      const text = sayPeriod(at.sight, stage.width);
      if (said.current.textContent !== text) said.current.textContent = text;
    }
    setLevel(levelOf(at.sight, stage.free));
    if (naming) at.ask();
  }, []);

  const eye = useRef<Eye | null>(null);
  eye.current ??= new Eye({ at: now, scale: HOUR }, () => paint());

  /** From where the things on the screen are counted: they go along all together, and one by one only when one goes nearer. */
  const origin = useRef({ at: now, scale: 0 });
  /** What was last written on each element: writing it again would cost as much as changing it. */
  const written = useRef(new WeakMap<Element, Record<string, string>>());
  const write = (el: HTMLElement, what: string, value: string) => {
    let was = written.current.get(el);
    if (!was) written.current.set(el, (was = {}));
    if (was[what] === value) return;
    was[what] = value;
    if (what.startsWith('--')) el.style.setProperty(what, value);
    else el.style[what as 'width'] = value;
  };
  /** Puts each thing over its moment, and says where they hold to the line of time. */
  const place = (at: Eye) => {
    const { stage, things, moments, standing, part, types, line } = latest.current;
    const stems: Array<{ x: number; up: number; color: string }> = [];
    const { scale } = at.sight;
    const inksNow = (inks.current ??= readInks(box.current!));
    if (origin.current.scale !== scale || Math.abs(at.sight.at - origin.current.at) > 40_000 * scale) origin.current = { at: at.sight.at, scale };
    const shift = at.x(origin.current.at);
    const along = `translateX(${Math.round(shift * 2) / 2}px)`;
    if (sky.current) write(sky.current, 'transform', along);
    if (beads.current) write(beads.current, 'transform', along);
    for (const el of (sky.current?.children ?? []) as Iterable<HTMLElement>) {
      const i = Number(el.dataset.i);
      const t = things[i];
      const m = moments[i];
      if (!t || !m) continue;
      const large = Number(el.dataset.rows) > 0 && t.large;
      const name = large ? large.width : t.width;
      const lasts = (t.end - t.start) / scale;
      const x = at.x(t.start);
      const isLong = lasts >= name;
      if (isLong !== el.hasAttribute('data-long')) el.toggleAttribute('data-long', isLong);
      // A life can be a million pixels long: only what is near the screen is there.
      const [left, right] = lasts < 2000 ? [x, x + Math.max(name, lasts)] : [Math.max(x, -300), Math.min(x + lasts, stage.width + 300)];
      write(el, 'transform', `translateX(${Math.round(left === x ? (t.start - origin.current.at) / scale : left - shift)}px)`);
      write(el, 'width', `${Math.round(Math.max(0, right - left)) - (isLong ? 2 : 0)}px`);
      const [colour, text] = el.children as unknown as [HTMLElement, HTMLElement];
      if (!isLong) write(colour, 'width', `${Math.round(Math.max(0, lasts))}px`);
      if (m.every) {
        const apart = m.every / scale;
        write(colour, '--every', `${apart < 7 ? 4 : apart}px`);
        write(colour, '--first', `${apart < 7 ? 0 : (x - left) % apart}px`);
      }
      // Its name stays in sight while any of it is.
      write(text, 'transform', `translateX(${Math.round(Math.max(0, Math.min(stage.left - 12 - left, right - left - name)))}px)`);
      if (el.dataset.leaving === undefined && m.said !== 'made' && !m.every && lasts < name * 1.4 && x > -4 && x < stage.width) stems.push({ x: Math.round(x * 2) / 2, up: LIFT + standing.row(i, part.step) * line + 4, color: inksNow.of(typeColor(m.type)) });
    }
    for (const el of (beads.current?.children ?? []) as Iterable<HTMLElement>) {
      const half = 23;
      const [a, b] = [at.x(Number(el.dataset.from)) + half, at.x(Number(el.dataset.to)) - half];
      const x = a > b ? (a + b) / 2 : Math.max(a, Math.min(b, at.x(Number(el.dataset.middle))));
      write(el, 'transform', `translate(-50%, -50%) translateX(${Math.round(x - shift)}px)`);
    }
    return stems;
  };

  // Its size, and the place one was at, or where there is something to see.
  const opened = useRef(false);
  const ready = stage.width > 0 && objects.length > 0;
  useLayoutEffect(() => {
    const c = canvas.current;
    if (!c || !stage.width) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    c.width = Math.round(stage.width * dpr);
    c.height = Math.round(stage.height * dpr);
    const e = eye.current!;
    e.width = stage.width;
    e.middle = stage.middle;
    if (ready && !opened.current) {
      opened.current = true;
      e.see(places.get(view.id) ?? opening(moments, now, stage.width));
    }
    paint();
  }, [stage, ready]);
  useEffect(() => {
    const e = eye.current!;
    return () => {
      if (opened.current) places.set(view.id, e.sight);
      e.end();
    };
  }, [view.id]);
  // What is drawn is put in place before it is shown.
  useLayoutEffect(() => paint());
  useEffect(() => {
    inks.current = null;
    // The theme is on the page a moment after it is chosen.
    const t = requestAnimationFrame(() => {
      inks.current = null;
      paint();
    });
    return () => cancelAnimationFrame(t);
  }, [theme, lettered]);

  const fly = useCallback((to: Sight) => eye.current!.fly(to), []);
  const toToday = useCallback(() => {
    const e = eye.current!;
    e.fly({ at: Date.now(), scale: Math.min(e.sight.scale, LEVELS[1].span / e.width) });
  }, []);
  useHands(box, eye.current, toToday);

  const show = (from: number, to: number) => {
    const e = eye.current!;
    e.fly(seeing(from, to, stage.free * 0.9));
  };
  const openCrowd = (of: Crowd, at: { clientX: number; clientY: number }) => {
    const [first] = of.things;
    if (of.things.length === 1) return useUi.getState().select(moments[first!]!.object.id);
    // Those of one moment never part, however near one goes.
    if (of.last - of.first > 90 * 15_000) return show(of.first, of.last);
    setCrowd({ of, x: at.clientX, y: at.clientY });
  };
  /** A pointer passes over it; a finger touches it. */
  const point = (e: React.PointerEvent) => {
    if (e.type === 'pointermove' && (e.pointerType !== 'mouse' || e.buttons)) return;
    const r = box.current!.getBoundingClientRect();
    const y = e.clientY - r.top;
    const inside = y > stage.ground + TUBE && y < stage.ground + TUBE + stage.depth && !(e.target as Element).closest('button');
    const at = eye.current!.when(e.clientX - r.left);
    if (!inside || at > now) return void (slice && setSlice(null));
    if (slice && at >= slice.from && at < slice.to) return;
    const next = sliceAt(at, eye.current!.sight.scale);
    setSlice(changes.count(next.from, next.to) + done.count(next.from, next.to) > 0 ? next : null);
  };

  /** The keyboard goes from one to the next, also to those beside the screen. */
  const follow = (e: React.FocusEvent) => {
    const t = things[Number((e.target as HTMLElement).closest<HTMLElement>('.timeline-item')?.dataset.i ?? -1)];
    const at = eye.current!;
    if (t && (at.x(t.start) > stage.width - 80 || at.x(t.end) < stage.left)) at.fly({ ...at.sight, at: t.start });
  };
  /** Twice on the sky goes nearer; once on a date of the line of time shows it whole. */
  const tap = (e: React.MouseEvent, twice: boolean) => {
    if ((e.target as Element).closest('button')) return;
    const r = box.current!.getBoundingClientRect();
    const [x, y] = [e.clientX - r.left, e.clientY - r.top];
    const onLine = y >= stage.ground && y <= stage.ground + TUBE;
    if (twice && !onLine) eye.current!.wheel(3, x);
    const mark = !twice && onLine ? markAt(eye.current!.when(x), eye.current!.sight.scale) : null;
    if (mark) show(mark.from, mark.to);
  };

  // What has just left because one went farther fades, where it was.
  const before = useRef({ standing, step: part.step, seen });
  const leaving = useMemo(() => {
    const was = before.current;
    if (was.standing !== standing || was.step === part.step) return [];
    const still = new Set(seen);
    return was.seen.filter((i) => !still.has(i)).map((i) => ({ i, step: was.step }));
  }, [standing, seen, part.step]);
  const [gone, setGone] = useState<typeof leaving | null>(null);
  useEffect(() => {
    before.current = { standing, step: part.step, seen };
    if (leaving.length === 0) return;
    const t = window.setTimeout(() => setGone(leaving), 200);
    return () => window.clearTimeout(t);
  }, [standing, part.step, seen, leaving]);

  return (
    <div ref={box} tabIndex={0} role="region" aria-label="Frise" data-testid="timeline-view" data-level={level} onPointerMove={point} onPointerDown={point} onPointerLeave={(e) => e.pointerType === 'mouse' && setSlice(null)} onFocus={follow} onClick={(e) => tap(e, false)} onDoubleClick={(e) => tap(e, true)} className="timeline absolute inset-0 touch-none overflow-hidden outline-none select-none">
      <canvas ref={canvas} aria-hidden className="absolute inset-0 size-full" />
      <div className="absolute inset-x-0 top-0" style={{ height: stage.ground - LIFT }}>
        <div ref={sky} className="absolute inset-x-0 bottom-0">
          {seen.map((i) => {
            const m = moments[i]!;
            const large = standing.isLarge(i, part.step);
            return <Standing key={m.id} i={i} moment={m} row={standing.row(i, part.step)} rows={large ? things[i]!.large!.rows : 0} line={line} />;
          })}
          {leaving !== gone && leaving.map(({ i, step }) => moments[i] && <Standing key={`${moments[i]!.id} leaving`} i={i} moment={moments[i]!} row={standing.row(i, step)} rows={standing.isLarge(i, step) ? things[i]!.large!.rows : 0} line={line} leaving />)}
        </div>
      </div>
      <div ref={beads} className="absolute left-0 h-0 w-0" style={{ top: stage.ground - 11 }}>
        {groups.map((g) => (
          <button
            key={g.from}
            type="button"
            data-testid="timeline-count"
            data-from={g.from}
            data-to={g.to}
            data-middle={g.middle}
            aria-label={`${g.things.length} de plus, ${sliceAt(g.first, (g.to - g.from) / 18).name}`}
            onClick={(e) => openCrowd(g, e)}
            className="timeline-count absolute top-0 left-0"
          >
            +{g.things.length}
          </button>
        ))}
      </div>
      {slice && <Told slice={slice} changes={changes.count(slice.from, slice.to)} done={done.count(slice.from, slice.to)} closed={closings.count(slice.from, slice.to)} x={eye.current.x((slice.from + slice.to) / 2)} stage={stage} />}
      {moments.length === 0 && (
        <div className="timeline-empty absolute inset-x-6 top-[36%] text-center">
          <p className="font-display text-[26px] font-bold">Rien ici pour l’instant</p>
          <p className="mt-1 text-ink-muted">Ce qu’on ajoute se pose sur la ligne, à sa date.</p>
        </div>
      )}

      <Controls
        level={level}
        said={said}
        onLevel={(key) => fly(atLevel(key, eye.current!.sight, Date.now(), stage.free))}
        onNearer={(by) => eye.current!.wheel(by, eye.current!.middle)}
        onToday={toToday}
        onShow={show}
        onAll={moments.length > 0 ? () => show(Math.min(...moments.map((m) => m.start)), Math.max(...moments.map((m) => m.end), now)) : undefined}
      />
      {crowd && (
        <div data-apart onClick={(e) => e.stopPropagation()}>
          <MenuAt label="Au même moment" x={crowd.x} y={crowd.y} width={300} onClose={() => setCrowd(null)}>
            {crowd.of.things.slice(0, 200).map((i) => {
              const m = moments[i];
              return (
                m && (
                  <MenuItem
                    key={m.id}
                    icon={<TypeIcon name={m.type?.icon ?? 'box'} size={16} />}
                    onClick={() => {
                      setCrowd(null);
                      useUi.getState().select(m.object.id);
                    }}
                  >
                    {m.title ?? (m.object.title || 'Sans titre')}
                  </MenuItem>
                )
              );
            })}
          </MenuAt>
        </div>
      )}
    </div>
  );
}

/** How the screen is shared, and again when it changes: turned, or the filters on two lines. */
function useStageOf(box: React.RefObject<HTMLDivElement | null>): Stage & { middle: number; free: number; sky: number } {
  const narrow = useNarrow();
  const [stage, setStage] = useState({ width: 0, height: 0, left: 0, middle: 0, free: 1, top: 0, sky: 0, ground: 0, depth: 0 });
  useLayoutEffect(() => {
    const el = box.current!;
    const read = () => {
      const { clientWidth: width, clientHeight: height } = el;
      const pad = stagePadding();
      const [left, right, top] = [parseFloat(pad.left), parseFloat(pad.right), parseFloat(pad.top)];
      const depth = narrow ? 40 : Math.round(Math.min(92, Math.max(54, height * 0.1)));
      // Under it, what one goes with; on a phone, the comb too.
      const ground = Math.max(top + 90, height - depth - TUBE - (narrow ? 200 : 88));
      // Above what stands there, the name of the period.
      const next = { width, height, left, middle: (left + width - right) / 2, free: Math.max(1, width - left - right), top: top - 6, sky: Math.round((ground - top) * (narrow ? 0.12 : 0.22)), ground, depth };
      setStage((was) => (JSON.stringify(was) === JSON.stringify(next) ? was : next));
    };
    read();
    const sized = new ResizeObserver(read);
    sized.observe(el);
    const bar = document.querySelector('[data-testid="filter-bar"]');
    if (bar) sized.observe(bar);
    return () => sized.disconnect();
  }, [box, narrow]);
  return stage;
}

/** A thing on its line: its name over how long it lasts, or all of it where there is room. */
const Standing = memo(function Standing({ i, moment: m, row, rows, line, leaving }: { i: number; moment: Moment; row: number; rows: number; line: number; leaving?: boolean }) {
  const selected = useUi((s) => s.selectedId === m.object.id);
  const title = m.title ?? (m.object.title || 'Sans titre');
  const cover = rows === LINES.picture && coverOf(m.object) !== null;
  const photo = hasPicture(m.object) && coverOf(m.object) === null;
  return (
    <button
      type="button"
      tabIndex={leaving ? -1 : undefined}
      aria-hidden={leaving}
      data-i={i}
      data-rows={rows}
      data-object={m.object.id}
      data-testid={leaving ? undefined : 'timeline-item'}
      data-said={m.said}
      data-large={rows > LINES.band ? '' : undefined}
      data-every={m.every ? '' : undefined}
      data-soft={m.soft ? (m.every ? 'end' : '') : undefined}
      data-leaving={leaving ? '' : undefined}
      aria-label={`${title}, ${m.when}`}
      title={rows > 0 && !photo ? undefined : `${title}, ${m.when}`}
      onClick={() => useUi.getState().select(m.object.id)}
      onDoubleClick={() => useUi.getState().openPage(m.object.id)}
      className={`timeline-item ${selected ? 'is-selected' : ''} ${m.done ? 'is-done' : ''} ${photo ? 'is-photo' : cover ? 'has-cover' : ''}`}
      style={{ '--chip': typeColor(m.type), bottom: row * line, height: (rows || 1) * line - 4 } as React.CSSProperties}
    >
      <span aria-hidden className="timeline-lasts" />
      {photo ? (
        <span className="absolute inset-0 rounded-[inherit]">
          <Cover object={m.object} type={m.type} named className="size-full rounded-[inherit]" />
        </span>
      ) : (
        <span className="timeline-name">
          {cover && <Cover object={m.object} type={m.type} named className="h-full shrink-0 rounded-[8px]" />}
          {rows > LINES.band ? (
            <span className="flex min-w-0 flex-col justify-center gap-0.5 text-left">
              <span className={`text-[14px] leading-[1.2] font-semibold ${cover ? 'line-clamp-3 whitespace-normal' : 'truncate'}`}>{title}</span>
              <span className="truncate text-[12.5px] font-normal text-ink-muted">{m.when}</span>
            </span>
          ) : (
            <>
              <span className="truncate">{title}</span>
              {rows === LINES.band && <span className="ml-2.5 text-[12.5px] font-normal text-ink-muted">{m.when}</span>}
            </>
          )}
        </span>
      )}
    </button>
  );
});

/** What was done in a part of the calendar, in words. */
function Told({ slice, changes, done, closed, x, stage }: { slice: ReturnType<typeof sliceAt>; changes: number; done: number; closed: number; x: number; stage: Stage }) {
  const many = (n: number, word: string) => (n === 0 ? null : `${n.toLocaleString('fr-FR')} ${word}${n > 1 ? 's' : ''}`);
  return (
    <p role="status" className="menu-solid pointer-events-none absolute z-10 w-max max-w-64 -translate-x-1/2 rounded-xl px-3 py-1.5 text-[13px]" style={{ left: Math.max(130, Math.min(stage.width - 130, x)), bottom: stage.height - stage.ground + 14 }}>
      <span className="block font-semibold first-letter:uppercase">{slice.name}</span>
      <span className="text-ink-muted">{[many(changes, 'modification'), many(done - closed, 'commit'), closed === 0 ? null : `${closed.toLocaleString('fr-FR')} ${closed > 1 ? 'issues fermées' : 'issue fermée'}`].filter(Boolean).join(', ')}</span>
    </p>
  );
}

const ROUND = 'grid size-11 shrink-0 place-items-center rounded-full text-ink-muted transition-colors hover:bg-ink/[0.07] hover:text-ink';

/** Where one is, and how to go elsewhere: under the line of time, where a thumb is. */
function Controls({ level, said, onLevel, onNearer, onToday, onShow, onAll }: { level: string; said: React.RefObject<HTMLSpanElement | null>; onLevel(key: (typeof LEVELS)[number]['key']): void; onNearer(by: number): void; onToday(): void; onShow(from: number, to: number): void; onAll?(): void }) {
  return (
    <div data-apart onPointerDown={(e) => e.stopPropagation()} onClick={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()} className="timeline-controls">
      <div className="liquid liquid-dense flex items-center rounded-full p-1">
        <Popover
          label="Aller à une date"
          buttonTitle="Aller à une date"
          width={300}
          buttonClass="flex h-11 min-w-0 items-center gap-2 rounded-full pr-4 pl-3.5 text-left transition-colors hover:bg-ink/[0.07]"
          button={
            <>
              <CalendarSearch size={17} className="shrink-0 text-ink-muted" />
              <span ref={said} data-testid="timeline-period" className="font-display w-[13.6em] truncate text-[16px] font-bold first-letter:uppercase max-md:w-[13.4em] max-md:text-[15px]" />
            </>
          }
        >
          {(close) => <GoTo onShow={onShow} onAll={onAll} close={close} />}
        </Popover>
        <button type="button" onClick={onToday} className="h-11 shrink-0 rounded-full px-3.5 font-medium text-ink-muted transition-colors hover:bg-ink/[0.07] hover:text-ink">
          Aujourd’hui
        </button>
      </div>
      <div className="liquid liquid-dense flex items-center rounded-full p-1">
        <button type="button" onClick={() => onNearer(1 / 2)} aria-label="Plus loin" title="Plus loin" className={ROUND}>
          <Minus size={17} />
        </button>
        <div role="radiogroup" aria-label="Échelle" className="flex">
          {LEVELS.map((l) => (
            <button key={l.key} type="button" role="radio" aria-checked={level === l.key} onClick={() => onLevel(l.key)} className={`h-11 rounded-full px-3 font-medium transition-colors ${level === l.key ? 'ui-active' : 'text-ink-muted hover:text-ink'}`}>
              {l.label}
            </button>
          ))}
        </div>
        <button type="button" onClick={() => onNearer(2)} aria-label="Plus près" title="Plus près" className={ROUND}>
          <Plus size={17} />
        </button>
      </div>
    </div>
  );
}

/** A date as one says it: a year, a month, a day, a century. */
function GoTo({ onShow, onAll, close }: { onShow(from: number, to: number): void; onAll?(): void; close(): void }) {
  const [text, setText] = useState('');
  const period = readPeriod(text);
  const go = (e: React.FormEvent) => {
    e.preventDefault();
    if (!period) return;
    close();
    onShow(period.from, period.to);
  };
  return (
    <form onSubmit={go} className="flex flex-col gap-2.5 p-3.5">
      <input autoFocus value={text} onChange={(e) => setText(e.target.value)} aria-label="Date" placeholder="1998, mars 2024, 14 juillet…" enterKeyHint="go" className="h-11 rounded-xl bg-field px-3 text-[16px] ring-1 ring-line outline-none ring-inset focus:ring-2 focus:ring-amber" />
      {text.trim() !== '' && !period && <p className="px-1 text-[13px] text-ink-muted">Une année, un mois, un jour, ou « XIXe siècle ».</p>}
      <div className="flex gap-2">
        {onAll && (
          <button
            type="button"
            onClick={() => {
              close();
              onAll();
            }}
            className="h-10 flex-1 rounded-xl px-3 font-medium text-ink-muted ring-1 ring-line ring-inset hover:bg-ink/[0.06] hover:text-ink"
          >
            Tout voir
          </button>
        )}
        <button type="submit" disabled={!period} className="btn-amber h-10 flex-1 rounded-xl px-3 font-semibold disabled:opacity-50">
          Y aller
        </button>
      </div>
    </form>
  );
}
