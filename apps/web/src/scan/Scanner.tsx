import { ALL, turnedOnce, withCorner, type Quad, type ScanLook } from '@alvea/model/scan';
import { ArrowLeft, BookOpen, Camera, Images, LoaderCircle, RotateCw, ScanLine, Scan as Frame } from 'lucide-react';
import { useCallback, useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { ROUND } from '../notebook/stage';
import { Scan } from './scanner';
import { useCamera } from './useCamera';

/** What to do for each of the five: the reflection has to go elsewhere, the page stays whole. */
const MOVES = ['Cadre la page bien en face.', 'Décale le téléphone vers la gauche.', 'Maintenant vers la droite.', 'Un peu vers le haut.', 'Et un peu vers le bas.'];
const MANY = MOVES.length;
const LOOKS: { look: ScanLook; name: string; title: string }[] = [
  { look: 'page', name: 'Page', title: 'Papier blanc, lumière égale' },
  { look: 'photo', name: 'Photo', title: 'Couleurs gardées, contraste réglé' },
  { look: 'raw', name: 'Telle quelle', title: 'Redressée, rien d’autre' },
];
const CORNERS = ['en haut à gauche', 'en haut à droite', 'en bas à droite', 'en bas à gauche'];

/** Of a book, one scans several pages: what one asked for the last goes for the next. */
let curvedLast = false;

type Step =
  | { at: 'shoot' }
  | { at: 'corners'; url: string; width: number; height: number; quad: Quad; sure: boolean; many: boolean }
  | { at: 'done'; from: Extract<Step, { at: 'corners' }>; quad: Quad; look: ScanLook; curved: boolean; before: string; after: string; file: Blob; written: boolean; ratio: number; used: number; of: number };

/**
 * A paper page made into a picture (decision 0054): the photo, its corners,
 * what comes of it. All of it is on the device. `onDone` gets a picture like
 * any other, and whether it has words on it.
 */
export default function Scanner({ onDone, onClose }: { onDone(picture: File, written: boolean): Promise<void>; onClose(): void }) {
  const scan = useRef<Scan | null>(null);
  const [step, setStep] = useState<Step>({ at: 'shoot' });
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const urls = useRef<string[]>([]);
  const count = useRef(0);
  const urlOf = (blob: Blob) => {
    const url = URL.createObjectURL(blob);
    urls.current.push(url);
    return url;
  };

  useEffect(() => {
    const mine = (scan.current = new Scan());
    return () => {
      mine.close();
      scan.current = null;
      for (const url of urls.current.splice(0)) URL.revokeObjectURL(url);
    };
  }, []);

  /** One thing at a time; what fails says so, and one is where one was. */
  const doing = async (what: string, how: () => Promise<void>, sorry: string) => {
    setBusy(what);
    setError(null);
    try {
      await how();
    } catch {
      setError(sorry);
    } finally {
      setBusy(null);
    }
  };
  const open = (photos: Blob[]) =>
    doing(
      'Recherche de la page…',
      async () => {
        count.current = photos.length;
        const seen = await scan.current!.open(photos);
        setStep({ at: 'corners', url: urlOf(photos[0]!), many: photos.length > 1, ...seen });
      },
      'Cette photo n’a pas pu être lue.',
    );
  const make = (from: Extract<Step, { at: 'corners' }>, quad: Quad, look: ScanLook | null, curved: boolean) =>
    doing(
      curved ? 'La page est aplatie, un peu plus lentement la première fois…' : from.many ? 'Les photos sont posées l’une sur l’autre…' : 'La page est redressée…',
      async () => {
        curvedLast = false;
        const made = await scan.current!.make(quad, look, curved, (done, of) => setBusy(`Les photos sont posées l’une sur l’autre… ${Math.round((100 * done) / of)} %`));
        curvedLast = curved;
        setStep({ at: 'done', from: { ...from, quad }, quad, look: made.look, curved, before: urlOf(made.before), after: urlOf(made.after), file: made.after, written: made.written, ratio: made.ratio, used: made.used, of: count.current });
      },
      !navigator.onLine && (curved || from.many) ? `Il faut être en ligne une première fois pour ${curved ? 'aplatir une page' : 'réunir plusieurs photos'}.` : `La page n’a pas pu être ${curved ? 'aplatie' : 'redressée'}.`,
    );

  const back = () => {
    setError(null);
    if (step.at === 'done') setStep(step.from);
    else if (step.at === 'corners') setStep({ at: 'shoot' });
    else onClose();
  };
  const last = useRef(back);
  last.current = back;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      last.current();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);

  return createPortal(
    <div role="dialog" aria-modal aria-label="Scanner une page" data-testid="scanner" className="reader fixed inset-0 z-[60] flex flex-col gap-3 px-3 pt-3 pb-4">
      <header className="flex items-center gap-2">
        <div className="liquid liquid-dense flex items-center rounded-full p-1">
          <button type="button" onClick={back} aria-label={step.at === 'shoot' ? 'Fermer' : 'Revenir'} autoFocus className={ROUND}>
            <ArrowLeft size={19} />
          </button>
          <p className="font-display pr-4 text-[16px] font-bold">{step.at === 'shoot' ? 'Scanner' : step.at === 'corners' ? 'Les coins de la page' : 'Résultat'}</p>
        </div>
      </header>
      {step.at === 'shoot' && <Shoot onPhotos={(photos) => void open(photos)} live={(frame) => scan.current?.live(frame) ?? Promise.resolve(null)} warm={() => scan.current?.warm() ?? Promise.resolve()} busy={busy !== null} />}
      {step.at === 'corners' && <Corners key={step.url} {...step} busy={busy !== null} onQuad={(quad) => setStep({ ...step, quad })} onNext={() => void make(step, step.quad, null, curvedLast)} />}
      {step.at === 'done' && (
        <Done
          {...step}
          busy={busy !== null}
          onLook={(look) => void make(step.from, step.quad, look, step.curved)}
          onCurved={() => void make(step.from, step.quad, step.look, !step.curved)}
          onTurn={() => void make(step.from, turnedOnce(step.quad), step.look, step.curved)}
          onKeep={() => void doing('La page est posée…', () => onDone(new File([step.file], 'Page scannée.jpg', { type: 'image/jpeg' }), step.written), 'La page n’a pas pu être enregistrée.')}
        />
      )}
      {(busy || error) && (
        <p role={error ? 'alert' : 'status'} className={`liquid liquid-dense pointer-events-none absolute bottom-22 left-1/2 flex w-max max-w-[calc(100%-1.5rem)] -translate-x-1/2 items-center gap-2 rounded-full px-4 py-2.5 font-medium ${error ? 'text-danger' : ''}`}>
          {!error && <LoaderCircle size={16} className="shrink-0 animate-spin" />} {error ?? busy}
        </p>
      )}
    </div>,
    document.body,
  );
}

