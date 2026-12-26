import { canMove, isPlace, PLACE_TYPE, QUIET_TYPE_KEYS, spaceGlyph, type AlvObject } from '@alvea/model';
import { ArrowRight, ChevronDown, X } from 'lucide-react';
import { useMemo } from 'react';
import { moveTo } from '../data/move';
import { useHere } from '../data/places';
import { useDb, useObjectTypes, useRelationsOf, useSpaces } from '../data/hooks';
import { createObject, createRelation, deleteRelation } from '../data/repo';
import { useUi } from '../state/ui';
import { usePlacesIn } from './InPlaces';
import { Popover } from './Menu';
import { PickList } from './PickList';
import { Hexagon } from './ui';

const MEDIA = new Set(['type.media_item', 'type.video', 'type.link']);
const FROM_GITHUB = new Set(['type.issue', 'type.pull_request']);

/**
 * Where a thing is, and the way to put it elsewhere: one place for both
 * (decision 0053). It says the alvéole it is in, the innermost; behind it, all
 * those it is in, and those it could be.
 */
export function WhereChip({ object }: { object: AlvObject }) {
  const spaces = useSpaces();
  const { places } = useHere();
  const type = useObjectTypes().of(object);
  const relations = useRelationsOf(object.id);
  const mine = useMemo(() => relations.filter((r) => r.fromId === object.id && r.typeId === 'relation.belongs_to' && places.objects.get(r.toId)?.typeId === PLACE_TYPE), [relations, object.id, places]);
  const space = spaces.find((s) => s.id === object.spaceId);
  if (!space) return null;
  const first = mine[0] && places.objects.get(mine[0].toId)!;
  const name = first ? first.title || 'Sans titre' : space.name;
  const all = `${name}${mine.length > 1 ? ` et ${mine.length - 1} autre${mine.length > 2 ? 's' : ''}` : ''}`;
  const label = (
    <>
      <Hexagon size={16}>{first ? spaceGlyph(first.title) : space.icon}</Hexagon>
      <span className="min-w-0 truncate text-ink-muted">{name}</span>
      {mine.length > 1 && <span className="shrink-0 text-ink-faint">+{mine.length - 1}</span>}
    </>
  );
  /** What is only read elsewhere, and the parts of a drawing, are where they are. */
  const goesIn = type !== undefined && !QUIET_TYPE_KEYS.has(type.key) && type.key !== 'component' && !isPlace(object) && !FROM_GITHUB.has(object.typeId);
  const others = canMove(object) ? spaces.filter((s) => s.id !== space.id) : [];
  const look = 'inline-flex min-w-0 items-center gap-1.5 rounded-full bg-ink/[0.06] py-1 pr-2 pl-1.5 font-medium ring-1 ring-ink/10 transition-shadow ring-inset hover:ring-ink/30';
  if (!goesIn && others.length === 0) return <span className="inline-flex min-w-0 items-center gap-1.5 text-ink-faint">dans {label}</span>;
  // An alvéole changes place with all it holds: that has its own window.
  if (isPlace(object))
    return (
      <span className="inline-flex min-w-0 items-center gap-1.5 text-ink-faint">
        <span className="in-[[data-testid=page-view]]:max-sm:hidden">dans</span>
        <button type="button" aria-label={`Dans ${name} : changer d’alvéole`} title="Déplacer" onClick={() => useUi.getState().setMovingPlace({ id: object.id })} className={look}>
          {label}
          <ChevronDown size={12} className="shrink-0 text-ink-faint" />
        </button>
      </span>
    );
  return (
    <span className="inline-flex min-w-0 items-center gap-1.5 text-ink-faint">
      <span className="in-[[data-testid=page-view]]:max-sm:hidden">dans</span>
      <Popover
        label="Où c’est rangé"
        buttonLabel={`Dans ${all} : changer d’alvéole`}
        buttonTitle="Ranger ailleurs"
        buttonClass={look}
        width={296}
        button={
          <>
            {label}
            <ChevronDown size={12} className="shrink-0 text-ink-faint" />
          </>
        }
      >
        {(close) => <Where object={object} mine={mine} space={space} others={others} goesIn={goesIn} close={close} />}
      </Popover>
    </span>
  );
}

