import { MEDIA_KINDS, type Id, type ObjectType, type Space } from '@alvea/model';
import { CalendarDays, ChevronDown, Clapperboard, GitBranch, Hexagon as HexIcon, LayoutTemplate, ListTree, Paperclip, Plus, Shapes, Table2 } from 'lucide-react';
import type { TypeIndex } from '../data/hooks';
import { useUi, type AddKind } from '../state/ui';
import { Menu, MenuGroup, MenuItem } from './Menu';
import { TypeIcon, typeColor } from './ui';

/** What one makes oneself, by what it is for. The rest comes from a file, a catalogue or GitHub. */
export const MAKE = {
  work: ['task', 'event', 'project', 'feature', 'bug', 'milestone', 'decision'],
  write: ['document', 'note', 'design', 'diagram', 'family_tree', 'asset'],
} as const;

/** Everything one can add, in one list: the way in that needs no shortcut (decision 0028). */
export function CreateMenu({
  types,
  spaces,
  target,
  onTarget,
  main,
  onMain,
  onCreate,
  onFiles,
  onGddTemplate,
  onView,
  onCalendar,
  onPages,
}: {
  /** The types of the alvéole things go to. */
  types: TypeIndex;
  spaces: Space[];
  target: Space | undefined;
  /** From the Home, where one chooses the alvéole. */
  onTarget?: (id: Id) => void;
  /** What the open view is about, or null for the library. */
  main: ObjectType | null;
  onMain(): void;
  onCreate(typeKey: string): void;
  onFiles(): void;
  onGddTemplate(): void;
  onView(): void;
  onCalendar(): void;
  onPages(): void;
}) {
  const ui = useUi.getState();
  const own = types.list.filter((t) => t.spaceId !== null);
  const spaceId = target?.id;
  return (
    <Menu
      label="Créer"
      align="right"
      width={690}
      buttonClass="btn-amber flex h-10 shrink-0 items-center justify-center gap-1.5 rounded-full px-2.5 font-semibold xl:pr-3 xl:pl-3.5"
      button={(open) => (
        <>
          <Plus size={19} strokeWidth={2.5} />
          <span className="max-xl:hidden">Créer</span>
          <ChevronDown size={14} strokeWidth={2.5} className={`transition-transform max-sm:hidden ${open ? 'rotate-180' : ''}`} />
        </>
      )}
    >
      {(close) => {
        const run = (action: () => void) => () => {
          close();
          action();
        };
        const type = (t: ObjectType | undefined) =>
          t && (
            <MenuItem key={t.id} icon={<TypeIcon name={t.icon} size={16} />} color={typeColor(t)} onClick={run(() => onCreate(t.key))}>
              {t.name}
            </MenuItem>
          );
        const media = (kind: AddKind, label: string, icon: string, key: string) => (
          <MenuItem key={kind} icon={icon ? <TypeIcon name={icon} size={16} /> : <Clapperboard size={16} />} color={typeColor({ key })} onClick={run(() => ui.setAddDialog({ kind, spaceId }))}>
            {label}
          </MenuItem>
        );
        return (
          <>
            {onTarget && spaces.length > 1 && (
              <label className="mb-1 flex items-center gap-2.5 px-2.5 pt-1 pb-2 text-ink-muted">
                Dans
                <select aria-label="Alvéole où créer" value={spaceId} onChange={(e) => onTarget(e.target.value)} className="h-9 min-w-0 flex-1 rounded-xl bg-field px-2.5 text-ink ring-1 ring-line outline-none ring-inset focus:ring-2 focus:ring-amber sm:max-w-60">
                  {spaces.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <div className="mb-1.5 border-b border-line pb-1.5">
              <MenuItem icon={main ? <TypeIcon name={main.icon} size={16} /> : <Clapperboard size={16} />} color={main ? typeColor(main) : undefined} hint="ce que montre cette vue" onClick={run(onMain)}>
                {main ? main.name : 'Ajouter à la médiathèque'}
              </MenuItem>
            </div>
            <div className="columns-2 gap-2 sm:columns-3">
              <MenuGroup title="Tes types">
                {own.map(type)}
                <MenuItem icon={<Shapes size={16} />} onClick={run(() => ui.setTypeDialog({ spaceId, create: true }))}>
                  Nouveau type…
                </MenuItem>
              </MenuGroup>
              <MenuGroup title="Travail">{MAKE.work.map((k) => type(types.byKey.get(k)))}</MenuGroup>
              <MenuGroup title="Écrire et dessiner">
                {MAKE.write.map((k) => type(types.byKey.get(k)))}
                <MenuItem icon={<LayoutTemplate size={16} />} onClick={run(() => ui.setTemplateDialog({}))}>
                  Depuis un modèle…
                </MenuItem>
                <MenuItem icon={<LayoutTemplate size={16} />} onClick={run(onGddTemplate)}>
                  Modèle de GDD
                </MenuItem>
              </MenuGroup>
              <MenuGroup title="Médiathèque">
                {types.byKey.get('collection') && (
                  <MenuItem icon={<TypeIcon name={types.byKey.get('collection')!.icon} size={16} />} color={typeColor(types.byKey.get('collection'))} onClick={run(() => onCreate('collection'))}>
                    Liste, collection
                  </MenuItem>
                )}
                {MEDIA_KINDS.map((k) => media(k.kind, k.label, '', 'media_item'))}
                {media('video', 'Vidéo', 'play', 'video')}
                {media('link', 'Lien', 'link', 'link')}
              </MenuGroup>
              <MenuGroup title="Et aussi">
                <MenuItem icon={<Paperclip size={16} />} onClick={run(onFiles)}>
                  Fichier, modèle 3D…
                </MenuItem>
                <MenuItem icon={<GitBranch size={16} />} onClick={run(() => ui.setSpaceDialog({ mode: 'github', spaceId }))}>
                  Projet GitHub…
                </MenuItem>
                <MenuItem icon={<Table2 size={16} />} onClick={run(onView)}>
                  Vue
                </MenuItem>
                <MenuItem icon={<CalendarDays size={16} />} onClick={run(onCalendar)}>
                  Calendrier
                </MenuItem>
                <MenuItem icon={<ListTree size={16} />} onClick={run(onPages)}>
                  Arbre des pages
                </MenuItem>
                <MenuItem icon={<HexIcon size={16} />} onClick={run(() => ui.setSpaceDialog({ mode: 'create' }))}>
                  Alvéole…
                </MenuItem>
              </MenuGroup>
            </div>
          </>
        );
      }}
    </Menu>
  );
}
