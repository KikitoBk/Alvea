import {
  branchOf,
  fromGitHubApi,
  githubObjectId,
  githubRequest,
  heldFields,
  parseRepo,
  planGitHubImport,
  repoSlug,
  type AlvObject,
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

const headers = (token: string | null) => ({
  Accept: 'application/vnd.github+json',
  'X-GitHub-Api-Version': '2022-11-28',
  ...(token ? { Authorization: `Bearer ${token}` } : {}),
});

async function refusal(res: Response, token: string | null, writing: boolean): Promise<GitHubRefusal> {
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
    if (res.status === 403) return new GitHubRefusal('Ce jeton ne peut pas écrire dans ce dépôt : donne-lui la lecture et l’écriture des issues et des pull requests.');
    if (res.status === 404) return new GitHubRefusal('GitHub ne trouve pas cet élément, ou le jeton n’a pas accès au dépôt.');
    if (res.status === 410) return new GitHubRefusal('Les issues sont désactivées sur ce dépôt.');
    if (res.status === 422) {
      const json = (await res.json().catch(() => ({}))) as { message?: string; errors?: Array<{ message?: string }> };
      const detail = json.errors?.[0]?.message ?? json.message;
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
    res = await fetch(`${API}${path}`, { headers: headers(token) });
  } catch {
    throw new Error('Pas de réseau : la mise à jour depuis GitHub attendra.');
  }
  if (res.ok) return res;
  throw await refusal(res, token, false);
}

export interface RepoInfo {
  ref: RepoRef;
  url: string;
  description: string | null;
  isPrivate: boolean;
}

export async function fetchRepo(ref: RepoRef): Promise<RepoInfo> {
  const json = (await (await get(`/repos/${ref.owner}/${ref.name}`)).json()) as Record<string, unknown>;
  const [owner, name] = String(json.full_name ?? `${ref.owner}/${ref.name}`).split('/');
  return {
    ref: { owner: owner!, name: name! },
    url: String(json.html_url ?? ''),
    description: (json.description as string | null) ?? null,
    isPrivate: Boolean(json.private),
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

/** What a repository offers to pick from: its labels, and who can be assigned. */
export interface RepoCatalog {
  labels: Array<{ name: string; color: string; description: string | null }>;
  people: string[];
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
  const [labels, people] = await Promise.all([
    get(`${base}/labels?per_page=100`).then((r) => r.json() as Promise<Record<string, unknown>[]>),
    get(`${base}/assignees?per_page=100`).then((r) => r.json() as Promise<Record<string, unknown>[]>),
  ]);
  const catalog: RepoCatalog = {
    labels: labels.map((l) => ({ name: String(l.name ?? ''), color: String(l.color ?? ''), description: (l.description as string | null) ?? null })).filter((l) => l.name),
    people: people.map((p) => String(p.login ?? '')).filter(Boolean),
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
  await applyGitHubImport(db, repository.spaceId, plan, types);
  await setGitHubFields(db, repository.id, { url: info.url, description: info.description, synced_at: startedAt });
  return { created: plan.create.length, updated: plan.update.length };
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
  const req = githubRequest(entry.repo, target, entry.change);
  let res: Response;
  try {
    res = await fetch(`${API}${req.path}`, {
      method: req.method,
      headers: { ...headers(token), 'Content-Type': 'application/json' },
      body: JSON.stringify(req.body),
    });
  } catch {
    throw new Offline();
  }
  if (!res.ok) throw await refusal(res, token, true);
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