function Where({ object, mine, space, others, goesIn, close }: { object: AlvObject; mine: ReturnType<typeof useRelationsOf>; space: ReturnType<typeof useSpaces>[number]; others: ReturnType<typeof useSpaces>; goesIn: boolean; close(): void }) {
  const db = useDb();
  const here = useHere();
  const types = useObjectTypes().byId;
  const choices = usePlacesIn(object.spaceId, MEDIA.has(object.typeId));
  const held = mine.map((r) => r.toId);
  const { enter, goToSpace } = useUi.getState();
  const go = (open: () => void) => () => {
    close();
    open();
  };
  const LINE = 'flex min-w-0 flex-1 items-center gap-2.5 rounded-xl px-2.5 py-2 text-left hover:bg-ink/[0.07]';
  return (
    <div className="p-2">
      <ul aria-label="Dedans" className="mb-1">
        {(mine.length > 0 ? mine : [null]).map((r) => {
          const place = r && here.places.objects.get(r.toId)!;
          const name = place ? place.title || 'Sans titre' : space.name;
          const at = place ? here.inside?.id === place.id : here.space?.id === space.id && !here.inside;
          return (
            <li key={r?.id ?? 'space'} className="flex items-center gap-1">
              <button type="button" disabled={at} aria-label={at ? `${name}, ici` : `Aller dans ${name}`} onClick={go(() => (place ? enter(place) : goToSpace(space.id)))} className={`${LINE} disabled:hover:bg-transparent`}>
                <Hexagon size={22} active>
                  {place ? spaceGlyph(place.title) : space.icon}
                </Hexagon>
                <span className="min-w-0 flex-1 truncate font-semibold">{name}</span>
                {at ? <span className="shrink-0 text-[12.5px] text-ink-faint">ici</span> : <ArrowRight size={15} className="shrink-0 text-ink-faint" />}
              </button>
              {r && (
                <button type="button" aria-label={`Retirer de ${name}`} title="L’en retirer" onClick={() => void deleteRelation(db, r.id)} className="grid size-8 shrink-0 place-items-center rounded-full text-ink-faint hover:bg-ink/[0.08] hover:text-danger">
                  <X size={14} />
                </button>
              )}
            </li>
          );
        })}
      </ul>
      {goesIn && (
        <div className="border-t border-line pt-2">
          <PickList
            label="Ranger dans"
            several
            search={choices.length > 0 ? 'Chercher ou créer une alvéole' : 'Nom d’une nouvelle alvéole'}
            held={held}
            choices={choices.map((p) => ({ value: p.id, label: p.title || 'Sans titre', icon: <Hexagon size={20}>{spaceGlyph(p.title)}</Hexagon> }))}
            make={(name) => <>Créer l’alvéole « {name} »</>}
            onPick={(id) => {
              const r = mine.find((m) => m.toId === id);
              if (r) void deleteRelation(db, r.id);
              else void createRelation(db, object.id, id, 'relation.belongs_to');
            }}
            onMake={(title) => {
              const type = types.get(PLACE_TYPE);
              if (type) void createObject(db, { spaceId: object.spaceId, type, title }).then((id) => createRelation(db, object.id, id, 'relation.belongs_to'));
            }}
          />
        </div>
      )}
      {others.length > 0 && (
        <div role="group" aria-label="Déplacer vers" className="mt-1.5 border-t border-line pt-1.5">
          <p className="px-2.5 pt-0.5 pb-1 text-[12.5px] font-semibold text-ink-faint">{goesIn ? `Ou le sortir de ${space.name}, vers` : 'Déplacer vers'}</p>
          {others.map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => {
                close();
                void moveTo(db, object.id, s);
              }}
              className={`${LINE} w-full`}
            >
              <Hexagon size={20}>{s.icon}</Hexagon>
              <span className="min-w-0 flex-1 truncate">{s.name}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