const PRIMARY = 'btn-amber flex h-13 items-center justify-center gap-2 rounded-full px-6 font-semibold disabled:opacity-50';
const QUIET = 'liquid liquid-dense flex h-13 items-center justify-center gap-2 rounded-full px-4 font-medium text-ink-muted hover:text-ink disabled:opacity-50';

/** As large as there is room for, with the shape of what is shown. */
function Room({ ratio, children }: { ratio: number; children: ReactNode }) {
  return (
    <div className="grid min-h-0 w-full flex-1 place-items-center [container-type:size]">
      <div className="relative" style={{ width: `min(100cqw, ${100 * ratio}cqh)`, aspectRatio: String(ratio) }}>
        {children}
      </div>
    </div>
  );
}
const Around = ({ quad }: { quad: Quad }) => (
  // Twice: it has to show on a dark table and on a white one.
  <svg viewBox="0 0 1 1" preserveAspectRatio="none" aria-hidden className="pointer-events-none absolute inset-0 size-full overflow-visible">
    {['fill-none stroke-bg', 'fill-amber/10 stroke-amber'].map((look, i) => (
      <polygon key={look} points={quad.map((p) => `${p.x},${p.y}`).join(' ')} className={look} strokeWidth={i ? 2.5 : 6} strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
    ))}
  </svg>
);

// ---------------------------------------------------------------------------
// The photo

