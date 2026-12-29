import {
  atLevel,
  changePulses,
  closingPulses,
  commitPulses,
  levelOf,
  LEVELS,
  momentsOf,
  opening,
  redate,
  reliefOf,
  sayPeriod,
  seeing,
  sliceAt,
  stepFor,
  thingsOf,
  TOGETHER,
  trackPlaces,
  tracksOf,
  TREE_TYPE,
  treeTrack,
  type AlvObject,
  type Crowd,
  type Id,
  type Moment,
  type Relief,
  type Sight,
  type Space,
  type Thing,
  type TrackSettings,
  type ViewDef,
  withLives,
} from '@alvea/model';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { MenuAt, MenuItem } from '../../components/Menu';
import { useNarrow } from '../../components/narrow';
import { TypeIcon, typeColor } from '../../components/ui';
import { useChangesByHour, useDb, useLives, type TypeIndex } from '../../data/hooks';
import { useHere } from '../../data/places';
import { updateView } from '../../data/repo';
import { useUi } from '../../state/ui';
import { stagePadding } from '../stage';
import { useViewObjects } from '../viewModel';
import { Controls, Told } from './Controls';
import { markAt, Names, paintGround, readInks, TUBE, type Inks, type Stage, type Stem } from './ground';
import { Eye, useHands } from './hands';
import { openMoment, Standing } from './Item';
import { measure, useLettering } from './lettering';
import { useLift } from './lift';
import { FOOT, Shelf, SHELF, shelfOf, TracksButton, tried, useStack, useTrackNames, type Laid, type Stack, type TrackActs } from './Tracks';

const HOUR = 3_600_000;
/** From the line of time to the first line of things: the counts are on it. */
const LIFT = 25;
/** Kept on each side of what one sees, so that nothing comes in late. */
const BESIDE = 0.35;
/** The same, up and down the tracks: in pixels. */
const ABOVE = 240;

/** Where one was in each timeline, for as long as the app is open. */
const places = new Map<Id, Sight & { rise: number }>();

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

interface Latest {
  stage: ReturnType<typeof useStageOf>;
  room: number;
  stack: Stack;
  things: readonly Thing[];
  moments: readonly Moment[];
  trackAt: Int16Array;
  bottomOf(i: number, step: number): number;
  part: { step: number; from: number; to: number; up: number };
  now: number;
  changes: Relief;
  done: Relief;
  slice: ReturnType<typeof sliceAt> | null;
  types: TypeIndex;
}

/**
 * All that has a date, on one line of time, from the century to the hour
 * (decision 0056). It is read from what there is, each time: where one looks is
 * the only thing of its own, and it is not kept.
 */
