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
  issueOfBranch,
  parseDraftIssueId,
  parseGitHubObjectId,
  parseRepo,
  planCommits,
  planGitHubImport,
  planIssueBranches,
  repoSlug,
  toChecks,
  toReceivedInvitations,
  toRepoAccess,
  toPullDetails,
  toRepoChoices,
  toThread,
  type AlvObject,
  type GitHubBranch,
  type GitHubChange,
  type GitHubCommit,
  type GitHubDetails,
  type GitHubImportPlan,
  type GitHubItem,
  type Id,
  type ObjectType,
  type ReceivedInvitation,
  type RepoAccess,
  type RepoChoice,
  type RepoRole,
  type RepoRef,
} from '@alvea/model';
import type { PowerSyncDatabase } from '@powersync/web';
import { toObject, toObjectType, toOutboxEntry, type OutboxEntry } from './rows';
import { applyGitHubImport, cancelGitHubChange, completeGitHubChange, createObject, failGitHubChange, noteSent, numberIssue, setGitHubFields } from './repo';
import type { ObjectRow, ObjectTypeRow, OutboxRow } from './schema';
import { say } from './acts';
import { useUi } from '../state/ui';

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

const tokenListeners = new Set<() => void>();
export function onGithubTokenChange(listener: () => void): () => void {
  tokenListeners.add(listener);
  return () => void tokenListeners.delete(listener);
}

