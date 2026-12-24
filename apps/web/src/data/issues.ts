import { issueMove, parseDraftIssueId, parseGitHubObjectId, parseRepo, repoSlug, type AlvObject, type Id, type IssueAt, type IssueStatus, type RepoRef } from '@alvea/model';
import type { PowerSyncDatabase } from '@powersync/web';
import { say } from './acts';
import { githubToken } from './github';
import { cancelGitHubChange, nowId, requestGitHubChange } from './repo';
import { toObject, toOutboxEntry, type OutboxEntry } from './rows';
import type { ObjectRow, OutboxRow } from './schema';
import { useUi } from '../state/ui';

/** Issues, from « à faire » to their pull request (decision 0047). */

export const repoOf = (o: Pick<AlvObject, 'properties'>): RepoRef | null => parseRepo(String(o.properties.repo ?? ''));

/** An issue as it is now, read where it is written: a card can be moved before the screen has caught up. */
async function readIssue(db: PowerSyncDatabase, id: Id): Promise<{ at: IssueAt; object: AlvObject; repositoryId?: Id; waiting: OutboxEntry[] } | null> {
  const row = await db.getOptional<ObjectRow & { id: string }>('SELECT * FROM objects WHERE id = ?', [id]);
  const github = parseGitHubObjectId(id);
  const repo = github?.repo ?? parseDraftIssueId(id)?.repo;
  if (!row || !repo) return null;
  const object = toObject(row);
  const repositories = (await db.getAll<ObjectRow & { id: string }>("SELECT * FROM objects WHERE type_id = 'type.repository' AND space_id = ? AND deleted_at IS NULL", [object.spaceId])).map(toObject);
  const repository = repositories.find((r) => { const ref = repoOf(r); return ref && repoSlug(ref) === repoSlug(repo); });
  const pulls = (
    await db.getAll<ObjectRow & { id: string }>("SELECT p.* FROM relations r JOIN objects p ON p.id = r.from_id WHERE r.to_id = ? AND r.type_id = 'relation.implements' AND p.type_id = 'type.pull_request' AND p.deleted_at IS NULL", [id])
  ).map(toObject);
  const pull = pulls.find((p) => p.properties.state === 'open') ?? pulls.find((p) => p.properties.state === 'draft');
  const branch = object.properties.branch;
  const base = repository?.properties.default_branch;
  return {
    object,
    repositoryId: repository?.id,
    waiting: (await db.getAll<OutboxRow & { id: string }>('SELECT * FROM github_outbox WHERE object_id = ?', [id])).map(toOutboxEntry),
    at: {
      title: object.title,
      number: github?.number ?? null,
      state: object.properties.state,
      branch: typeof branch === 'string' && branch ? branch : null,
      pull: pull ? { id: pull.id, number: Number(pull.properties.number), state: pull.properties.state === 'draft' ? 'draft' : 'open' } : null,
      base: typeof base === 'string' && base ? base : 'main',
    },
  };
}

/**
 * Puts an issue in a column: its branch is made, its pull request opened, or
 * it is said why not. What was asked and has not left yet is given up rather
 * than undone on GitHub.
 */
export async function moveIssue(db: PowerSyncDatabase, given: Id, to: IssueStatus): Promise<void> {
  const id = nowId(given);
  if (!githubToken()) {
    say('Pour agir sur GitHub depuis Alvéa, connecte d’abord ton compte GitHub.');
    const row = await db.getOptional<{ space_id: string }>('SELECT space_id FROM objects WHERE id = ?', [id]);
    useUi.getState().setSpaceDialog({ mode: 'github', spaceId: row?.space_id });
    return;
  }
  let issue = await readIssue(db, id);
  if (!issue || issue.object.properties.status === to) return;
  for (const e of issue.waiting) if ((e.change.kind === 'create_pull' && to !== 'done') || (e.change.kind === 'create_branch' && (to === 'todo' || e.error))) await cancelGitHubChange(db, e.id);
  issue = await readIssue(db, id);
  if (!issue || issue.object.properties.status === to) return;
  const move = issueMove(issue.at, to);
  if ('why' in move) return say(move.why);
  for (const { change, on } of move.steps) await requestGitHubChange(db, on ?? id, change, issue.repositoryId);
}
