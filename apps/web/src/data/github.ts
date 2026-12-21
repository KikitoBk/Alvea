import {
  branchOf,
  fromGitHubApi,
  fromGitHubCommit,
  fromGitHubPull,
  githubCommitId,
  githubCommitPrefix,
  githubObjectId,
  githubRequest,
  heldFields,
  parseRepo,
  planCommits,
  planGitHubImport,
  planIssueBranches,
  repoSlug,
  type AlvObject,
  type GitHubBranch,
  type GitHubChange,
  type GitHubCommit,
  type GitHubImportPlan,
  type GitHubItem,
  type Id,
  type ObjectType,
  type RepoRef,
} from '@alvea/model';
import type { PowerSyncDatabase } from '@powersync/web';
import { toObject, toOutboxEntry, type OutboxEntry } from './rows';
import { applyGitHubImport, completeGitHubChange, createObject, failGitHubChange, setGitHubFields } from './repo';
import type { ObjectRow, OutboxRow } from './schema';

/**
 * GitHub adapter: reads a repository's issues and pull requests from GitHub's
 * public API, straight from the browser, and writes them in through repo.ts.
 * Public repositories need nothing; private ones need a token that stays on
 * this device (never synced, never sent anywhere but api.github.com).
 */

const API = 'https://api.github.com';
const TOKEN_KEY = 'alvea.github.token';
/** Up to 1 000 issues and pull requests per import: plenty for a personal project, and a fair share of GitHub's quota. */
const MAX_PAGES = 10;

export function githubToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setGithubToken(token: string | null) {
  if (token?.trim()) localStorage.setItem(TOKEN_KEY, token.trim());
  else localStorage.removeItem(TOKEN_KEY);
}

/** A refusal from GitHub, worded for the person. Network failures are not one: they only wait. */
export class GitHubRefusal extends Error {}

class NoNetwork extends Error {}

const headers = (token: string | null) => ({
  Accept: 'application/vnd.github+json',
  'X-GitHub-Api-Version': '2022-11-28',
  ...(token ? { Authorization: `Bearer ${token}` } : {}),
});

async function refusal(res: Response, token: string | null, writing?: GitHubChange): Promise<GitHubRefusal> {
  if (res.status === 401) return new GitHubRefusal('GitHub refuse le jeton enregistré sur cet appareil : il a peut-être expiré. Remplace-le ou retire-le.');
  if ((res.status === 403 || res.status === 429) && res.headers.get('x-ratelimit-remaining') === '0') {
    const reset = Number(res.headers.get('x-ratelimit-reset')) * 1000;
    const when = reset ? new Date(reset).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }) : 'plus tard';
    return new GitHubRefusal(
      token
        ? `Limite de GitHub atteinte. Réessaie vers ${when}.`
        : `Limite de GitHub atteinte (60 requêtes par heure sans jeton). Réessaie vers ${when}, ou ajoute un jeton.`,
    );
  }
  if (writing) {
    if (writing.kind === 'create_branch') {
      if (res.status === 403 || res.status === 404)
        return new GitHubRefusal('Ce jeton ne peut pas créer de branche : donne-lui la lecture et l’écriture du contenu du dépôt (« Contents »).');
      if (res.status === 409) return new GitHubRefusal('Ce dépôt est vide : il faut un premier commit avant de créer une branche.');
    }
    if (res.status === 403) return new GitHubRefusal('Ce jeton ne peut pas écrire dans ce dépôt : donne-lui la lecture et l’écriture des issues et des pull requests.');
    if (res.status === 404) return new GitHubRefusal('GitHub ne trouve pas cet élément, ou le jeton n’a pas accès au dépôt.');
    if (res.status === 410) return new GitHubRefusal('Les issues sont désactivées sur ce dépôt.');
    if (res.status === 422) {
      const json = (await res.json().catch(() => ({}))) as { message?: string; errors?: Array<{ message?: string }> };
      const detail = json.errors?.[0]?.message ?? json.message;
      if (writing.kind === 'create_branch' && /already exists/i.test(detail ?? '')) return new GitHubRefusal(`La branche « ${writing.name} » existe déjà sur GitHub. Mets le dépôt à jour, ou choisis un autre nom.`);
      if (writing.kind === 'create_pull') {
        if (/no commits between/i.test(detail ?? '')) return new GitHubRefusal(`« ${writing.head} » n’a pas encore de commit de plus que « ${writing.base} ». Pousse ton travail, puis réessaie.`);
        if (/already exists/i.test(detail ?? '')) return new GitHubRefusal('Cette branche a déjà une pull request. Mets le dépôt à jour pour la voir ici.');
      }
      return new GitHubRefusal(`GitHub refuse ce changement${detail ? ` : ${detail}` : '.'}`);
    }
  }
  if (res.status === 404)
    return new GitHubRefusal(token ? 'Dépôt introuvable : vérifie son nom, et que le jeton y a accès.' : 'Dépôt introuvable : vérifie son nom. S’il est privé, ajoute un jeton.');
  return new GitHubRefusal(`GitHub a répondu ${res.status}.`);
}

