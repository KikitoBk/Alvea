import { insideOf, issueTitles, repoSlug, type AlvObject, type Id, type IssueStatus } from '@alvea/model';
import { CircleCheck, CloudUpload, GitBranch, GitPullRequest, TriangleAlert } from 'lucide-react';
import { useMemo, useState } from 'react';
import { say } from '../data/acts';
import { useAllRelations, useDb, useGitHubOutbox, useObjectIndex } from '../data/hooks';
import { repoOf } from '../data/issues';
import { useHere } from '../data/places';
import { createIssues } from '../data/repo';
import { useUi, type IssuesRequest } from '../state/ui';
import { Dialog } from './Dialog';
import { colorsOf, GitHubPick } from './GitHubLists';
import { TagChip } from './Tags';
import { AREA, FormButtons, TokenHint, useGitHub, useOnline } from './githubShared';

/** Issues written as a list, and what a card says of them (decision 0047). */

/** What is written and not made yet: closing the window by mistake does not lose it. */
let kept = '';
/** The repository last written to. */
let last: Id | null = null;

const some = (n: number) => (n === 1 ? 'l’issue' : `${n} issues`);

export function IssuesDialog({ request }: { request: IssuesRequest }) {
  const db = useDb();
  const { places } = useHere();
  const objects = useObjectIndex();
  const token = useGitHub((s) => s.token);
  const online = useOnline();
  const atHome = useUi((s) => s.spaceId === null);
  const { spaceId, placeId } = request;
  const { repos, near } = useMemo(() => {
    const linked = [...objects.values()].filter((o) => o.typeId === 'type.repository' && !o.deletedAt && repoOf(o));
    const here = linked.filter((o) => o.spaceId === spaceId);
    const inside = placeId ? insideOf(places, placeId) : null;
    const near = here.filter((o) => o.id === placeId || inside?.has(o.id));
    return { near, repos: near.length > 0 ? near : atHome ? [...here, ...linked.filter((o) => o.spaceId !== spaceId)] : here };
  }, [objects, places, spaceId, placeId, atHome]);
  const [picked, setPicked] = useState<Id | null>(last);
  const [text, setText] = useState(kept);
  const [labels, setLabels] = useState<string[]>([]);
  const repository = repos.find((r) => r.id === picked) ?? repos[0];
  const ref = repository ? repoOf(repository) : null;
  const colors = colorsOf(ref);
  const titles = issueTitles(text);
  const close = () => useUi.getState().setIssuesDialog(null);

  const submit = async () => {
    if (!repository || titles.length === 0) return;
    last = repository.id;
    const inside = placeId && !near.includes(repository) && objects.get(placeId)?.spaceId === repository.spaceId ? placeId : undefined;
    await createIssues(db, { repositoryId: repository.id, titles, inside, labels, properties: request.properties });
    kept = '';
    useUi.getState().showMade('issue');
    close();
    const one = titles.length === 1;
    say(`${one ? 'L’issue est' : `${titles.length} issues sont`} dans « À faire »${online ? '' : `, et ${one ? 'partira' : 'partiront'} sur GitHub avec le réseau`}.`);
  };

  return (
    <Dialog title="Nouvelles issues" onClose={close}>
      {!repository ? (
        <div className="flex flex-col items-start gap-3">
          <p className="text-ink-muted">Une issue se crée dans un dépôt GitHub, et il n’y en a pas encore dans cette alvéole.</p>
          <button
            type="button"
            className="btn-amber h-10 rounded-xl px-4 font-semibold"
            onClick={() => {
              close();
              useUi.getState().setSpaceDialog({ mode: 'github', spaceId });
            }}
          >
            Relier un dépôt
          </button>
        </div>
      ) : !token ? (
        <TokenHint spaceId={repository.spaceId} />
      ) : (
        <form
          className="flex flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          <textarea
            autoFocus
            rows={7}
            aria-label="Une issue par ligne"
            placeholder={'Une issue par ligne\nLe saut double ne marche pas\nAjouter un menu pause'}
            className={AREA}
            value={text}
            onChange={(e) => {
              kept = e.target.value;
              setText(e.target.value);
            }}
            onKeyDown={(e) => {
              if (e.key !== 'Enter' || !(e.ctrlKey || e.metaKey)) return;
              e.preventDefault();
              void submit();
            }}
          />
          {repos.length > 1 ? (
            <label className="flex items-center gap-2.5 text-ink-muted">
              Dans
              <select value={repository.id} onChange={(e) => (setPicked(e.target.value), setLabels([]))} className="h-10 min-w-0 flex-1 rounded-xl bg-field px-2.5 text-ink ring-1 ring-line outline-none ring-inset focus:ring-2 focus:ring-amber">
                {repos.map((r) => (
                  <option key={r.id} value={r.id}>
                    {String(r.properties.repo)}
                  </option>
                ))}
              </select>
            </label>
          ) : (
            <p className="text-[13px] text-ink-muted">Sur {String(repository.properties.repo)}, visible de tous ceux qui voient le dépôt.</p>
          )}
          <div role="group" aria-label="Étiquettes" className="flex min-h-8 flex-wrap items-center gap-1.5">
            {labels.map((l) => (
              <TagChip key={l} color={colors.get(l) ?? 'var(--color-ink-faint)'} onRemove={() => setLabels(labels.filter((x) => x !== l))}>
                {l}
              </TagChip>
            ))}
            {ref && <GitHubPick key={repoSlug(ref)} repo={ref} kind="labels" held={labels} onChange={setLabels} add={labels.length === 0} />}
            {labels.length > 0 && titles.length > 1 && <span className="text-[13px] text-ink-faint">sur chacune</span>}
          </div>
          <FormButtons submit={titles.length === 0 ? 'Créer' : `Créer ${some(titles.length)}`} disabled={titles.length === 0} onCancel={close} />
        </form>
      )}
    </Dialog>
  );
}

