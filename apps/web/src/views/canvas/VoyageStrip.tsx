import { DndContext, DragOverlay, KeyboardSensor, MouseSensor, TouchSensor, useDraggable, useDroppable, useSensor, useSensors } from '@dnd-kit/core';
import { cameraFor, frameNow, frameOf, isInFrame, type Area, type Id, type Voyage } from '@alvea/model';
import { ON_CANVAS, type Box, type Drawn } from '@alvea/model/ink';
import { ChevronDown, ChevronLeft, ChevronRight, EllipsisVertical, NotebookPen, Play, Plus, Route, Scan, Trash2, X, type LucideIcon } from 'lucide-react';
import { memo, useEffect, useRef, useState, type ReactNode } from 'react';
import { MenuItem, Popover } from '../../components/Menu';
import { useDraft } from '../../components/useDraft';
import { InkPaths } from '../../ink/InkPaths';
import { PACES, setPaceLength, usePace } from '../../state/voyage';
import type { Stop } from './usePresenter';

/** What a card is on a thumbnail: enough to know the place, never all of it. */
export interface Piece {
  id: Id;
  box: Area;
  color: string;
  note: string | null;
  ink?: { strokes: readonly Drawn[]; box: Box };
}
export interface Plan {
  voyages: readonly Voyage[];
  voyage: Voyage | undefined;
  words: ReadonlyMap<string, string>;
  choose(id: string): void;
  begin(): void;
  rename(name: string): void;
  drop(): void;
  /** From what one sees, or from the cards chosen. */
  add(from: 'here' | 'chosen'): void;
  call(step: string, name: string): void;
  write(step: string, word: string): void;
  reframe(step: string): void;
  move(step: string, to: number): void;
  remove(step: string): void;
}

/** A tablet on its side: what one sees on most screens. */
const LIKE = { w: 1280, h: 800 };

export const StepThumb = memo(function StepThumb({ frame, card, pieces }: { frame: Area; card?: Id; pieces: readonly Piece[] }) {
  const inside = pieces.filter((p) => p.id === card || isInFrame(p.box, frame));
  const seen = frameOf(cameraFor(frame, inside.map((p) => p.box), LIKE), LIKE);
  const near = pieces.filter(({ box: b }) => b.x < seen.x + seen.w && b.x + b.w > seen.x && b.y < seen.y + seen.h && b.y + b.h > seen.y);
  const line = seen.w / 148;
  return (
    <svg viewBox={`${seen.x} ${seen.y} ${seen.w} ${seen.h}`} className="step-thumb block h-full w-full" aria-hidden>
      {near.map((p) => (
        <g key={p.id} opacity={inside.includes(p) ? 1 : 0.35}>
          {p.ink ? (
            <svg x={p.box.x} y={p.box.y} width={p.box.w} height={p.box.h} viewBox={`${p.ink.box.left} ${p.ink.box.top} ${p.ink.box.right - p.ink.box.left} ${p.ink.box.bottom - p.ink.box.top}`} overflow="visible">
              <g strokeWidth={line / ON_CANVAS}>
                <InkPaths small strokes={p.ink.strokes} auto="var(--color-ink)" />
              </g>
            </svg>
          ) : (
            <>
              <rect x={p.box.x} y={p.box.y} width={p.box.w} height={p.box.h} rx={12} data-color={p.note ?? undefined} className={p.note === null ? 'step-card' : 'note-swatch step-note'} strokeWidth={line} />
              {p.note === null && <rect x={p.box.x + 14} y={p.box.y + 16} width={Math.max(8, Math.min(p.box.w - 28, 130))} height={Math.max(12, 2.5 * line)} rx={line} fill={p.color} />}
            </>
          )}
        </g>
      ))}
    </svg>
  );
});

