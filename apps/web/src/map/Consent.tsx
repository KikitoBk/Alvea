import { allowMap, useAtlas } from '../data/atlas';

/** Asked before anything leaves the device (decision 0060). `small`: in the window where one picks a place. */
export function Consent({ small = false }: { small?: boolean }) {
  const yes = useAtlas((s) => s.yes);
  if (yes === true) return null;
  return (
    <div role="group" aria-label="Services de la carte" className={small ? 'rounded-2xl bg-well px-3.5 py-3 ring-1 ring-line ring-inset' : 'menu-solid animate-pop w-[min(520px,calc(100vw-32px))] rounded-[22px] px-4 py-3.5'}>
      {!small && <p className="font-display mb-1 text-[18px] leading-tight font-bold">Voir les villes et les rues ?</p>}
      <p className="text-[13.5px] leading-snug text-ink-muted">
        {small ? 'Pour chercher un nom et voir les rues, Alvéa' : 'Alvéa les'} demande à trois services gratuits : OpenFreeMap, l’IGN et Open-Meteo. Ils reçoivent les mots que tu cherches et la zone que tu regardes, jamais tes éléments.
      </p>
      <div className="mt-2.5 flex flex-wrap gap-2">
        <button type="button" onClick={() => allowMap(true)} className={`${small ? 'h-9' : 'h-10'} btn-amber rounded-xl px-4 font-semibold`}>
          D’accord
        </button>
        {!small && (
          <button type="button" onClick={() => allowMap(false)} className="h-10 rounded-xl px-3 font-medium text-ink-muted ring-1 ring-line ring-inset hover:bg-ink/[0.06] hover:text-ink">
            Garder le contour des pays
          </button>
        )}
      </div>
    </div>
  );
}