function Shoot({ onPhotos, live, warm, busy }: { onPhotos(photos: Blob[]): void; live(frame: ImageBitmap): Promise<Quad | null>; warm(): Promise<unknown>; busy: boolean }) {
  const [many, setMany] = useState(false);
  const [taken, setTaken] = useState<Blob[]>([]);
  const [away, setAway] = useState(false);
  const camera = useCamera();
  const files = useRef<HTMLInputElement>(null);
  const phone = useRef<HTMLInputElement>(null);
  const [seen, setSeen] = useState<Quad | null>(null);
  const on = camera.state === 'on';

  // The page is followed as one moves: one sees that it is found before taking anything.
  const follow = useRef(live);
  follow.current = live;
  useEffect(() => {
    if (!on) return setSeen(null);
    let going = true;
    void (async () => {
      while (going) {
        const video = camera.video.current;
        if (video && video.videoWidth > 0 && document.visibilityState === 'visible') {
          const k = 320 / Math.max(video.videoWidth, video.videoHeight);
          const frame = await createImageBitmap(video, { resizeWidth: Math.round(video.videoWidth * k), resizeHeight: Math.round(video.videoHeight * k) }).catch(() => null);
          const quad = frame && (await follow.current(frame).catch(() => null));
          if (going) setSeen(quad);
        }
        await new Promise((done) => setTimeout(done, 140));
      }
    })();
    return () => {
      going = false;
    };
  }, [on, camera.video]);

  const several = (yes: boolean) => {
    setMany(yes);
    setTaken([]);
    setAway(false);
    // What lays them together comes while one takes them.
    if (yes) void warm().catch(() => setAway(true));
  };
  const add = (photos: Blob[]) => {
    if (photos.length === 0) return;
    if (!many) return onPhotos([photos[0]!]);
    const all = [...taken, ...photos].slice(0, MANY);
    setTaken(all);
    if (all.length === MANY || photos.length > 1) onPhotos(all);
  };
  const shoot = async () => {
    const photo = await camera.take();
    if (photo) add([photo]);
  };
  const left = MANY - taken.length;
  return (
    <>
      <div className="flex min-h-0 flex-1 flex-col items-center gap-3">
        <div role="group" aria-label="Combien de photos" className="liquid liquid-dense flex rounded-full p-1">
          {[false, true].map((yes) => (
            <button key={String(yes)} type="button" aria-pressed={many === yes} onClick={() => several(yes)} className={`h-11 rounded-full px-4 font-medium transition-colors ${many === yes ? 'ui-active' : 'text-ink-muted hover:text-ink'}`}>
              {yes ? 'Sans reflets, 5 photos' : 'Une photo'}
            </button>
          ))}
        </div>
        {on || camera.state === 'asking' ? (
          <Room ratio={camera.ratio}>
            <video ref={camera.video} autoPlay muted playsInline className="absolute inset-0 size-full rounded-[22px] bg-well object-cover" />
            {seen && <Around quad={seen} />}
          </Room>
        ) : (
          <div className="flex min-h-0 max-w-sm flex-1 flex-col items-center justify-center gap-4 text-center">
            <ScanLine size={42} className="text-amber" />
            <p className="text-[17px] font-medium text-balance">{many ? 'Prends la même page cinq fois, en te décalant un peu à chaque fois : le reflet change de place, et disparaît.' : 'Prends la page en photo, ou choisis une photo que tu as déjà. Alvéa trouve ses bords et la redresse.'}</p>
            {camera.state === 'refused' && <p className="text-ink-muted">L’appareil photo n’est pas autorisé pour Alvéa. Tu peux choisir une photo.</p>}
          </div>
        )}
        {many && (
          <div className="text-center" aria-live="polite">
            <p className="font-medium">{on ? (busy ? '' : MOVES[taken.length]) : taken.length > 0 && left > 0 ? `Encore ${left} photo${left > 1 ? 's' : ''}` : ''}</p>
            <div className="mt-2 flex justify-center gap-1.5" role="img" aria-label={`${taken.length} photo${taken.length > 1 ? 's' : ''} sur ${MANY}`}>
              {MOVES.map((_, i) => (
                <span key={i} className={`size-2.5 rounded-full ${i < taken.length ? 'bg-amber' : 'bg-ink/20'}`} />
              ))}
            </div>
            {away && <p className="mt-2 text-danger">Il faut être en ligne une première fois pour réunir plusieurs photos.</p>}
          </div>
        )}
      </div>
      <div className="flex items-center justify-center gap-2.5">
        <button type="button" disabled={busy} onClick={() => files.current?.click()} className={on ? QUIET : PRIMARY}>
          <Images size={18} /> {many ? 'Choisir des photos' : 'Choisir une photo'}
        </button>
        {on ? (
          <button type="button" onClick={() => void shoot()} disabled={busy || camera.taking} aria-label={many ? `Prendre la photo ${taken.length + 1} sur ${MANY}` : 'Prendre la photo'} className="btn-amber grid size-18 shrink-0 place-items-center rounded-full disabled:opacity-60">
            {camera.taking ? <LoaderCircle size={26} className="animate-spin" /> : <Camera size={28} />}
          </button>
        ) : (
          <button type="button" disabled={busy} onClick={() => (camera.state === 'off' ? camera.start() : phone.current?.click())} className={QUIET}>
            <Camera size={18} /> {camera.state === 'off' ? 'Utiliser la caméra' : 'Prendre en photo'}
          </button>
        )}
        {many && taken.length >= 3 && taken.length < MANY && (
          <button type="button" disabled={busy} onClick={() => onPhotos(taken)} className={QUIET}>
            Ça suffit
          </button>
        )}
      </div>
      <input ref={files} type="file" accept="image/*" multiple={many} hidden aria-label="Choisir" onChange={(e) => (add([...(e.target.files ?? [])]), (e.target.value = ''))} />
      <input ref={phone} type="file" accept="image/*" capture="environment" hidden aria-label="Prendre" onChange={(e) => (add([...(e.target.files ?? [])]), (e.target.value = ''))} />
    </>
  );
}

