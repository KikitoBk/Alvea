import { COMMON_PROPERTIES, KIND_LABELS, newProperty, withProperty, type Id, type ObjectType, type PropertyDef, type PropertyKind } from '@alvea/model';
import { ArrowLeft, SlidersHorizontal, Undo2 } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { useDb } from '../data/hooks';
import { editTypeProperties } from '../data/repo';
import { useUi } from '../state/ui';
import { KIND_ICONS } from './kindIcons';
import { Popover } from './Menu';
import { PickList } from './PickList';

const KINDS = Object.keys(KIND_LABELS) as PropertyKind[];
const HINTS: Partial<Record<PropertyKind, string>> = { select: 'un parmi une liste', multiSelect: 'plusieurs à la fois', rating: 'une note', url: 'une adresse' };

/**
 * A property, added where one misses it (decision 0053): one that is ready, or
 * a name and what it holds. The rest of its settings has its own window.
 */
export function AddProperty({ type, spaceId, onAdded, align, ...button }: { type: ObjectType; spaceId: Id; onAdded?(key: string): void; align?: 'left' | 'right'; buttonLabel?: string; buttonTitle?: string; buttonClass: string; button: ReactNode }) {
  return (
    <Popover label="Nouvelle propriété" width={292} align={align} {...button}>
      {(close) => (
        <NewProperty
          type={type}
          spaceId={spaceId}
          onAdded={(key) => {
            close();
            onAdded?.(key);
          }}
        />
      )}
    </Popover>
  );
}

function NewProperty({ type, spaceId, onAdded }: { type: ObjectType; spaceId: Id; onAdded(key: string): void }) {
  const db = useDb();
  const [name, setName] = useState<string | null>(null);
  const removed = type.archived ?? [];
  const taken = new Set([...type.properties, ...removed].map((d) => d.key));
  const ready = [...COMMON_PROPERTIES.filter((d) => !taken.has(d.key)), ...removed];
  const add = async (def: PropertyDef) => {
    await editTypeProperties(db, spaceId, type, (defs) => withProperty(defs, def));
    onAdded(def.key);
  };
  const icon = (kind: PropertyKind) => {
    const Icon = KIND_ICONS[kind];
    return <Icon size={15} />;
  };
  if (name !== null)
    return (
      <div className="p-2">
        <div className="mb-1 flex items-center gap-1.5">
          <button type="button" aria-label="Changer le nom" onClick={() => setName(null)} className="grid size-8 shrink-0 place-items-center rounded-full text-ink-muted hover:bg-ink/[0.07]">
            <ArrowLeft size={15} />
          </button>
          <p className="min-w-0 truncate text-[13px] text-ink-muted">
            <span className="font-semibold text-ink">{name}</span>, c’est quoi ?
          </p>
        </div>
        <PickList key="kind" label="Sorte" choices={KINDS.map((k) => ({ value: k, label: KIND_LABELS[k], icon: icon(k), hint: HINTS[k] }))} onPick={(kind) => void add(newProperty(kind as PropertyKind, name))} />
      </div>
    );
  return (
    <div className="p-2">
      <PickList
        key="name"
        label="Propriétés prêtes"
        search="Nom de la propriété"
        choices={ready.map((d) => ({ value: d.key, label: d.label, icon: removed.includes(d) ? <Undo2 size={15} /> : icon(d.kind), hint: removed.includes(d) ? 'à remettre' : undefined }))}
        make={(text) => <>Nouvelle : « {text} »</>}
        onPick={(key) => void add(ready.find((d) => d.key === key)!)}
        onMake={setName}
        empty={<p className="px-2.5 pt-1 pb-2 text-[13px] leading-snug text-ink-muted">Écris son nom, puis Entrée : Camp, Prix, Lieu…</p>}
      />
      <div className="mt-1 border-t border-line pt-1.5">
        <p className="px-2.5 pb-1 text-[12.5px] leading-snug text-ink-faint">Pour tout ce qui est « {type.name} » dans cette alvéole.</p>
        <button type="button" onClick={() => useUi.getState().setTypeDialog({ spaceId, typeId: type.id })} className="flex h-9 w-full items-center gap-2.5 rounded-xl px-2.5 text-[13px] text-ink-muted hover:bg-ink/[0.06] hover:text-ink">
          <SlidersHorizontal size={14} className="mx-px shrink-0" /> Modifier ou retirer une propriété
        </button>
      </div>
    </div>
  );
}
