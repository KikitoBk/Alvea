import { formatBytes, sinceBackup, type Id, type SpaceDiff } from '@alvea/model';
import { Download, FileArchive, Upload } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { say } from '../data/acts';
import { useAccount } from '../data/account';
import { download, filesWeight, makeArchive, openBackup, restore, type Made, type OpenedBackup, type Progress } from '../data/backup';
import { useDb, useSpaces } from '../data/hooks';
import { lastBackup } from '../data/lastBackup';
import { useUi } from '../state/ui';
import { Dialog } from './Dialog';
import { Hexagon } from './ui';

const MAIN = 'btn-amber flex h-11 w-full items-center justify-center gap-2 rounded-xl font-semibold disabled:opacity-50';
const some = (n: number, one: string, many: string) => `${n} ${n > 1 ? many : one}`;
const reason = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** All of it in one file, and back (decision 0034). */
export default function BackupDialog() {
  const close = () => useUi.getState().setBackupOpen(false);
  const [part, setPart] = useState<'save' | 'restore'>('save');
  const [busy, setBusy] = useState(false);
  return (
    <Dialog title="Sauvegarde" onClose={close} busy={busy}>
      <div role="tablist" aria-label="Sauvegarde" className="mb-5 grid grid-cols-2 gap-1 rounded-2xl bg-well p-1">
        {(['save', 'restore'] as const).map((p) => (
          <button key={p} type="button" role="tab" aria-selected={part === p} disabled={busy} onClick={() => setPart(p)} className={`h-10 rounded-xl font-semibold transition-colors ${part === p ? 'ui-active' : 'text-ink-muted hover:text-ink'}`}>
            {p === 'save' ? 'Sauvegarder' : 'Restaurer'}
          </button>
        ))}
      </div>
      {part === 'save' ? <Save onBusy={setBusy} /> : <Restore onBusy={setBusy} onDone={close} />}
    </Dialog>
  );
}

function Bar({ progress }: { progress: Progress }) {
  return (
    <div className="mt-4" role="status">
      <div className="h-2 overflow-hidden rounded-full bg-well">
        <div className="h-full rounded-full bg-amber transition-[width]" style={{ width: `${Math.max(4, Math.round(progress.part * 100))}%` }} />
      </div>
      <p className="mt-2 truncate text-[13.5px] text-ink-muted">{progress.text}</p>
    </div>
  );
}

function Check({ checked, onChange, children, hint }: { checked: boolean; onChange(on: boolean): void; children: React.ReactNode; hint?: string }) {
  return (
    <label className="flex cursor-pointer items-center gap-3 rounded-xl px-2 py-2 hover:bg-ink/[0.05]">
      <input type="checkbox" className="size-4 shrink-0 accent-amber" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span className="flex min-w-0 flex-1 items-center gap-2.5">{children}</span>
      {hint && <span className="shrink-0 text-right text-[13px] text-ink-faint">{hint}</span>}
    </label>
  );
}

const toggled = (set: ReadonlySet<Id>, id: Id, on: boolean) => {
  const next = new Set(set);
  if (on) next.add(id);
  else next.delete(id);
  return next;
};

