import {
  fromGitHubApi,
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
import { toObject } from './rows';
import { applyGitHubImport, createObject, setGitHubFields } from './repo';
import type { ObjectRow } from './schema';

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

async function get(path: string): Promise<Response> {
  const token = githubToken();
  let res: Response;
  try {
    res = await fetch(`${API}${path}`, {
      headers: {
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
    });
  } catch {
    throw new Error('Pas de réseau : la mise à jour depuis GitHub attendra.');
  }
  if (res.ok) return res;
  if (res.status === 401) throw new Error('GitHub refuse le jeton enregistré sur cet appareil : il a peut-être expiré. Remplace-le ou retire-le.');
  if ((res.status === 403 || res.status === 429) && res.headers.get('x-ratelimit-remaining') === '0') {
    const reset = Number(res.headers.get('x-ratelimit-reset')) * 1000;
    const when = reset ? new Date(reset).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }) : 'plus tard';
    throw new Error(
      token
        ? `Limite de GitHub atteinte. Réessaie vers ${when}.`
        : `Limite de GitHub atteinte (60 requêtes par heure sans jeton). Réessaie vers ${when}, ou ajoute un jeton.`,
    );
  }
  if (res.status === 404)
    throw new Error(token ? 'Dépôt introuvable : vérifie son nom, et que le jeton y a accès.' : 'Dépôt introuvable : vérifie son nom. S’il est privé, ajoute un jeton.');
  throw new Error(`GitHub a répondu ${res.status}.`);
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

export interface ImportResult {
  created: number;
  updated: number;
}

/**
 * Brings a repository object up to date: its address and description, then
 * every issue and pull request changed since the last import.
 */
export async function importRepository(db: PowerSyncDatabase, repository: AlvObject, types: ReadonlyMap<string, ObjectType>): Promise<ImportResult> {
  const ref = parseRepo(String(repository.properties.repo ?? ''));
  if (!ref) throw new Error('Ce dépôt n’a pas d’adresse GitHub (propriété « Dépôt GitHub »).');
  const startedAt = new Date().toISOString();
  const info = await fetchRepo(ref);
  const last = typeof repository.properties.synced_at === 'string' ? repository.properties.synced_at : null;
  // A minute of overlap: an issue changed during the last import is not missed.
  const since = last ? new Date(Date.parse(last) - 60_000).toISOString() : null;
  const items = await fetchItems(info.ref, since);

  const prefix = `github:${repository.spaceId}:${repoSlug(info.ref)}#`;
  const rows = await db.getAll<ObjectRow & { id: string }>("SELECT * FROM objects WHERE id >= ? AND id < ? || '~'", [prefix, prefix]);
  const existing = new Map(rows.map((r) => [r.id, toObject(r)]));
  const plan = planGitHubImport({ spaceId: repository.spaceId, repo: info.ref, repositoryId: repository.id, items, existing });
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
