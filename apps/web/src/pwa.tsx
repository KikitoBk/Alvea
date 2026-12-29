import { Download, RefreshCw, Share, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useRegisterSW } from 'virtual:pwa-register/react';
import { create } from 'zustand';

/**
 * The installable, offline app: the service worker keeps every file needed to
 * start, so Alvéa opens without network (its data already lives on the device).
 * A new version is never swapped in silently: the user is asked.
 */

interface InstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

interface PwaState {
  /** Chromium's install prompt, kept until the user asks for it. */
  installEvent: InstallPromptEvent | null;
  installed: boolean;
  installDialog: boolean;
  setInstallDialog(open: boolean): void;
}

const standalone = () =>
  window.matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;

export const usePwa = create<PwaState>((set) => ({
  installEvent: null,
  installed: typeof window !== 'undefined' && standalone(),
  installDialog: false,
  setInstallDialog: (installDialog) => set({ installDialog }),
}));

if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    usePwa.setState({ installEvent: e as InstallPromptEvent });
  });
  window.addEventListener('appinstalled', () => {
    usePwa.setState({ installed: true, installEvent: null, installDialog: false });
    void keepDataSafe();
  });
  // An installed app asks once for its storage to be kept (the data lives there).
  if (standalone()) void keepDataSafe();
}

/**
 * Asks the browser not to evict the local database under storage pressure.
 * Installed apps usually get it without a prompt.
 */
async function keepDataSafe() {
  try {
    if (navigator.storage?.persist && !(await navigator.storage.persisted())) await navigator.storage.persist();
  } catch {
    // Not supported: the browser decides.
  }
}

/** Registers the service worker, and says when the app is ready offline or updated. */
export function PwaToasts() {
  const {
    offlineReady: [offlineReady, setOfflineReady],
    needRefresh: [needRefresh, setNeedRefresh],
    updateServiceWorker,
  } = useRegisterSW({
    onRegisteredSW(_url, registration) {
      // Look for a new version every hour while the app stays open.
      if (registration) window.setInterval(() => void registration.update(), 60 * 60 * 1000);
    },
  });

  useEffect(() => {
    if (!offlineReady) return;
    const t = window.setTimeout(() => setOfflineReady(false), 6000);
    return () => window.clearTimeout(t);
  }, [offlineReady, setOfflineReady]);

  if (!offlineReady && !needRefresh) return null;
  return (
    <div role="status" className="pwa-toast glass-strong animate-pop fixed right-4 bottom-4 z-50 flex max-w-[min(420px,calc(100vw-32px))] items-center gap-3 rounded-2xl py-3 pr-3 pl-4 max-md:bottom-[96px] max-md:left-4">
      {needRefresh ? (
        <>
          <span className="flex-1">Une nouvelle version d’Alvéa est prête.</span>
          <button type="button" onClick={() => void updateServiceWorker(true)} className="btn-amber flex h-9 shrink-0 items-center gap-1.5 rounded-xl px-3 font-semibold">
            <RefreshCw size={15} /> Mettre à jour
          </button>
          <button type="button" aria-label="Plus tard" onClick={() => setNeedRefresh(false)} className="rounded-full p-1.5 text-ink-muted hover:bg-ink/[0.07]">
            <X size={16} />
          </button>
        </>
      ) : (
        <>
          <span className="flex-1">Alvéa s’ouvre maintenant aussi sans réseau.</span>
          <button type="button" aria-label="Fermer" onClick={() => setOfflineReady(false)} className="rounded-full p-1.5 text-ink-muted hover:bg-ink/[0.07]">
            <X size={16} />
          </button>
        </>
      )}
    </div>
  );
}

type Platform = 'ios' | 'android' | 'desktop';
function platform(): Platform {
  const ua = navigator.userAgent;
  if (/iPhone|iPad|iPod/.test(ua) || (ua.includes('Macintosh') && navigator.maxTouchPoints > 1)) return 'ios';
  if (/Android/.test(ua)) return 'android';
  return 'desktop';
}

/** Installs the app: the browser's own prompt when there is one, the steps otherwise. */
export function InstallDialog() {
  const open = usePwa((s) => s.installDialog);
  const setOpen = usePwa((s) => s.setInstallDialog);
  const installEvent = usePwa((s) => s.installEvent);
  const installed = usePwa((s) => s.installed);
  const [os] = useState(platform);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, setOpen]);

  if (!open) return null;

  const install = async () => {
    if (!installEvent) return;
    await installEvent.prompt();
    const { outcome } = await installEvent.userChoice;
    if (outcome === 'accepted') usePwa.setState({ installEvent: null });
    setOpen(false);
  };

  return (
    <div className="scrim fixed inset-0 z-50 grid place-items-start justify-center px-4 pt-[14vh]" onMouseDown={() => setOpen(false)}>
      <section role="dialog" aria-label="Installer Alvéa" onMouseDown={(e) => e.stopPropagation()} className="glass-strong animate-pop w-full max-w-[440px] rounded-[22px] p-6">
        <header className="mb-4 flex items-start justify-between gap-4">
          <h2 className="font-display text-[26px] leading-tight font-bold">Installer Alvéa</h2>
          <button type="button" onClick={() => setOpen(false)} aria-label="Fermer" className="rounded-full p-1.5 text-ink-muted hover:bg-ink/[0.07]">
            <X size={18} />
          </button>
        </header>
        {installed ? (
          <p className="text-ink-muted">Alvéa est déjà installée sur cet appareil.</p>
        ) : (
          <>
            <p className="mb-4 text-ink-muted">Une icône sur ton écran d’accueil ou ton bureau, sa propre fenêtre, et l’app s’ouvre même sans réseau.</p>
            {installEvent ? (
              <button type="button" onClick={install} className="btn-amber flex h-11 w-full items-center justify-center gap-2 rounded-xl font-semibold">
                <Download size={17} /> Installer
              </button>
            ) : os === 'ios' ? (
              <ol className="flex list-decimal flex-col gap-2 pl-5">
                <li>
                  Dans Safari, touche <Share size={15} className="inline align-[-2px]" aria-label="Partager" /> Partager.
                </li>
                <li>Choisis « Sur l’écran d’accueil », puis « Ajouter ».</li>
              </ol>
            ) : os === 'android' ? (
              <ol className="flex list-decimal flex-col gap-2 pl-5">
                <li>Ouvre le menu du navigateur (les trois points).</li>
                <li>Choisis « Installer l’application » ou « Ajouter à l’écran d’accueil ».</li>
              </ol>
            ) : (
              <p className="text-ink-muted">
                Dans Chrome ou Edge, clique sur l’icône d’installation au bout de la barre d’adresse, ou passe par le menu : « Installer Alvéa ». Firefox ne sait pas installer les apps web.
              </p>
            )}
          </>
        )}
      </section>
    </div>
  );
}
