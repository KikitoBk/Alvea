import { DndContext, DragOverlay, MouseSensor, TouchSensor, useDraggable, useSensor, useSensors, type Modifier } from '@dnd-kit/core';
import { canMove, placeRows, type AlvObject, type Destination, type Id, type Space, type SpaceKind } from '@alvea/model';
import { UserRound, UsersRound } from 'lucide-react';
import { useId, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useDb, useMembers, type TypeIndex } from '../data/hooks';
import { canMovePlace, movePlace, movedOf, nameOfMoved, nestSpace, raisePlace, type Moved } from '../data/placeMoves';
import { DOOR_NAMES, useHere } from '../data/places';
import { currentUserId } from '../data/user';
import { release, take } from '../state/carry';
import { useUi, type MovingPlace } from '../state/ui';
import { useLetGo } from './Carry';
import { Dialog } from './Dialog';
import { Glyph, Hexagon, TypeIcon } from './ui';

/**
 * Things change place (decisions 0039, 0052): one takes any of them and lets it
 * go on an alvéole, or one chooses where, from a list.
 */

interface Held {
  id: Id;
  name: string;
  glyph: ReactNode;
}

/** What can be taken from where it is listed: a cell, a line, a cover. */
export function useCarry(item: { key: string; name: string; glyph: ReactNode; movable?: boolean }) {
  const { setNodeRef, listeners, isDragging } = useDraggable({ id: useId(), data: { id: item.key, name: item.name, glyph: item.glyph } satisfies Held, disabled: !item.movable });
  return { ref: setNodeRef, listeners, taken: isDragging };
}
/** The same, for a line about an object. */
export const useCarryObject = (object: AlvObject, icon: string | undefined) => useCarry({ key: object.id, name: object.title || 'Sans titre', glyph: <TypeIcon name={icon ?? 'box'} size={24} />, movable: canMove(object) });

const R = 48;
const W = Math.sqrt(3) * R;
/** What one carries is small, and held by its middle: one sees where it goes. */
const byTheMiddle: Modifier = ({ activatorEvent: e, draggingNodeRect: r, transform }) => {
  const at = e instanceof MouseEvent ? e : 'touches' in (e ?? {}) ? (e as TouchEvent).touches[0] : null;
  return at && r ? { ...transform, x: transform.x + at.clientX - r.left - W / 2, y: transform.y + at.clientY - r.top - R } : transform;
};

const SAY = {
  onDragStart: ({ active }: { active: { data: { current?: Record<string, unknown> } } }) => `${String(active.data.current?.name ?? '')} : pris. À lâcher sur une alvéole.`,
  onDragOver: () => undefined,
  onDragEnd: () => undefined,
  onDragCancel: () => 'Remis où c’était.',
};

export function CarryPlaces({ children }: { children: ReactNode }) {
  const letGo = useLetGo();
  const [held, setHeld] = useState<Held | null>(null);
  // A finger that moves at once scrolls; one that waits takes it.
  const sensors = useSensors(useSensor(MouseSensor, { activationConstraint: { distance: 8 } }), useSensor(TouchSensor, { activationConstraint: { delay: 260, tolerance: 8 } }));
  return (
    <DndContext
      sensors={sensors}
      accessibility={{ announcements: SAY }}
      onDragStart={(e) => {
        const it = e.active.data.current as Held;
        setHeld(it);
        take(it, e.activatorEvent);
      }}
      onDragEnd={() => {
        setHeld(null);
        letGo();
      }}
      onDragCancel={() => {
        setHeld(null);
        release();
      }}
    >
      {children}
      {createPortal(
        <DragOverlay dropAnimation={null} modifiers={[byTheMiddle]} zIndex={60}>
          {held && (
            <div className="alveole comb-cell flex flex-col items-center justify-center px-2 text-center" style={{ width: W, height: 2 * R, background: 'var(--cell-carried)' }}>
              <span className="mb-0.5 text-(--cell-glyph)">{held.glyph}</span>
              <span className="font-display line-clamp-2 max-w-full text-[13px] leading-[1.1] font-bold [overflow-wrap:anywhere]">{held.name}</span>
            </div>
          )}
        </DragOverlay>,
        document.body,
      )}
    </DndContext>
  );
}

export function MovePlaceDialog({ types }: { types: TypeIndex }) {
  const moving = useUi((s) => s.movingPlace);
  const here = useHere();
  const moved = moving && movedOf(here, moving.id);
  if (!moving || !moved) return null;
  return moving.to ? <Confirm key={moving.id} moved={moved} to={moving.to} /> : <Choose key={moving.id} moving={moving} moved={moved} types={types} />;
}

