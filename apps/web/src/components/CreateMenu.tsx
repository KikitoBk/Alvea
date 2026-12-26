import { MEDIA_KINDS, type Id, type ObjectType, type Space } from '@alvea/model';
import { ChevronDown, Clapperboard, Ellipsis, GitBranch, Hexagon as HexIcon, LayoutTemplate, Paperclip, Plus, Shapes, Table2 } from 'lucide-react';
import { useState } from 'react';
import type { TypeIndex } from '../data/hooks';
import { useUi, type AddKind } from '../state/ui';
import { Menu, MenuGroup, MenuItem } from './Menu';
import { TypeIcon, typeColor } from './ui';

/** What one makes oneself, by what it is for. The rest comes from a file, a catalogue or GitHub. */
export const MAKE = {
  work: ['task', 'event', 'feature', 'bug', 'milestone', 'decision'],
  write: ['document', 'sheet', 'note', 'design', 'diagram', 'family_tree', 'asset'],
} as const;
/** What one makes most often, wherever one is. */
const OFTEN: readonly string[] = ['task', 'document', 'sheet', 'note', 'event'];

interface Making {
  /** The types of the alvéole things go to. */
  types: TypeIndex;
  target: Space | undefined;
  /** What one makes here first: what the open view is about, or what the alvéole is for. Null for what comes from a catalogue, undefined for nothing in particular. */
  main: ObjectType | null | undefined;
  onMain(): void;
  onCreate(typeKey: string): void;
  onFiles(): void;
  onGddTemplate(): void;
  onView(): void;
}

/**
 * Everything one can add, in one list: the way in that needs no shortcut
 * (decision 0028). What suits where one is first, then what one makes most
 * often; the rest is one click further (decision 0052).
 */
export function CreateMenu({ spaces, onTarget, ...making }: Making & { spaces: Space[]; /** From the Home, where one chooses the alvéole. */ onTarget?: (id: Id) => void }) {
  return (
    <Menu
      label="Créer"
      align="right"
      width={560}
      buttonClass="btn-amber flex h-10 shrink-0 items-center justify-center gap-1.5 rounded-full px-2.5 font-semibold xl:pr-3 xl:pl-3.5"
      button={(open) => (
        <>
          <Plus size={19} strokeWidth={2.5} />
          <span className="max-xl:hidden">Créer</span>
          <ChevronDown size={14} strokeWidth={2.5} className={`transition-transform max-sm:hidden ${open ? 'rotate-180' : ''}`} />
        </>
      )}
    >
      {(close) => (
        <>
          {onTarget && spaces.length > 1 && (
            <label className="mb-1 flex items-center gap-2.5 px-2.5 pt-1 pb-2 text-ink-muted">
              Dans
              <select aria-label="Alvéole où créer" value={making.target?.id} onChange={(e) => onTarget(e.target.value)} className="h-9 min-w-0 flex-1 rounded-xl bg-field px-2.5 text-ink ring-1 ring-line outline-none ring-inset focus:ring-2 focus:ring-amber sm:max-w-60">
                {spaces.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <Choices {...making} close={close} />
        </>
      )}
    </Menu>
  );
}

function Choices({ types, target, main, onMain, onCreate, onFiles, onGddTemplate, onView, close }: Making & { close(): void }) {
  const ui = useUi.getState();
  const [whole, setWhole] = useState(false);
  const own = types.list.filter((t) => t.spaceId !== null);
  const spaceId = target?.id;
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
  const of = (keys: readonly string[]) => keys.filter((k) => k !== main?.key).map((k) => type(types.byKey.get(k)));
  const rest = (keys: readonly string[]) => of(keys.filter((k) => !OFTEN.includes(k)));
  const media = (kind: AddKind, label: string, icon: string, key: string) => (
    <MenuItem key={kind} icon={icon ? <TypeIcon name={icon} size={16} /> : <Clapperboard size={16} />} color={typeColor({ key })} onClick={run(() => ui.setAddDialog({ kind, spaceId }))}>
      {label}
    </MenuItem>
  );
  return (
    <>
      {main !== undefined && (
        <div className="mb-1.5 border-b border-line pb-1.5">
          <MenuItem icon={main ? <TypeIcon name={main.icon} size={16} /> : <Clapperboard size={16} />} color={main ? typeColor(main) : undefined} hint="ce qu’on fait ici" onClick={run(onMain)}>
            {main ? main.name : 'Jeu, film, livre…'}
          </MenuItem>
        </div>
      )}
      <div className="grid grid-cols-2 gap-x-2">
        <MenuItem icon={<HexIcon size={16} />} color="var(--color-amber)" onClick={run(() => ui.setSpaceDialog({ mode: 'create' }))}>
          Alvéole
        </MenuItem>
        {of(OFTEN)}
        {main !== null && (
          <MenuItem icon={<Clapperboard size={16} />} color={typeColor({ key: 'media_item' })} onClick={run(() => ui.setAddDialog({ spaceId }))}>
            Jeu, film, livre…
          </MenuItem>
        )}
        <MenuItem icon={<Paperclip size={16} />} onClick={run(onFiles)}>
          Fichier, modèle 3D…
        </MenuItem>
        {own.filter((t) => t.key !== main?.key).map(type)}
        {!whole && (
          <MenuItem icon={<Ellipsis size={16} />} onClick={() => setWhole(true)}>
            Tout le reste
          </MenuItem>
        )}
      </div>
      {whole && (
        <div className="mt-1.5 columns-2 gap-2 border-t border-line pt-1.5">
          <MenuGroup title="Travail">
            {rest(MAKE.work)}
            <MenuItem icon={<TypeIcon name="circle-dot" size={16} />} color={typeColor({ key: 'issue' })} onClick={run(() => onCreate('issue'))}>
              Issues GitHub…
            </MenuItem>
            <MenuItem icon={<GitBranch size={16} />} onClick={run(() => ui.setSpaceDialog({ mode: 'github', spaceId }))}>
              Dépôt GitHub…
            </MenuItem>
          </MenuGroup>
          <MenuGroup title="Écrire et dessiner">
            {rest(MAKE.write)}
            <MenuItem icon={<LayoutTemplate size={16} />} onClick={run(() => ui.setTemplateDialog({}))}>
              Depuis un modèle…
            </MenuItem>
            <MenuItem icon={<LayoutTemplate size={16} />} onClick={run(onGddTemplate)}>
              Modèle de GDD
            </MenuItem>
          </MenuGroup>
          <MenuGroup title="Jeux, films, livres">
            {MEDIA_KINDS.map((k) => media(k.kind, k.label, '', 'media_item'))}
            {media('video', 'Vidéo', 'play', 'video')}
            {media('link', 'Lien', 'link', 'link')}
          </MenuGroup>
          <MenuGroup title="À ta façon">
            <MenuItem icon={<Shapes size={16} />} onClick={run(() => ui.setTypeDialog({ spaceId, create: true }))}>
              Nouveau type…
            </MenuItem>
            <MenuItem icon={<Table2 size={16} />} onClick={run(onView)}>
              Vue
            </MenuItem>
          </MenuGroup>
        </div>
      )}
    </>
  );
}
