import { isWritten, subpagesUnder, type AlvObject, type Id } from '@alvea/model';
import type { PowerSyncDatabase } from '@powersync/web';
import { ArchiveRestore, Trash as TrashIcon } from 'lucide-react';
import { useCallback, useMemo, useState } from 'react';
import { say } from '../data/acts';
import { forgetFiles } from '../data/files';
import { useAllRelations, useDb, useObjectTypes, useProfileNames, useSpaces, useTrash } from '../data/hooks';
import { deleteObject, eraseObjects, restoreObjects } from '../data/repo';
import { currentUserId } from '../data/user';
import { useUi } from '../state/ui';
import { Dialog } from './Dialog';
import { TypeIcon, typeColor } from './ui';

const named = (title: string) => (title.trim() ? `«\u00a0${title.trim()}\u00a0»` : 'Un élément sans titre');

const some = (pages: number) => (pages > 1 ? `ses ${pages} sous-pages` : 'sa sous-page');

/** To the trash, saying so, with the way back at hand. */
export async function trash(db: PowerSyncDatabase, object: Pick<AlvObject, 'id' | 'title'>): Promise<void> {
  const pages = await deleteObject(db, object.id);
  say(pages > 0 ? `${named(object.title)} et ${pages > 1 ? `ses ${pages} sous-pages sont` : 'sa sous-page sont'} à la corbeille.` : `${named(object.title)} est à la corbeille.`, 'undo');
}

const RELATIVE = new Intl.RelativeTimeFormat('fr', { numeric: 'auto' });
function ago(at: string): string {
  const minutes = (Date.now() - Date.parse(at)) / 60_000;
  if (!(minutes >= 1)) return 'à l’instant';
  if (minutes < 60) return RELATIVE.format(-Math.round(minutes), 'minute');
  if (minutes < 60 * 24) return RELATIVE.format(-Math.round(minutes / 60), 'hour');
  return RELATIVE.format(-Math.round(minutes / 60 / 24), 'day');
}

const QUIET = 'h-9 shrink-0 rounded-xl px-3 font-medium ring-1 ring-line ring-inset transition-colors hover:bg-ink/[0.07]';
const DANGER = 'h-9 shrink-0 rounded-xl bg-danger/12 px-3 font-semibold text-danger ring-1 ring-danger/30 ring-inset transition-colors hover:bg-danger/20';

export function TrashDialog() {
  const open = useUi((s) => s.trashOpen);
  const close = useCallback(() => useUi.getState().setTrashOpen(false), []);
  return open ? <TrashList onClose={close} /> : null;
}