const SAY = {
  screenReaderInstructions: { draggable: 'Espace prend l’étape, les flèches la déplacent, Espace la pose, Échap la remet.' },
  announcements: { onDragStart: () => 'Étape prise.', onDragOver: () => undefined, onDragEnd: () => 'Étape posée.', onDragCancel: () => 'Étape remise à sa place.' },
};
/** Enter sees a step, the space bar picks it up. */
const KEYS = { keyboardCodes: { start: ['Space'], cancel: ['Escape'], end: ['Space', 'Enter'] } };

/** Preparing a voyage (decision 0059): its steps in order, in small, along the bottom of the canvas. */
export function VoyageStrip({ plan, stops, current, pieces, chosen, onSee, onPresent, onClose }: { plan: Plan; stops: readonly Stop[]; current: string | null; pieces: readonly Piece[]; /** What « from the selection » would be about. */ chosen: string | null; onSee(step: string): void; onPresent(): void; onClose(): void }) {
  const [carried, setCarried] = useState<string | null>(null);
  const sensors = useSensors(useSensor(MouseSensor, { activationConstraint: { distance: 6 } }), useSensor(TouchSensor, { activationConstraint: { delay: 220, tolerance: 8 } }), useSensor(KeyboardSensor, KEYS));
  const row = useRef<HTMLDivElement>(null);
  // The one that comes last is seen at once.
  const count = useRef(stops.length);
  useEffect(() => {
    if (stops.length > count.current) row.current?.scrollTo({ left: row.current.scrollWidth, behavior: 'smooth' });
    count.current = stops.length;
  }, [stops.length]);
  const held = stops.find((s) => s.step.id === carried);
  return (
    <section className="voyage-strip menu-solid absolute inset-x-3 bottom-3 z-10 mx-auto flex max-w-[1180px] flex-col gap-2 rounded-[24px] p-2.5" aria-label="Voyage" data-testid="voyage-strip">
      <header className="flex items-center gap-1.5">
        <VoyageMenu plan={plan} />
        <span className="min-w-0 flex-1" />
        <button type="button" onClick={onPresent} disabled={stops.length === 0} className="btn-amber flex h-11 shrink-0 items-center gap-2 rounded-full px-5 font-semibold disabled:opacity-40">
          <Play size={16} /> Présenter
        </button>
        <button type="button" aria-label="Fermer le voyage" title="Fermer" onClick={onClose} className="grid size-11 shrink-0 place-items-center rounded-full text-ink-muted hover:bg-ink/[0.08] hover:text-ink">
          <X size={19} />
        </button>
      </header>
      <DndContext
        sensors={sensors}
        accessibility={SAY}
        onDragStart={(e) => setCarried(String(e.active.id))}
        onDragCancel={() => setCarried(null)}
        onDragEnd={(e) => {
          setCarried(null);
          const to = stops.findIndex((s) => s.step.id === e.over?.id);
          if (to >= 0 && e.over?.id !== e.active.id) plan.move(String(e.active.id), to);
        }}
      >
        <div ref={row} className="-mx-1 flex items-stretch gap-2 overflow-x-auto overscroll-x-contain px-1 pt-0.5 pb-1 [scrollbar-width:thin]" role="list" aria-label="Étapes">
          {stops.map((stop, i) => (
            <Tile key={stop.step.id} stop={stop} index={i} total={stops.length} on={stop.step.id === current} carried={carried === null ? -1 : stops.findIndex((s) => s.step.id === carried)} word={plan.words.get(stop.step.id) ?? ''} plan={plan} onSee={() => onSee(stop.step.id)}>
              <StepThumb frame={stop.frame} card={stop.step.card} pieces={pieces} />
            </Tile>
          ))}
          <div className="flex shrink-0 flex-col gap-2">
            <Add icon={Plus} onClick={() => plan.add('here')} title="Garder ce que je vois comme une étape">
              Ajouter une étape
            </Add>
            {chosen ? (
              <Add icon={Scan} onClick={() => plan.add('chosen')} title="Une étape autour de ce qui est choisi">
                Sur {chosen}
              </Add>
            ) : (
              <p className="max-w-[220px] px-1 text-[12.5px] leading-snug text-ink-faint">{stops.length === 0 ? 'Cadre le canvas, puis ajoute. Ou touche des cartes pour partir d’elles.' : 'Touche des cartes pour partir d’elles.'}</p>
            )}
          </div>
        </div>
        <DragOverlay dropAnimation={null}>
          {held && (
            <div className="step-tile h-[92px] w-[148px] overflow-hidden rounded-[14px] shadow-2xl">
              <StepThumb frame={held.frame} card={held.step.card} pieces={pieces} />
            </div>
          )}
        </DragOverlay>
      </DndContext>
    </section>
  );
}

