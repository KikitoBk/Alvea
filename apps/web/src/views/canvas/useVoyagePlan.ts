import { changeStep, framed, isInFrame, newId, rankAt, removeStep, removeVoyage, renameVoyage, stepName, writeStep, writeVoyage, writeWord, type Area, type Id, type Spot, type Step, type ViewDef, type Voyage } from '@alvea/model';
import { useMemo, useRef } from 'react';
import { useDb, useVoyages } from '../../data/hooks';
import { writeVoyages } from '../../data/repo';
import { currentUserId } from '../../data/user';
import { useVoyage } from '../../state/voyage';
import { stopsOf, type Plan } from './VoyageStrip';

interface Given {
  view: ViewDef;
  /** Where each card is, those in the bin too: a step stays where its card was. */
  positions: ReadonlyMap<Id, Spot>;
  titles: ReadonlyMap<Id, string>;
  boxes(): ReadonlyArray<{ id: Id; box: Area }>;
  /** What one sees of the canvas now. */
  seen(): Area;
  chosen: readonly Id[];
  onAdded(): void;
}

/** The voyages of a canvas, and what one does to them (decision 0059). Each gesture is one action, that one can undo. */
export function useVoyagePlan(given: Given) {
  const db = useDb();
  const { view, positions, titles } = given;
  const { voyages, words } = useVoyages(view.id);
  const wanted = useVoyage((s) => s.voyage);
  const voyage = voyages.find((v) => v.id === wanted) ?? voyages[0];
  const stops = useMemo(() => stopsOf(voyage, positions, (i) => stepName(voyage!.steps[i]!, i, titles)), [voyage, positions, titles]);
  const latest = useRef({ ...given, voyages, voyage, stops });
  latest.current = { ...given, voyages, voyage, stops };

  /** Added a moment ago, not read yet: the next one goes after it, in the same voyage. */
  const added = useRef<{ voyage: Voyage; steps: Step[]; read: boolean } | null>(null);
  if (added.current) {
    const there = voyages.some((v) => v.id === added.current!.voyage.id);
    // Read, then gone: taken back, or put away on another device.
    if (!there && added.current.read) added.current = null;
    else if (there) added.current.read = true;
  }

  const plan = useMemo((): Omit<Plan, 'voyages' | 'voyage' | 'words'> => {
    const now = () => latest.current;
    const me = currentUserId();
    const write = (writes: Parameters<typeof writeVoyages>[2], label: string) => writeVoyages(db, now().view, writes, label);
    const change = (id: string, some: Parameters<typeof changeStep>[1], label: string) => void write([changeStep(id, some)], label);
    const named = (id: string) => `« ${now().stops.find((s) => s.step.id === id)?.name ?? 'Étape'} »`;
    const fresh = () => {
      const { voyages } = now();
      const names = new Set(voyages.map((v) => v.name));
      let n = voyages.length + 1;
      while (n > 1 && names.has(`Voyage ${n}`)) n++;
      return { id: newId(), name: n === 1 ? 'Voyage' : `Voyage ${n}`, rank: rankAt(voyages, voyages.length) };
    };
    return {
      choose: (id) => useVoyage.setState({ voyage: id, step: null }),
      begin: () => {
        const made = fresh();
        void write([writeVoyage(made)], 'création d’un voyage');
        useVoyage.setState({ voyage: made.id, step: null });
      },
      rename: (name) => {
        const { voyage } = now();
        if (voyage && name && name !== voyage.name) void write([renameVoyage(voyage.id, name)], 'nom du voyage');
      },
      drop: () => {
        const { voyage } = now();
        if (!voyage) return;
        void write(removeVoyage(voyage, me), `suppression du voyage « ${voyage.name || 'Voyage'} »`);
        added.current = null;
        useVoyage.setState({ voyage: null, step: null });
      },
      add: (from) => {
        const { voyage, chosen, positions, boxes, seen, onAdded } = now();
        const picked = from === 'chosen' ? boxes().filter((b) => chosen.includes(b.id)) : [];
        const frame = framed(picked.map((b) => b.box)) ?? seen();
        // Around one card, it goes with it; around several, which one would it follow?
        const card = picked.length === 1 ? picked[0]!.id : undefined;
        const at = card ? positions.get(card) : undefined;
        // Nothing read yet of the one it began: still that one.
        const wanted = useVoyage.getState().voyage;
        const before = added.current && (added.current.voyage.id === voyage?.id || added.current.voyage.id === wanted) ? added.current : null;
        const into = before?.voyage ?? voyage ?? { ...fresh(), steps: [] };
        const known = [...(voyage?.id === into.id ? voyage.steps : [])];
        for (const s of before?.steps ?? []) if (!known.some((k) => k.id === s.id)) known.push(s);
        const last = known.map((s) => s.rank).sort().at(-1);
        const step: Step = { id: newId(), name: '', rank: rankAt(last ? [{ rank: last }] : [], 1), frame, ...(card && at ? { card, from: { x: at.x, y: at.y } } : {}) };
        added.current = { voyage: into, steps: [...(before?.steps.slice(-8) ?? []), step], read: before?.read ?? voyage !== undefined };
        void write([...(before || voyage ? [] : [writeVoyage(into)]), writeStep(into.id, step)], 'ajout d’une étape');
        useVoyage.setState({ voyage: into.id, step: step.id });
        onAdded();
      },
      call: (id, name) => change(id, { name }, 'nom d’une étape'),
      write: (id, word) => void write([writeWord(id, me, word)], `note de ${named(id)}`),
      reframe: (id) => {
        const { voyage, positions, boxes, seen } = now();
        const step = voyage?.steps.find((s) => s.id === id);
        if (!step) return;
        const frame = seen();
        const at = step.card ? positions.get(step.card) : undefined;
        const card = step.card && at && boxes().some((b) => b.id === step.card && isInFrame(b.box, frame)) ? { card: step.card, from: { x: at.x, y: at.y } } : { card: null, from: null };
        change(id, { frame, ...card }, `cadrage de ${named(id)}`);
        useVoyage.setState({ step: id });
      },
      move: (id, to) => {
        const others = now().voyage?.steps.filter((s) => s.id !== id) ?? [];
        change(id, { rank: rankAt(others, to) }, `déplacement de ${named(id)}`);
      },
      remove: (id) => {
        void write(removeStep(id, me), `suppression de ${named(id)}`);
        if (useVoyage.getState().step === id) useVoyage.setState({ step: null });
      },
    };
  }, [db]);
  return { plan: { ...plan, voyages, voyage, words }, stops };
}