// ---------------------------------------------------------------------------
// Its corners

function Corners({ url, width, height, quad, sure, many, busy, onQuad, onNext }: { url: string; width: number; height: number; quad: Quad; sure: boolean; many: boolean; busy: boolean; onQuad(quad: Quad): void; onNext(): void }) {
  const box = useRef<HTMLDivElement>(null);
  const [held, setHeld] = useState<number | null>(null);
  const grip = useRef({ x: 0, y: 0 });
  const at = (e: ReactPointerEvent) => {
    const r = box.current!.getBoundingClientRect();
    return { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height };
  };
  const nudge = (i: number) => (e: ReactKeyboardEvent) => {
    const by = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (!by) return;
    e.preventDefault();
    const step = e.shiftKey ? 0.02 : 0.003;
    onQuad(withCorner(quad, i, { x: quad[i]!.x + by[0]! * step, y: quad[i]!.y + by[1]! * step }));
  };
  const p = held === null ? null : quad[held]!;
  return (
    <>
      <div className="flex min-h-0 flex-1 flex-col items-center gap-3 px-3">
        <p className="text-center font-medium text-balance text-ink-muted">{sure ? 'Ajuste les coins s’il le faut.' : 'Je ne trouve pas la page : pose les quatre coins dessus.'}</p>
        <Room ratio={width / height}>
          <div ref={box} className="absolute inset-0">
            <img src={url} alt="La photo prise" draggable={false} className="absolute inset-0 size-full rounded-[10px] select-none" />
            <Around quad={quad} />
            {quad.map((c, i) => (
              <button
                key={i}
                type="button"
                aria-label={`Coin ${CORNERS[i]}`}
                onKeyDown={nudge(i)}
                onPointerDown={(e) => {
                  e.currentTarget.setPointerCapture(e.pointerId);
                  const from = at(e);
                  grip.current = { x: c.x - from.x, y: c.y - from.y };
                  setHeld(i);
                }}
                onPointerMove={(e) => {
                  if (held !== i) return;
                  const to = at(e);
                  onQuad(withCorner(quad, i, { x: to.x + grip.current.x, y: to.y + grip.current.y }));
                }}
                onPointerUp={() => setHeld(null)}
                onPointerCancel={() => setHeld(null)}
                className="absolute grid size-14 -translate-1/2 touch-none place-items-center rounded-full"
                style={{ left: `${c.x * 100}%`, top: `${c.y * 100}%` }}
              >
                <span className={`rounded-full border-[3px] border-amber outline-2 outline-bg transition-[width,height] ${held === i ? 'size-3 bg-transparent' : 'size-6 bg-bg/60'}`} />
              </button>
            ))}
            {p && <Loupe url={url} at={p} ratio={width / height} box={box.current} />}
          </div>
        </Room>
      </div>
      <div className="flex items-center justify-center gap-2.5">
        <button type="button" disabled={busy} onClick={() => onQuad(ALL)} className={QUIET}>
          <Frame size={18} /> Toute la photo
        </button>
        <button type="button" disabled={busy} onClick={onNext} className={PRIMARY}>
          {many ? 'Enlever les reflets' : 'Redresser'}
        </button>
      </div>
    </>
  );
}

