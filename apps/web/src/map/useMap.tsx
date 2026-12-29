import 'maplibre-gl/dist/maplibre-gl.css';
import './map.css';
import type { GeoPoint } from '@alvea/model';
import { AttributionControl, Map, Marker, setWorkerUrl } from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import { useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { useAtlas } from '../data/atlas';
import { useUi } from '../state/ui';
import { coverOutline, drawArrow, plainStyle, repaint, setTiles } from './ground';

setWorkerUrl(workerUrl);

/** Somewhere to look at. */
export interface Sight {
  center: [number, number];
  zoom: number;
}
/** France, the first time: the places one has decide after that. */
export const FRANCE: Sight = { center: [2.6, 46.6], zoom: 4.6 };

/** A map in a box, in the colours of the theme; null until it can be written on. `failed`: this browser cannot draw one. */
export function useMap(box: RefObject<HTMLDivElement | null>, first: () => Sight, label: string): { map: Map | null; failed: boolean } {
  const [map, setMap] = useState<Map | null>(null);
  const [failed, setFailed] = useState(false);
  const yes = useAtlas((s) => s.yes) === true;
  const theme = useUi((s) => s.theme);
  const start = useRef(first);

  useEffect(() => {
    let m: Map;
    try {
      m = new Map({
        container: box.current!,
        style: plainStyle(),
        ...start.current(),
        minZoom: 0.6,
        maxZoom: 18,
        attributionControl: false,
        dragRotate: false,
        pitchWithRotate: false,
        locale: { 'AttributionControl.ToggleAttribution': 'Sources de la carte', 'Map.Title': label },
      });
    } catch {
      setFailed(true);
      return;
    }
    m.touchZoomRotate.disableRotation();
    m.addControl(new AttributionControl({ compact: true }), 'bottom-right');
    // Folded at once: its button says where the map comes from.
    m.once('load', () => m.getContainer().querySelector('.maplibregl-compact-show')?.classList.remove('maplibregl-compact-show'));
    m.on('sourcedata', (e) => {
      if (e.sourceId === 'tiles' && e.coord) coverOutline(m, true);
    });
    m.on('error', (e) => {
      if ((e as { sourceId?: string }).sourceId === 'tiles' && !navigator.onLine) coverOutline(m, false);
    });
    m.once('style.load', () => {
      drawArrow(m);
      setMap(m);
    });
    return () => {
      setMap(null);
      m.remove();
    };
  }, [box, label]);

  useEffect(() => {
    if (map) setTiles(map, yes);
  }, [map, yes]);
  const painted = useRef(theme);
  useEffect(() => {
    if (!map || painted.current === theme) return;
    painted.current = theme;
    repaint(map);
  }, [map, theme]);
  return { map, failed };
}

export function NoMap() {
  return (
    <p role="alert" className="absolute inset-0 grid place-items-center px-8 text-center text-ink-muted">
      <span className="max-w-[420px]">Ce navigateur ne sait pas dessiner la carte : il lui faut WebGL, parfois coupé dans ses réglages.</span>
    </p>
  );
}

/** Something at a point of the map, that follows it. `held`: the mouse that takes it does not take the map. */
export function Pinned({ map, at, z = 1, anchor = 'center', held = false, children }: { map: Map; at: GeoPoint; z?: number; anchor?: 'center' | 'bottom'; held?: boolean; children: ReactNode }) {
  // In a box of its own: the marker cancels every press on it, and nothing could be taken from it any more.
  const [{ marker, host }] = useState(() => {
    const host = document.createElement('div');
    const element = document.createElement('div');
    element.append(host);
    return { marker: new Marker({ element, anchor }), host };
  });
  const { lat, lon } = at;
  const first = useRef<[number, number]>([lon, lat]);
  useEffect(() => {
    marker.setLngLat(first.current).addTo(map);
    return () => {
      marker.remove();
    };
  }, [map, marker]);
  useEffect(() => {
    first.current = [lon, lat];
    marker.setLngLat([lon, lat]);
  }, [marker, lat, lon]);
  useEffect(() => {
    marker.getElement().style.zIndex = String(z);
  }, [marker, z]);
  useEffect(() => {
    if (!held) return;
    // React listens on this very box: what is inside still hears it.
    const stop = (e: MouseEvent) => e.stopPropagation();
    host.addEventListener('mousedown', stop);
    return () => host.removeEventListener('mousedown', stop);
  }, [host, held]);
  return createPortal(children, host);
}