function TrashList({ onClose }: { onClose(): void }) {
  const db = useDb();
  const spaceId = useUi((s) => s.spaceId);
  const spaces = useSpaces();
  const types = useObjectTypes();
  const names = useProfileNames();
  const here = spaces.find((s) => s.id === spaceId) ?? null;
  const [everywhere, setEverywhere] = useState(false);
  const trashed = useTrash(null);
  const relations = useAllRelations();
  /** The sub-pages that went with a page are said with it, and come back or go with it. */
  const { all, along } = useMemo(() => {
    const along = new Map<Id, AlvObject[]>();
    const said = new Set<Id>();
    for (const { object } of trashed) {
      if (!isWritten(object)) continue;
      const together = new Map(trashed.filter((t) => t.object.deletedAt === object.deletedAt).map((t) => [t.object.id, t.object]));
      if (together.size < 2) continue;
      const pages = subpagesUnder(object.id, new Map([...together].map(([id, o]) => [id, { ...o, deletedAt: null }])), relations);
      if (pages.length > 0) along.set(object.id, pages.map((id) => together.get(id)!));
      for (const id of pages) said.add(id);
    }
    return { all: trashed.filter((t) => !said.has(t.object.id)), along };
  }, [trashed, relations]);
  const shown = here && !everywhere ? all.filter((t) => t.object.spaceId === here.id) : all;
  const elsewhere = all.length - shown.length;
  const [query, setQuery] = useState('');
  const wanted = query.trim().toLocaleLowerCase('fr');
  const list = wanted ? shown.filter((t) => t.object.title.toLocaleLowerCase('fr').includes(wanted)) : shown;
  /** What is about to go for good, once confirmed. */
  const [asked, setAsked] = useState<Id | 'all' | null>(null);

  const erase = async (chosen: AlvObject[]) => {
    setAsked(null);
    const objects = [...new Map(chosen.flatMap((o) => [o, ...(along.get(o.id) ?? [])]).map((o) => [o.id, o])).values()];
    await eraseObjects(db, objects.map((o) => o.id));
    await forgetFiles(db, objects);
  };

  return (
    <Dialog title="Corbeille" onClose={onClose}>
      <p className="-mt-2 mb-4 text-ink-muted">
        {shown.length === 0 ? (here && !everywhere ? `Rien à la corbeille dans ${here.name}.` : 'La corbeille est vide.') : 'Rien n’en part tout seul. Un élément restauré retrouve ses liens, ses fichiers et sa place.'}
      </p>
      {shown.length > 8 && (
        <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Chercher dans la corbeille" aria-label="Chercher dans la corbeille" className="mb-3 h-10 w-full rounded-xl bg-field px-3.5 ring-1 ring-line outline-none ring-inset placeholder:text-ink-faint focus:ring-2 focus:ring-amber" />
      )}
      {list.length > 0 && (
        <ul className="-mx-2 max-h-[46vh] overflow-y-auto" aria-label="Éléments à la corbeille">
          {list.map(({ object, by }) => {
            const type = types.of(object);
            const pages = along.get(object.id)?.length ?? 0;
            const who = by && by !== currentUserId() ? names.get(by) : null;
            return (
              <li key={object.id} className="flex min-h-[58px] items-center gap-3 rounded-2xl px-2 py-2 hover:bg-ink/[0.05]">
                <span className="grid w-6 shrink-0 place-items-center" style={{ color: typeColor(type) }}>
                  <TypeIcon name={type?.icon ?? 'box'} size={18} />
                </span>
                {asked === object.id ? (
                  <>
                    <span className="min-w-0 flex-1 leading-snug">Supprimer {named(object.title)}{pages > 0 && ` et ${some(pages)}`} pour de bon ?</span>
                    <button type="button" autoFocus onClick={() => setAsked(null)} className={QUIET}>
                      Garder
                    </button>
                    <button type="button" onClick={() => void erase([object])} className={DANGER}>
                      Supprimer
                    </button>
                  </>
                ) : (
                  <>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium">
                        {object.title || 'Sans titre'}
                        {pages > 0 && <span className="font-normal text-ink-muted"> et {some(pages)}</span>}
                      </span>
                      <span className="block truncate text-[13px] text-ink-faint">
                        {type?.name ?? 'Objet'}
                        {!here || everywhere ? ` dans ${spaces.find((s) => s.id === object.spaceId)?.name ?? 'une autre alvéole'}` : ''}, {ago(object.deletedAt!)}
                        {who ? ` par ${who}` : ''}
                      </span>
                    </span>
                    <button type="button" onClick={() => void restoreObjects(db, [object.id]).then(() => say(`${named(object.title)} est de retour.`))} aria-label="Restaurer" className={`${QUIET} flex items-center gap-1.5`}>
                      <ArchiveRestore size={15} className="text-amber" /> <span className="max-sm:hidden">Restaurer</span>
                    </button>
                    <button type="button" aria-label={`Supprimer définitivement ${named(object.title)}`} title="Supprimer définitivement" onClick={() => setAsked(object.id)} className="grid size-9 shrink-0 place-items-center rounded-xl text-ink-faint transition-colors hover:bg-danger/10 hover:text-danger">
                      <TrashIcon size={15} />
                    </button>
                  </>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {wanted && list.length === 0 && <p className="py-4 text-center text-ink-faint">Rien de ce nom.</p>}
      {here && (elsewhere > 0 || everywhere) && (
        <button type="button" onClick={() => setEverywhere(!everywhere)} className="mt-3 text-[13.5px] font-medium text-ink-muted underline decoration-ink/25 underline-offset-4 hover:text-ink">
          {everywhere ? `Seulement ${here.name}` : `Voir aussi les autres alvéoles (${elsewhere})`}
        </button>
      )}
      {list.length > 1 && (
        <footer className="mt-4 flex flex-wrap items-center gap-3 border-t border-line pt-4">
          {asked === 'all' ? (
            <>
              <p className="min-w-[200px] flex-1 leading-snug">
                Supprimer {list.length} éléments pour de bon ? <span className="text-ink-muted">Ni Ctrl+Z ni la corbeille ne les rendront. Ce qui est aussi sur GitHub ou dans un compte relié y reste.</span>
              </p>
              <button type="button" autoFocus onClick={() => setAsked(null)} className={QUIET}>
                Garder
              </button>
              <button type="button" onClick={() => void erase(list.map((t) => t.object))} className={DANGER}>
                Tout supprimer
              </button>
            </>
          ) : (
            <>
              <button type="button" onClick={() => void restoreObjects(db, list.map((t) => t.object.id)).then(() => say(`${list.length} éléments sont de retour.`, 'undo'))} className={QUIET}>
                Tout restaurer
              </button>
              <button type="button" onClick={() => setAsked('all')} className="h-9 rounded-xl px-3 font-medium text-danger hover:bg-danger/10">
                {wanted ? 'Supprimer ce qui est trouvé…' : 'Vider la corbeille…'}
              </button>
            </>
          )}
        </footer>
      )}
    </Dialog>
  );
}
