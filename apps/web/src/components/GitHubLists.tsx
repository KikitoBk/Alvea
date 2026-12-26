import { parseGitHubObjectId, splitList, type AlvObject, type PropertyDef, type RepoRef } from '@alvea/model';
import { Plus } from 'lucide-react';
import { useEffect, useState } from 'react';
import { cachedCatalog, fetchCatalog, type RepoCatalog } from '../data/github';
import { useDb } from '../data/hooks';
import { requestGitHubChange } from '../data/repo';
import { useGitHub } from './githubShared';
import { Popover } from './Menu';
import { among, PickList, type Choice } from './PickList';
import { TagChip } from './Tags';
import { useAhead } from './useAhead';

const CATALOG_FRESH_MS = 60 * 60 * 1000;

/** The repository's labels, people and branches: the copy kept on this device at once, refreshed if old. */
export function useCatalog(repo: RepoRef) {
  const [catalog, setCatalog] = useState<RepoCatalog | null>(() => cachedCatalog(repo));
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (catalog?.branches && Date.now() - Date.parse(catalog.at) < CATALOG_FRESH_MS) return;
    setLoading(true);
    fetchCatalog(repo)
      .then(setCatalog, (e: unknown) => setError(e instanceof Error ? e.message : String(e)))
      .finally(() => setLoading(false));
    // Once per opening of the picker.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return { catalog, loading, error };
}

type Kind = 'labels' | 'assignees';
const WORDS = {
  labels: { one: 'une étiquette', search: 'Chercher ou créer une étiquette', none: 'Ce dépôt n’a pas encore d’étiquette. Écris-en une, puis Entrée.' },
  assignees: { one: 'une personne', search: 'Chercher une personne', none: 'Personne à assigner dans ce dépôt.' },
} as const;

export const colorsOf = (repo: RepoRef | null) => new Map((repo ? (cachedCatalog(repo)?.labels ?? []) : []).map((l) => [l.name, l.color ? `#${l.color}` : undefined]));

/**
 * The labels and people of an issue or a pull request, put and taken off like
 * tags (decision 0053); each change goes to GitHub, which makes a label it
 * does not have yet. Without a way to write there, they are only read.
 */
export function GitHubList({ object, def }: { object: AlvObject; def: PropertyDef }) {
  const db = useDb();
  const kind = def.key as Kind;
  const token = useGitHub((s) => s.token);
  const repo = parseGitHubObjectId(object.id)?.repo ?? null;
  const [json, setJson] = useAhead(JSON.stringify(splitList(object.properties[kind])));
  const held = JSON.parse(json) as string[];
  const colors = colorsOf(repo);
  const can = Boolean(token && repo);
  const change = (next: string[]) => {
    setJson(JSON.stringify(next));
    void requestGitHubChange(db, object.id, kind === 'labels' ? { kind, labels: next } : { kind, assignees: next });
  };
  return (
    <div role="group" aria-label={def.label} className="flex min-h-7 min-w-0 flex-wrap items-center gap-1 px-0.5 py-0.5" title={can ? undefined : 'Vient de GitHub'}>
      {held.map((x) => (
        <TagChip key={x} plain={kind === 'assignees'} color={kind === 'labels' ? (colors.get(x) ?? 'var(--color-ink-faint)') : undefined} onRemove={can ? () => change(held.filter((y) => y !== x)) : undefined}>
          {x}
        </TagChip>
      ))}
      {can ? <GitHubPick repo={repo!} kind={kind} held={held} onChange={change} add={held.length === 0} /> : held.length === 0 && <span className="px-0.5 text-ink-faint">—</span>}
    </div>
  );
}

/** The way to put others: what the repository has, or a new label. */
export function GitHubPick({ repo, kind, held, onChange, add }: { repo: RepoRef; kind: Kind; held: readonly string[]; onChange(next: string[]): void; add?: boolean }) {
  return (
    <Popover
      label={kind === 'labels' ? 'Étiquettes' : 'Personnes'}
      buttonLabel={`Ajouter ${WORDS[kind].one}`}
      width={296}
      buttonClass="inline-flex h-7 items-center gap-1 rounded-full px-2 text-[13px] text-ink-faint transition-colors hover:bg-ink/[0.07] hover:text-ink"
      button={
        <>
          <Plus size={13} />
          {add && (kind === 'labels' ? 'Étiquette' : 'Personne')}
        </>
      }
    >
      {() => <Offer repo={repo} kind={kind} held={held} onChange={onChange} />}
    </Popover>
  );
}

/** The labels of an issue, from its menu. */
export function LabelPicker({ object }: { object: AlvObject }) {
  const db = useDb();
  const [json, setJson] = useAhead(JSON.stringify(splitList(object.properties.labels)));
  const repo = parseGitHubObjectId(object.id)?.repo;
  if (!repo) return null;
  return (
    <Offer
      repo={repo}
      kind="labels"
      held={JSON.parse(json) as string[]}
      onChange={(labels) => {
        setJson(JSON.stringify(labels));
        void requestGitHubChange(db, object.id, { kind: 'labels', labels });
      }}
    />
  );
}

function Offer({ repo, kind, held, onChange }: { repo: RepoRef; kind: Kind; held: readonly string[]; onChange(next: string[]): void }) {
  const { catalog, loading, error } = useCatalog(repo);
  const choices: Choice[] =
    kind === 'labels'
      ? (catalog?.labels ?? []).map((l) => ({ value: l.name, label: l.name, icon: <span className="size-2.5 rounded-full" style={{ background: l.color ? `#${l.color}` : 'var(--color-ink-faint)' }} />, hint: undefined }))
      : (catalog?.people ?? []).map((p) => ({ value: p, label: p }));
  // What is already set stays offered even if the catalog does not list it (yet).
  for (const name of held) if (!choices.some((c) => c.value === name)) choices.push({ value: name, label: name });
  return (
    <div className="p-2" data-testid={`github-pick-${kind}`}>
      <PickList
        label={kind === 'labels' ? 'Étiquettes du dépôt' : 'Personnes qui peuvent être assignées'}
        several
        search={WORDS[kind].search}
        held={held}
        offer={(text) => among(choices, text)}
        make={(name) => `Créer l’étiquette « ${name} »`}
        onPick={(name) => onChange(held.includes(name) ? held.filter((x) => x !== name) : [...held, name])}
        // They are written one after the other with commas: one that has some would be read as several.
        onMake={kind === 'labels' ? (name) => onChange([...held, ...splitList(name)]) : undefined}
        empty={<p className="px-2.5 py-2 text-[13px] text-ink-muted">{loading ? 'Chargement depuis GitHub…' : (error ?? WORDS[kind].none)}</p>}
      />
      {choices.length > 0 && error && <p className="px-2.5 pt-1.5 text-[12.5px] text-ink-faint">GitHub n’a pas répondu : liste gardée sur cet appareil.</p>}
    </div>
  );
}
