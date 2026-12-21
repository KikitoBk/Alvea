import { patchLines, type AlvObject, type ChangedFile, type CheckSummary, type GitHubDetails, type MergeMethod, type PullDetails, type RepoRef } from '@alvea/model';
import { ChevronRight, CircleCheck, CircleX, FileDiff, GitMerge, LoaderCircle, MessageSquare, Pencil, Send } from 'lucide-react';
import { lazy, Suspense, useEffect, useRef, useState, type ReactNode } from 'react';
import { fetchDetails, fetchLogin, githubLogin } from '../data/github';
import { useDb, useGitHubCache } from '../data/hooks';
import { requestGitHubChange, saveGitHubCache } from '../data/repo';
import type { OutboxEntry } from '../data/rows';
import { AREA, CHIP, FormButtons, ago, useGitHub, useOnline } from './githubShared';

const Markdown = lazy(() => import('./Markdown'));
const Text = ({ children }: { children: string }) => (
  <Suspense fallback={<p className="whitespace-pre-wrap">{children}</p>}>
    <Markdown text={children} />
  </Suspense>
);

/**
 * What an issue or pull request says on GitHub: shown at once from the copy
 * kept here, read again when the panel opens and after each change sent.
 */
function useDetails(object: AlvObject, kind: 'issue' | 'pull_request', repo: RepoRef, waiting: OutboxEntry[]) {
  const db = useDb();
  const token = useGitHub((s) => s.token);
  const online = useOnline();
  const key = `details:${object.id}`;
  const details = useGitHubCache<GitHubDetails>(key);
  // Without a token GitHub allows 60 requests an hour: ask only when told to.
  const [asked, setAsked] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const sent = useRef(0);
  const count = useRef(waiting.length);
  if (waiting.length < count.current) sent.current++;
  count.current = waiting.length;
  const wanted = token || asked;
  const number = Number(object.properties.number);

  useEffect(() => {
    if (!wanted || !online) return;
    let alive = true;
    setLoading(true);
    setError(null);
    fetchDetails(repo, kind, number)
      .then((d) => saveGitHubCache(db, key, d))
      .catch((e: unknown) => alive && setError(e instanceof Error ? e.message : String(e)))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
    // Once per opening, then after each change GitHub has taken.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, wanted, online, sent.current]);

  return { details, loading, error, online, ask: wanted ? null : () => setAsked(true) };
}

export function GitHubConversation({ object, kind, repo, waiting }: { object: AlvObject; kind: 'issue' | 'pull_request'; repo: RepoRef; waiting: OutboxEntry[] }) {
  const { details, loading, error, online, ask } = useDetails(object, kind, repo, waiting);
  const token = useGitHub((s) => s.token);

  return (
    <>
      {details?.pull && <PullSection object={object} pull={details.pull} waiting={waiting} />}
      <div className="mt-4" data-testid="github-conversation">
        <h4 className="mb-2 flex items-center gap-1.5 text-[12.5px] font-semibold text-ink-muted">
          <MessageSquare size={13} /> Conversation
          {loading && <LoaderCircle size={12} className="animate-spin" aria-label="Lecture de GitHub" />}
        </h4>
        {ask && !details && (
          <button type="button" className={CHIP} onClick={ask}>
            Lire la conversation
          </button>
        )}
        {error && <p className="mb-2 text-[13px] text-danger" role="alert">{error}</p>}
        {!online && !details && <p className="text-[13px] text-ink-faint">La conversation s’affichera avec le réseau.</p>}
        {details && (
          <ul className="flex flex-col gap-2">
            <Description object={object} details={details} waiting={waiting} canEdit={token} />
            {details.thread.map((e) => (
              <Entry key={e.id} author={e.author} at={e.at} note={e.verdict === 'approved' ? 'a approuvé' : e.verdict === 'changes' ? 'demande des changements' : e.path ? `sur ${e.path}` : undefined}>
                {e.body && <Text>{e.body}</Text>}
              </Entry>
            ))}
          </ul>
        )}
      </div>
      {token && <Reply object={object} kind={kind} author={details?.author ?? null} />}
    </>
  );
}

function Entry({ author, at, note, action, children }: { author: string; at?: string; note?: string; action?: ReactNode; children: ReactNode }) {
  return (
    <li className="glass-lite rounded-xl px-3 py-2.5 text-[13.5px]">
      <p className="mb-1 flex items-baseline gap-1.5 text-[12.5px] text-ink-faint">
        <span className="shrink-0 font-semibold text-ink">{author}</span>
        {note && <span className="min-w-0 truncate">{note}</span>}
        <span className="ml-auto shrink-0">{action ?? (at ? ago(at) : null)}</span>
      </p>
      {children}
    </li>
  );
}

function Description({ object, details, waiting, canEdit }: { object: AlvObject; details: GitHubDetails; waiting: OutboxEntry[]; canEdit: boolean }) {
  const db = useDb();
  const [draft, setDraft] = useState<string | null>(null);
  const pending = waiting.map((e) => e.change).findLast((c) => c.kind === 'body');
  const body = pending?.kind === 'body' ? pending.body : details.body;

  if (draft !== null)
    return (
      <li>
        <form
          className="flex flex-col gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (draft !== body) void requestGitHubChange(db, object.id, { kind: 'body', body: draft });
            setDraft(null);
          }}
        >
          <textarea autoFocus rows={7} aria-label="Description sur GitHub" className={AREA} value={draft} onChange={(e) => setDraft(e.target.value)} />
          <FormButtons submit="Enregistrer" disabled={draft === body} onCancel={() => setDraft(null)} />
        </form>
      </li>
    );
  return (
    <Entry
      author={details.author}
      note="description"
      action={
        canEdit ? (
          <button type="button" onClick={() => setDraft(body)} aria-label="Modifier la description" className="rounded p-0.5 text-ink-faint hover:text-ink">
            <Pencil size={12} />
          </button>
        ) : null
      }
    >
      {body ? <Text>{body}</Text> : <p className="text-ink-faint">Pas de description.</p>}
    </Entry>
  );
}