const Add = ({ icon: Icon, title, onClick, children }: { icon: LucideIcon; title: string; onClick(): void; children: ReactNode }) => (
  <button type="button" title={title} onClick={onClick} className="flex h-11 max-w-[240px] shrink-0 items-center gap-2 rounded-[14px] px-3.5 font-medium text-ink ring-1 ring-line transition-colors ring-inset hover:bg-ink/[0.07]">
    <Icon size={17} className="shrink-0" /> <span className="truncate">{children}</span>
  </button>
);

function Tile({ stop, index, total, on, carried, word, plan, onSee, children }: { stop: Stop; index: number; total: number; on: boolean; carried: number; word: string; plan: Plan; onSee(): void; children: ReactNode }) {
  const { id, card } = stop.step;
  const { setNodeRef: hold, listeners, attributes } = useDraggable({ id });
  const { setNodeRef: receive, isOver } = useDroppable({ id });
  const over = isOver && carried !== index ? (carried < index ? 'after' : 'before') : undefined;
  return (
    <div ref={receive} role="listitem" className="step-place relative flex w-[148px] shrink-0 flex-col" data-over={over} data-testid="voyage-step">
      <button type="button" ref={hold} {...listeners} {...attributes} role="button" aria-roledescription={undefined} aria-label={`Voir « ${stop.name} »`} aria-pressed={on} onClick={onSee} className={`step-tile h-[92px] overflow-hidden rounded-[14px] ${carried === index ? 'opacity-40' : ''}`} data-on={on || undefined}>
        {children}
      </button>
      <div className="mt-0.5 flex h-8 items-center gap-1 pl-1">
        <span className="shrink-0 text-[12.5px] text-ink-faint tabular-nums">{index + 1}</span>
        <span className="min-w-0 flex-1 truncate text-[13.5px] font-medium">{stop.name}</span>
        {word && <NotebookPen size={13} className="shrink-0 text-ink-faint" aria-label="Avec une note" />}
        <Popover label={stop.name} buttonLabel={`Changer « ${stop.name} »`} width={320} align="right" button={<EllipsisVertical size={16} />} buttonClass="grid size-8 shrink-0 place-items-center rounded-full text-ink-muted hover:bg-ink/[0.08] hover:text-ink">
          {(close) => (
            <div className="flex flex-col gap-3 p-3.5">
              <Field label="Nom" value={stop.step.name} empty={stop.name} onWrite={(text) => plan.call(id, text)} />
              <Field label="Ma note, visible de moi seul" long value={word} empty="Ce que je veux dire à cette étape" onWrite={(text) => plan.write(id, text)} />
              {card && <p className="px-1 text-[12.5px] leading-snug text-ink-faint">Suit sa carte quand on la déplace.</p>}
              <div className="-mx-1.5">
                <MenuItem icon={<Scan size={16} />} onClick={() => (plan.reframe(id), close())}>
                  Recadrer sur ce que je vois
                </MenuItem>
                {index > 0 && (
                  <MenuItem icon={<ChevronLeft size={16} />} onClick={() => plan.move(id, index - 1)}>
                    Mettre avant
                  </MenuItem>
                )}
                {index < total - 1 && (
                  <MenuItem icon={<ChevronRight size={16} />} onClick={() => plan.move(id, index + 1)}>
                    Mettre après
                  </MenuItem>
                )}
                <MenuItem icon={<Trash2 size={16} />} onClick={() => (close(), plan.remove(id))}>
                  Supprimer l’étape
                </MenuItem>
              </div>
            </div>
          )}
        </Popover>
      </div>
    </div>
  );
}

