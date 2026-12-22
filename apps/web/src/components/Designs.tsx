import { designOf, type AlvObject } from '@alvea/model';
import { Download, PenTool, Play } from 'lucide-react';
import { useState } from 'react';
import { EDITOR, closeDesign, openDesign } from '../data/designs';
import { useDb } from '../data/hooks';
import { useUi } from '../state/ui';
import { FileThumb, Whereabouts } from './Files';

/** A design in its panel and on its page: its first board, and the ways in. */
export function DesignPreview({ object, large = false }: { object: AlvObject; large?: boolean }) {
  const design = designOf(object);
  const open = useUi((s) => s.openDesign);
  const boards = design?.boards ?? 0;
  // Penpot's tools need room: on a phone, one looks rather than draws.
  const narrow = () => window.matchMedia('(max-width: 767px)').matches;
  return (
    <section className={large ? 'px-[54px] pb-6 max-md:px-0' : 'px-5 pb-4'} data-testid="design-preview">
      <button
        type="button"
        onClick={() => open({ id: object.id, mode: narrow() && boards > 0 ? 'present' : 'edit' })}
        aria-label="Ouvrir dans Penpot"
        className={`group relative grid w-full place-items-center overflow-hidden rounded-2xl bg-well ring-1 ring-ink/10 transition-shadow ring-inset hover:ring-2 hover:ring-amber ${large ? 'h-[min(56vh,520px)]' : 'h-[200px]'}`}
      >
        <span className="flex flex-col items-center gap-2 text-ink-faint group-has-[img]:hidden">
          <PenTool size={large ? 34 : 24} />
          {design ? 'Pas encore d’aperçu' : 'Rien de dessiné pour l’instant'}
        </span>
        <FileThumb object={object} className="absolute inset-0 size-full p-3" />
      </button>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button type="button" onClick={() => open({ id: object.id, mode: 'edit' })} className="btn-amber flex h-10 items-center gap-2 rounded-2xl px-4 font-semibold">
          <PenTool size={16} /> {design ? 'Modifier' : 'Dessiner'}
        </button>
        {boards > 0 && (
          <button type="button" onClick={() => open({ id: object.id, mode: 'present' })} className="flex h-10 items-center gap-2 rounded-2xl px-3.5 font-medium text-ink-muted ring-1 ring-line transition-colors ring-inset hover:bg-ink/[0.06] hover:text-ink">
            <Play size={15} /> Présenter
          </button>
        )}
        {design && <Export object={object} />}
      </div>
      {design && (
        <p className="mt-2">
          <Whereabouts object={object} file={{ hash: design.hash, size: 0, stored: design.stored }} />
        </p>
      )}
    </section>
  );
}

/** The design as a file that Penpot opens elsewhere. */
function Export({ object }: { object: AlvObject }) {
  const db = useDb();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      await openDesign(db, object, { person: '', theme: 'dark' });
      const res = await fetch(`${EDITOR}alvea/file/${object.id}`);
      if (!res.ok) throw new Error('Ce design n’a pas pu être exporté.');
      const url = URL.createObjectURL(await res.blob());
      const link = document.createElement('a');
      link.href = url;
      link.download = `${object.title.trim().replace(/[\\/:*?"<>|]+/g, '-') || 'design'}.penpot`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
      await closeDesign(db, object.id);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
    setBusy(false);
  };
  return (
    <>
      <button type="button" disabled={busy} onClick={() => void save()} title="Un fichier que n’importe quel Penpot ouvre" className="flex h-10 items-center gap-2 rounded-2xl px-3 text-[13.5px] text-ink-muted transition-colors hover:bg-ink/[0.06] hover:text-ink disabled:opacity-60">
        <Download size={15} /> .penpot
      </button>
      {error && (
        <span className="basis-full text-[13px] text-danger" role="alert">
          {error}
        </span>
      )}
    </>
  );
}
