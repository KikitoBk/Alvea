import type { PowerSyncDatabase } from '@powersync/web';
import { inverse } from '@alvea/model';
import { useEffect } from 'react';
import { say, useActs } from './acts';
import { sendFiles } from './files';
import { revertChanges } from './repo';
import { useUi } from '../state/ui';

let busy = false;

/** Takes back the last action, or does again the last one taken back. */
export async function step(db: PowerSyncDatabase, way: 'undo' | 'redo'): Promise<void> {
  if (busy) return;
  busy = true;
  const from = way === 'undo' ? 'done' : 'undone';
  const to = way === 'undo' ? 'undone' : 'done';
  try {
    for (;;) {
      const last = useActs.getState()[from].at(-1);
      if (!last) return say(way === 'undo' ? 'Rien à annuler.' : 'Rien à rétablir.');
      useActs.setState((s) => ({ [from]: s[from].slice(0, -1) }));
      if (last.why) return say(last.why);
      const { changed, kept } = await revertChanges(db, way === 'undo' ? last.changes : inverse(last.changes));
      // Undone already, some other way (an empty note goes by itself): the one before is meant.
      if (!changed && !kept) continue;
      // A file can be back in an alvéole it had left.
      void sendFiles(db);
      if (!changed) return say(`Changé depuis, donc laissé tel quel : ${last.label}`);
      useActs.setState((s) => ({ [to]: [...s[to], last] }));
      return say(`${way === 'undo' ? 'Annulé' : 'Rétabli'}${kept ? ' en partie' : ''} : ${last.label}`, way === 'undo' ? 'redo' : 'undo');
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
      void step(db, key === 'y' || e.shiftKey ? 'redo' : 'undo');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [db]);
}
