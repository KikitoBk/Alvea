import { findUrl, type Id } from '@alvea/model';
import { useEffect } from 'react';
import { useUi } from './state/ui';

/**
 * Addresses that come from outside: shared from another app of the phone
 * (the installed app's share target, vite.config.ts), or pasted anywhere
 * nothing is being written. Both open the add dialog, ready to confirm.
 */
const shared = (() => {
  const q = new URLSearchParams(window.location.search);
  if (!q.has('partage')) return null;
  window.history.replaceState(window.history.state, '', window.location.pathname);
  // Android puts the address in "text" more often than in "url".
  const text = [q.get('url'), q.get('text'), q.get('title')].filter(Boolean).join(' ');
  const title = q.get('title') ?? undefined;
  return { text: findUrl(text) ?? text, title };
})();
let taken = false;

const SPACE_KEY = 'alvea.add.space';
/** What is shared goes where the last thing was added: on a phone, the open alvéole is rarely the one meant. */
export function rememberSpace(id: Id) {
  try {
    localStorage.setItem(SPACE_KEY, id);
  } catch {
    // The dialog just starts on the open alvéole.
  }
}
const lastSpace = () => {
  try {
    return localStorage.getItem(SPACE_KEY) ?? undefined;
  } catch {
    return undefined;
  }
};

export function useSharedAddress() {
  const open = useUi((s) => s.setAddDialog);
  useEffect(() => {
    if (shared && !taken) {
      taken = true;
      open({ ...shared, spaceId: lastSpace() });
    }
    const onPaste = (e: ClipboardEvent) => {
      const writing = e.target instanceof Element && e.target.closest('input, textarea, select, [contenteditable="true"], [role="dialog"]');
      const text = e.clipboardData?.getData('text/plain').trim() ?? '';
      // An address alone: a text that merely holds one is something else.
      if (writing || e.defaultPrevented || (e.clipboardData?.files.length ?? 0) > 0 || !/^https?:\/\/\S+$/i.test(text) || !findUrl(text)) return;
      e.preventDefault();
      open({ text });
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [open]);
}