async function get(path: string): Promise<Response> {
  const token = githubToken();
  let res: Response;
  try {
    // GitHub lets browsers reuse an answer for a minute: always ask, or a refresh could miss what was just sent.
    res = await fetch(`${API}${path}`, { headers: headers(token), cache: 'no-cache' });
  } catch {
    throw new NoNetwork('Pas de réseau : la mise à jour depuis GitHub attendra.');
  }
  if (res.ok) return res;
  throw await refusal(res, token);
}

const getList = async (path: string) => (await (await get(path)).json()) as Record<string, unknown>[];

/** A branch name in an address: slashes separate, the rest is escaped. */
const inPath = (branch: string) => branch.split('/').map(encodeURIComponent).join('/');

export interface RepoInfo {
  ref: RepoRef;
  url: string;
  description: string | null;
  isPrivate: boolean;
  defaultBranch: string;
}

export async function fetchRepo(ref: RepoRef): Promise<RepoInfo> {
  const json = (await (await get(`/repos/${ref.owner}/${ref.name}`)).json()) as Record<string, unknown>;
  const [owner, name] = String(json.full_name ?? `${ref.owner}/${ref.name}`).split('/');
  return {
    ref: { owner: owner!, name: name! },
    url: String(json.html_url ?? ''),
    description: (json.description as string | null) ?? null,
    isPrivate: Boolean(json.private),
    defaultBranch: String(json.default_branch ?? 'main'),
  };
}

/** Issues and pull requests changed since `since` (all of them without it), newest first. */
export async function fetchItems(ref: RepoRef, since: string | null): Promise<GitHubItem[]> {
  const items: GitHubItem[] = [];
  for (let page = 1; page <= MAX_PAGES; page++) {
    const query = new URLSearchParams({ state: 'all', sort: 'updated', direction: 'desc', per_page: '100', page: String(page) });
    if (since) query.set('since', since);
    const batch = (await (await get(`/repos/${ref.owner}/${ref.name}/issues?${query}`)).json()) as Record<string, unknown>[];
    items.push(...batch.map(fromGitHubApi));
    if (batch.length < 100) break;
  }
  return items;
}

/**
 * The issue list leaves out a pull request's branches: one call to the pull
 * request list (newest first) fills them in, only when pull requests changed.
 */
async function addBranches(ref: RepoRef, items: GitHubItem[]) {
  const prs = items.filter((i) => i.kind === 'pull_request');
  if (prs.length === 0) return;
  const query = new URLSearchParams({ state: 'all', sort: 'updated', direction: 'desc', per_page: '100' });
  try {
    const list = (await (await get(`/repos/${ref.owner}/${ref.name}/pulls?${query}`)).json()) as Record<string, unknown>[];
    const branches = new Map(list.map((pr) => [Number(pr.number), branchOf(pr)]));
    for (const pr of prs) pr.branch = branches.get(pr.number) ?? pr.branch;
  } catch {
    // Branches are a bonus: the import goes on without them, and keeps the ones known.
  }
}

// Commits and branches (decision 0012).

/** The first import takes the 100 latest commits of the main branch; later ones, everything new. */
const COMMITS_PER_PAGE = 100;
/** Pull requests, then issue branches, whose commits are read in one import. */
const MAX_BRANCH_READS = 10;

async function fetchBranches(ref: RepoRef): Promise<{ branches: GitHubBranch[]; complete: boolean }> {
  const branches: GitHubBranch[] = [];
  for (let page = 1; page <= 3; page++) {
    const batch = await getList(`/repos/${ref.owner}/${ref.name}/branches?per_page=100&page=${page}`);
    branches.push(...batch.map((b) => ({ name: String(b.name), sha: String((b.commit as Record<string, unknown> | undefined)?.sha ?? '') })));
    if (batch.length < 100) return { branches, complete: true };
  }
  return { branches, complete: false };
}

