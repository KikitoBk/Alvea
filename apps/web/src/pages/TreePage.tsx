import type { AlvObject, ObjectType } from '@alvea/model';
import { ArrowLeft } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useSyncState } from '../components/Account';
import { useAccount } from '../data/account';
import { useDb } from '../data/hooks';
import { HESTIA, hestiaIsHere, hostTree, type HestiaStatus, type TreeHost } from '../data/trees';
import { useUi } from '../state/ui';

const SAVED: Record<ReturnType<typeof useSyncState>['kind'], HestiaStatus> = {
  disabled: { kind: 'device', text: 'Gardé sur cet appareil seulement.' },
  local: { kind: 'device', text: 'Gardé sur cet appareil seulement. Connecte-toi à Alvéa pour le sauvegarder.' },
  expired: { kind: 'problem', text: 'Session expirée : reconnecte-toi pour que l’arbre soit sauvegardé.' },
  refused: { kind: 'problem', text: 'Une modification a été refusée par le serveur : voir pourquoi.' },
  problem: { kind: 'problem', text: 'La synchro ne passe pas : l’arbre est gardé ici en attendant. Voir pourquoi.' },
  offline: { kind: 'device', text: 'Hors ligne : gardé ici, envoyé au retour du réseau.' },
  busy: { kind: 'busy', text: 'Sauvegarde en cours…' },
  synced: { kind: 'saved', text: 'Sauvegardé sur ton compte.' },
};

/** A family tree, in Hestia (decision 0037): on the whole screen, with its own way back here. */
export default function TreePage({ object, type }: { object: AlvObject; type: ObjectType }) {
  const db = useDb();
  const leavePage = useUi((s) => s.leavePage);
  const openPage = useUi((s) => s.openPage);
  const frame = useRef<HTMLIFrameElement>(null);
  const tree = useRef<TreeHost | null>(null);
  const [state, setState] = useState<'opening' | 'here' | 'absent'>('opening');
  const { kind } = useSyncState();

  // Opened once per tree: what changes in it afterwards goes through the host.
  const first = useRef({ object, type });
  useEffect(() => {
    let alive = true;
    const { object, type } = first.current;
    const made = hostTree(db, object, type, { onLeave: leavePage, onStatus: () => useAccount.getState().setDialogOpen(true), onOpen: openPage });
    tree.current = made;
    window.hestiaHost = made.host;
    void hestiaIsHere().then((here) => alive && setState(here ? 'here' : 'absent'));
    return () => {
      alive = false;
      // Left by the browser's own Back: what is being typed is not lost.
      frame.current?.contentWindow?.hestiaFlush?.();
      made.close();
      if (window.hestiaHost === made.host) delete window.hestiaHost;
    };
  }, [db, leavePage, openPage]);
  useEffect(() => tree.current?.setStatus(SAVED[kind]), [kind, state]);

  return createPortal(
    <div className="fixed inset-0 z-[45] bg-(--panel-bg)" role="region" aria-label={`Arbre généalogique : ${object.title || 'sans nom'}`} data-testid="tree-page">
      {state === 'here' && (
        <iframe
          ref={frame}
          src={HESTIA}
          title="Hestia"
          allow="clipboard-read; clipboard-write; fullscreen"
          className="size-full border-0"
          onLoad={(e) => e.currentTarget.contentWindow?.focus()}
        />
      )}
      {state === 'absent' && (
        <div className="flex h-full flex-col items-center justify-center gap-4 px-6 text-center text-ink-muted">
          <p>Hestia n’est pas installée sur ce site (pnpm hestia), ou n’a encore jamais été chargée sur cet appareil.</p>
          <button type="button" onClick={leavePage} className="flex h-10 items-center gap-2 rounded-xl px-4 font-medium text-ink ring-1 ring-line ring-inset hover:bg-ink/[0.07]">
            <ArrowLeft size={16} /> Retour
          </button>
        </div>
      )}
    </div>,
    document.body,
  );
}