const LINE = 'flex min-h-11 w-full items-center gap-3 rounded-xl pr-2 text-left transition-colors hover:bg-ink/[0.06] disabled:text-ink-faint disabled:hover:bg-transparent';
const close = () => useUi.getState().setMovingPlace(null);

function Choose({ moving, moved, types }: { moving: MovingPlace; moved: Moved; types: TypeIndex }) {
  const db = useDb();
  const here = useHere();
  const [query, setQuery] = useState('');
  const { id, door } = moving;
  const name = nameOfMoved(moved);
  const words = query.trim().toLocaleLowerCase('fr');
  const has = (text: string) => !words || text.toLocaleLowerCase('fr').includes(words);
  const put = (to: Destination) => {
    close();
    movePlace(db, here, id, to);
  };
  const kinds = (['personal', 'group'] as const).filter((k) => !door || k === door);
  const sections = kinds.map((kind) => {
    const spaces = here.spaces
      .filter((s) => s.kind === kind && s.id !== id)
      .map((space) => ({ space, rows: placeRows(here.places, space.id, id).filter((r) => has(r.object.title)) }))
      .filter((s) => has(s.space.name) || s.rows.length > 0);
    return { kind, spaces, alone: !words && canMovePlace(here, id, { alone: kind }) };
  });
  const Door = { personal: UserRound, group: UsersRound };
  return (
    <Dialog title={`Déplacer «\u00a0${name}\u00a0»`} onClose={close}>
      <input autoFocus={!window.matchMedia('(pointer: coarse)').matches} type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Dans quelle alvéole ?" aria-label="Chercher une alvéole" className="mb-3 h-11 w-full rounded-xl bg-field px-3.5 ring-1 ring-line outline-none ring-inset placeholder:text-ink-faint focus:ring-2 focus:ring-amber" />
      <div className="-mx-2 max-h-[56vh] overflow-y-auto">
        {sections.map(({ kind, spaces, alone }) =>
          spaces.length === 0 && !alone ? null : (
            <section key={kind} aria-label={DOOR_NAMES[kind]} className="mb-4 last:mb-0">
              <h3 className="px-2 pb-1 text-[13px] font-semibold text-ink-muted">{DOOR_NAMES[kind]}</h3>
              <ul>
                {spaces.map(({ space, rows }) => {
                  const top: Destination = { spaceId: space.id, parentId: null };
                  const fits = canMovePlace(here, id, top);
                  return (
                    <li key={space.id}>
                      <button type="button" disabled={!fits} onClick={() => put(top)} className={`${LINE} pl-2`}>
                        <span className="grid w-6 shrink-0 place-items-center">
                          <Hexagon size={22}>
                            <Glyph of={here.step(space).glyph} size={12} />
                          </Hexagon>
                        </span>
                        <span className="min-w-0 flex-1 truncate font-medium">{space.name}</span>
                        {!fits && <span className="shrink-0 text-[13px]">déjà là</span>}
                      </button>
                      {rows.map(({ object: o, depth }) => {
                        const to: Destination = { spaceId: space.id, parentId: o.id };
                        const can = canMovePlace(here, id, to);
                        return (
                          <button key={o.id} type="button" disabled={!can} onClick={() => put(to)} className={LINE} style={{ paddingLeft: 32 + depth * 22 }}>
                            <span className="grid w-6 shrink-0 place-items-center">
                              <Hexagon size={20}>
                                <Glyph of={here.glyph(o)} size={11} />
                              </Hexagon>
                            </span>
                            <span className="min-w-0 flex-1 truncate">{o.title || 'Sans titre'}</span>
                            {!can && <span className="shrink-0 text-[13px]">déjà là</span>}
                          </button>
                        );
                      })}
                    </li>
                  );
                })}
                {alone && (
                  <li>
                    <button type="button" onClick={() => put({ alone: kind })} className={`${LINE} py-1.5 pl-2`}>
                      <span className="grid w-6 shrink-0 place-items-center text-ink-muted">{kind === 'personal' ? <Door.personal size={17} /> : <Door.group size={17} />}</span>
                      <span className="min-w-0 flex-1">
                        <span className="block font-medium">À part, dans {DOOR_NAMES[kind]}</span>
                        {moved.object && <span className="block text-[13px] text-ink-faint">{kind === 'group' ? 'Avec ses propres membres' : 'Pour toi'}</span>}
                      </span>
                    </button>
                  </li>
                )}
              </ul>
            </section>
          ),
        )}
        {words && sections.every((s) => s.spaces.length === 0) && <p className="py-4 text-center text-ink-faint">Aucune alvéole de ce nom.</p>}
      </div>
    </Dialog>
  );
}