/** Comments, and on someone else's pull request, gives a verdict. */
function Reply({ object, kind, author }: { object: AlvObject; kind: 'issue' | 'pull_request'; author: string | null }) {
  const db = useDb();
  const [text, setText] = useState('');
  const [me, setMe] = useState(githubLogin);
  useEffect(() => {
    if (me === null && kind === 'pull_request') fetchLogin().then(setMe, () => undefined);
  }, [me, kind]);
  // GitHub does not let anyone review their own pull request.
  const canReview = kind === 'pull_request' && (object.properties.state === 'open' || object.properties.state === 'draft') && !!me && !!author && me.toLowerCase() !== author.toLowerCase();
  const send = (change: Parameters<typeof requestGitHubChange>[2]) => {
    void requestGitHubChange(db, object.id, change);
    setText('');
  };
  const body = text.trim();

  return (
    <form
      className="mt-2 flex flex-col gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (body) send({ kind: 'comment', body });
      }}
    >
      <textarea rows={2} className={AREA} aria-label="Commentaire pour GitHub" placeholder="Écrire un commentaire…" value={text} onChange={(e) => setText(e.target.value)} />
      {(body || canReview) && (
        <div className="flex flex-wrap justify-end gap-2">
          {canReview && (
            <>
              <button type="button" className={CHIP} disabled={!body} title={body ? undefined : 'Écris d’abord ce qui doit changer'} onClick={() => send({ kind: 'review', event: 'REQUEST_CHANGES', body })}>
                Demander des changements
              </button>
              <button type="button" className={CHIP} onClick={() => send({ kind: 'review', event: 'APPROVE', body })}>
                <CircleCheck size={13} /> Approuver
              </button>
            </>
          )}
          {body && (
            <button type="submit" className="btn-amber inline-flex h-9 items-center gap-1.5 rounded-xl px-3.5 font-semibold">
              <Send size={13} /> Commenter
            </button>
          )}
        </div>
      )}
    </form>
  );
}

// ---------------------------------------------------------------------------
// A pull request: its files, its checks, its merge.

const METHODS: Record<MergeMethod, string> = {
  merge: 'Garder les commits, plus un de fusion',
  squash: 'Réunir en un seul commit',
  rebase: 'Rejouer les commits à la suite',
};

