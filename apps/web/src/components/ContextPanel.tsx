import { formatPropertyValue, type Activity, type AlvObject, type ObjectType, type Relation, type RelationType } from '@alvea/model';
import { Clock, Link as LinkIcon, Plus, Trash, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useActivity, useDb, useObject, useObjectIndex, useRelationTypes, useRelationsOf, useSpaces, type TypeIndex } from '../data/hooks';
import { createRelation, deleteObject, deleteRelation, patchObject } from '../data/repo';
import { useUi } from '../state/ui';
import { PropertyEditor } from './PropertyEditor';
import { Hexagon, TypeIcon } from './ui';

/**
 * The context of an object: its properties, everything it is related to and
 * its history, in one panel — so nobody has to search across tools.
 */
export function ContextPanel({ types }: { types: TypeIndex }) {
  const selectedId = useUi((s) => s.selectedId);
  const select = useUi((s) => s.select);
  const object = useObject(selectedId);
  const db = useDb();
  const spaces = useSpaces();

  if (!selectedId || !object || object.deletedAt) return null;
  const type = types.byId.get(object.typeId);
  const space = spaces.find((s) => s.id === object.spaceId);

  return (
    <aside
      data-testid="context-panel"
      className="flex w-[360px] shrink-0 animate-slide-in flex-col border-l border-line bg-surface"
      aria-label="Contexte de l'objet"
    >
      <header className="flex items-center gap-2 border-b border-line px-4 py-2.5 text-ink-muted">
        <TypeIcon name={type?.icon ?? 'box'} />
        <span>{type?.name ?? 'Objet'}</span>
        {space && (
          <span className="ml-1 inline-flex items-center gap-1.5 text-ink-faint">
            · <Hexagon size={16}>{space.icon}</Hexagon> {space.name}
          </span>
        )}
        <button type="button" aria-label="Fermer" onClick={() => select(null)} className="ml-auto rounded p-1 hover:bg-surface-3">
          <X size={15} />
        </button>
      </header>

      <div className="flex-1 overflow-y-auto">
        <TitleEditor key={object.id} object={object} type={type} />

        <section className="px-4 pb-4">
          {type?.properties.map((def) => (
            <div key={def.key} className="grid grid-cols-[110px_1fr] items-center gap-2">
              <span className="text-ink-faint">{def.label}</span>
              <PropertyEditor
                def={def}
                value={object.properties[def.key]}
                onChange={(value) => patchObject(db, object.id, { properties: { [def.key]: value } }, type)}
              />
            </div>
          ))}
        </section>

        <RelationsSection object={object} types={types} />
        <ActivitySection objectId={object.id} type={type} />
      </div>

      <footer className="border-t border-line px-4 py-2.5">
        <button
          type="button"
          onClick={() => {
            void deleteObject(db, object.id);
            select(null);
          }}
          className="inline-flex items-center gap-1.5 rounded px-2 py-1 text-ink-faint hover:bg-danger/10 hover:text-danger"
        >
          <Trash size={13} /> Mettre à la corbeille
        </button>
      </footer>
    </aside>
  );
}

function TitleEditor({ object, type }: { object: AlvObject; type: ObjectType | undefined }) {
  const db = useDb();
  const [draft, setDraft] = useState(object.title);
  return (
    <textarea
      aria-label="Titre"
      rows={2}
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => draft !== object.title && patchObject(db, object.id, { title: draft }, type)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          e.currentTarget.blur();
        }
      }}
      placeholder="Sans titre"
      className="w-full resize-none bg-transparent px-4 pt-4 pb-2 text-[17px] leading-snug font-semibold placeholder:text-ink-faint focus:outline-none"
    />
  );
}

interface RelationLine {
  relation: Relation;
  label: string;
  other: AlvObject | undefined;
}

