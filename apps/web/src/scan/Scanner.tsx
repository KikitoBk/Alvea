import { ALL, turnedOnce, withCorner, type Quad, type ScanLook } from '@alvea/model/scan';
import { ArrowLeft, BookOpen, Camera, Images, LoaderCircle, RotateCw, ScanLine, Scan as Frame, Sun, SunDim, type LucideIcon } from 'lucide-react';
import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { ROUND } from '../notebook/stage';
import { Scan } from './scanner';
import { useCamera } from './useCamera';

/** What to do for each of the five: the reflection has to go elsewhere, the page stays whole. */
const MOVES = ['Cadre la page bien en face.', 'Décale le téléphone vers la gauche.', 'Maintenant vers la droite.', 'Un peu vers le haut.', 'Et un peu vers le bas.'];
const MANY = MOVES.length;
const CORNERS = ['en haut à gauche', 'en haut à droite', 'en bas à droite', 'en bas à gauche'];

/** The photo one starts from: the first of them, and whether the page was found in it. */
interface Photo {
  url: string;
  width: number;
  height: number;
  sure: boolean;
  count: number;
}
interface Result {
  photo: Photo;
  quad: Quad;
  look: ScanLook;
  curved: boolean;
  url: string;
  file: Blob;
  ratio: number;
  used: number;
}
type Step = { at: 'shoot' } | { at: 'corners'; photo: Photo; quad: Quad } | ({ at: 'done' } & Result);
const NAMES: Record<Step['at'], string> = { shoot: 'Scanner', corners: 'Les coins de la page', done: 'Résultat' };

/**
 * A paper page made into a picture (decision 0054): one photo, and what comes
 * of it. What suits it is chosen here, its corners too when they are clear;
 * all of that can be put right on the result. All of it is on the device.
 * `onDone` gets a picture like any other, `keep` says where it goes.
 */