/** Latest commits of a branch, back to the first one already here. */
async function fetchCommits(ref: RepoRef, branch: string, known: (sha: string) => boolean, firstTime: boolean): Promise<GitHubCommit[]> {
  const commits: GitHubCommit[] = [];
  for (let page = 1; page <= (firstTime ? 1 : MAX_PAGES); page++) {
    const query = new URLSearchParams({ sha: branch, per_page: String(COMMITS_PER_PAGE), page: String(page) });
    const batch = (await getList(`/repos/${ref.owner}/${ref.name}/commits?${query}`)).map(fromGitHubCommit);
    commits.push(...batch);
    if (batch.length < COMMITS_PER_PAGE || batch.some((c) => known(c.sha))) break;
  }
  return commits;
}

/** What a repository offers to pick from: its labels, its branches, and who can be assigned. */
export interface RepoCatalog {
  labels: Array<{ name: string; color: string; description: string | null }>;
  people: string[];
  /** Absent from a list kept by an older version of the app. */
  branches?: string[];
  at: string;
}

const catalogKey = (ref: RepoRef) => `alvea.github.catalog.${repoSlug(ref)}`;

/** The last catalog seen on this device, to pick from even offline. */
export function cachedCatalog(ref: RepoRef): RepoCatalog | null {
  try {
    const text = localStorage.getItem(catalogKey(ref));
    return text ? (JSON.parse(text) as RepoCatalog) : null;
  } catch {
    return null;
  }
}

export async function fetchCatalog(ref: RepoRef): Promise<RepoCatalog> {
  const base = `/repos/${ref.owner}/${ref.name}`;
  const [labels, people, branches] = await Promise.all([
    get(`${base}/labels?per_page=100`).then((r) => r.json() as Promise<Record<string, unknown>[]>),
    get(`${base}/assignees?per_page=100`).then((r) => r.json() as Promise<Record<string, unknown>[]>),
    // A token without access to the code still offers labels and people.
    fetchBranches(ref).then((b) => b.branches.map((x) => x.name), () => []),
  ]);
  const catalog: RepoCatalog = {
    labels: labels.map((l) => ({ name: String(l.name ?? ''), color: String(l.color ?? ''), description: (l.description as string | null) ?? null })).filter((l) => l.name),
    people: people.map((p) => String(p.login ?? '')).filter(Boolean),
    branches,
    at: new Date().toISOString(),
  };
  try {
    localStorage.setItem(catalogKey(ref), JSON.stringify(catalog));
  } catch {
    // Storage full or blocked: the catalog still serves this time.
  }
  return catalog;
}

export interface ImportResult {
  created: number;
  updated: number;
  /** New commits, counted apart. */
  commits: number;
  /** Why commits and branches could not be read, when the rest could. */
  codeError: string | null;
}

/**
 * Brings a repository object up to date: its address and description, then
 * every issue and pull request changed since the last import.
 */
/**
 * Imports and sends take turns. An import that read GitHub before a change
 * was sent must not write its older state after it.
 */
let lane: Promise<unknown> = Promise.resolve();
function oneAtATime<T>(work: () => Promise<T>): Promise<T> {
  const run = lane.then(work, work);
  lane = run.catch(() => undefined);
  return run;
}

export function importRepository(db: PowerSyncDatabase, repository: AlvObject, types: ReadonlyMap<string, ObjectType>): Promise<ImportResult> {
  return oneAtATime(() => importNow(db, repository, types));
}