function Field({ label, value, empty, long = false, onWrite }: { label: string; value: string; empty: string; long?: boolean; onWrite(text: string): void }) {
  const { draft, change, leave } = useDraft(value, (text) => onWrite(text.trim()));
  const given = { value: draft, placeholder: empty, onBlur: leave, onChange: (e: { target: { value: string } }) => change(e.target.value), className: 'w-full rounded-[14px] bg-well px-3 py-2.5 text-[15px] ring-1 ring-line ring-inset outline-none placeholder:text-ink-faint focus:ring-2 focus:ring-line-strong' };
  return (
    <label className="flex flex-col gap-1.5">
      <span className="px-1 text-[12.5px] font-semibold text-ink-faint">{label}</span>
      {long ? <textarea rows={3} {...given} className={`${given.className} resize-none`} /> : <input type="text" {...given} onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} />}
    </label>
  );
}

function VoyageMenu({ plan }: { plan: Plan }) {
  const { voyages, voyage } = plan;
  const { last } = usePace();
  return (
    <Popover
      label="Voyages"
      buttonLabel={voyage ? `Voyage : ${voyage.name || 'Voyage'}` : 'Voyages'}
      width={320}
      buttonClass="flex h-11 min-w-0 items-center gap-2 rounded-full px-3.5 font-semibold hover:bg-ink/[0.07]"
      button={
        <>
          <Route size={17} className="shrink-0 text-ink-muted" />
          <span className="truncate">{voyage?.name || 'Voyage'}</span>
          <ChevronDown size={15} className="shrink-0 text-ink-faint" />
        </>
      }
    >
      {(close) => (
        <div className="flex flex-col gap-3 p-3.5">
          {voyage && <Field key={voyage.id} label="Nom" value={voyage.name} empty="Voyage" onWrite={plan.rename} />}
          <div role="group" aria-label="Lecture automatique">
            <p className="px-1 pb-1.5 text-[12.5px] font-semibold text-ink-faint">Lecture automatique, par étape</p>
            <div className="flex gap-1">
              {PACES.map((s) => (
                <button key={s} type="button" aria-pressed={last === s} onClick={() => setPaceLength(s)} className={`h-10 flex-1 rounded-[14px] font-medium ${last === s ? 'ui-active' : 'text-ink-muted hover:bg-ink/[0.07]'}`}>
                  {s} s
                </button>
              ))}
            </div>
          </div>
          <div className="-mx-1.5">
            {voyages.length > 1 &&
              voyages.map((v) => (
                <MenuItem key={v.id} icon={<Route size={16} />} checked={v.id === voyage?.id} hint={v.steps.length === 1 ? '1 étape' : `${v.steps.length} étapes`} onClick={() => (plan.choose(v.id), close())}>
                  {v.name || 'Voyage'}
                </MenuItem>
              ))}
            <MenuItem icon={<Plus size={16} />} onClick={() => (plan.begin(), close())}>
              Nouveau voyage
            </MenuItem>
            {voyage && (
              <MenuItem icon={<Trash2 size={16} />} onClick={() => (close(), plan.drop())}>
                Supprimer ce voyage
              </MenuItem>
            )}
          </div>
        </div>
      )}
    </Popover>
  );
}

/** Where each step of a voyage is, on a canvas, for a screen of that shape. */
export const stopsOf = (voyage: Voyage | undefined, positions: ReadonlyMap<Id, { x: number; y: number }>, name: (i: number) => string): Stop[] => (voyage?.steps ?? []).map((step, i) => ({ step, name: name(i), frame: frameNow(step, positions) }));