function RelationsSection({ object, types }: { object: AlvObject; types: TypeIndex }) {
  const db = useDb();
  const select = useUi((s) => s.select);
  const relations = useRelationsOf(object.id);
  const relationTypes = useRelationTypes();
  const index = useObjectIndex();
  const [adding, setAdding] = useState(false);

  // Read each relation from this object's side: "bloque" outgoing, "bloqué par" incoming.
  const groups = useMemo(() => {
    const map = new Map<string, RelationLine[]>();
    for (const r of relations) {
      const rt = relationTypes.get(r.typeId);
      const outgoing = r.fromId === object.id;
      const label = rt ? (outgoing ? rt.label : rt.inverseLabel) : r.typeId;
      const line = { relation: r, label, other: index.get(outgoing ? r.toId : r.fromId) };
      if (!line.other) continue; // target deleted or not visible
      map.set(label, [...(map.get(label) ?? []), line]);
    }
    return [...map.entries()];
  }, [relations, relationTypes, index, object.id]);

  return (
    <section className="border-t border-line px-4 py-3" data-testid="relations">
      <h3 className="mb-2 flex items-center gap-1.5 text-[11.5px] font-semibold tracking-wide text-ink-faint uppercase">
        <LinkIcon size={12} /> Relations
      </h3>
      {groups.length === 0 && !adding && <p className="text-ink-faint">Aucune relation.</p>}
      {groups.map(([label, lines]) => (
        <div key={label} className="mb-2">
          <p className="mb-1 text-ink-muted first-letter:uppercase">{label}</p>
          <ul className="flex flex-col gap-0.5">
            {lines.map(({ relation, other }) => (
              <li key={relation.id} className="group flex items-center gap-2 rounded px-1.5 py-1 hover:bg-surface-2">
                <TypeIcon name={types.byId.get(other!.typeId)?.icon ?? 'box'} className="shrink-0 text-ink-faint" />
                <button type="button" onClick={() => select(other!.id)} className="truncate text-left hover:text-amber-strong">
                  {other!.title || 'Sans titre'}
                </button>
                <button
                  type="button"
                  aria-label="Retirer la relation"
                  onClick={() => deleteRelation(db, relation.id)}
                  className="ml-auto hidden rounded p-0.5 text-ink-faint group-hover:block hover:text-danger"
                >
                  <X size={13} />
                </button>
              </li>
            ))}
          </ul>
        </div>
      ))}
      {adding ? (
        <RelationPicker
          object={object}
          relationTypes={[...relationTypes.values()]}
          candidates={[...index.values()].filter((o) => o.id !== object.id)}
          types={types}
          onPick={(typeId, toId) => {
            void createRelation(db, object.id, toId, typeId);
            setAdding(false);
          }}
          onCancel={() => setAdding(false)}
        />
      ) : (
        <button
          type="button"
          onClick={() => setAdding(true)}
          className="mt-1 inline-flex items-center gap-1.5 rounded px-1.5 py-1 text-ink-faint hover:bg-surface-2 hover:text-ink-muted"
        >
          <Plus size={13} /> Ajouter une relation
        </button>
      )}
    </section>
  );
}

