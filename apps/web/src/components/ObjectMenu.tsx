import { canMove, isPlace, isTags, parseGitHubObjectId, splitList, statusChoices, tagsOf, type AlvObject, type Id } from '@alvea/model';
import { ArrowRight, FolderInput, Hash, PanelRight, SlidersHorizontal, Tag, Trash } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useDb, type TypeIndex } from '../data/hooks';
import { useHere } from '../data/places';
import { patchObject } from '../data/repo';
import { useCarrying } from '../state/carry';
import { useUi } from '../state/ui';
import { LabelPicker } from './GitHubLists';
import { useGitHub } from './githubShared';
import { MenuAt, MenuItem } from './Menu';
import { TagPicker } from './Tags';
import { trash } from './Trash';
import { Badge } from './ui';

/**
 * What one can do with an object, from any view: right click, or a finger that
 * waits (decision 0052). What is shown for an object says so with `data-object`.
 */
export function ObjectMenu({ types }: { types: TypeIndex }) {
  const at = useUi((s) => s.objectMenu);
  const here = useHere();
  useEffect(() => {
    const on = (e: MouseEvent) => {
      // A finger that carries: the browser would offer to save the picture.
      if (useCarrying.getState().carried) return e.preventDefault();
      const target = e.target as Element;
      const el = target.closest<HTMLElement>('[data-object]');
      // Where one writes, the browser has its own: paste, spelling.
      if (!el || target.closest('input:not([readonly]), textarea, a[href]') || target.closest('[contenteditable]')?.getAttribute('contenteditable') === 'true') return;
      e.preventDefault();
      const box = el.getBoundingClientRect();
      // Asked for with the keyboard, it has no point.
      const [x, y] = e.clientX || e.clientY ? [e.clientX, e.clientY] : [box.left + 24, box.top + 24];
      useUi.getState().setObjectMenu({ id: el.dataset.object!, x, y });
    };
    window.addEventListener('contextmenu', on);
    return () => window.removeEventListener('contextmenu', on);
  }, []);
  if (!at) return null;
  const close = () => useUi.getState().setObjectMenu(null);
  const space = here.spaces.find((s) => s.id === at.id);
  const object = here.places.objects.get(at.id);
  if (!space && (!object || object.deletedAt)) return null;
  const name = space ? space.name : object!.title || 'Sans titre';
  return (
    <MenuAt key={`${at.id} ${at.x} ${at.y}`} label={name} x={at.x} y={at.y} width={272} onClose={close}>
      <p className="truncate px-2.5 pt-1 pb-1.5 text-[13px] font-semibold text-ink-muted">{name}</p>
      {space || isPlace(object!) ? <OfPlace id={at.id} object={object} close={close} /> : <OfObject object={object!} types={types} close={close} />}
    </MenuAt>
  );
}

function OfPlace({ id, object, close }: { id: Id; object: AlvObject | undefined; close(): void }) {
  const db = useDb();
  const ui = useUi.getState();
  const run = (action: () => void) => () => {
    close();
    action();
  };
  return (
    <>
      <MenuItem icon={<ArrowRight size={16} />} onClick={run(() => (object ? ui.enter(object) : ui.goToSpace(id)))}>
        Ouvrir
      </MenuItem>
      <MenuItem icon={<SlidersHorizontal size={16} />} onClick={run(() => ui.setSpaceDialog({ mode: 'settings', id }))}>
        Réglages et membres
      </MenuItem>
      <MenuItem icon={<FolderInput size={16} />} onClick={run(() => ui.setMovingPlace({ id }))}>
        Déplacer…
      </MenuItem>
      {object && (
        <MenuItem icon={<Trash size={16} />} onClick={run(() => void trash(db, object))}>
          Mettre à la corbeille
        </MenuItem>
      )}
    </>
  );
}

function OfObject({ object, types, close }: { object: AlvObject; types: TypeIndex; close(): void }) {
  const db = useDb();
  const ui = useUi.getState();
  const type = types.of(object);
  const choices = statusChoices(type);
  const tags = type?.properties.find((d) => d.key === 'tags' && isTags(d));
  const held = tagsOf(object);
  const [tagging, setTagging] = useState(false);
  const token = useGitHub((s) => s.token);
  if (tagging && tags) return <TagPicker label={tags.label} value={held} spaceId={object.spaceId} onChange={(next) => void patchObject(db, object.id, { properties: { tags: next.length > 0 ? next : null } }, type)} />;
  // An issue or a pull request has GitHub's labels: the same gesture.
  const labels = token && type?.properties.some((d) => d.key === 'labels') && parseGitHubObjectId(object.id) ? splitList(object.properties.labels) : null;
  if (tagging && labels) return <LabelPicker object={object} />;
  const run = (action: () => void) => () => {
    close();
    action();
  };
  return (
    <>
      <MenuItem icon={<ArrowRight size={16} />} onClick={run(() => ui.openPage(object.id, object.spaceId))}>
        Ouvrir
      </MenuItem>
      <MenuItem icon={<PanelRight size={16} />} onClick={run(() => ui.select(object.id))}>
        Détails
      </MenuItem>
      {choices.length > 0 && (
        <div role="group" aria-label="Statut" className="my-1.5 flex flex-wrap gap-1.5 border-y border-line px-2.5 py-2.5">
          {choices.map((o) => (
            <button
              key={o.value}
              type="button"
              role="menuitemradio"
              aria-checked={object.properties.status === o.value}
              onClick={run(() => void patchObject(db, object.id, { properties: { status: o.value } }, type))}
              className={`rounded-full outline-none focus-visible:ring-2 focus-visible:ring-amber ${object.properties.status === o.value ? 'ring-2 ring-ink/50' : 'opacity-75 hover:opacity-100'}`}
            >
              <Badge tone={o.tone}>{o.label}</Badge>
            </button>
          ))}
        </div>
      )}
      {tags && (
        <MenuItem icon={<Hash size={16} />} hint={held.length > 0 ? held.map((t) => `#${t}`).join(' ') : undefined} onClick={() => setTagging(true)}>
          Tags
        </MenuItem>
      )}
      {labels && (
        <MenuItem icon={<Tag size={16} />} hint={labels.length > 0 ? labels.join(', ') : undefined} onClick={() => setTagging(true)}>
          Étiquettes
        </MenuItem>
      )}
      {canMove(object) && (
        <MenuItem icon={<FolderInput size={16} />} onClick={run(() => ui.setMovingPlace({ id: object.id }))}>
          Déplacer vers une alvéole…
        </MenuItem>
      )}
      <MenuItem icon={<Trash size={16} />} onClick={run(() => void trash(db, object))}>
        Mettre à la corbeille
      </MenuItem>
    </>
  );
}
