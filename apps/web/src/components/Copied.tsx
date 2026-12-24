import { Copy } from 'lucide-react';
import { useState } from 'react';

/** A word to put elsewhere, to the letter: one click takes it. */
export function Copied({ text }: { text: string }) {
  const [done, setDone] = useState(false);
  return (
    <button type="button" aria-label={`Copier ${text}`} onClick={() => void navigator.clipboard.writeText(text).then(() => setDone(true), () => undefined)} className="inline-flex max-w-full items-center gap-1 rounded-md bg-field px-1.5 py-0.5 text-left font-medium [overflow-wrap:anywhere] ring-1 ring-line ring-inset">
      {text} <Copy size={11} className="shrink-0 text-ink-faint" />
      {done && <span className="text-[12px] text-ink-faint">copié</span>}
    </button>
  );
}