function Save({ onBusy }: { onBusy(busy: boolean): void }) {
  const db = useDb();
  const spaces = useSpaces();
  const [out, setOut] = useState<ReadonlySet<Id>>(new Set());
  const chosen = useMemo(() => new Set(spaces.filter((s) => !out.has(s.id)).map((s) => s.id)), [spaces, out]);
  const [files, setFiles] = useState(true);
  const [weight, setWeight] = useState<{ count: number; bytes: number } | null>(null);
  const [progress, setProgress] = useState<Progress | null>(null);
  const [made, setMade] = useState<Made | null>(null);
  const [error, setError] = useState<string | null>(null);
  const last = useMemo(lastBackup, [made]);

  useEffect(() => {
    let alive = true;
    void filesWeight(db, chosen).then((w) => alive && setWeight(w));
    return () => void (alive = false);
  }, [db, chosen]);

  const save = async () => {
    setError(null);
    setMade(null);
    onBusy(true);
    try {
      const archive = await makeArchive(db, chosen, files, setProgress);
      download(archive);
      setMade(archive);
    } catch (e: unknown) {
      setError(`La sauvegarde n’a pas pu être faite : ${reason(e)}`);
    } finally {
      setProgress(null);
      onBusy(false);
    }
  };

  return (
    <div>
      <p className="mb-3 text-ink-muted">Un fichier .zip avec tout ce que contiennent tes alvéoles. Garde-le ailleurs que sur cet appareil : un disque, une clé, un autre cloud.</p>
      {spaces.length > 1 && (
        <div className="-mx-2 mb-1 max-h-[30vh] overflow-y-auto" role="group" aria-label="Alvéoles à sauvegarder">
          {spaces.map((s) => (
            <Check key={s.id} checked={chosen.has(s.id)} onChange={(on) => setOut(toggled(out, s.id, !on))}>
              <Hexagon size={22}>{s.icon}</Hexagon>
              <span className="truncate font-medium">{s.name}</span>
            </Check>
          ))}
        </div>
      )}
      {weight !== null && weight.count > 0 && (
        <div className="-mx-2 border-t border-line pt-1">
          <Check checked={files} onChange={setFiles} hint={`${some(weight.count, 'fichier', 'fichiers')}, ${formatBytes(weight.bytes)}`}>
            <span className="font-medium">Avec les fichiers</span>
          </Check>
        </div>
      )}
      {progress ? (
        <Bar progress={progress} />
      ) : (
        <button type="button" disabled={chosen.size === 0} onClick={() => void save()} className={`${MAIN} mt-4`}>
          <Download size={17} /> Télécharger la sauvegarde
        </button>
      )}
      {made ? (
        <div role="status" className="mt-4 rounded-2xl bg-well p-4 text-[14px]">
          <p className="font-semibold">
            {made.name} <span className="font-normal text-ink-muted">({formatBytes(made.blob.size)})</span>
          </p>
          <p className="mt-0.5 text-ink-muted">
            {some(made.objects, 'élément', 'éléments')}
            {made.files > 0 && ` et ${some(made.files, 'fichier', 'fichiers')}`}. Il est dans les téléchargements de cet appareil.
          </p>
          {made.missing.length > 0 && (
            <p className="mt-2 text-warning">
              {made.missing.length > 1 ? `${made.missing.length} fichiers n’y sont pas` : 'Un fichier n’y est pas'}, faute d’être sur cet appareil ou en ligne : {made.missing.slice(0, 5).join(', ')}
              {made.missing.length > 5 && '…'}
            </p>
          )}
        </div>
      ) : (
        <p className="mt-3 text-center text-[13.5px] text-ink-faint">Dernière sauvegarde depuis cet appareil : {sinceBackup(last, new Date())}.</p>
      )}
      {error && <p role="alert" className="mt-3 text-danger">{error}</p>}
    </div>
  );
}

/** What it would bring back, in words. */
function whatFor(d: SpaceDiff, back: boolean): string {
  if (!d.here) return `${some(d.total, 'élément', 'éléments')}, plus ici`;
  const parts = [
    d.missing > 0 && some(d.missing, 'disparu', 'disparus'),
    d.trashed > 0 && `${d.trashed} à la corbeille`,
    d.views > 0 && some(d.views, 'vue supprimée', 'vues supprimées'),
    back && d.changed > 0 && some(d.changed, 'modifié depuis', 'modifiés depuis'),
  ].filter(Boolean);
  return parts.length > 0 ? parts.join(', ') : back ? 'rien n’a changé' : 'rien ne manque';
}
const useful = (d: SpaceDiff, back: boolean) => !d.here || d.missing + d.trashed + d.views > 0 || (back && d.changed > 0);

