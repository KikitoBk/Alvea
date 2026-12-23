import type { AlvObject } from '@alvea/model';
import { Maximize2, TreeDeciduous } from 'lucide-react';
import { useUi } from '../state/ui';

/** A family tree in the panel: how large it is, and the way in. */
export function TreePreview({ object }: { object: AlvObject }) {
  const openPage = useUi((s) => s.openPage);
  const people = Number(object.properties.people ?? 0);
  return (
    <section className="px-5 pb-4" data-testid="tree-preview">
      <button
        type="button"
        onClick={() => openPage(object.id)}
        className="flex h-[132px] w-full flex-col items-center justify-center gap-2 rounded-2xl bg-well text-ink-muted ring-1 ring-ink/10 transition-shadow ring-inset hover:ring-2 hover:ring-amber"
      >
        <TreeDeciduous size={26} className="text-(--color-type-family_tree)" />
        {people > 0 ? `${people} personne${people > 1 ? 's' : ''}` : 'Personne pour l’instant'}
      </button>
      <button type="button" onClick={() => openPage(object.id)} className="btn-amber mt-3 flex h-10 items-center gap-2 rounded-2xl px-4 font-semibold">
        <Maximize2 size={15} /> Ouvrir l’arbre
      </button>
    </section>
  );
}
