import { canMove, fixedBecause, redate, redated, stepOf, type Id, type Moment, type Redate } from '@alvea/model';
import { useMemo, useRef, useState } from 'react';
import { useLetGo } from '../../components/Carry';
import { say } from '../../data/acts';
import { useDb, type TypeIndex } from '../../data/hooks';
import { patchObject } from '../../data/repo';
import { release, take } from '../../state/carry';
import type { Stage } from './ground';
import type { Eye, Lift } from './hands';

/** What one holds, and where the hand is. */
export interface Held {
  id: string;
  moment: Moment;
  /** Why it stays at its date, when it does. */
  why: string | null;
  /** Where the hand took it, and where it is. */
  from: { x: number; y: number };
  at: { x: number; y: number };
  /** From its start to where it was taken. */
  into: number;
  /** Where it was on the screen. */
  top: number;
  /** Out of the time there is: over an alvéole, or the buttons. */
  out: boolean;
  /** Its date as it is held now. */
  to: Redate | null;
}
/** What was let go, until the database says it too. */
export interface Landed {
  id: string;
  start: number;
  end: number;
}

const EDGE = 64;

/**
 * Taking a thing along the time (decision 0056): one waits on it, it comes with
 * the hand, and says the date it would have. Over an alvéole, it goes there, as
 * from the other views.
 */
export function useLift(box: React.RefObject<HTMLElement | null>, eye: Eye, types: TypeIndex, latest: { readonly current: { moments: readonly Moment[]; stage: Stage } }) {
  const db = useDb();
  const letGo = useLetGo();
  const [lifted, setLifted] = useState<{ moment: Moment; rows: number } | null>(null);
  const held = useRef<Held | null>(null);
  const landed = useRef<Landed | null>(null);
  /** The one just moved: it keeps a place among the others. */
  const [first, setFirst] = useState<string>();
  const now = useRef({ db, letGo, types });
  now.current = { db, letGo, types };

  const write = (m: Moment, to: Redate) => {
    const { db, types } = now.current;
    const { object } = m;
    if (to.value === object.properties[to.key]) return;
    landed.current = { id: m.id, start: to.start, end: to.end };
    setFirst(m.id);
    const id: Id = object.id;
    void patchObject(db, id, { properties: redated(object.properties, to.key, to.value) }, types.of(object)).then(() => say(`« ${object.title || 'Sans titre'} » : ${to.when}`, 'undo'));
  };

  const lift = useMemo((): Lift => {
    const point = (e: PointerEvent) => {
      const r = box.current!.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    };
    return {
      start(el, e) {
        const moment = latest.current.moments[Number(el.dataset.i)];
        if (!moment) return;
        const at = point(e);
        held.current = { id: moment.id, moment, why: fixedBecause(moment), from: at, at, into: eye.when(at.x) - moment.start, top: el.getBoundingClientRect().top - box.current!.getBoundingClientRect().top, out: false, to: null };
        if (canMove(moment.object)) take({ id: moment.object.id, name: moment.object.title }, e);
        else if (e.pointerType !== 'mouse') navigator.vibrate?.(12);
        setLifted({ moment, rows: Number(el.dataset.rows) });
      },
      move(e) {
        const h = held.current;
        if (!h) return;
        h.at = point(e);
        const { stage } = latest.current;
        h.out = h.at.x < stage.left - 24 || h.at.y > stage.ground + 60 || h.at.y < stage.top - 30;
        // At the edge, time goes by under it.
        const [before, after] = [stage.left + EDGE - h.at.x, h.at.x - (stage.width - EDGE)];
        const moved = Math.abs(h.at.x - h.from.x) > 12;
        eye.drift(h.why || h.out || !moved ? 0 : before > 0 ? -0.15 - before / 90 : after > 0 ? 0.15 + after / 90 : 0);
        eye.ask();
      },
      end(e) {
        const h = held.current;
        held.current = null;
        eye.drift(0);
        setLifted(null);
        eye.ask();
        if (!h) return;
        if (!e) return void release();
        const taken = canMove(h.moment.object) && now.current.letGo();
        if (!taken && !h.out && h.to) write(h.moment, h.to);
      },
      step(el, by) {
        const moment = latest.current.moments[Number(el.dataset.i)];
        if (!moment) return;
        const why = fixedBecause(moment);
        if (why) return say(why);
        const { scale } = eye.sight;
        const last = landed.current?.id === moment.id ? landed.current.start - moment.start : 0;
        write(moment, redate(moment, last + by * stepOf(moment, scale), scale));
      },
    };
  }, [box, eye, latest]);

  return { lift, lifted, held, landed, first };
}
