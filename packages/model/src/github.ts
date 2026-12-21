/**
 * GitHub, as seen by Alvéa: a repository linked to an alvéole, its issues and
 * pull requests copied in as objects. Pure: fetching is the app's adapter's
 * job (apps/web/src/data/github.ts); here, only what to write.
 */
import type { AlvObject, Id, PropertyValues } from './types';

export interface RepoRef {
  owner: string;
  name: string;
}

/** "owner/name", or any github.com address of the repository. */
export function parseRepo(input: string): RepoRef | null {
  const text = input.trim().replace(/\.git$/, '');
  const fromUrl = text.match(/^(?:https?:\/\/)?(?:www\.)?github\.com\/([\w.-]+)\/([\w.-]+)/i);
  const plain = text.match(/^([\w.-]+)\/([\w.-]+)$/);
  const m = fromUrl ?? plain;
  if (!m) return null;
  return { owner: m[1]!, name: m[2]! };
}

export const repoSlug = (r: RepoRef) => `${r.owner}/${r.name}`.toLowerCase();

/**
 * The object id of an issue or pull request in an alvéole. Derived, not
 * random: two devices importing the same issue write the same row.
 */
export function githubObjectId(spaceId: Id, repo: RepoRef, number: number): Id {
  return `github:${spaceId}:${repoSlug(repo)}#${number}`;
}

export interface GitHubItem {
  kind: 'issue' | 'pull_request';
  number: number;
  title: string;
  state: 'open' | 'closed' | 'merged' | 'draft';
  labels: string[];
  author: string;
  assignees: string[];
  url: string;
  body: string;
}

/** One entry of GitHub's "list repository issues" (which includes pull requests). */
export function fromGitHubApi(json: Record<string, unknown>): GitHubItem {
  const pr = json.pull_request as { merged_at?: string | null } | undefined;
  const closed = json.state === 'closed';
  const state: GitHubItem['state'] = pr
    ? pr.merged_at
      ? 'merged'
      : closed
        ? 'closed'
        : json.draft
          ? 'draft'
          : 'open'
    : closed
      ? 'closed'
      : 'open';
  const names = (list: unknown, key: string) =>
    Array.isArray(list) ? list.map((x) => (typeof x === 'string' ? x : String((x as Record<string, unknown>)[key] ?? ''))).filter(Boolean) : [];
  return {
    kind: pr ? 'pull_request' : 'issue',
    number: Number(json.number),
    title: String(json.title ?? ''),
    state,
    labels: names(json.labels, 'name'),
    author: String((json.user as Record<string, unknown> | undefined)?.login ?? ''),
    assignees: names(json.assignees, 'login'),
    url: String(json.html_url ?? ''),
    body: String(json.body ?? ''),
  };
}

/** Issue numbers a pull request closes: "Fixes #12", "closes #3, resolves #4". */
export function closingRefs(body: string): number[] {
  const out = new Set<number>();
  for (const m of body.matchAll(/\b(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?)\s*:?\s+#(\d+)/gi)) out.add(Number(m[1]));
  return [...out];
}

/** GitHub's fields, as the properties they are copied into. */
function githubProperties(item: GitHubItem): PropertyValues {
  const props: PropertyValues = {
    state: item.state,
    number: item.number,
    labels: item.labels.join(', ') || null,
    author: item.author || null,
    url: item.url || null,
  };
  if (item.kind === 'issue') props.assignees = item.assignees.join(', ') || null;
  return props;
}

export interface GitHubImportPlan {
  create: Array<{ id: Id; typeKey: 'issue' | 'pull_request'; title: string; properties: PropertyValues }>;
  /** Only what changed on GitHub; Alvéa's own properties are left alone. */
  update: Array<{ id: Id; title?: string; properties: PropertyValues }>;
  /** Links to make sure of (each item belongs to the repository; a PR implements the issues it closes). */
  links: Array<{ fromId: Id; toId: Id; key: 'belongs_to' | 'implements' }>;
}

/**
 * What to write so the alvéole reflects GitHub. Nothing is ever deleted:
 * an issue that disappears from a fetch simply stays as it was.
 */
export function planGitHubImport(input: {
  spaceId: Id;
  repo: RepoRef;
  repositoryId: Id;
  items: readonly GitHubItem[];
  existing: ReadonlyMap<Id, AlvObject>;
}): GitHubImportPlan {
  const plan: GitHubImportPlan = { create: [], update: [], links: [] };
  const idOf = (n: number) => githubObjectId(input.spaceId, input.repo, n);
  const known = new Set(input.existing.keys());

  for (const item of input.items) {
    const id = idOf(item.number);
    const props = githubProperties(item);
    const current = input.existing.get(id);
    if (!current) {
      plan.create.push({ id, typeKey: item.kind, title: item.title, properties: props });
      known.add(id);
    } else {
      const changed: PropertyValues = {};
      for (const [k, v] of Object.entries(props)) if ((current.properties[k] ?? null) !== v) changed[k] = v;
      const title = current.title !== item.title ? item.title : undefined;
      if (title !== undefined || Object.keys(changed).length > 0) plan.update.push({ id, ...(title !== undefined ? { title } : {}), properties: changed });
    }
    plan.links.push({ fromId: id, toId: input.repositoryId, key: 'belongs_to' });
  }

  for (const item of input.items) {
    if (item.kind !== 'pull_request') continue;
    for (const n of closingRefs(item.body)) {
      const target = idOf(n);
      if (known.has(target)) plan.links.push({ fromId: idOf(item.number), toId: target, key: 'implements' });
    }
  }
  return plan;
}