export default function Scanner({ keep, onDone, onClose }: { keep: string; onDone(picture: File): Promise<void>; onClose(): void }) {
  const scan = useRef<Scan | null>(null);
  /** Where one is, over where one was: one goes back the way one came. */
  const [steps, setSteps] = useState<Step[]>([{ at: 'shoot' }]);
  const step = steps.at(-1)!;
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const urls = useRef<string[]>([]);
  const urlOf = (blob: Blob) => {
    const url = URL.createObjectURL(blob);
    urls.current.push(url);
    return url;
  };
  const next = (to: Step) => setSteps((all) => [...all, to]);
  const instead = (to: Step) => setSteps((all) => [...all.slice(0, -1), to]);

  useEffect(() => {
    const mine = (scan.current = new Scan());
    return () => {
      mine.close();
      scan.current = null;
      for (const url of urls.current.splice(0)) URL.revokeObjectURL(url);
    };
  }, []);

  /** One thing at a time; what fails says so, and one is where one was. Nothing comes of it once one went back. */
  const now = useRef(0);
  const doing = async <T,>(what: string, how: (say: (what: string) => void) => Promise<T>, sorry: string): Promise<T | null> => {
    const mine = ++now.current;
    const say = (what: string | null) => now.current === mine && setBusy(what);
    say(what);
    setError(null);
    // What it needs is fetched the first time.
    const long = setTimeout(() => say('Encore quelques secondes…'), 5000);
    try {
      const made = await how((what) => (clearTimeout(long), say(what)));
      return now.current === mine ? made : null;
    } catch {
      if (now.current === mine) setError(sorry);
      return null;
    } finally {
      clearTimeout(long);
      say(null);
    }
  };
  const make = async (photo: Photo, quad: Quad, look: ScanLook | null, curved: boolean | null) => {
    const many = photo.count > 1;
    const made = await doing(
      many ? 'Les photos sont posées l’une sur l’autre…' : curved ? 'La page est aplatie…' : 'La page est redressée…',
      (say) => scan.current!.make(quad, look, curved, (done, of) => say(`Les photos sont posées l’une sur l’autre… ${Math.round((100 * done) / of)} %`)),
      !navigator.onLine && (curved || many) ? `Il faut être en ligne une première fois pour ${curved ? 'aplatir une page' : 'réunir plusieurs photos'}.` : `La page n’a pas pu être ${curved ? 'aplatie' : 'redressée'}.`,
    );
    return made && ({ at: 'done', photo, quad, look: made.look, curved: made.curved, url: urlOf(made.picture), file: made.picture, ratio: made.ratio, used: made.used } satisfies Step);
  };
  const open = async (photos: Blob[]) => {
    const seen = await doing('Recherche de la page…', () => scan.current!.open(photos), 'Cette photo n’a pas pu être lue.');
    if (!seen) return;
    const { quad, ...rest } = seen;
    const photo: Photo = { url: urlOf(photos[0]!), count: photos.length, ...rest };
    next({ at: 'corners', photo, quad });
    // Found: one sees where, and it goes on by itself.
    const done = photo.sure && (await make(photo, quad, null, null));
    if (done) instead(done);
  };
  const straighten = async (photo: Photo, quad: Quad) => {
    const done = await make(photo, quad, null, null);
    if (done) next(done);
  };
  /** The same page, otherwise. */
  const change = async (r: Result, by: Partial<Pick<Result, 'quad' | 'look' | 'curved'>>) => {
    const done = await make(r.photo, by.quad ?? r.quad, by.look ?? r.look, by.curved ?? r.curved);
    if (done) instead(done);
  };

  const back = () => {
    now.current++;
    setBusy(null);
    setError(null);
    if (steps.length > 1) setSteps(steps.slice(0, -1));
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
          <p className="font-display pr-4 text-[16px] font-bold">{step.at === 'corners' && busy ? NAMES.shoot : NAMES[step.at]}</p>
        </div>
      </header>
      {step.at === 'shoot' && <Shoot onPhotos={(photos) => void open(photos)} live={(frame) => scan.current?.live(frame) ?? Promise.resolve(null)} warm={() => scan.current?.warm() ?? Promise.resolve()} busy={busy !== null} />}
      {step.at === 'corners' && <Corners key={steps.length} {...step.photo} quad={step.quad} busy={busy !== null} onQuad={(quad) => instead({ ...step, quad })} onNext={() => void straighten(step.photo, step.quad)} />}
      {step.at === 'done' && (
        <Done
          {...step}
          keep={keep}
          busy={busy !== null}
          onCorners={() => next({ at: 'corners', photo: step.photo, quad: step.quad })}
          onChange={(by) => void change(step, by)}
          onKeep={() => void doing('La page est enregistrée…', () => onDone(new File([step.file], 'Page scannée.jpg', { type: 'image/jpeg' })), 'La page n’a pas pu être enregistrée.')}
        />
      )}
      {(busy || error) && (
        <p role={error ? 'alert' : 'status'} className={`liquid liquid-dense pointer-events-none absolute left-1/2 flex w-max max-w-[calc(100%-1.5rem)] -translate-x-1/2 items-center gap-2 rounded-full px-4 py-2.5 font-medium ${step.at === 'corners' && busy ? 'bottom-6' : 'bottom-24 max-md:bottom-40'} ${error ? 'text-danger' : ''}`}>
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
            {taken.length >= 3 && taken.length < MANY && (
              <button type="button" disabled={busy} onClick={() => onPhotos(taken)} className="mt-2 rounded-full px-3 py-1.5 font-medium text-ink-muted hover:bg-ink/[0.07] hover:text-ink">
                Ça suffit
              </button>
            )}
          </div>
        )}
      </div>
      {/* The one that takes the photo is in the middle, under the thumb. */}
      <div className={on ? 'grid grid-cols-[1fr_auto_1fr] items-center gap-3 [&>:first-child]:justify-self-end [&>:last-child]:justify-self-start' : 'flex flex-wrap items-center justify-center gap-2.5'}>
        <button type="button" disabled={busy} onClick={() => files.current?.click()} aria-label={many ? 'Choisir des photos' : 'Choisir une photo'} className={on ? QUIET : PRIMARY}>
          <Images size={18} /> {on ? 'Choisir' : many ? 'Choisir des photos' : 'Choisir une photo'}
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
        <button type="button" disabled={busy} aria-pressed={many} onClick={() => several(!many)} title="Une page qui brille : cinq photos en font une sans reflet" className={many ? `${QUIET} ui-active` : QUIET}>
          <SunDim size={18} /> Sans reflets
        </button>
      </div>
      <input ref={files} type="file" accept="image/*" multiple={many} hidden aria-label="Choisir" onChange={(e) => (add([...(e.target.files ?? [])]), (e.target.value = ''))} />
      <input ref={phone} type="file" accept="image/*" capture="environment" hidden aria-label="Prendre" onChange={(e) => (add([...(e.target.files ?? [])]), (e.target.value = ''))} />
    </>
  );
}

