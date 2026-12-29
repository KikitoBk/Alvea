import { MAX_GITHUB_SIZE, MAX_ONLINE_SIZE, extensionOf, fileOf, formatBytes, thumbKey, thumbPath, upAxisOf, type AlvObject, type GitHubPlace, type Id } from '@alvea/model';
import { Download, Focus, Grid3x3, LoaderCircle, Maximize2, Paperclip, Share2, Upload, Workflow, X, BookOpen } from 'lucide-react';
import { Suspense, lazy, useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { useAccount } from '../data/account';
import { addFiles, typed, useBlob, useBlobUrl, useFileOnline, useFiles, useGitHubError } from '../data/files';
import { useFileChoice } from '../data/places';
import { createObject } from '../data/repo';
import { useDb, useObjectIndex, useObjectTypes, useRelationsOf } from '../data/hooks';
import type { ModelInfo, Viewer } from '../three/viewer';
import { useUi } from '../state/ui';
import { useGitHub } from './githubShared';
import { DiagramFigure, DiagramThumb, diagramText } from './Diagrams';
import { SectionTitle, TypeIcon } from './ui';

const DrawingThumb = lazy(() => import('./Drawings').then((m) => ({ default: m.DrawingThumb })));

type FileInfo = NonNullable<ReturnType<typeof fileOf>>;

/** The picture of a file on a card: the image itself in small, or the 3D model. Nothing until there is one. */
export function FileThumb({ object, className = '' }: { object: AlvObject; className?: string }) {
  const file = fileOf(object);
  if (object.typeId === 'type.diagram') return <DiagramThumb source={diagramText(object)} className={className} />;
  if (object.typeId === 'type.drawing')
    return (
      <Suspense fallback={null}>
        <DrawingThumb id={object.id} className={className} />
      </Suspense>
    );
  return <StoredThumb object={object} file={file} className={className} />;
}

function StoredThumb({ object, file, className }: { object: AlvObject; file: FileInfo | null; className: string }) {
  const design = object.typeId === 'type.design' || object.typeId === 'type.component';
  const pictured = file && (design || file.kind === 'image' || file.kind === 'model3d' || file.kind === 'epub');
  const { blob } = useBlob(object.spaceId, pictured ? thumbKey(file.hash) : null, { quiet: true, place: file?.stored ? { ...file.stored, path: thumbPath(file.hash) } : null });
  const url = useBlobUrl(blob);
  if (!url || !file) return null;
  return <img src={url} alt="" draggable={false} data-testid="file-thumb" className={`${file.kind !== 'model3d' && !design ? 'object-cover' : 'object-contain'} ${className}`} />;
}

/** A file, shown for what it is: image, sound, film, PDF, text or 3D model. */
export function FilePreview({ object, large = false }: { object: AlvObject; large?: boolean }) {
  const file = fileOf(object);
  if (!file || object.typeId === 'type.design' || object.typeId === 'type.component') return null;
  return <Preview key={file.hash} object={object} file={file} large={large} />;
}

function Preview({ object, file, large }: { object: AlvObject; file: FileInfo; large: boolean }) {
  const { blob, error } = useBlob(object.spaceId, file.hash, { place: file.stored });
  const openPage = useUi((s) => s.openPage);
  const showing = file.kind !== 'other';
  return (
    <section className={large ? 'px-[54px] pb-6 max-md:px-0' : 'px-5 pb-4'} data-testid="file-preview">
      {error ? (
        <p className="rounded-2xl bg-well p-4 text-[13px] text-ink-muted" role="alert">
          {error}
        </p>
      ) : !blob ? (
        <p className="flex items-center gap-2 rounded-2xl bg-well p-4 text-[13px] text-ink-muted">
          <LoaderCircle size={14} className="animate-spin" /> Ouverture de {file.name}…
        </p>
      ) : (
        showing && <Content object={object} blob={blob} file={file} large={large} />
      )}
      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px]">
        {blob && file.kind === 'epub' && <ShareFile blob={blob} name={file.name} />}
        {blob && <DownloadLink blob={blob} name={file.name} />}
        {!large && showing && file.kind !== 'epub' && (
          <button type="button" onClick={() => openPage(object.id)} className="inline-flex items-center gap-1.5 text-ink-muted hover:text-ink">
            <Maximize2 size={13} /> Voir en grand
          </button>
        )}
        <Whereabouts object={object} file={file} />
      </div>
    </section>
  );
}