function PullSection({ object, pull, waiting }: { object: AlvObject; pull: PullDetails; waiting: OutboxEntry[] }) {
  const state = object.properties.state;
  const busy = waiting.some((e) => e.change.kind === 'merge' || e.change.kind === 'ready' || e.change.kind === 'update_branch');
  return (
    <div className="mt-4 flex flex-col gap-3">
      <Files files={pull.files} additions={pull.additions} deletions={pull.deletions} />
      {(state === 'open' || state === 'draft') && (
        <>
          <Checks checks={pull.checks} />
          {!busy && <Merge object={object} pull={pull} />}
        </>
      )}
    </div>
  );
}

function Checks({ checks }: { checks: CheckSummary }) {
  const { passed, failed, running } = checks;
  if (passed + failed.length + running.length === 0) return null;
  return (
    <ul className="flex flex-col gap-1 text-[13px]" aria-label="Vérifications">
      {failed.map((name) => (
        <li key={name} className="flex items-center gap-1.5 text-danger">
          <CircleX size={13} className="shrink-0" /> {name} a échoué
        </li>
      ))}
      {running.map((name) => (
        <li key={name} className="flex items-center gap-1.5 text-ink-muted">
          <LoaderCircle size={13} className="shrink-0" /> {name} en cours
        </li>
      ))}
      {passed > 0 && (
        <li className="flex items-center gap-1.5 text-success">
          <CircleCheck size={13} className="shrink-0" /> {passed > 1 ? `${passed} vérifications réussies` : '1 vérification réussie'}
        </li>
      )}
    </ul>
  );
}

function Merge({ object, pull }: { object: AlvObject; pull: PullDetails }) {
  const db = useDb();
  const token = useGitHub((s) => s.token);
  const [open, setOpen] = useState(false);
  const [method, setMethod] = useState<MergeMethod>(pull.methods[0] ?? 'merge');
  const [tidy, setTidy] = useState(true);
  if (!token) return null;
  const ask = (change: Parameters<typeof requestGitHubChange>[2]) => void requestGitHubChange(db, object.id, change);

  if (pull.status === 'draft')
    return (
      <div className="flex flex-col items-start gap-2">
        <p className="text-[13px] text-ink-muted">C’est un brouillon : à terminer avant de pouvoir le fusionner.</p>
        <button type="button" className={CHIP} onClick={() => ask({ kind: 'ready', nodeId: pull.nodeId })}>
          <CircleCheck size={13} /> Prête à relire
        </button>
      </div>
    );
  if (pull.status === 'conflicts')
    return (
      <p className="text-[13px] text-danger">
        Conflits avec « {pull.base} » : la même partie a changé des deux côtés. Fusionne « {pull.base} » dans « {pull.head} » sur ta machine, règle les conflits et pousse.
      </p>
    );
  if (pull.status === 'behind')
    return (
      <div className="flex flex-col items-start gap-2">
        <p className="text-[13px] text-ink-muted">« {pull.base} » a avancé : le dépôt demande de mettre la branche à jour avant la fusion.</p>
        <button type="button" className={CHIP} onClick={() => ask({ kind: 'update_branch', sha: pull.sha })}>
          Mettre la branche à jour
        </button>
      </div>
    );
  if (pull.status === 'unknown') return <p className="text-[13px] text-ink-muted">GitHub vérifie encore si la fusion est possible.</p>;

  return (
    <div data-testid="github-merge">
      {pull.status === 'blocked' && <p className="mb-2 text-[13px] text-ink-muted">Les règles du dépôt demandent encore une relecture ou une vérification : GitHub peut refuser la fusion.</p>}
      {!open ? (
        <button type="button" className="btn-amber inline-flex h-9 items-center gap-1.5 rounded-xl px-3.5 font-semibold" onClick={() => setOpen(true)}>
          <GitMerge size={14} /> Fusionner dans {pull.base}
        </button>
      ) : (
        <form
          className="glass-lite flex flex-col gap-2 rounded-2xl p-3"
          onSubmit={(e) => {
            e.preventDefault();
            setOpen(false);
            ask({ kind: 'merge', method, sha: pull.sha, deleteBranch: tidy && pull.deletable ? pull.head : null });
          }}
        >
          <select aria-label="Façon de fusionner" value={method} onChange={(e) => setMethod(e.target.value as MergeMethod)} className="h-9 rounded-xl bg-field px-2.5 ring-1 ring-ink/12 ring-inset">
            {pull.methods.map((m) => (
              <option key={m} value={m}>
                {METHODS[m]}
              </option>
            ))}
          </select>
          {pull.deletable && (
            <label className="flex items-center gap-2 text-[13px] text-ink-muted">
              <input type="checkbox" checked={tidy} onChange={(e) => setTidy(e.target.checked)} className="accent-(--color-amber)" /> Supprimer ensuite la branche {pull.head}
            </label>
          )}
          <FormButtons submit={`Fusionner dans ${pull.base}`} disabled={false} onCancel={() => setOpen(false)} />
        </form>
      )}
    </div>
  );
}