function Restore({ onBusy, onDone }: { onBusy(busy: boolean): void; onDone(): void }) {
  const db = useDb();
  const goToSpace = useUi((s) => s.goToSpace);
  const mode = useAccount((s) => s.mode);
  const input = useRef<HTMLInputElement>(null);
  const [opened, setOpened] = useState<OpenedBackup | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [back, setBack] = useState(false);
  const [out, setOut] = useState<ReadonlySet<Id>>(new Set());
  const [progress, setProgress] = useState<Progress | null>(null);
  const [over, setOver] = useState(false);
  /** Signed in, and the first sync still to come: what is missing here may be on its way. */
  const arriving = mode !== 'local' && mode !== 'disabled' && !db.currentStatus.hasSynced;

  const read = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    setOpened(null);
    try {
      const o = await openBackup(db, file);
      if (o.spaces.length === 0) throw new Error('Cette sauvegarde ne contient aucune alvéole.');
      setOut(new Set(arriving ? o.spaces.filter((d) => !d.here).map((d) => d.id) : []));
      setOpened(o);
    } catch (e: unknown) {
      setError(reason(e));
    }
  };

  if (!opened)
    return (
      <div>
        <p className="mb-4 text-ink-muted">Rien n’est effacé : ce que tu as fait depuis la sauvegarde reste.</p>
        <button
          type="button"
          onClick={() => input.current?.click()}
          onDragOver={(e) => {
            e.preventDefault();
            e.stopPropagation();
            setOver(true);
          }}
          onDragLeave={() => setOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            e.stopPropagation();
            setOver(false);
            void read(e.dataTransfer.files[0]);
          }}
          className={`flex w-full flex-col items-center gap-2 rounded-2xl border border-dashed px-4 py-9 transition-colors ${over ? 'border-amber bg-amber/10' : 'border-ink/25 hover:bg-ink/[0.05]'}`}
        >
          <FileArchive size={26} className="text-amber" />
          <span className="font-semibold">Choisir la sauvegarde</span>
          <span className="text-[13.5px] text-ink-muted">Le fichier .zip, tel quel</span>
        </button>
        <input ref={input} type="file" accept=".zip,application/zip" hidden data-testid="backup-file" onChange={(e) => void read(e.target.files?.[0]).then(() => (e.target.value = ''))} />
        {error && <p role="alert" className="mt-3 text-danger">{error}</p>}
      </div>
    );

  const chosen = new Set(opened.spaces.filter((d) => !out.has(d.id) && useful(d, back)).map((d) => d.id));
  const absent = opened.spaces.some((d) => !d.here);
  const run = async () => {
    setError(null);
    onBusy(true);
    try {
      const done = await restore(db, opened, chosen, back, setProgress);
      onBusy(false);
      onDone();
      if (done.spaces.length === 1) goToSpace(done.spaces[0]!);
      say(done.objects > 0 ? `${some(done.objects, 'élément est de retour', 'éléments sont de retour')}.` : 'C’est restauré.', done.spaces.length === 0 ? 'undo' : null);
    } catch (e: unknown) {
      setError(`La restauration s’est arrêtée : ${reason(e)} Tu peux la relancer, ce qui est déjà revenu ne sera pas doublé.`);
      onBusy(false);
      setProgress(null);
    }
  };
  const at = new Date(opened.backup.at);

  return (
    <div>
      <p className="mb-3 text-ink-muted">
        Sauvegarde du {Number.isNaN(at.getTime()) ? 'jour inconnu' : at.toLocaleString('fr', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' })}
        {opened.files > 0 ? `, avec ${some(opened.files, 'fichier', 'fichiers')}` : ', sans fichiers'}.
      </p>
      <div role="radiogroup" aria-label="Que restaurer" className="mb-3 grid gap-2">
        {[
          { value: false, title: 'Récupérer ce qui manque', text: 'Ce qui a disparu ou est à la corbeille. Le reste n’est pas touché.' },
          { value: true, title: 'Revenir à cette version', text: 'En plus, ce qui a changé redevient comme avant.' },
        ].map((o) => (
          <button key={o.title} type="button" role="radio" aria-checked={back === o.value} disabled={progress !== null} onClick={() => setBack(o.value)} className={`rounded-2xl px-4 py-3 text-left ring-1 transition-colors ring-inset ${back === o.value ? 'bg-amber/12 ring-2 ring-amber' : 'ring-line hover:bg-ink/[0.05]'}`}>
            <span className="block font-semibold">{o.title}</span>
            <span className="block text-[13.5px] text-ink-muted">{o.text}</span>
          </button>
        ))}
      </div>
      <div className="-mx-2 max-h-[28vh] overflow-y-auto" role="group" aria-label="Alvéoles à restaurer">
        {opened.spaces.map((d) => (
          <div key={d.id} className={useful(d, back) ? '' : 'pointer-events-none opacity-55'}>
            <Check checked={chosen.has(d.id)} onChange={(on) => setOut(toggled(out, d.id, !on))} hint={whatFor(d, back)}>
              <Hexagon size={22}>{d.icon}</Hexagon>
              <span className="truncate font-medium">{d.name}</span>
            </Check>
          </div>
        ))}
      </div>
      {absent && (
        <p className="mt-2 text-[13.5px] text-ink-muted">
          {arriving ? 'La synchro n’a pas encore fini : une alvéole qui n’est « plus ici » arrive peut-être. Attends-la avant de la restaurer, sinon elle sera en double.' : 'Une alvéole qui n’est plus ici revient entière, dans une nouvelle alvéole à toi. Réinvite les autres si vous étiez plusieurs.'}
        </p>
      )}
      {progress ? (
        <Bar progress={progress} />
      ) : (
        <button type="button" disabled={chosen.size === 0} onClick={() => void run()} className={`${MAIN} mt-4`}>
          <Upload size={17} /> {chosen.size === 0 ? 'Rien à restaurer' : 'Restaurer'}
        </button>
      )}
      {error && <p role="alert" className="mt-3 text-danger">{error}</p>}
    </div>
  );
}