function DownloadLink({ blob, name }: { blob: Blob; name: string }) {
  // Always saved, never opened: a page or a drawing from someone else must not run here.
  const url = useBlobUrl(blob);
  return (
    <a href={url ?? undefined} download={name} className="inline-flex items-center gap-1.5 text-ink-muted hover:text-ink">
      <Download size={13} /> Télécharger
    </a>
  );
}

/** Hands the file to another app of the device (a reading app, for a book), where the browser can. */
function ShareFile({ blob, name }: { blob: Blob; name: string }) {
  const file = new File([blob], name, { type: 'application/epub+zip' });
  if (typeof navigator.canShare !== 'function' || !navigator.canShare({ files: [file] })) return null;
  return (
    <button type="button" onClick={() => void navigator.share({ files: [file] }).catch(() => undefined)} className="inline-flex items-center gap-1.5 text-ink-muted hover:text-ink">
      <Share2 size={13} /> Ouvrir dans une autre appli
    </button>
  );
}

/** Says when a file is only here, and why. */
export function Whereabouts({ object, file }: { object: AlvObject; file: Pick<FileInfo, 'hash' | 'size' | 'stored'> }) {
  const signedIn = useAccount((s) => s.mode === 'account');
  const online = useFileOnline(object.spaceId, file.hash);
  const { noStorage } = useFiles();
  const token = useGitHub((s) => s.token);
  const { repository } = useFileChoice(object.spaceId, object.id);
  const githubError = useGitHubError(repository);
  if (file.stored) {
    const { owner, name, path } = file.stored;
    return (
      <a href={`https://github.com/${owner}/${name}/blob/HEAD/${path.split('/').map(encodeURIComponent).join('/')}`} target="_blank" rel="noreferrer" className="text-[12.5px] text-ink-faint hover:text-ink">
        Rangé dans {owner}/{name}
      </a>
    );
  }
  if (repository && online === false) {
    const why =
      file.size > MAX_GITHUB_SIZE
        ? 'Trop gros pour GitHub (100 Mo au plus) : seulement sur cet appareil.'
        : !token
          ? 'Seulement sur cet appareil : connecte GitHub pour l’envoyer dans le dépôt.'
          : (githubError ?? `Envoi vers ${String(repository.properties.repo)}…`);
    return <span className="text-[12.5px] text-ink-faint">{why}</span>;
  }
  if (!signedIn || online !== false) return null;
  const why =
    file.size > MAX_ONLINE_SIZE
      ? 'Trop gros pour être mis en ligne (50 Mo au plus) : seulement sur cet appareil.'
      : noStorage
        ? 'Seulement sur cet appareil : le stockage en ligne n’est pas encore activé.'
        : 'Pas encore envoyé : seulement sur cet appareil.';
  return <span className="text-[12.5px] text-ink-faint">{why}</span>;
}

function Content({ object, blob, file, large }: { object: AlvObject; blob: Blob; file: FileInfo; large: boolean }) {
  if (file.kind === 'model3d') return <ModelView object={object} blob={blob} file={file} large={large} />;
  if (file.kind === 'epub') return <BookButton object={object} />;
  if (file.kind === 'text') return <TextView blob={blob} large={large} />;
  if (file.kind === 'diagram') return <DiagramFile object={object} blob={blob} large={large} />;
  return <MediaView blob={blob} file={file} large={large} />;
}

function BookButton({ object }: { object: AlvObject }) {
  const read = useUi((s) => s.read);
  return (
    <div className="flex items-end gap-4">
      <FileThumb object={object} className="aspect-2/3 w-[116px] rounded-xl" />
      <button type="button" onClick={() => read(object.id)} className="btn-amber flex h-11 items-center gap-2 rounded-2xl px-5 font-semibold">
        <BookOpen size={17} /> {object.properties.position ? 'Reprendre la lecture' : 'Lire'}
      </button>
    </div>
  );
}