export function TimelineView({ view, objects, types }: { view: ViewDef; objects: AlvObject[]; types: TypeIndex; spaces: Map<string, Space>; showSpace: boolean }) {
  const db = useDb();
  const here = useHere();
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
  const pile = useRef<HTMLDivElement>(null);
  const sky = useRef<HTMLDivElement>(null);
  const beads = useRef<HTMLDivElement>(null);
  const floors = useRef<HTMLDivElement>(null);
  const shelves = useRef<HTMLDivElement>(null);
  const hand = useRef<HTMLDivElement>(null);
  const said = useRef<HTMLSpanElement>(null);
  const stage = useStageOf(box);

  const eye = useRef<Eye | null>(null);
  eye.current ??= new Eye({ at: now, scale: HOUR }, () => paint());

  const lives = useLives();
  const moments = useMemo(() => withLives(momentsOf(rows, types.of, new Date()), lives), [rows, types, today, lives]);
  const latest = useRef({} as Latest);
  const { lift, lifted, held, landed, first } = useLift(box, eye.current, types, latest);
  // What was let go is where the database says it is.
  useMemo(() => (landed.current = null), [moments]);
  const things = useMemo(() => thingsOf(moments, measure, first), [moments, lettered, first]);

  // The tracks, as they are kept, or as one is just setting them.
  const insideId = view.query.within ?? null;
  const [trying, setTrying] = useState<{ settings: TrackSettings | undefined } | null>(null);
  const settings = trying ? trying.settings : view.config.tracks;
  const kept = JSON.stringify(view.config.tracks);
  const writing = useRef(0);
  const giving = useRef(0);
  // One can go faster than what is written comes back: what was asked last holds until then.
  useEffect(() => {
    if (trying && writing.current === 0 && JSON.stringify(trying.settings) === kept) setTrying(null);
  }, [kept, trying]);
  const acts: TrackActs = {
    settings,
    set(next) {
      if (JSON.stringify(next) === JSON.stringify(settings)) return;
      setTrying({ settings: next });
      writing.current++;
      window.clearTimeout(giving.current);
      void updateView(db, view, { config: { ...view.config, tracks: next } }).finally(() => {
        writing.current--;
        // Should it never come back as it was asked: someone else set them at the same time.
        if (writing.current === 0) giving.current = window.setTimeout(() => setTrying(null), 4000);
      });
    },
  };
  /** One of them, while it is taken up or down. */
  const [moving, setMoving] = useState<{ key: string; to: number } | null>(null);
  const trees = useMemo(() => rows.filter((o) => o.typeId === TREE_TYPE && lives.has(o.id)).map((o) => o.id), [rows, lives]);
  const among = useMemo(() => [...trackPlaces(here.places, here.spaces.map((s) => s.id), view.spaceId, insideId), ...trees.map(treeTrack)], [here.places, here.spaces, view.spaceId, insideId, trees]);
  const all = useMemo(() => tracksOf(moments.map((m) => m.object), among, settings), [moments, among, settings]);
  const shown = useMemo(() => {
    const order = moving && tried(all, moving.key, moving.to);
    return order ? order.flatMap((key) => all.find((t) => t.key === key) ?? []) : all;
  }, [all, moving]);
  const several = all.length > 1;
  const room = stage.ground - stage.top;
  const stack = useStack(shown, things, { room: room - Math.round(stage.sky * (several ? 0.35 : 1)), line, lift: LIFT, width: stage.free });
  const named = useTrackNames(view.spaceId, insideId);
  /** Of each thing: its track, and its rank on it. */
  const [trackAt, rankAt] = useMemo(() => {
    const at = new Int16Array(things.length).fill(-1);
    const rank = new Int32Array(things.length);
    stack.tracks.forEach((t, k) => t.own.forEach((i, j) => ((at[i] = k), (rank[i] = j))));
    return [at, rank];
  }, [stack, things]);

  const changes = useMemo(() => reliefOf(changePulses(rows, history)), [rows, history]);
  const closed = useMemo(() => closingPulses(rows), [rows]);
  const done = useMemo(() => reliefOf([...commitPulses(commits), ...closed].sort((a, b) => a.at - b.at)), [commits, closed]);
  const closings = useMemo(() => reliefOf(closed), [closed]);

  /** What is drawn: which step of the scale, between which moments, and how far up the tracks. */
  const [part, setPart] = useState({ step: 0, from: 0, to: 0, up: 0 });
  const [level, setLevel] = useState<string>('');
  /** What was done around where one points, under the line of time. */
  const [slice, setSlice] = useState<ReturnType<typeof sliceAt> | null>(null);
  const [crowd, setCrowd] = useState<{ of: Crowd; own: readonly number[]; x: number; y: number } | null>(null);

  const theme = useUi((s) => s.theme);
  const inks = useRef<Inks | null>(null);
  const names = useRef(new Names());
  // The last of everything, for what is painted between two renders.
  // Track by track, in the order of time: for the keyboard, and what reads the screen.
  const near = useMemo(() => stack.tracks.filter((t) => t.base + t.high > part.up - ABOVE && t.base < part.up + room + ABOVE), [stack, part.up, room]);
  const seen = useMemo(() => near.flatMap((t) => t.standing.seen(part.step, part.from, part.to).map((j) => t.own[j]!).sort((a, b) => things[a]!.start - things[b]!.start || a - b)), [near, things, part.step, part.from, part.to]);
  const groups = useMemo(() => near.flatMap((track) => track.standing.groups(part.step).flatMap((of) => (of.to >= part.from && of.from <= part.to ? [{ track, of }] : []))), [near, part.step, part.from, part.to]);
  const rowOf = (i: number, step: number) => stack.tracks[trackAt[i]!]?.standing.row(rankAt[i]!, step) ?? -1;
  const rowsOf = (i: number, step: number) => (stack.tracks[trackAt[i]!]?.standing.isLarge(rankAt[i]!, step) ? things[i]!.large!.rows : 0);
  /** From the line of time to under a thing. */
  const bottomOf = (i: number, step: number) => (stack.tracks[trackAt[i]!]?.base ?? 0) + (stack.bare ? LIFT : FOOT) + rowOf(i, step) * line;
  latest.current = { stage, room, stack, things, moments, trackAt, bottomOf, part, now, changes, done, slice, types };

  /** The height one was at, while there is not enough under it to be there yet. */
  const back = useRef<{ want: number; got: number } | null>(null);
  const paint = useCallback(() => {
    const at = eye.current!;
    const { stage, room, stack, part, now, changes, done, slice } = latest.current;
    const ctx = canvas.current?.getContext('2d');
    if (!ctx || !stage.width) return;
    // Out of what is drawn, or nearer: the rest is asked for, and what is there goes on meanwhile.
    const step = stepFor(at.sight.scale);
    const [from, to] = [at.when(0), at.when(stage.width)];
    const more = (to - from) * BESIDE;
    at.most = Math.max(0, Math.round(stack.tall - room));
    // The tracks grow while the trees are read: one goes back up with them, unless one has moved meanwhile.
    if (back.current?.got === at.rise) at.rise = back.current.want;
    else back.current = null;
    at.rise = Math.min(at.rise, at.most);
    if (back.current) back.current = back.current.want === at.rise ? null : { want: back.current.want, got: at.rise };
    /** How much of the tracks is under the line of time: the first ones are seen first. */
    const under = at.most - at.rise;
    if (step !== part.step || from < part.from || to > part.to || Math.abs(under - part.up) > ABOVE / 2) setPart({ step, from: from - more, to: to + more, up: under });
    if (pile.current) write(pile.current, 'transform', `translateY(${Math.round(under)}px)`);
    const stems = place(at, under);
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
  /** Puts each thing over its moment, and says where they hold to the line of time. `under`: of the tracks, what is below it. */
  const place = (at: Eye, under: number): Stem[] => {
    const { stage, stack, things, moments, trackAt, bottomOf, part, types } = latest.current;
    const stems: Stem[] = [];
    const { scale } = at.sight;
    const inksNow = (inks.current ??= readInks(box.current!));
    if (origin.current.scale !== scale || Math.abs(at.sight.at - origin.current.at) > 40_000 * scale) origin.current = { at: at.sight.at, scale };
    const shift = at.x(origin.current.at);
    // The name of a track one is in the middle of stays at the top.
    const top = under + stage.ground - stage.top;
    const down = stack.tracks.map((t) => (stack.bare || at.most <= 0 ? 0 : Math.round(Math.max(0, Math.min(t.high - SHELF, shelfOf(t) + SHELF - top)))));
    for (const list of [floors.current, shelves.current]) stack.tracks.forEach((_, k) => list?.children[k] && write(list.children[k] as HTMLElement, 'transform', `translateY(${down[k]}px)`));
    const along = `translateX(${Math.round(shift * 2) / 2}px)`;
    if (sky.current) write(sky.current, 'transform', along);
    if (beads.current) write(beads.current, 'transform', along);
    /** `x`: of its start, on the screen; `off`: what the element is already moved by. `y`: only for what one holds. */
    const lay = (el: HTMLElement, i: number, x: number, lasts: number, off: number, y?: number) => {
      const t = things[i]!;
      const name = Number(el.dataset.rows) > 0 && t.large ? t.large.width : t.width;
      const isLong = lasts >= name;
      if (isLong !== el.hasAttribute('data-long')) el.toggleAttribute('data-long', isLong);
      // A life can be a million pixels long: only what is near the screen is there.
      const [left, right] = lasts < 2000 ? [x, x + Math.max(name, lasts)] : [Math.max(x, -300), Math.min(x + lasts, stage.width + 300)];
      write(el, 'transform', y === undefined ? `translateX(${Math.round(left - off)}px)` : `translate(${Math.round(left)}px, ${Math.round(y)}px)`);
      write(el, 'width', `${Math.round(Math.max(0, right - left)) - (isLong ? 2 : 0)}px`);
      const [colour, text] = el.children as unknown as [HTMLElement, HTMLElement];
      if (!isLong) write(colour, 'width', `${Math.round(Math.max(0, lasts))}px`);
      const { every } = moments[i]!;
      if (every) {
        const apart = every / scale;
        write(colour, '--every', `${apart < 7 ? 4 : apart}px`);
        write(colour, '--first', `${apart < 7 ? 0 : (x - left) % apart}px`);
      }
      const { fades } = moments[i]!;
      if (fades) {
        const [into, out] = [fades[0] / scale, fades[1] / scale];
        const until = isLong ? right : x + lasts;
        const shows = (px: number) => Math.max(0, Math.min(1, into ? (px - x) / into : 1, out ? (x + lasts - px) / out : 1)).toFixed(2);
        write(colour, '--from', shows(left));
        write(colour, '--in', `${Math.round(Math.max(0, x + into - left))}px`);
        write(colour, '--until', shows(until));
        write(colour, '--out', `${Math.round(Math.max(0, until - (x + lasts - out)))}px`);
      }
      // Its name stays in sight while any of it is.
      write(text, 'transform', `translateX(${Math.round(Math.max(0, Math.min(stage.left - 12 - left, right - left - name)))}px)`);
      return name;
    };
    const h = held.current;
    for (const el of (sky.current?.children ?? []) as Iterable<HTMLElement>) {
      const i = Number(el.dataset.i);
      const m = moments[i];
      if (!things[i] || !m) continue;
      const { start, end } = landed.current?.id === m.id ? landed.current : things[i]!;
      const lasts = (end - start) / scale;
      const x = at.x(start);
      const name = lay(el, i, x, lasts, shift);
      const away = h?.id === m.id && (!h.why || h.out);
      if (away !== el.hasAttribute('data-away')) el.toggleAttribute('data-away', away);
      if (el.dataset.leaving === undefined && m.said !== 'made' && m.said !== 'life' && !m.every && !away && lasts < name * 1.4 && x > -4 && x < stage.width) {
        const track = stack.tracks[trackAt[i]!];
        const low = stage.ground - (track?.base ?? 0) + under;
        const high = stage.ground - bottomOf(i, part.step) - 4 + under;
        if (high < stage.ground && low > stage.top - 60) stems.push({ x: Math.round(x * 2) / 2, from: high, to: Math.min(low, stage.ground), color: inksNow.of(typeColor(m.type)) });
      }
    }
    // Out of the way of the name of its track.
    for (const el of (beads.current?.children ?? []) as Iterable<HTMLElement>) {
      const half = 23;
      const clear = Number(el.dataset.clear);
      const [a, b] = [at.x(Number(el.dataset.from)) + half, at.x(Number(el.dataset.to)) - half];
      let x = a > b ? (a + b) / 2 : Math.max(a, Math.min(b, at.x(Number(el.dataset.middle))));
      const behind = x < clear && x > stage.left - 12 - half;
      if (behind && Math.max(b, x + half * 2) >= clear) x = clear;
      write(el, 'visibility', behind && x !== clear ? 'hidden' : 'visible');
      write(el, 'transform', `translate(-50%, -50%) translate(${Math.round(x - shift)}px, ${down[Number(el.dataset.on)] ?? 0}px)`);
    }
    // What one holds goes with the hand, from one date to the next.
    const [el, bubble] = (hand.current?.children ?? []) as unknown as [HTMLElement?, HTMLElement?];
    if (h && el && bubble) {
      const i = moments[Number(el.dataset.i)]?.id === h.id ? Number(el.dataset.i) : moments.findIndex((m) => m.id === h.id);
      if (i >= 0) {
        const m = moments[i]!;
        const by = at.when(h.at.x) - h.into - m.start;
        h.to = h.why || h.out || Math.abs(by) / scale < 5 ? null : redate(m, by, scale);
        const free = h.why || h.out;
        const { start, end } = h.to ?? m;
        const x = free ? at.x(m.start) + h.at.x - h.from.x : at.x(start);
        const y = h.top + h.at.y - h.from.y;
        lay(el, i, x, (end - start) / scale, 0, y);
        const text = h.why ?? h.to?.when ?? m.when;
        if (bubble.textContent !== text) bubble.textContent = text;
        write(bubble, 'transform', `translate(${Math.round(Math.max(90, Math.min(stage.width - 90, h.at.x)))}px, ${Math.round(y)}px) translate(-50%, calc(-100% - 10px))`);
        write(bubble, 'opacity', h.out && !h.why ? '0' : '1');
        if (h.to && x > 0 && x < stage.width) stems.push({ x: Math.round(x * 2) / 2, from: Math.min(y + el.offsetHeight, stage.ground), to: stage.ground + TUBE, color: inksNow.now });
      }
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
      const was = places.get(view.id);
      e.rise = was?.rise ?? 0;
      back.current = { want: e.rise, got: e.rise };
      e.see(was ?? opening(moments, now, stage.width));
    }
    paint();
  }, [stage, ready]);
  useEffect(() => {
    const e = eye.current!;
    return () => {
      if (opened.current) places.set(view.id, { ...e.sight, rise: e.rise });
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

  // One tree is higher than the screen: where those of the years one looks at are out of sight, up or down, one goes to them.
  useEffect(() => {
    const at = eye.current!;
    at.onRest = () => {
      const { stage, room, stack, part, bottomOf } = latest.current;
      const [track, other] = stack.tracks;
      if (!track?.tree || other || at.most <= 0 || box.current?.classList.contains('is-held')) return;
      const up = track.standing.seen(part.step, at.when(stage.left), at.when(stage.width)).map((j) => bottomOf(track.own[j]!, part.step));
      const under = at.most - at.rise;
      if (up.length === 0 || up.some((y) => y > under - line / 2 && y < under + room - line)) return;
      at.climbTo(at.most - ((Math.min(...up) + Math.max(...up) + line - room) / 2));
    };
    return () => void (at.onRest = null);
  }, [line]);

  const fly = useCallback((to: Sight) => eye.current!.fly(to), []);
  const toToday = useCallback(() => {
    const e = eye.current!;
    e.fly({ at: Date.now(), scale: Math.min(e.sight.scale, LEVELS[1].span / e.width) });
  }, []);
  useHands(box, eye.current, toToday, lift);

  const show = (from: number, to: number) => {
    const e = eye.current!;
    e.fly(seeing(from, to, stage.free * 0.9));
  };
  /** `own`: the things of its track. */
  const openCrowd = (of: Crowd, own: readonly number[], at: { clientX: number; clientY: number }) => {
    const [first] = of.things;
    if (of.things.length === 1) return openMoment(moments[own[first!]!]!);
    // Those of one moment never part, however near one goes.
    if (of.last - of.first > 90 * 15_000) return show(of.first, of.last);
    setCrowd({ of, own, x: at.clientX, y: at.clientY });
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
    const i = Number((e.target as HTMLElement).closest<HTMLElement>('.timeline-item')?.dataset.i ?? -1);
    const t = things[i];
    const at = eye.current!;
    if (!t) return;
    if (at.x(t.start) > stage.width - 80 || at.x(t.end) < stage.left) at.fly({ ...at.sight, at: t.start });
    const y = bottomOf(i, part.step) - (at.most - at.rise);
    if (at.most > 0 && (y < 0 || y > room - line)) at.climb(y < 0 ? -y + line : room - 2 * line - y);
  };
  /** Twice on the sky goes nearer; once on a date of the line of time shows it whole. */
  const tap = (e: React.MouseEvent, twice: boolean) => {
    if ((e.target as Element).closest('button, [data-apart]')) return;
    const r = box.current!.getBoundingClientRect();
    const [x, y] = [e.clientX - r.left, e.clientY - r.top];
    const onLine = y >= stage.ground && y <= stage.ground + TUBE;
    if (twice && !onLine) eye.current!.wheel(3, x);
    const mark = !twice && onLine ? markAt(eye.current!.when(x), eye.current!.sight.scale) : null;
    if (mark) show(mark.from, mark.to);
  };

  // What has just left because one went farther fades, where it was.
  const before = useRef({ stack, step: part.step, seen });
  const leaving = useMemo(() => {
    const was = before.current;
    if (was.stack !== stack || was.step === part.step) return [];
    const still = new Set(seen);
    return was.seen.filter((i) => !still.has(i)).map((i) => ({ i, step: was.step }));
  }, [stack, seen, part.step]);
  const [gone, setGone] = useState<typeof leaving | null>(null);
  useEffect(() => {
    before.current = { stack, step: part.step, seen };
    if (leaving.length === 0) return;
    const t = window.setTimeout(() => setGone(leaving), 200);
    return () => window.clearTimeout(t);
  }, [stack, part.step, seen, leaving]);

  /** How far the name of each track goes: a count stands clear of it. */
  const [clear, setClear] = useState<Record<string, number>>({});
  useLayoutEffect(() => {
    setClear(Object.fromEntries([...box.current!.querySelectorAll<HTMLElement>('.timeline-track')].map((el) => [el.dataset.track!, el.offsetLeft + el.offsetWidth + 26])));
  }, [shown, stack.bare, stage.left, lettered, named]);
  const over = (track: Laid) => (stack.bare ? 11 : shelfOf(track) + SHELF / 2);

  return (
    <div ref={box} tabIndex={0} role="region" aria-label="Frise" data-testid="timeline-view" data-level={level} onPointerMove={point} onPointerDown={point} onPointerLeave={(e) => e.pointerType === 'mouse' && setSlice(null)} onFocus={follow} onClick={(e) => tap(e, false)} onDoubleClick={(e) => tap(e, true)} className="timeline absolute inset-0 touch-none overflow-hidden outline-none select-none">
      <canvas ref={canvas} aria-hidden className="absolute inset-0 size-full" />
      <div className="timeline-pile absolute inset-x-0" style={{ top: stage.top, height: stage.ground - stage.top }}>
        <div ref={pile} className="absolute inset-x-0 bottom-0">
          <div ref={floors} aria-hidden className="contents">
            {!stack.bare && stack.tracks.map((t) => <span key={t.key} className="timeline-floor" data-folded={t.folded ? '' : undefined} style={{ bottom: shelfOf(t), height: SHELF }} />)}
          </div>
          <div ref={sky} className="absolute inset-x-0 bottom-0">
            {seen.map((i) => (
              <Standing key={moments[i]!.id} i={i} moment={moments[i]!} bottom={bottomOf(i, part.step)} rows={rowsOf(i, part.step)} line={line} />
            ))}
            {leaving !== gone && leaving.map(({ i, step }) => moments[i] && <Standing key={`${moments[i]!.id} leaving`} i={i} moment={moments[i]!} bottom={bottomOf(i, step)} rows={rowsOf(i, step)} line={line} as="leaving" />)}
          </div>
          <div ref={beads} className="absolute bottom-0 left-0 h-0 w-0">
            {groups.map(({ track, of: g }) => (
              <button
                key={`${track.key} ${g.from}`}
                type="button"
                data-testid="timeline-count"
                data-from={g.from}
                data-to={g.to}
                data-middle={g.middle}
                data-on={stack.tracks.indexOf(track)}
                data-clear={clear[track.key] ?? 0}
                aria-label={`${g.things.length} de plus, ${sliceAt(g.first, (g.to - g.from) / 18).name}`}
                onClick={(e) => openCrowd(g, track.own, e)}
                className="timeline-count absolute left-0"
                style={{ top: -over(track) }}
              >
                +{g.things.length}
              </button>
            ))}
          </div>
          <div ref={shelves} className="contents">
            {stack.tracks.map((t) => (
              <Shelf key={t.key} track={t} tracks={stack.tracks} all={all} named={named} left={stage.left - 12} bare={stack.bare} acts={acts} onMoving={(to) => setMoving(to === null ? null : { key: t.key, to })} />
            ))}
          </div>
        </div>
      </div>
      {lifted && (
        <div ref={hand} className="timeline-hand in-hand">
          <Standing i={moments.findIndex((m) => m.id === lifted.moment.id)} moment={lifted.moment} bottom={0} rows={lifted.rows} line={line} as="held" />
          <p role="status" data-testid="timeline-date" className="timeline-date btn-amber" />
        </div>
      )}
      {slice && <Told slice={slice} changes={changes.count(slice.from, slice.to)} done={done.count(slice.from, slice.to)} closed={closings.count(slice.from, slice.to)} x={eye.current.x((slice.from + slice.to) / 2)} stage={stage} />}
      {moments.length === 0 && (
        <div className="timeline-empty absolute inset-x-6 top-[36%] text-center">
          <p className="font-display text-[26px] font-bold">Rien ici pour l’instant</p>
          <p className="mt-1 text-ink-muted">Ce qu’on ajoute se pose sur la ligne, à sa date.</p>
        </div>
      )}
      {moments.length > 0 && stack.tracks.length === 0 && (
        <div data-apart className="absolute inset-x-6 top-[36%] text-center">
          <p className="font-display text-[26px] font-bold">Tout est masqué</p>
          <button type="button" onClick={() => acts.set({ ...settings, hidden: undefined })} className="btn-amber mt-3 h-11 rounded-xl px-4 font-semibold">
            Montrer les pistes
          </button>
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
        tracks={several || (all[0]?.key === TOGETHER && among.length > 1) ? <TracksButton all={all} named={named} acts={acts} /> : undefined}
      />
      {crowd && (
        <div data-apart onClick={(e) => e.stopPropagation()}>
          <MenuAt label="Au même moment" x={crowd.x} y={crowd.y} width={300} onClose={() => setCrowd(null)}>
            {crowd.of.things.slice(0, 200).map((j) => {
              const m = moments[crowd.own[j]!];
              return (
                m && (
                  <MenuItem
                    key={m.id}
                    icon={<TypeIcon name={m.type?.icon ?? 'box'} size={16} />}
                    onClick={() => {
                      setCrowd(null);
                      openMoment(m);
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