/** What is under the finger, larger, away from it. */
function Loupe({ url, at, ratio, box }: { url: string; at: { x: number; y: number }; ratio: number; box: HTMLElement | null }) {
  const width = (box?.offsetWidth ?? 300) * 3;
  const height = width / ratio;
  const size = 128;
  return (
    <div
      aria-hidden
      className="pointer-events-none absolute top-2 z-10 overflow-hidden rounded-full border-[3px] border-amber bg-bg"
      style={{ width: size, height: size, [at.x < 0.5 ? 'right' : 'left']: 8, backgroundImage: `url(${url})`, backgroundRepeat: 'no-repeat', backgroundSize: `${width}px ${height}px`, backgroundPosition: `${size / 2 - 3 - at.x * width}px ${size / 2 - 3 - at.y * height}px` }}
    >
      <span className="absolute top-1/2 left-1/2 h-6 w-0.5 -translate-1/2 bg-amber" />
      <span className="absolute top-1/2 left-1/2 h-0.5 w-6 -translate-1/2 bg-amber" />
    </div>
  );
}

// ---------------------------------------------------------------------------
// What comes of it

function Done({ before, after, ratio, look, curved, used, of, busy, onLook, onCurved, onTurn, onKeep }: { before: string; after: string; ratio: number; look: ScanLook; curved: boolean; used: number; of: number; busy: boolean; onLook(look: ScanLook): void; onCurved(): void; onTurn(): void; onKeep(): void }) {
  const [was, setWas] = useState(false);
  const show = useCallback((on: boolean) => () => setWas(on), []);
  return (
    <>
      <div className="flex min-h-0 flex-1 flex-col items-center gap-3">
        <div className="flex max-w-full flex-wrap items-center justify-center gap-2">
          <div role="group" aria-label="Aspect" className="liquid liquid-dense flex rounded-full p-1">
            {LOOKS.map((l) => (
              <button key={l.look} type="button" title={l.title} disabled={busy} aria-pressed={look === l.look} onClick={() => onLook(l.look)} className={`h-11 rounded-full px-4 font-medium whitespace-nowrap transition-colors max-sm:px-3 ${look === l.look ? 'ui-active' : 'text-ink-muted hover:text-ink'}`}>
                {l.name}
              </button>
            ))}
          </div>
          <div className="liquid liquid-dense flex rounded-full p-1">
            <button type="button" onClick={onCurved} disabled={busy} aria-pressed={curved} title="La page d’un livre, un papier qui gondole : les lignes redeviennent droites" className={`flex h-11 items-center gap-2 rounded-full px-4 font-medium transition-colors ${curved ? 'ui-active' : 'text-ink-muted hover:text-ink'}`}>
              <BookOpen size={18} /> Aplatir
            </button>
            <button type="button" onClick={onTurn} disabled={busy} aria-label="Tourner" title="Tourner d’un quart de tour" className={ROUND}>
              <RotateCw size={18} />
            </button>
          </div>
        </div>
        {of > 1 && used < of && <p className="text-center text-ink-muted">{used > 1 ? `${used} photos sur ${of} ont servi : les autres montraient mal la page.` : 'Les autres photos montraient mal la page : seule la première a servi.'}</p>}
        <Room ratio={ratio}>
          <img src={was ? before : after} alt={was ? 'Avant' : 'La page scannée'} draggable={false} className="absolute inset-0 size-full rounded-[4px] select-none" />
        </Room>
      </div>
      <div className="flex items-center justify-center gap-2.5">
        <button type="button" onPointerDown={show(true)} onPointerUp={show(false)} onPointerLeave={show(false)} onKeyDown={(e) => e.key === ' ' && setWas(true)} onKeyUp={show(false)} aria-pressed={was} title="Garde appuyé pour comparer" className={`${QUIET} touch-none select-none`}>
          Voir avant
        </button>
        <button type="button" disabled={busy} onClick={onKeep} className={PRIMARY}>
          Poser sur la page
        </button>
      </div>
    </>
  );
}