const FILES_SHOWN = 20;

function Files({ files, additions, deletions }: { files: ChangedFile[]; additions: number; deletions: number }) {
  const [all, setAll] = useState(false);
  if (files.length === 0) return null;
  return (
    <div data-testid="github-files">
      <h4 className="mb-1 flex items-center gap-1.5 text-[12.5px] font-semibold text-ink-muted">
        <FileDiff size={13} /> {files.length > 1 ? `${files.length} fichiers changés` : '1 fichier changé'}
        <Counts additions={additions} deletions={deletions} />
      </h4>
      <ul className="flex flex-col">
        {(all ? files : files.slice(0, FILES_SHOWN)).map((f) => (
          <FileRow key={f.path} file={f} />
        ))}
      </ul>
      {!all && files.length > FILES_SHOWN && (
        <button type="button" onClick={() => setAll(true)} className="rounded-lg px-2 py-1.5 text-ink-faint hover:bg-ink/[0.05] hover:text-amber-strong">
          Afficher les {files.length - FILES_SHOWN} autres
        </button>
      )}
    </div>
  );
}

const Counts = ({ additions, deletions }: { additions: number; deletions: number }) => (
  <span className="ml-auto shrink-0 text-[12px] font-normal tabular-nums">
    <span className="text-success">+{additions}</span> <span className="text-danger">−{deletions}</span>
  </span>
);

const LINE = { add: 'bg-success/12', remove: 'bg-danger/12', same: '', place: 'text-ink-faint' };
const SIGN = { add: '+', remove: '−', same: ' ', place: '' };
const STATUS = { added: 'ajouté', removed: 'supprimé', renamed: 'renommé', modified: '' };

function FileRow({ file }: { file: ChangedFile }) {
  const [open, setOpen] = useState(false);
  const slash = file.path.lastIndexOf('/') + 1;
  return (
    <li>
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} title={file.from ? `${file.from} → ${file.path}` : file.path} className="flex w-full items-center gap-1.5 rounded-lg py-1.5 pr-1 text-left text-[13px] hover:bg-ink/[0.05]">
        <ChevronRight size={13} className={`shrink-0 text-ink-faint transition-transform ${open ? 'rotate-90' : ''}`} />
        <span className="min-w-0 truncate">
          {file.path.slice(slash)} <span className="text-ink-faint">{file.path.slice(0, slash)}</span>
        </span>
        {STATUS[file.status] && <span className="shrink-0 text-[12px] text-ink-faint">{STATUS[file.status]}</span>}
        <Counts additions={file.additions} deletions={file.deletions} />
      </button>
      {open &&
        (file.patch ? (
          <pre className="mb-2 overflow-x-auto rounded-xl bg-well py-2 text-[12px] leading-[1.55]">
            <code className="block w-max min-w-full">
              {patchLines(file.patch).map((l, i) => (
                <span key={i} className={`block px-3 whitespace-pre ${LINE[l.kind]}`}>
                  {SIGN[l.kind]}
                  {l.kind === 'place' ? l.text : ` ${l.text}`}
                </span>
              ))}
            </code>
          </pre>
        ) : (
          <p className="mb-2 px-5 text-[13px] text-ink-faint">Fichier binaire ou trop gros : GitHub n’en donne pas le détail.</p>
        ))}
    </li>
  );
}