// ---------------------------------------------------------------------------
// Its corners

function Corners({ url, width, height, sure, quad, busy, onQuad, onNext }: Photo & { quad: Quad; busy: boolean; onQuad(quad: Quad): void; onNext(): void }) {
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
      <div inert={busy} className="flex min-h-0 flex-1 flex-col items-center gap-3 px-3">
        <p className={`text-center font-medium text-balance text-ink-muted ${busy ? 'invisible' : ''}`}>{sure ? 'Pose les quatre coins sur ceux de la page.' : 'Je ne trouve pas la page : pose les quatre coins dessus.'}</p>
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
      <div className={`flex items-center justify-center gap-2.5 ${busy ? 'invisible' : ''}`}>
        <button type="button" onClick={() => onQuad(ALL)} className={QUIET}>
          <Frame size={18} /> Toute la photo
        </button>
        <button type="button" onClick={onNext} className={PRIMARY}>
          Redresser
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

function Done({ photo: { count }, url, ratio, quad, look, curved, used, keep, busy, onCorners, onChange, onKeep }: Result & { keep: string; busy: boolean; onCorners(): void; onChange(by: Partial<Pick<Result, 'quad' | 'look' | 'curved'>>): void; onKeep(): void }) {
  const tool = (Icon: LucideIcon, label: string, title: string, onClick: () => void, on?: boolean) => (
    <button type="button" onClick={onClick} disabled={busy} aria-pressed={on} title={title} className={`flex h-14 min-w-18 flex-col items-center justify-center gap-1 rounded-[16px] px-2.5 text-[12.5px] font-medium whitespace-nowrap transition-colors disabled:opacity-50 ${on ? 'ui-active' : 'text-ink-muted hover:text-ink'}`}>
      <Icon size={19} /> {label}
    </button>
  );
  return (
    <>
      <div className="flex min-h-0 flex-1 flex-col items-center gap-3">
        {used < count && <p className="text-center text-ink-muted">{used > 1 ? `${used} photos sur ${count} ont servi : les autres montraient mal la page.` : 'Les autres photos montraient mal la page : seule la première a servi.'}</p>}
        <Room ratio={ratio}>
          <img src={url} alt="La page scannée" draggable={false} className="absolute inset-0 size-full rounded-[4px] select-none" />
        </Room>
      </div>
      <div className="flex items-center justify-center gap-3 max-md:flex-col">
        <div role="toolbar" aria-label="Corriger le résultat" className="liquid liquid-dense flex gap-1 rounded-[22px] p-1">
          {tool(Frame, 'Coins', 'Replacer les coins de la page', onCorners)}
          {tool(BookOpen, 'Aplatir', 'La page d’un livre, un papier qui gondole : les lignes redeviennent droites', () => onChange({ curved: !curved }), curved)}
          {tool(Sun, 'Papier blanc', 'Sans ombre ni couleur de lampe. Pour une photo, mieux vaut l’enlever', () => onChange({ look: look === 'page' ? 'photo' : 'page' }), look === 'page')}
          {tool(RotateCw, 'Tourner', 'D’un quart de tour', () => onChange({ quad: turnedOnce(quad) }))}
        </div>
        <button type="button" disabled={busy} onClick={onKeep} className={PRIMARY}>
          {keep}
        </button>
      </div>
    </>
  );
}