async function importNow(db: PowerSyncDatabase, repository: AlvObject, types: ReadonlyMap<string, ObjectType>): Promise<ImportResult> {
  const ref = parseRepo(String(repository.properties.repo ?? ''));
  if (!ref) throw new Error('Ce dépôt n’a pas d’adresse GitHub (propriété « Dépôt GitHub »).');
  const startedAt = new Date().toISOString();
  const info = await fetchRepo(ref);
  const last = typeof repository.properties.synced_at === 'string' ? repository.properties.synced_at : null;
  // A minute of overlap: an issue changed during the last import is not missed.
  const since = last ? new Date(Date.parse(last) - 60_000).toISOString() : null;
  const items = await fetchItems(info.ref, since);
  await addBranches(info.ref, items);

  const prefix = `github:${repository.spaceId}:${repoSlug(info.ref)}#`;
  const rows = await db.getAll<ObjectRow & { id: string }>("SELECT * FROM objects WHERE id >= ? AND id < ? || '~'", [prefix, prefix]);
  const existing = new Map(rows.map((r) => [r.id, toObject(r)]));
  // What we changed here and GitHub has not received yet stays as we set it.
  const held = new Map<Id, Set<string>>();
  for (const e of await waitingChanges(db)) {
    if (e.spaceId !== repository.spaceId || e.number === null) continue;
    const id = githubObjectId(e.spaceId, e.repo, e.number);
    held.set(id, new Set([...(held.get(id) ?? []), ...heldFields(e.change)]));
  }
  const plan = planGitHubImport({ spaceId: repository.spaceId, repo: info.ref, repositoryId: repository.id, items, existing, held });
  const counts = { created: plan.create.length, updated: plan.update.length };

  // Commits and branches come on top: without access to the code, issues and pull requests still arrive.
  let codeError: string | null = null;
  let commits = 0;
  try {
    commits = await addCode(db, { repository, info, plan, existing, held, changed: new Set(items.map((i) => i.number)) });
  } catch (e) {
    if (e instanceof NoNetwork) throw e;
    codeError = e instanceof Error ? e.message : String(e);
  }
  await applyGitHubImport(db, repository.spaceId, plan, types);
  await setGitHubFields(db, repository.id, { url: info.url, description: info.description, default_branch: info.defaultBranch, synced_at: startedAt });
  return { ...counts, commits, codeError };
}

/**
 * Adds to an import plan the branch of each issue, and the new commits: those
 * of the main branch, then those of the pull requests and issue branches that
 * have something new.
 */
async function addCode(
  db: PowerSyncDatabase,
  {
    repository,
    info,
    plan,
    existing,
    held,
    changed,
  }: { repository: AlvObject; info: RepoInfo; plan: GitHubImportPlan; existing: ReadonlyMap<Id, AlvObject>; held: ReadonlyMap<Id, ReadonlySet<string>>; changed: ReadonlySet<number> },
): Promise<number> {
  const { spaceId } = repository;
  const ref = info.ref;
  const { branches, complete } = await fetchBranches(ref);
  if (branches.length === 0) return 0; // empty repository

  // Issues and pull requests as they will be once the plan is written.
  interface Item {
    id: Id;
    number: number;
    kind: 'issue' | 'pull_request';
    state: unknown;
    branch: string | null;
  }
  const items = new Map<Id, Item>();
  const add = (id: Id, kind: Item['kind'], p: AlvObject['properties']) =>
    items.set(id, { id, kind, number: Number(p.number), state: p.state, branch: typeof p.branch === 'string' ? p.branch : null });
  for (const o of existing.values()) add(o.id, o.typeId === 'type.pull_request' ? 'pull_request' : 'issue', o.properties);
  for (const u of plan.update) {
    const before = existing.get(u.id);
    if (before) add(u.id, items.get(u.id)!.kind, { ...before.properties, ...u.properties });
  }
  for (const c of plan.create) if (c.typeKey !== 'commit') add(c.id, c.typeKey, c.properties);

  const issues = [...items.values()].filter((i) => i.kind === 'issue' && !held.get(i.id)?.has('branch'));
  for (const { id, branch } of planIssueBranches({ branches, complete, issues })) {
    items.get(id)!.branch = branch;
    const target = plan.create.find((c) => c.id === id) ?? plan.update.find((u) => u.id === id);
    if (target) target.properties.branch = branch;
    else plan.update.push({ id, properties: { branch } });
  }

  const prefix = githubCommitPrefix(spaceId, ref);
  const rows = await db.getAll<{ id: string }>("SELECT id FROM objects WHERE id >= ? AND id < ? || '~'", [prefix, prefix]);
  const known = new Set(rows.map((r) => r.id));
  const seen = new Set(rows.map((r) => r.id));
  const has = (sha: string) => seen.has(githubCommitId(spaceId, ref, sha));

  const commits: Array<GitHubCommit & { number?: number }> = await fetchCommits(ref, info.defaultBranch, has, known.size === 0);
  for (const c of commits) seen.add(githubCommitId(spaceId, ref, c.sha));

  // Pull requests first: those that just changed, and open ones with a commit not here yet.
  const heads = new Map(branches.map((b) => [b.name, b.sha]));
  const isNew = (branch: string | undefined) => branch !== undefined && branch !== info.defaultBranch && heads.has(branch) && !has(heads.get(branch)!);
  const isOpen = (i: Item) => i.state === 'open' || i.state === 'draft';
  const headOf = (i: Item) => i.branch?.split(' → ')[0];
  const all = [...items.values()];
  const pulls = all
    .filter((i) => i.kind === 'pull_request' && (changed.has(i.number) || (isOpen(i) && isNew(headOf(i)))))
    .sort((x, y) => Number(isOpen(y)) - Number(isOpen(x)) || y.number - x.number)
    .slice(0, MAX_BRANCH_READS);
  const base = `/repos/${ref.owner}/${ref.name}`;
  const read = new Set<string>();
  const take = (list: Record<string, unknown>[], branch: string | undefined, numbers: number[]) => {
    if (branch) read.add(branch);
    for (const c of list.map(fromGitHubCommit)) for (const number of numbers) commits.push({ ...c, number });
  };
  const issuesOn = (branch: string | undefined) => (branch ? all.filter((i) => i.kind === 'issue' && i.branch === branch).map((i) => i.number) : []);
  for (const pr of pulls) take(await getList(`${base}/pulls/${pr.number}/commits?per_page=100`), headOf(pr), [pr.number, ...issuesOn(headOf(pr))]);
  // Then the branches of issues that have no pull request yet.
  const work = [...new Set(all.filter((i) => i.kind === 'issue' && i.branch).map((i) => i.branch!))].filter((b) => !read.has(b) && isNew(b)).slice(0, MAX_BRANCH_READS);
  for (const branch of work) {
    const diff = (await (await get(`${base}/compare/${inPath(info.defaultBranch)}...${inPath(branch)}`)).json()) as { commits?: Record<string, unknown>[] };
    take(diff.commits ?? [], branch, issuesOn(branch));
  }

  const added = planCommits({ spaceId, repo: ref, repositoryId: repository.id, commits, known, kinds: new Map([...items.values()].map((i) => [i.number, i.kind])) });
  plan.create.push(...added.create);
  plan.links.push(...added.links);
  return added.create.length;
}