function RelationPicker({
  relationTypes,
  candidates,
  types,
  onPick,
  onCancel,
}: {
  object: AlvObject;
  relationTypes: RelationType[];
  candidates: AlvObject[];
  types: TypeIndex;
  onPick: (relationTypeId: string, toId: string) => void;
  onCancel: () => void;
}) {
  const [typeId, setTypeId] = useState(relationTypes.find((r) => r.key === 'linked_to')?.id ?? relationTypes[0]?.id ?? '');
  const [search, setSearch] = useState('');
  const needle = search.trim().toLocaleLowerCase('fr');
  const matches = candidates.filter((o) => o.title.toLocaleLowerCase('fr').includes(needle)).slice(0, 8);

  return (
    <div className="mt-2 rounded-md border border-line-strong bg-surface-2 p-2">
      <div className="flex gap-2">
        <select
          aria-label="Type de relation"
          value={typeId}
          onChange={(e) => setTypeId(e.target.value)}
          className="h-7 rounded border border-line bg-surface-3 px-1.5"
        >
          {relationTypes.map((r) => (
            <option key={r.id} value={r.id}>
              {r.label}
            </option>
          ))}
        </select>
        <input
          autoFocus
          aria-label="Chercher un objet"
          placeholder="Chercher un objet…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          onKeyDown={(e) => e.key === 'Escape' && onCancel()}
          className="h-7 min-w-0 flex-1 rounded border border-line bg-surface-3 px-2 focus:outline-none"
        />
      </div>
      <ul className="mt-1.5 max-h-48 overflow-y-auto">
        {matches.map((o) => (
          <li key={o.id}>
            <button
              type="button"
              onClick={() => onPick(typeId, o.id)}
              className="flex w-full items-center gap-2 rounded px-1.5 py-1 text-left hover:bg-surface-3"
            >
              <TypeIcon name={types.byId.get(o.typeId)?.icon ?? 'box'} className="shrink-0 text-ink-faint" />
              <span className="truncate">{o.title || 'Sans titre'}</span>
            </button>
          </li>
        ))}
        {matches.length === 0 && <li className="px-1.5 py-1 text-ink-faint">Aucun résultat.</li>}
      </ul>
      <button type="button" onClick={onCancel} className="mt-1 text-[12px] text-ink-faint hover:text-ink-muted">
        Annuler
      </button>
    </div>
  );
}

const ACTION_LABEL: Record<Activity['action'], string> = {
  create: 'Créé',
  update: 'Modifié',
  delete: 'Mis à la corbeille',
  restore: 'Restauré',
  relate: 'Relation ajoutée',
  unrelate: 'Relation retirée',
};

function describe(entry: Activity, type: ObjectType | undefined): string {
  if (entry.action !== 'update') return ACTION_LABEL[entry.action];
  const parts = Object.entries(entry.diff).map(([field, [before, after]]) => {
    if (field === 'title') return 'Titre modifié';
    if (field === 'content') return 'Contenu modifié';
    const key = field.replace(/^properties\./, '');
    const def = type?.properties.find((d) => d.key === key);
    if (!def) return `${key} modifié`;
    const from = formatPropertyValue(def, before as never) || '—';
    const to = formatPropertyValue(def, after as never) || '—';
    return `${def.label} : ${from} → ${to}`;
  });
  return parts.join(' · ');
}

const relativeTime = new Intl.RelativeTimeFormat('fr', { numeric: 'auto' });
function ago(iso: string): string {
  const seconds = Math.round((new Date(iso).getTime() - Date.now()) / 1000);
  const abs = Math.abs(seconds);
  if (abs < 60) return relativeTime.format(seconds, 'second');
  if (abs < 3600) return relativeTime.format(Math.round(seconds / 60), 'minute');
  if (abs < 86400) return relativeTime.format(Math.round(seconds / 3600), 'hour');
  return relativeTime.format(Math.round(seconds / 86400), 'day');
}

function ActivitySection({ objectId, type }: { objectId: string; type: ObjectType | undefined }) {
  const entries = useActivity(objectId);
  return (
    <section className="border-t border-line px-4 py-3" data-testid="activity">
      <h3 className="mb-2 flex items-center gap-1.5 text-[11.5px] font-semibold tracking-wide text-ink-faint uppercase">
        <Clock size={12} /> Historique
      </h3>
      <ol className="flex flex-col gap-1.5">
        {entries.map((e) => (
          <li key={e.id} className="grid grid-cols-[1fr_auto] gap-2 text-[12px]">
            <span className="text-ink-muted">{describe(e, type)}</span>
            <time dateTime={e.at} className="text-ink-faint">
              {ago(e.at)}
            </time>
          </li>
        ))}
      </ol>
    </section>
  );
}
