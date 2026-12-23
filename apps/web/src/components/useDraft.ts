import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';

/**
 * What is being typed in a field that writes when one leaves it. A field taken
 * off the page gets no blur (the browser's Back, a click beside a window), nor
 * does one in an app put away: what was typed is written then too, or it would
 * be lost without a word. Only `cancel` drops it.
 *
 * `commit` returns false when it wants none of it: the field shows again what
 * was there. With `wait`, it is also called that long after the last key.
 */
export function useDraft(value: string, commit: (draft: string) => void | false, wait?: number) {
  const [draft, setDraft] = useState(value);
  /** Null: nothing typed since the last time it was written. */
  const typed = useRef<string | null>(null);
  const sent = useRef<string | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const latest = useRef({ value, commit });
  latest.current = { value, commit };

  useEffect(() => {
    // What was just written comes back while one goes on typing.
    if (typed.current !== null && value === sent.current) return;
    typed.current = null;
    setDraft(value);
  }, [value]);

  const leave = useCallback(() => {
    window.clearTimeout(timer.current);
    const text = typed.current;
    typed.current = null;
    if (text === null || text === latest.current.value) return;
    sent.current = text;
    if (latest.current.commit(text) === false) setDraft(latest.current.value);
  }, []);
  const change = (text: string) => {
    typed.current = text;
    setDraft(text);
    window.clearTimeout(timer.current);
    if (wait !== undefined) timer.current = window.setTimeout(leave, wait);
  };
  const cancel = () => {
    window.clearTimeout(timer.current);
    typed.current = null;
    setDraft(latest.current.value);
  };

  // Before the page it is in writes itself (its own effects), so that this goes with it.
  useLayoutEffect(() => leave, [leave]);
  useEffect(() => {
    const away = () => document.visibilityState === 'hidden' && leave();
    document.addEventListener('visibilitychange', away);
    window.addEventListener('pagehide', leave);
    return () => {
      document.removeEventListener('visibilitychange', away);
      window.removeEventListener('pagehide', leave);
    };
  }, [leave]);

  return { draft, change, leave, cancel };
}
