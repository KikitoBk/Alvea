import { useEffect } from 'react';

/**
 * Refraction map for liquid glass: red encodes horizontal displacement, green
 * vertical. Neutral (0.5) in the middle, pushed towards the inside near the
 * rim, so content passing under the edge of a panel bends like through a lens.
 */
const MAP = `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100' preserveAspectRatio='none'>
<defs>
<linearGradient id='x'><stop offset='0' stop-color='#ff0000'/><stop offset='.08' stop-color='#800000'/><stop offset='.92' stop-color='#800000'/><stop offset='1' stop-color='#000000'/></linearGradient>
<linearGradient id='y' x2='0' y2='1'><stop offset='0' stop-color='#00ff00'/><stop offset='.14' stop-color='#008000'/><stop offset='.86' stop-color='#008000'/><stop offset='1' stop-color='#000000'/></linearGradient>
</defs>
<rect width='100' height='100' fill='url(#x)'/>
<rect width='100' height='100' fill='url(#y)' style='mix-blend-mode:screen'/>
</svg>`;

const MAP_URL = `data:image/svg+xml,${encodeURIComponent(MAP)}`;

/** Chromium renders SVG filters in backdrop-filter; other engines keep the plain blur. */
function supportsLens(): boolean {
  const brands = (navigator as Navigator & { userAgentData?: { brands: Array<{ brand: string }> } }).userAgentData?.brands;
  const chromium = brands?.some((b) => b.brand === 'Chromium') ?? /Chrome\//.test(navigator.userAgent);
  const reduced = window.matchMedia?.('(prefers-reduced-transparency: reduce)').matches;
  return chromium && !reduced;
}

export function LiquidLens() {
  useEffect(() => {
    if (supportsLens()) document.documentElement.dataset.lens = '';
    return () => {
      delete document.documentElement.dataset.lens;
    };
  }, []);

  return (
    <svg width="0" height="0" className="absolute" aria-hidden focusable="false">
      <filter
        id="alv-lens"
        x="0"
        y="0"
        width="1"
        height="1"
        filterUnits="objectBoundingBox"
        primitiveUnits="objectBoundingBox"
        colorInterpolationFilters="sRGB"
      >
        <feImage x="0" y="0" width="1" height="1" preserveAspectRatio="none" href={MAP_URL} result="map" />
        <feDisplacementMap in="SourceGraphic" in2="map" scale="0.09" xChannelSelector="R" yChannelSelector="G" />
      </filter>
    </svg>
  );
}