interface Marks {
  pull: AlvObject | null;
  sending: boolean;
  refused: string | null;
}

/** What the cards of issues say, read once for the whole board. */
export function useIssueMarks(rows: readonly AlvObject[]): ReadonlyMap<Id, Marks> {
  const relations = useAllRelations();
  const index = useObjectIndex();
  const outbox = useGitHubOutbox();
  return useMemo(() => {
    const marks = new Map<Id, Marks>();
    for (const o of rows) if (o.typeId === 'type.issue') marks.set(o.id, { pull: null, sending: false, refused: null });
    if (marks.size === 0) return marks;
    for (const r of relations) {
      const mark = r.typeId === 'relation.implements' ? marks.get(r.toId) : undefined;
      const from = mark && index.get(r.fromId);
      if (mark && from?.typeId === 'type.pull_request' && !from.deletedAt && (from.properties.state === 'open' || (from.properties.state === 'draft' && !mark.pull))) mark.pull = from;
    }
    for (const e of outbox) {
      const mark = marks.get(e.objectId);
      if (!mark) continue;
      if (e.error) mark.refused = e.error;
      else mark.sending = true;
    }
    return marks;
  }, [rows, relations, index, outbox]);
}

/** Its number, then how far its work is: its branch, its pull request, or that it is closed. */
export function IssueMarks({ issue, marks }: { issue: AlvObject; marks: Marks | undefined }) {
  const { number, branch, status, state } = issue.properties;
  const pull = marks?.pull;
  return (
    <>
      {typeof number === 'number' && <span className="text-ink-faint tabular-nums">#{number}</span>}
      {pull ? (
        <span className="inline-flex items-center gap-1 font-medium text-ink">
          <GitPullRequest size={12} /> Pull request #{String(pull.properties.number)}
          {pull.properties.state === 'draft' ? ', brouillon' : ''}
        </span>
      ) : state === 'closed' ? (
        <span className="inline-flex items-center gap-1">
          <CircleCheck size={12} /> Fermée
        </span>
      ) : (
        (status as IssueStatus) === 'in_progress' &&
        typeof branch === 'string' &&
        branch && (
          // It takes what is left of the line, and is cut there.
          <span className="inline-flex min-w-0 flex-[1_1_6rem] items-center gap-1" title={branch}>
            <GitBranch size={12} className="shrink-0" /> <code className="truncate">{branch}</code>
          </span>
        )
      )}
      {marks?.refused ? (
        <span className="inline-flex items-center gap-1 text-danger" title={marks.refused}>
          <TriangleAlert size={12} /> Refusé par GitHub
        </span>
      ) : (
        marks?.sending && (
          <span className="inline-flex items-center gap-1 text-ink-faint">
            <CloudUpload size={12} /> En route
          </span>
        )
      )}
    </>
  );
}