function MediaView({ blob, file, large }: { blob: Blob; file: FileInfo; large: boolean }) {
  const [safe, setSafe] = useState<Blob | null>(null);
  useEffect(() => setSafe(typed(blob, file.name, file.mime)), [blob, file.name, file.mime]);
  const url = useBlobUrl(safe);
  if (!url) return null;
  if (file.kind === 'image') return <img src={url} alt={file.name} className={`mx-auto rounded-2xl ${large ? 'max-h-[70vh]' : 'max-h-[320px]'} max-w-full`} />;
  if (file.kind === 'video') return <video src={url} controls className="max-h-[70vh] w-full rounded-2xl" />;
  if (file.kind === 'audio') return <audio src={url} controls className="w-full" />;
  return <iframe src={url} title={file.name} className={`w-full rounded-2xl bg-white ${large ? 'h-[75vh]' : 'h-[360px]'}`} />;
}

/** A .puml file: drawn, and turned into a diagram one can change here. */
function DiagramFile({ object, blob, large }: { object: AlvObject; blob: Blob; large: boolean }) {
  const db = useDb();
  const type = useObjectTypes().byKey.get('diagram');
  const openPage = useUi((s) => s.openPage);
  const [text, setText] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    void blob.slice(0, TEXT_SHOWN).text().then((t) => alive && setText(t));
    return () => {
      alive = false;
    };
  }, [blob]);
  if (text === null) return null;
  return (
    <>
      <DiagramFigure source={text} large={large} />
      {type && (
        <button
          type="button"
          onClick={() => void createObject(db, { spaceId: object.spaceId, type, title: object.title.replace(/\.\w+$/, ''), properties: { source: text } }).then(openPage)}
          className="mt-2 inline-flex items-center gap-1.5 rounded-lg text-[13px] text-amber-strong hover:underline"
        >
          <Workflow size={14} /> En faire un diagramme modifiable
        </button>
      )}
    </>
  );
}

const TEXT_SHOWN = 200_000;
function TextView({ blob, large }: { blob: Blob; large: boolean }) {
  const [text, setText] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    void blob
      .slice(0, TEXT_SHOWN)
      .text()
      .then((t) => alive && setText(t));
    return () => {
      alive = false;
    };
  }, [blob]);
  if (text === null) return null;
  return (
    <>
      <pre className={`overflow-auto rounded-2xl bg-well p-3.5 text-[12.5px] leading-[1.55] ${large ? 'max-h-[70vh]' : 'max-h-[300px]'}`}>
        <code>{text}</code>
      </pre>
      {blob.size > TEXT_SHOWN && <p className="mt-1 text-[12.5px] text-ink-faint">Seul le début est affiché : télécharge le fichier pour tout lire.</p>}
    </>
  );
}

const measure = (n: number) => n.toLocaleString('fr-FR', { maximumFractionDigits: n >= 100 ? 0 : n >= 10 ? 1 : 2 });

