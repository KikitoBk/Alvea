import { useAccount } from './account';
import { clearBlobs, forgetDeviceNotes } from './blobs';
import { useDb } from './hooks';

/** Empties this device, after asking: it starts again from the account, or from the demo. */
export function useResetDevice() {
  const db = useDb();
  const mode = useAccount((s) => s.mode);
  return async () => {
    const question =
      mode === 'account' || mode === 'expired'
        ? 'Effacer les données de cet appareil et les retélécharger depuis le compte ? Les modifications pas encore envoyées seront perdues.'
        : 'Effacer toutes les données de cet appareil et recréer les données de démonstration ? Pour les garder, fais d’abord une sauvegarde (menu, « Sauvegarde »).';
    if (!window.confirm(question)) return;
    await db.disconnectAndClear();
    await clearBlobs();
    forgetDeviceNotes();
    localStorage.removeItem('alvea.ui');
    window.location.reload();
  };
}