const names = (list: readonly { name: string | null }[]) => {
  const known = list.map((m) => m.name ?? 'une autre personne');
  return known.length > 1 ? `${known.slice(0, -1).join(', ')} et ${known.at(-1)}` : (known[0] ?? '');
};

/** Its members change: said before. */
function Confirm({ moved, to }: { moved: Moved; to: Destination }) {
  const db = useDb();
  const here = useHere();
  const [busy, setBusy] = useState(false);
  const target: Space | null = 'alone' in to ? null : (here.spaces.find((s) => s.id === to.spaceId) ?? null);
  const parent = 'alone' in to || !to.parentId ? null : here.places.objects.get(to.parentId);
  const me = currentUserId();
  const from = useMembers(moved.space ? moved.space.id : moved.object.spaceId);
  const there = useMembers(target?.id ?? null).filter((m) => m.userId !== me);
  const owner = from.length === 0 || from.some((m) => m.userId === me && m.role === 'owner');
  const lost = from.filter((m) => m.userId !== me && !there.some((t) => t.userId === m.userId));
  const name = nameOfMoved(moved);
  const place = parent ? parent.title || 'Sans titre' : (target?.name ?? DOOR_NAMES['alone' in to ? to.alone : 'personal']);
  const id = moved.space ? moved.space.id : moved.object.id;

  // Taking it out of the hands of the others is for who owns it, as deleting it is.
  if (moved.space && !owner)
    return (
      <Dialog title={`Déplacer «\u00a0${name}\u00a0»`} onClose={close}>
        <p>Seul un propriétaire de {name} peut la mettre dans une autre alvéole.</p>
      </Dialog>
    );

  const lines = moved.space
    ? [
        `Tout ce qu’elle contient va dans ${place}.`,
        there.length > 0 && `${names(there)} y ${there.length > 1 ? 'auront' : 'aura'} accès, comme au reste de ${target!.name}.`,
        lost.length > 0 && `${names(lost)} n’y ${lost.length > 1 ? 'auront' : 'aura'} plus accès.`,
        'Sa corbeille ne suit pas : elle disparaît.',
      ]
    : [
        'Tout ce qu’elle contient la suit.',
        'alone' in to && to.alone === 'group' ? 'Tu pourras y inviter qui tu veux.' : 'Toi seul y auras accès.',
        lost.length > 0 && `${names(lost)} n’y ${lost.length > 1 ? 'auront' : 'aura'} plus accès${'alone' in to && to.alone === 'group' ? ', sauf si tu les invites' : ''}.`,
      ];
  const go = async () => {
    setBusy(true);
    const done = moved.space ? await nestSpace(db, here.places, moved.space, { space: target!, parentId: (to as { parentId: Id | null }).parentId }) : await raisePlace(db, here, moved.object, (to as { alone: SpaceKind }).alone);
    // Said already why not.
    if (!done) setBusy(false);
    close();
  };
  return (
    <Dialog title={moved.space ? `Mettre «\u00a0${name}\u00a0» dans ${place} ?` : `Faire de «\u00a0${name}\u00a0» une alvéole à part ?`} onClose={close} busy={busy}>
      <ul className="flex flex-col gap-1.5">
        {lines.map((l) => l && <li key={l}>{l}</li>)}
      </ul>
      <p className="mt-3 text-[13.5px] text-ink-muted">« Annuler » ne revient pas là-dessus, mais tu pourras la déplacer de nouveau.</p>
      <div className="mt-5 flex flex-wrap gap-2">
        <button type="button" autoFocus disabled={busy} onClick={() => void go()} className="btn-amber h-11 rounded-xl px-5 font-semibold disabled:opacity-60">
          {busy ? 'Déplacement…' : 'Déplacer'}
        </button>
        <button type="button" disabled={busy} onClick={() => useUi.getState().setMovingPlace({ id })} className="h-11 rounded-xl px-4 font-medium ring-1 ring-line ring-inset hover:bg-ink/[0.07]">
          Choisir un autre endroit
        </button>
      </div>
    </Dialog>
  );
}