function ModelView({ object, blob, file, large }: { object: AlvObject; blob: Blob; file: FileInfo; large: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const viewer = useRef<Viewer | null>(null);
  const [info, setInfo] = useState<ModelInfo | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [wire, setWire] = useState(false);
  const theme = useUi((s) => s.theme);
  const up = object.properties.up === 'y' || object.properties.up === 'z' ? object.properties.up : upAxisOf(file.format);
  // Only the format counts: renaming the object must not load the model again.
  const name = `modele.${file.format || extensionOf(file.name)}`;

  useEffect(() => {
    const element = canvas.current;
    if (!element) return;
    const closing = new AbortController();
    setError(null);
    setInfo(null);
    import('../three/viewer')
      .then((m) => m.openViewer(element, blob, name, up, closing.signal))
      .then((v) => {
        if (closing.signal.aborted) return v.dispose();
        viewer.current = v;
        setInfo(v.info);
      })
      .catch((e: unknown) => {
        if (!closing.signal.aborted) setError(e instanceof Error ? e.message : String(e));
      });
    return () => {
      closing.abort();
      viewer.current?.dispose();
      viewer.current = null;
    };
  }, [blob, name, up, theme]);
  useEffect(() => viewer.current?.setWireframe(wire), [wire, info]);

  if (error)
    return (
      <p className="rounded-2xl bg-well p-4 text-[13px] text-ink-muted" role="alert">
        {error}
      </p>
    );
  return (
    <div>
      <div className={`relative overflow-hidden rounded-2xl bg-well ${large ? 'h-[68vh] max-md:h-[50vh]' : 'h-[270px]'}`} data-testid="model-viewer" data-ready={info !== null}>
        {/* A canvas keeps its 3D context for life: a new one for each opening. */}
        <canvas key={`${name}-${up}-${theme}`} ref={canvas} className="absolute inset-0 h-full w-full cursor-grab touch-none active:cursor-grabbing" aria-label={`Modèle 3D ${object.title}`} />
        {!info && (
          <p className="absolute inset-0 flex items-center justify-center gap-2 text-[13px] text-ink-muted">
            <LoaderCircle size={14} className="animate-spin" /> Ouverture du modèle…
          </p>
        )}
        {info && (
          <div className="absolute right-2 bottom-2 flex gap-1.5">
            <ToolButton label="Recentrer" onClick={() => viewer.current?.recenter()}>
              <Focus size={15} />
            </ToolButton>
            <ToolButton label="Fil de fer" pressed={wire} onClick={() => setWire(!wire)}>
              <Grid3x3 size={15} />
            </ToolButton>
          </div>
        )}
      </div>
      {info && (
        <p className="mt-1.5 text-[12.5px] text-ink-faint tabular-nums" data-testid="model-info">
          {measure(info.size.x)} × {measure(info.size.y)} × {measure(info.size.z)}
          {info.unit ? ` ${info.unit}` : ''}
          {info.triangles > 0 && `, ${info.triangles.toLocaleString('fr-FR')} triangles`}
        </p>
      )}
    </div>
  );
}

function ToolButton({ label, pressed, onClick, children }: { label: string; pressed?: boolean; onClick(): void; children: ReactNode }) {
  return (
    <button type="button" aria-label={label} title={label} aria-pressed={pressed} onClick={onClick} className={`glass-strong grid size-9 place-items-center rounded-xl transition-colors ${pressed ? 'text-amber' : 'text-ink-muted hover:text-ink'}`}>
      {children}
    </button>
  );
}

// ---------------------------------------------------------------------------
// Adding

/** Opens the device's file picker. */
export function pickFiles(onPick: (files: File[]) => void) {
  const input = document.createElement('input');
  input.type = 'file';
  input.multiple = true;
  input.onchange = () => onPick([...(input.files ?? [])]);
  input.click();
}

export function useAddFiles() {
  const db = useDb();
  const types = useObjectTypes().byKey;
  return useCallback((files: readonly File[], where: { spaceId: Id; attachTo?: Id; stored?: GitHubPlace }) => addFiles(db, files, { ...where, types }), [db, types]);
}

/** Files attached to an object, and the way to attach more. */
export function AttachedFiles({ object }: { object: AlvObject }) {
  const add = useAddFiles();
  const select = useUi((s) => s.select);
  const types = useObjectTypes().byId;
  const relations = useRelationsOf(object.id);
  const index = useObjectIndex();
  const files = relations
    .filter((r) => r.toId === object.id && r.typeId === 'relation.belongs_to')
    .map((r) => index.get(r.fromId))
    .filter((o): o is AlvObject => o !== undefined && o.typeId !== 'type.component' && fileOf(o) !== null);
  return (
    <section className="px-5 pt-1 pb-4" data-testid="attached-files">
      <SectionTitle icon={<Paperclip size={13} />}>Fichiers</SectionTitle>
      {files.length > 0 && (
        <ul className="mb-2 grid grid-cols-2 gap-2">
          {files.map((f) => {
            const file = fileOf(f)!;
            const type = types.get(f.typeId);
            return (
              <li key={f.id}>
                <button type="button" onClick={() => select(f.id)} className="glass-lite block w-full overflow-hidden rounded-xl text-left transition-colors hover:!border-(--card-hover-border)">
                  <span className="grid h-20 place-items-center bg-well text-ink-faint">
                    <span className="col-start-1 row-start-1">
                      <TypeIcon name={type?.icon ?? 'file'} size={20} />
                    </span>
                    <FileThumb object={f} className="col-start-1 row-start-1 h-20 w-full" />
                  </span>
                  <span className="block px-2.5 py-2">
                    <span className="block truncate text-[13px] font-medium">{f.title}</span>
                    <span className="block text-[12px] text-ink-faint">{[file.format.toUpperCase(), formatBytes(file.size)].filter(Boolean).join(', ')}</span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
      <button
        type="button"
        onClick={() => pickFiles((list) => void add(list, { spaceId: object.spaceId, attachTo: object.id }))}
        className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-ink-faint transition-colors hover:bg-ink/[0.05] hover:text-amber-strong"
      >
        <Paperclip size={13} /> Joindre un fichier
      </button>
    </section>
  );
}

const hasFiles = (e: DragEvent) => e.dataTransfer?.types.includes('Files') ?? false;

/**
 * Files dropped or pasted anywhere: attached to the object whose panel or page
 * is under them, else added to the alvéole. The canvas takes its own drops,
 * to put them where they fall.
 */
export function FileDrop({ spaceId, insideId }: { spaceId: Id | null; /** The alvéole one is in, in that one. */ insideId?: Id }) {
  const add = useAddFiles();
  const select = useUi((s) => s.select);
  const { adding, error } = useFiles();
  const [over, setOver] = useState<'object' | 'space' | null>(null);

  useEffect(() => {
    let leaving: ReturnType<typeof setTimeout> | undefined;
    const targetOf = (e: Event) => (e.target instanceof Element ? e.target.closest<HTMLElement>('[data-drop-object]') : null);
    const put = (files: File[], target: HTMLElement | null) => {
      const attachTo = target?.dataset.dropObject;
      const space = target?.dataset.dropSpace ?? spaceId;
      if (!space || files.length === 0) return;
      void add(files, { spaceId: space, attachTo: attachTo ?? insideId }).then((ids) => {
        if (!attachTo && ids.length === 1) select(ids[0]!);
      });
    };
    const onOver = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault(); // or the browser would open the file instead of the app
      clearTimeout(leaving);
      setOver(targetOf(e) ? 'object' : 'space');
      // No event says for sure that the pointer left the window: silence does.
      leaving = setTimeout(() => setOver(null), 200);
    };
    const onDrop = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      const handled = e.defaultPrevented;
      e.preventDefault();
      clearTimeout(leaving);
      setOver(null);
      if (!handled) put([...(e.dataTransfer?.files ?? [])], targetOf(e));
    };
    const onPaste = (e: ClipboardEvent) => {
      const files = [...(e.clipboardData?.files ?? [])];
      const writing = e.target instanceof Element && e.target.closest('input, textarea, [contenteditable="true"]');
      if (files.length === 0 || writing) return;
      e.preventDefault();
      put(files, null);
    };
    window.addEventListener('dragover', onOver);
    window.addEventListener('drop', onDrop);
    window.addEventListener('paste', onPaste);
    return () => {
      clearTimeout(leaving);
      window.removeEventListener('dragover', onOver);
      window.removeEventListener('drop', onDrop);
      window.removeEventListener('paste', onPaste);
    };
  }, [add, select, spaceId, insideId]);

  return (
    <>
      {over && (
        <div className="pointer-events-none fixed inset-3 z-50 grid place-items-center rounded-[26px] border-2 border-dashed border-amber/70" data-testid="drop-hint">
          <p className="glass-strong flex items-center gap-2.5 rounded-2xl px-5 py-3.5 font-semibold">
            <Upload size={18} className="text-amber" /> {over === 'object' ? 'Déposer pour joindre à cet objet' : 'Déposer pour ajouter à l’alvéole'}
          </p>
        </div>
      )}
      {(adding > 0 || error) && (
        <div className="glass-strong fixed bottom-4 left-1/2 z-50 flex max-w-[calc(100vw-32px)] -translate-x-1/2 items-center gap-3 rounded-2xl px-4 py-3 text-[13.5px] max-md:bottom-[100px]" role={error ? 'alert' : 'status'}>
          {adding > 0 ? (
            <>
              <LoaderCircle size={15} className="animate-spin" /> {adding > 1 ? `Ajout de ${adding} fichiers…` : 'Ajout du fichier…'}
            </>
          ) : (
            <>
              {error}
              <button type="button" aria-label="Fermer" onClick={() => useFiles.setState({ error: null })} className="rounded-full p-1 text-ink-muted hover:text-ink">
                <X size={14} />
              </button>
            </>
          )}
        </div>
      )}
    </>
  );
}