/**
 * Links a repository to an alvéole: checks it on GitHub, makes its object
 * (or finds the one already there), then imports it.
 */
export async function linkRepository(
  db: PowerSyncDatabase,
  spaceId: Id,
  input: string,
  types: ReadonlyMap<string, ObjectType>,
): Promise<{ repositoryId: Id } & ImportResult> {
  const ref = parseRepo(input);
  if (!ref) throw new Error('Indique le dépôt sous la forme « propriétaire/nom », ou colle son adresse GitHub.');
  const info = await fetchRepo(ref);
  const slug = repoSlug(info.ref);
  const candidates = await db.getAll<ObjectRow & { id: string }>(
    "SELECT * FROM objects WHERE space_id = ? AND type_id = 'type.repository' AND deleted_at IS NULL",
    [spaceId],
  );
  let repository = candidates.map(toObject).find((o) => repoSlug(parseRepo(String(o.properties.repo ?? '')) ?? { owner: '', name: '' }) === slug);
  if (!repository) {
    const type = types.get('repository');
    if (!type) throw new Error('Type « Dépôt » introuvable.');
    const id = await createObject(db, { spaceId, type, title: info.ref.name, properties: { repo: `${info.ref.owner}/${info.ref.name}` } });
    const row = await db.get<ObjectRow & { id: string }>('SELECT * FROM objects WHERE id = ?', [id]);
    repository = toObject(row);
  }
  const result = await importRepository(db, repository, types);
  return { repositoryId: repository.id, ...result };
}

// ---------------------------------------------------------------------------
// Sending (decision 0011). Changes wait in the local outbox; this sends them
// in order when there is a network and a token, one at a time.

async function waitingChanges(db: PowerSyncDatabase): Promise<OutboxEntry[]> {
  const rows = await db.getAll<OutboxRow & { id: string }>('SELECT * FROM github_outbox ORDER BY created_at');
  return rows.map(toOutboxEntry);
}

/** Thrown when the network fails: the change stays, untouched, for the next try. */
class Offline extends Error {}