export function setGithubToken(token: string | null) {
  if (token?.trim()) localStorage.setItem(TOKEN_KEY, token.trim());
  else localStorage.removeItem(TOKEN_KEY);
  // Another token may be another account.
  localStorage.removeItem('alvea.github.login');
  for (const listener of tokenListeners) listener();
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
  if (res.status === 401) return new GitHubRefusal('GitHub refuse le jeton enregistré sur cet appareil : il a peut-être expiré. Reconnecte GitHub, ou remplace le jeton.');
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
    if (writing.kind === 'merge' && (res.status === 405 || res.status === 409)) {
      const { message } = (await res.json().catch(() => ({}))) as { message?: string };
      return new GitHubRefusal(
        res.status === 409
          ? 'La branche a changé depuis que tu l’as relue. Annule, regarde les nouveaux changements, puis fusionne.'
          : `GitHub refuse la fusion : conflits, ou règle du dépôt pas encore respectée${message ? ` (« ${message} »)` : ''}.`,
      );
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
  const prefix = `github:${repository.spaceId}:${repoSlug(info.ref)}#`;
  // Imported before one kept the day an issue was closed: all of them are read once more.
  const undated = await db.get<{ closed: number; dated: number }>("SELECT count(*) AS closed, count(properties ->> 'closed_at') AS dated FROM objects WHERE id >= ? AND id < ? || '~' AND type_id = 'type.issue' AND properties ->> 'state' = 'closed'", [prefix, prefix]);
  const since = last && !(undated.closed > 0 && undated.dated === 0) ? new Date(Date.parse(last) - 60_000).toISOString() : null;
  const items = await fetchItems(info.ref, since);
  await addBranches(info.ref, items);

  const rows = await db.getAll<ObjectRow & { id: string }>("SELECT * FROM objects WHERE id >= ? AND id < ? || '~'", [prefix, prefix]);
  // Those written here that have no number yet are not GitHub's to tell.
  const existing = new Map(rows.filter((r) => parseGitHubObjectId(r.id)).map((r) => [r.id, toObject(r)]));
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
  await setGitHubFields(db, repository.id, { url: info.url, description: info.description, default_branch: info.defaultBranch, is_private: info.isPrivate, synced_at: startedAt });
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
  const found = new Set<Id>();
  for (const { id, branch } of planIssueBranches({ branches, complete, issues })) {
    items.get(id)!.branch = branch;
    found.add(id);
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
  // Opened from an issue's branch, a pull request settles it, whether its text says so or not.
  for (const pr of all)
    if (pr.kind === 'pull_request')
      for (const issue of all) if (issue.kind === 'issue' && issue.branch && issue.branch === headOf(pr) && (changed.has(pr.number) || found.has(issue.id))) plan.links.push({ fromId: pr.id, toId: issue.id, key: 'implements' });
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

/** The object standing for a repository in an alvéole. */
async function findRepository(db: PowerSyncDatabase, spaceId: Id, ref: RepoRef): Promise<AlvObject | undefined> {
  const rows = await db.getAll<ObjectRow & { id: string }>("SELECT * FROM objects WHERE space_id = ? AND type_id = 'type.repository' AND deleted_at IS NULL", [spaceId]);
  return rows.map(toObject).find((o) => {
    const other = parseRepo(String(o.properties.repo ?? ''));
    return other !== null && repoSlug(other) === repoSlug(ref);
  });
}

/**
 * Links a repository to an alvéole: checks it on GitHub, makes its object
 * (or finds the one already there), then imports it.
 */
export async function linkRepository(
  db: PowerSyncDatabase,
  spaceId: Id,
  input: string,
  known: ReadonlyMap<string, ObjectType>,
): Promise<{ repositoryId: Id } & ImportResult> {
  // A click right after the dialog opened: its types may not be read yet.
  const types = known.size > 0 ? known : new Map((await db.getAll<ObjectTypeRow & { id: string }>('SELECT * FROM object_types')).map((r) => [r.key ?? '', toObjectType(r)]));
  const ref = parseRepo(input);
  if (!ref) throw new Error('Indique le dépôt sous la forme « propriétaire/nom », ou colle son adresse GitHub.');
  const info = await fetchRepo(ref);
  let repository = await findRepository(db, spaceId, info.ref);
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

/** Thrown when the network fails, or when GitHub asks to slow down: the change stays, untouched, for the next try. */
class Offline extends Error {
  readonly retryIn: number;
  constructor(retryIn = 30_000) {
    super();
    this.retryIn = retryIn;
  }
}

/** A long list goes too fast for GitHub: it says when to go on. That is no refusal. */
async function tooFast(res: Response): Promise<number | null> {
  if (res.status !== 403 && res.status !== 429) return null;
  const after = Number(res.headers.get('retry-after'));
  if (after > 0) return after * 1000;
  const { message = '' } = (await res.clone().json().catch(() => ({}))) as { message?: string };
  return /secondary rate limit|abuse/i.test(message) ? 60_000 : null;
}

async function send(entry: OutboxEntry, token: string): Promise<Record<string, unknown>> {
  const target = entry.number === null ? null : { kind: entry.itemKind, number: entry.number };
  let { change } = entry;
  const repo = `/repos/${entry.repo.owner}/${entry.repo.name}`;
  const call = async (path: string, init: RequestInit) => {
    try {
      return await fetch(`${API}${path}`, init);
    } catch {
      throw new Offline();
    }
  };
  const read = async (path: string) => {
    const res = await call(path, { headers: headers(token), cache: 'no-cache' });
    if (!res.ok) throw await refusal(res, token, change);
    return (await res.json()) as unknown;
  };
  // Sent before, without an answer: it may well be there.
  if (change.kind === 'create_issue' && change.sent) {
    const { title, sent } = change;
    const latest = (await read(`${repo}/issues?state=all&sort=created&direction=desc&per_page=50`)) as Record<string, unknown>[];
    const mine = latest.find((i) => !i.pull_request && i.title === title && Date.parse(String(i.created_at ?? '')) >= Date.parse(sent) - 60_000);
    if (mine) return mine;
  }
  // Only a branch with nothing on it goes: work is never thrown away from here.
  if (change.kind === 'delete_branch') {
    const there = await call(`${repo}/git/ref/heads/${inPath(change.name)}`, { headers: headers(token), cache: 'no-cache' });
    if (there.status === 404) return {};
    const { ahead_by: ahead } = (await read(`${repo}/compare/${inPath(change.base)}...${inPath(change.name)}`)) as { ahead_by?: number };
    if (ahead !== 0) throw new GitHubRefusal(`La branche « ${change.name} » a déjà des commits : Alvéa ne la supprime pas.`);
  }
  if (change.kind === 'ready' && !change.nodeId) change = { kind: 'ready', nodeId: String(((await read(`${repo}/pulls/${entry.number}`)) as { node_id?: string }).node_id ?? '') };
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
    ...(req.body ? { body: JSON.stringify(req.body) } : {}),
  });
  const item = `${repo}/pulls/${entry.number}`;
  if (!res.ok) {
    const wait = await tooFast(res);
    if (wait) throw new Offline(wait);
    // There already (an earlier answer got lost on the way, or it was done on GitHub): that is what was asked.
    const { message = '', errors = [] } = res.status === 422 ? ((await res.clone().json().catch(() => ({}))) as { message?: string; errors?: Array<{ message?: string }> }) : {};
    const why = [message, ...errors.map((e) => e.message ?? '')].join(' ');
    if (change.kind === 'create_branch' && /already exists/i.test(why) && issueOfBranch(change.name) === entry.number) return {};
    if (change.kind === 'delete_branch' && /does not exist/i.test(why)) return {};
    if (change.kind === 'create_pull' && /already exists/i.test(why)) {
      const [open] = (await read(`${repo}/pulls?state=open&head=${encodeURIComponent(`${entry.repo.owner}:${change.head}`)}`)) as Record<string, unknown>[];
      if (open) return open;
    }
    const merged = change.kind === 'merge' && (await call(`${item}/merge`, { headers: headers(token), cache: 'no-cache' })).status === 204;
    if (!merged) throw await refusal(res, token, change);
  }
  if (change.kind === 'merge' && change.deleteBranch) {
    // Tidying up: the merge stands even if the branch is already gone or must stay.
    await call(`/repos/${entry.repo.owner}/${entry.repo.name}/git/refs/heads/${inPath(change.deleteBranch)}`, { method: 'DELETE', headers: headers(token) }).catch(() => undefined);
  }
  const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  // GraphQL says no with a 200.
  const errors = json.errors as Array<{ message?: string }> | undefined;
  if (change.kind === 'ready' && errors?.length) throw new GitHubRefusal(`GitHub refuse ce changement : ${errors[0]!.message ?? 'raison inconnue'}`);
  return json;
}

/** Asked by moving a card, or by a list: there may be no panel open to say no. */
const TOLD = new Set<GitHubChange['kind']>(['create_issue', 'create_branch', 'create_pull', 'ready']);

let running: Promise<void> | null = null;
/** Asked again while a run was ending: that run may have read the outbox before the new change. */
let again = false;
let retryTimer: ReturnType<typeof setTimeout> | undefined;

/** Two tabs share what waits: only one sends at a time, and the other finds it gone. */
const oneTab = (work: () => Promise<void>): Promise<void> => (navigator.locks ? navigator.locks.request('alvea.github', work) : work());

/**
 * Sends what waits. A refusal stays on its change, shown with « Réessayer »
 * and « Annuler »; a network failure leaves everything for a later try.
 */
export function flushGitHubOutbox(db: PowerSyncDatabase, types: ReadonlyMap<string, ObjectType>): Promise<void> {
  if (running) {
    again = true;
    return running;
  }
  running = oneAtATime(() => oneTab(async () => {
    try {
      const token = githubToken();
      // Back online, it is asked again.
      if (!token || !navigator.onLine) return;
      // Read again after each send: what was queued meanwhile goes out in the same run.
      const tried = new Set<string>();
      for (;;) {
        // What is asked of an issue without a number waits for it.
        const entry = (await waitingChanges(db)).find((e) => !e.error && !tried.has(e.id) && (e.number !== null || e.change.kind === 'create_issue'));
        if (!entry) return;
        tried.add(entry.id);
        try {
          if (entry.change.kind === 'create_issue' && !entry.change.sent) await noteSent(db, entry.id);
          const json = await send(entry, token);
          if (entry.change.kind === 'create_issue') await completeIssue(db, entry, json, types);
          else if (entry.change.kind === 'create_pull') await completePull(db, entry, json, types);
          else await completeGitHubChange(db, entry.id);
          // A merge moves other things on GitHub (the issue it closes, the main branch): go and see.
          if (entry.change.kind === 'merge') setTimeout(() => void refreshAfterMerge(db, entry, types), 2000);
        } catch (e) {
          if (e instanceof Offline) {
            clearTimeout(retryTimer);
            retryTimer = setTimeout(() => void flushGitHubOutbox(db, types), e.retryIn);
            return;
          }
          const why = e instanceof Error ? e.message : String(e);
          // Nothing to try again: the branch is there, and stays.
          if (entry.change.kind === 'delete_branch') await cancelGitHubChange(db, entry.id);
          else await failGitHubChange(db, entry.id, why);
          // The card went back where it was: said where one is looking, unless its panel says it.
          if (entry.change.kind === 'delete_branch' || (TOLD.has(entry.change.kind) && useUi.getState().selectedId !== entry.objectId)) say(why);
        }
      }
    } finally {
      running = null;
      if (again) {
        again = false;
        void flushGitHubOutbox(db, types);
      }
    }
  }));
  return running;
}

async function refreshAfterMerge(db: PowerSyncDatabase, entry: OutboxEntry, types: ReadonlyMap<string, ObjectType>) {
  try {
    const repository = await findRepository(db, entry.spaceId, entry.repo);
    if (repository) await importRepository(db, repository, types);
  } catch {
    // The next refresh will bring it.
  }
}

/** The new issue joins the alvéole at once, linked to the object it came from; one written here takes its number. */
async function completeIssue(db: PowerSyncDatabase, entry: OutboxEntry, json: Record<string, unknown>, types: ReadonlyMap<string, ObjectType>) {
  const item = fromGitHubApi(json);
  if (parseDraftIssueId(entry.objectId)) {
    useUi.getState().follow(entry.objectId, await numberIssue(db, entry, item));
    return;
  }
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

// ---------------------------------------------------------------------------
// Everything else one goes to GitHub for (decision 0013): who one is there,
// one's repositories, a new one, and what an issue or pull request says.

const LOGIN_KEY = 'alvea.github.login';

/** The GitHub account behind this device's token, once known. */
export function githubLogin(): string | null {
  try {
    return githubToken() ? localStorage.getItem(LOGIN_KEY) : null;
  } catch {
    return null;
  }
}

export async function fetchLogin(): Promise<string> {
  const login = String(((await (await get('/user')).json()) as { login?: string }).login ?? '');
  try {
    localStorage.setItem(LOGIN_KEY, login);
  } catch {
    // Known for this time only.
  }
  return login;
}

/** The repositories one can work in, latest activity first. */
export async function fetchMyRepositories(): Promise<RepoChoice[]> {
  const out: RepoChoice[] = [];
  for (let page = 1; page <= 3; page++) {
    const batch = await getList(`/user/repos?per_page=100&sort=pushed&page=${page}`);
    out.push(...toRepoChoices(batch));
    if (batch.length < 100) break;
  }
  return out;
}

/** Creates a repository on one's own account, with a first commit so branches can start from it. */
export async function createRepository(input: { name: string; description: string; isPrivate: boolean }): Promise<string> {
  const token = githubToken();
  let res: Response;
  try {
    res = await fetch(`${API}/user/repos`, {
      method: 'POST',
      headers: { ...headers(token), 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: input.name, description: input.description, private: input.isPrivate, auto_init: true }),
    });
  } catch {
    throw new NoNetwork('Pas de réseau : créer un dépôt demande d’être en ligne.');
  }
  if (res.status === 422) throw new GitHubRefusal('GitHub refuse ce nom : tu as sans doute déjà un dépôt qui le porte.');
  if (res.status === 403 || res.status === 404) throw new GitHubRefusal('Ce jeton ne peut pas créer de dépôt. Connecte-toi avec GitHub, ou donne-lui l’accès « Administration » en écriture sur tous tes dépôts.');
  if (!res.ok) throw await refusal(res, token);
  return String(((await res.json()) as { full_name?: string }).full_name ?? '');
}

/** Up to 300 entries of a list. */
async function getPages(path: string): Promise<Record<string, unknown>[]> {
  const out: Record<string, unknown>[] = [];
  for (let page = 1; page <= 3; page++) {
    const batch = await getList(`${path}?per_page=100&page=${page}`);
    out.push(...batch);
    if (batch.length < 100) break;
  }
  return out;
}

const getJson = async (path: string) => (await (await get(path)).json()) as Record<string, unknown>;

/** The description and conversation of an issue or pull request; for the latter, all it takes to review and merge it. */
export async function fetchDetails(ref: RepoRef, kind: 'issue' | 'pull_request', number: number): Promise<GitHubDetails> {
  const base = `/repos/${ref.owner}/${ref.name}`;
  if (kind === 'issue') {
    const [issue, comments] = await Promise.all([getJson(`${base}/issues/${number}`), getPages(`${base}/issues/${number}/comments`)]);
    return { body: String(issue.body ?? ''), author: String((issue.user as { login?: string } | null)?.login ?? ''), thread: toThread(comments) };
  }
  const [first, repo, comments, reviews, lineComments, files] = await Promise.all([
    getJson(`${base}/pulls/${number}`),
    getJson(base),
    getPages(`${base}/issues/${number}/comments`),
    getPages(`${base}/pulls/${number}/reviews`),
    getPages(`${base}/pulls/${number}/comments`),
    getPages(`${base}/pulls/${number}/files`),
  ]);
  let pull = first;
  // GitHub works out conflicts when first asked, and answers null until then.
  for (let i = 0; i < 3 && pull.state === 'open' && pull.mergeable === null; i++) {
    await new Promise((r) => setTimeout(r, 1200));
    pull = await getJson(`${base}/pulls/${number}`);
  }
  const sha = String((pull.head as { sha?: string } | undefined)?.sha ?? '');
  // Some tokens cannot read checks: the rest is worth showing without them.
  const [runs, statuses] = await Promise.all([
    getJson(`${base}/commits/${sha}/check-runs?per_page=100`).then((j) => j.check_runs, () => []),
    getJson(`${base}/commits/${sha}/status`).then((j) => j.statuses, () => []),
  ]);
  return {
    body: String(pull.body ?? ''),
    author: String((pull.user as { login?: string } | null)?.login ?? ''),
    thread: toThread(comments, reviews, lineComments),
    pull: toPullDetails(pull, repo, files, toChecks(runs, statuses)),
  };
}

// ---------------------------------------------------------------------------
// Access (decision 0014): letting people into a repository, and going into one
// where one was invited. Done at once, online: an invitation sent hours later
// by a queue would surprise everyone.

async function act(method: 'PUT' | 'PATCH' | 'DELETE', path: string, body?: unknown): Promise<Response> {
  const token = githubToken();
  let res: Response;
  try {
    res = await fetch(`${API}${path}`, {
      method,
      headers: { ...headers(token), ...(body ? { 'Content-Type': 'application/json' } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
  } catch {
    throw new NoNetwork('Pas de réseau : les accès se gèrent en ligne.');
  }
  return res;
}

const inUrl = (ref: RepoRef) => `/repos/${ref.owner}/${ref.name}`;

export async function fetchAccess(ref: RepoRef): Promise<RepoAccess> {
  const repo = await getJson(inUrl(ref));
  const { canManage } = toRepoAccess(repo, [], []);
  const [collaborators, invitations] = await Promise.all([
    // Reading the list takes the right to write in the repository.
    getPages(`${inUrl(ref)}/collaborators`).catch((e: unknown) => {
      if (e instanceof NoNetwork) throw e;
      return [];
    }),
    canManage ? getPages(`${inUrl(ref)}/invitations`) : [],
  ]);
  return toRepoAccess(repo, collaborators, invitations);
}

async function accessRefusal(res: Response, login: string): Promise<GitHubRefusal> {
  if (res.status === 404) return new GitHubRefusal(`GitHub ne connaît pas « ${login} », ou ce jeton ne peut pas gérer les accès (« Administration » en écriture).`);
  if (res.status === 403) return new GitHubRefusal('Ce jeton ne peut pas gérer les accès de ce dépôt. Connecte-toi avec GitHub, ou donne-lui « Administration » en écriture.');
  if (res.status === 422) return new GitHubRefusal(`GitHub refuse d’inviter « ${login} » : déjà dans le dépôt, ou trop d’invitations aujourd’hui.`);
  return refusal(res, githubToken());
}

/** Sends the invitation. An expired one is withdrawn first, or GitHub would keep it. */
export async function inviteToRepository(ref: RepoRef, login: string, role: RepoRole | null, expiredInvitation: number | null): Promise<void> {
  if (expiredInvitation !== null) await cancelInvitation(ref, expiredInvitation, login);
  const res = await act('PUT', `${inUrl(ref)}/collaborators/${encodeURIComponent(login)}`, role ? { permission: role } : undefined);
  if (!res.ok) throw await accessRefusal(res, login);
}

export async function cancelInvitation(ref: RepoRef, id: number, login: string): Promise<void> {
  const res = await act('DELETE', `${inUrl(ref)}/invitations/${id}`);
  if (!res.ok && res.status !== 404) throw await accessRefusal(res, login);
}

export async function removeCollaborator(ref: RepoRef, login: string): Promise<void> {
  const res = await act('DELETE', `${inUrl(ref)}/collaborators/${encodeURIComponent(login)}`);
  if (!res.ok) throw await accessRefusal(res, login);
}

export async function fetchReceivedInvitations(): Promise<ReceivedInvitation[]> {
  return toReceivedInvitations(await getPages('/user/repository_invitations'));
}

/** Accepts or declines. Some hand-made tokens may not: the person is told, and given the page. */
export async function answerInvitation(id: number, accept: boolean): Promise<void> {
  const res = await act(accept ? 'PATCH' : 'DELETE', `/user/repository_invitations/${id}`);
  if (res.ok) return;
  if (res.status === 403 || res.status === 404) throw new GitHubRefusal('Ce jeton ne peut pas répondre aux invitations. Connecte-toi avec GitHub, ou réponds sur la page de l’invitation.');
  throw await refusal(res, githubToken());
}

// ---------------------------------------------------------------------------
// Files in a repository (decision 0017)

async function toBase64(blob: Blob): Promise<string> {
  const url = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
  return url.slice(url.indexOf(',') + 1);
}

/** Commits a file to the main branch. Its path holds its hash: one already there is the same. */
export async function putRepositoryFile(ref: RepoRef, path: string, blob: Blob, name: string): Promise<void> {
  // [skip ci]: adding a picture must not start the project's automations.
  const res = await act('PUT', `${inUrl(ref)}/contents/${inPath(path)}`, { message: `Ajoute ${name} [skip ci]`, content: await toBase64(blob) });
  if (res.ok) return;
  if (res.status === 422) {
    const { message = '' } = (await res.json().catch(() => ({}))) as { message?: string };
    if (/sha/i.test(message)) return;
    throw new GitHubRefusal(`GitHub refuse ce fichier : ${message || 'il est peut-être trop gros'}.`);
  }
  if (res.status === 403 || res.status === 404) throw new GitHubRefusal('Ce jeton ne peut pas écrire dans le dépôt des fichiers : donne-lui « Contents » en lecture et écriture, ou connecte GitHub.');
  if (res.status === 409) throw new GitHubRefusal('Le dépôt des fichiers a changé au même moment : nouvel essai bientôt.');
  throw await refusal(res, githubToken());
}

export async function getRepositoryFile(place: { owner: string; name: string; path: string }): Promise<Blob> {
  const token = githubToken();
  const res = await fetch(`${API}${inUrl(place)}/contents/${inPath(place.path)}`, { headers: { ...headers(token), Accept: 'application/vnd.github.raw+json' } });
  if (!res.ok) throw new GitHubRefusal(res.status === 404 ? 'introuvable' : `GitHub a répondu ${res.status}`);
  return res.blob();
}

/** Every file of a repository's main branch. */
export async function fetchTree(ref: RepoRef, branch: string): Promise<unknown> {
  return (await getJson(`${inUrl(ref)}/git/trees/${inPath(branch)}?recursive=1`)).tree;
}
