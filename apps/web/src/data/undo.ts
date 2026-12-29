import type { PowerSyncDatabase } from '@powersync/web';
import { inverse } from '@alvea/model';
import { useEffect } from 'react';
import { allWritten, say, useActs } from './acts';
import { sendFiles } from './files';
import { revertChanges } from './repo';
import { useUi } from '../state/ui';

let busy = false;
let last: Promise<void> = Promise.resolve();

/** Takes back the last action, or does again the last one taken back. A button touched twice does it once. */
export const step = (db: PowerSyncDatabase, way: 'undo' | 'redo'): Promise<void> => (busy ? last : (last = once(db, way)));
/** Asked by a key: pressed twice, it is meant twice, the second once the first is written. */
const after = (db: PowerSyncDatabase, way: 'undo' | 'redo') => (last = last.then(() => once(db, way)));

async function once(db: PowerSyncDatabase, way: 'undo' | 'redo'): Promise<void> {
  busy = true;
  const from = way === 'undo' ? 'done' : 'undone';
  const to = way === 'undo' ? 'undone' : 'done';
  try {
    await allWritten();
    for (;;) {
      const act = useActs.getState()[from].at(-1);
      if (!act) return say(way === 'undo' ? 'Rien à annuler.' : 'Rien à rétablir.');
      useActs.setState((s) => ({ [from]: s[from].slice(0, -1) }));
      if (act.why) return say(act.why);
      const { changed, kept } = await revertChanges(db, way === 'undo' ? act.changes : inverse(act.changes));
      // Undone already, some other way (an empty note goes by itself): the one before is meant.
      if (!changed && !kept) continue;
      // A file can be back in an alvéole it had left.
      void sendFiles(db);
      if (!changed) return say(`Changé depuis, donc laissé tel quel : ${act.label}`);
      useActs.setState((s) => ({ [to]: [...s[to], act] }));
      return say(`${way === 'undo' ? 'Annulé' : 'Rétabli'}${kept ? ' en partie' : ''} : ${act.label}`, way === 'undo' ? 'redo' : 'undo');
    }
  } catch (e: unknown) {
    console.error(way, e);
    say('Ça n’a pas pu être annulé.');
  } finally {
    busy = false;
  }
}

/** Where Ctrl+Z is the browser's or the editor's own: what is being written. */
function writes(target: EventTarget | null): boolean {
  const el = target instanceof Element ? target : null;
  if (!el) return false;
  if (el.closest('textarea')) return true;
  // A table in a page is not its text, though it stands in it.
  const editable = el.closest('[contenteditable]');
  if (editable && editable.getAttribute('contenteditable') !== 'false') return true;
  return el instanceof HTMLInputElement && !['checkbox', 'radio', 'range', 'color', 'button', 'submit', 'file'].includes(el.type);
}

export function useUndoKeys(db: PowerSyncDatabase) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const key = e.key.toLowerCase();
      if (!(e.ctrlKey || e.metaKey) || e.altKey || (key !== 'z' && key !== 'y') || e.defaultPrevented) return;
      // A drawing and a book fill the screen: what is behind must not move.
      const { design, readingId } = useUi.getState();
      if (writes(e.target) || design || readingId) return;
      e.preventDefault();
      const way = key === 'y' || e.shiftKey ? 'redo' : 'undo';
      // Held down, it stops when one lets go.
      if (!e.repeat) void after(db, way);
      else if (!busy) void step(db, way);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [db]);
}