async function send(entry: OutboxEntry, token: string): Promise<Record<string, unknown>> {
  const target = entry.number === null ? null : { kind: entry.itemKind, number: entry.number };
  const { change } = entry;
  const call = async (path: string, init: RequestInit) => {
    try {
      return await fetch(`${API}${path}`, init);
    } catch {
      throw new Offline();
    }
  };
  let startSha: string | undefined;
  if (change.kind === 'create_branch') {
    const from = await call(`/repos/${entry.repo.owner}/${entry.repo.name}/git/ref/heads/${inPath(change.base)}`, { headers: headers(token), cache: 'no-cache' });
    if (from.status === 404) throw new GitHubRefusal(`Impossible de lire la branche « ${change.base} » : vérifie qu’elle existe, et que le jeton peut lire et écrire le contenu du dépôt (« Contents »).`);
    if (!from.ok) throw await refusal(from, token, change);
    startSha = String(((await from.json()) as { object?: { sha?: string } }).object?.sha ?? '');
  }
  const req = githubRequest(entry.repo, target, change, startSha);
  const res = await call(req.path, {
    method: req.method,
    headers: { ...headers(token), 'Content-Type': 'application/json' },
    body: JSON.stringify(req.body),
  });
  if (!res.ok) throw await refusal(res, token, change);
  return (await res.json().catch(() => ({}))) as Record<string, unknown>;
}

let running: Promise<void> | null = null;
/** Asked again while a run was ending: that run may have read the outbox before the new change. */
let again = false;
let retryTimer: ReturnType<typeof setTimeout> | undefined;

/**
 * Sends what waits. A refusal stays on its change, shown with « Réessayer »
 * and « Annuler »; a network failure leaves everything for a later try.
 */
export function flushGitHubOutbox(db: PowerSyncDatabase, types: ReadonlyMap<string, ObjectType>): Promise<void> {
  if (running) {
    again = true;
    return running;
  }
  running = oneAtATime(async () => {
    try {
      const token = githubToken();
      if (!token) return;
      // Read again after each send: what was queued meanwhile goes out in the same run.
      const tried = new Set<string>();
      for (;;) {
        const entry = (await waitingChanges(db)).find((e) => !e.error && !tried.has(e.id));
        if (!entry) return;
        tried.add(entry.id);
        try {
          const json = await send(entry, token);
          if (entry.change.kind === 'create_issue') await completeIssue(db, entry, json, types);
          else if (entry.change.kind === 'create_pull') await completePull(db, entry, json, types);
          else await completeGitHubChange(db, entry.id);
        } catch (e) {
          if (e instanceof Offline) {
            clearTimeout(retryTimer);
            retryTimer = setTimeout(() => void flushGitHubOutbox(db, types), 30_000);
            return;
          }
          await failGitHubChange(db, entry.id, e instanceof Error ? e.message : String(e));
        }
      }
    } finally {
      running = null;
      if (again) {
        again = false;
        void flushGitHubOutbox(db, types);
      }
    }
  });
  return running;
}

/** The new issue joins the alvéole at once, linked to the object it came from. */
async function completeIssue(db: PowerSyncDatabase, entry: OutboxEntry, json: Record<string, unknown>, types: ReadonlyMap<string, ObjectType>) {
  const item = fromGitHubApi(json);
  const plan = planGitHubImport({ spaceId: entry.spaceId, repo: entry.repo, repositoryId: entry.repositoryId ?? '', items: [item], existing: new Map() });
  if (!entry.repositoryId) plan.links = plan.links.filter((l) => l.key !== 'belongs_to');
  plan.links.push({ fromId: entry.objectId, toId: githubObjectId(entry.spaceId, entry.repo, item.number), key: 'tracked_in' });
  await applyGitHubImport(db, entry.spaceId, plan, types, entry.id);
}

/** The new pull request joins the alvéole at once, linked to the issue it closes. */
async function completePull(db: PowerSyncDatabase, entry: OutboxEntry, json: Record<string, unknown>, types: ReadonlyMap<string, ObjectType>) {
  const item = fromGitHubPull(json);
  const plan = planGitHubImport({ spaceId: entry.spaceId, repo: entry.repo, repositoryId: entry.repositoryId ?? '', items: [item], existing: new Map() });
  if (!entry.repositoryId) plan.links = plan.links.filter((l) => l.key !== 'belongs_to');
  plan.links.push({ fromId: githubObjectId(entry.spaceId, entry.repo, item.number), toId: entry.objectId, key: 'implements' });
  await applyGitHubImport(db, entry.spaceId, plan, types, entry.id);
}
