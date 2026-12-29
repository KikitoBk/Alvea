import type { FeatureCollection } from 'geojson';
import type { GeoJSONSource, LayerSpecification, Map, StyleSpecification } from 'maplibre-gl';
import { feature } from 'topojson-client';
import type { GeometryCollection, Topology } from 'topojson-specification';
import world from 'world-atlas/countries-50m.json';
import { TILES } from '../data/atlas';

/**
 * What is under the points (decision 0060): the outline of the countries, that
 * comes with the app, then the map of OpenFreeMap once it is allowed, both in
 * the colours of the theme. Names are drawn on the device, in our own letters:
 * no font is asked for outside.
 */
const FONT = ['Instrument Sans Variable'];
const NAME = ['coalesce', ['get', 'name:fr'], ['get', 'name:latin'], ['get', 'name']];

const INKS = ['sea', 'land', 'edge', 'wood', 'town', 'river', 'path', 'road', 'highway', 'building', 'sea-name', 'small-name', 'name', 'halo', 'way', 'way-under'] as const;
type Inks = Record<(typeof INKS)[number], string>;
/** From `--map-…` in styles.css. */
const readInks = (): Inks => {
  const css = getComputedStyle(document.documentElement);
  return Object.fromEntries(INKS.map((k) => [k, css.getPropertyValue(`--map-${k}`).trim() || '#888888'])) as Inks;
};

let outline: FeatureCollection | null = null;
const countries = () => {
  const topology = world as unknown as Topology<{ countries: GeometryCollection }>;
  return (outline ??= feature(topology, topology.objects.countries));
};
const nothing: FeatureCollection = { type: 'FeatureCollection', features: [] };
const round = { 'line-cap': 'round', 'line-join': 'round' } as const;
const byZoom = (...stops: number[]) => ['interpolate', ['linear'], ['zoom'], ...stops];

/** All that needs no network, the journey over it. */
const plain = (c: Inks): LayerSpecification[] => [
  { id: 'sea', type: 'background', paint: { 'background-color': c.sea } },
  { id: 'land', type: 'fill', source: 'outline', paint: { 'fill-color': c.land } },
  { id: 'edge', type: 'line', source: 'outline', paint: { 'line-color': c.edge, 'line-width': 0.8, 'line-opacity': 0.7 } },
  { id: 'way-under', type: 'line', source: 'way', layout: round, paint: { 'line-color': c['way-under'], 'line-width': 7, 'line-opacity': 0.55 } },
  { id: 'way', type: 'line', source: 'way', layout: round, paint: { 'line-color': c.way, 'line-width': 3, 'line-dasharray': [0, 2.2] } },
  { id: 'done-under', type: 'line', source: 'done', layout: round, paint: { 'line-color': c['way-under'], 'line-width': 8, 'line-opacity': 0.8 } },
  { id: 'done', type: 'line', source: 'done', layout: round, paint: { 'line-color': c.way, 'line-width': 4 } },
  // Which way one went.
  { id: 'done-to', type: 'symbol', source: 'done', layout: { 'symbol-placement': 'line', 'symbol-spacing': 90, 'icon-image': 'to', 'icon-allow-overlap': true, 'icon-ignore-placement': true, 'icon-rotation-alignment': 'map' }, paint: { 'icon-color': c.way, 'icon-halo-color': c['way-under'], 'icon-halo-width': 2 } },
];

const tiles = (c: Inks): LayerSpecification[] => {
  const base = { source: 'tiles' } as const;
  const text = (color: string, size: unknown) => ({ paint: { 'text-color': color, 'text-halo-color': c.halo, 'text-halo-width': 1.4 }, layout: { 'text-field': NAME, 'text-font': FONT, 'text-size': size, 'text-max-width': 8 } });
  const road = (id: string, classes: string[], minzoom: number, color: string, ...width: number[]) => ({ id: `tiles.${id}`, type: 'line', ...base, 'source-layer': 'transportation', minzoom, filter: ['match', ['get', 'class'], classes, true, false], layout: round, paint: { 'line-color': color, 'line-width': byZoom(...width) } });
  return [
    { id: 'tiles.land', type: 'background', layout: { visibility: 'none' }, paint: { 'background-color': c.land } },
    { id: 'tiles.wood', type: 'fill', ...base, 'source-layer': 'landcover', filter: ['match', ['get', 'class'], ['wood', 'grass'], true, false], paint: { 'fill-color': c.wood, 'fill-opacity': 0.8 } },
    { id: 'tiles.town', type: 'fill', ...base, 'source-layer': 'landuse', filter: ['==', ['get', 'class'], 'residential'], paint: { 'fill-color': c.town } },
    { id: 'tiles.water', type: 'fill', ...base, 'source-layer': 'water', filter: ['!=', ['get', 'brunnel'], 'tunnel'], paint: { 'fill-color': c.sea } },
    { id: 'tiles.river', type: 'line', ...base, 'source-layer': 'waterway', paint: { 'line-color': c.river, 'line-width': byZoom(7, 0.6, 14, 3) } },
    road('path', ['minor', 'service', 'track', 'path'], 12, c.path, 12, 0.5, 17, 6),
    road('road', ['primary', 'secondary', 'tertiary', 'trunk'], 8, c.road, 8, 0.5, 16, 7),
    road('highway', ['motorway'], 6, c.highway, 6, 0.6, 16, 8),
    { id: 'tiles.rail', type: 'line', ...base, 'source-layer': 'transportation', minzoom: 11, filter: ['==', ['get', 'class'], 'rail'], paint: { 'line-color': c.edge, 'line-width': 1, 'line-opacity': 0.5, 'line-dasharray': [4, 2] } },
    { id: 'tiles.building', type: 'fill', ...base, 'source-layer': 'building', minzoom: 14, paint: { 'fill-color': c.building } },
    { id: 'tiles.region', type: 'line', ...base, 'source-layer': 'boundary', minzoom: 5, filter: ['all', ['>=', ['get', 'admin_level'], 3], ['<=', ['get', 'admin_level'], 6], ['!=', ['get', 'maritime'], 1]], paint: { 'line-color': c.edge, 'line-width': 0.7, 'line-opacity': 0.45, 'line-dasharray': [3, 3] } },
    { id: 'tiles.country', type: 'line', ...base, 'source-layer': 'boundary', filter: ['all', ['==', ['get', 'admin_level'], 2], ['!=', ['get', 'maritime'], 1]], paint: { 'line-color': c.edge, 'line-width': byZoom(3, 0.8, 10, 2) } },
    { id: 'tiles.sea-name', type: 'symbol', ...base, 'source-layer': 'water_name', ...text(c['sea-name'], 12) },
    { id: 'tiles.street-name', type: 'symbol', ...base, 'source-layer': 'transportation_name', minzoom: 14, paint: text(c['small-name'], 11).paint, layout: { ...text('', 11.5).layout, 'symbol-placement': 'line' } },
    { id: 'tiles.village', type: 'symbol', ...base, 'source-layer': 'place', minzoom: 10, filter: ['match', ['get', 'class'], ['village', 'hamlet', 'suburb', 'neighbourhood'], true, false], ...text(c['small-name'], 12) },
    { id: 'tiles.town-name', type: 'symbol', ...base, 'source-layer': 'place', minzoom: 7, filter: ['==', ['get', 'class'], 'town'], ...text(c['small-name'], byZoom(7, 11, 14, 17)) },
    { id: 'tiles.city', type: 'symbol', ...base, 'source-layer': 'place', minzoom: 4, filter: ['==', ['get', 'class'], 'city'], ...text(c.name, byZoom(4, 11, 12, 20)) },
    { id: 'tiles.country-name', type: 'symbol', ...base, 'source-layer': 'place', maxzoom: 7, filter: ['==', ['get', 'class'], 'country'], ...text(c['small-name'], byZoom(2, 10, 6, 17)) },
  ] as LayerSpecification[];
};

/** An arrowhead to the right, as a distance field: it takes the colours of the theme. */
export function drawArrow(map: Map) {
  const size = 40;
  const data = new Uint8ClampedArray(size * size * 4);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const [px, py] = [x + 0.5 - 12, Math.abs(y + 0.5 - size / 2)];
      // Inside: right of its back, and under its slope.
      const inside = Math.min(px, ((17 - px) * 11 - py * 17) / Math.hypot(11, 17));
      data[(y * size + x) * 4 + 3] = Math.round(191 + inside * (255 / 8));
    }
  map.addImage('to', { width: size, height: size, data }, { sdf: true, pixelRatio: 2 });
}

export const plainStyle = (): StyleSpecification => ({
  version: 8,
  sources: {
    outline: { type: 'geojson', data: countries(), attribution: 'Natural Earth' },
    way: { type: 'geojson', data: nothing },
    done: { type: 'geojson', data: nothing },
  },
  layers: plain(readInks()),
});

/** Lays the map of the world over the outline, or takes it off. */
export function setTiles(map: Map, on: boolean) {
  if (on === Boolean(map.getSource('tiles'))) return;
  if (on) {
    map.addSource('tiles', { type: 'vector', url: TILES });
    for (const l of tiles(readInks())) map.addLayer(l, 'way-under');
    return;
  }
  for (const l of map.getStyle().layers) if (l.id.startsWith('tiles.')) map.removeLayer(l.id);
  map.removeSource('tiles');
}
/** It covers the outline once it is really there: without network the outline stays. */
export function coverOutline(map: Map, covered: boolean) {
  if (map.getLayer('tiles.land')) map.setLayoutProperty('tiles.land', 'visibility', covered ? 'visible' : 'none');
}
/** The other theme has other colours: nothing is asked for again. */
export function repaint(map: Map) {
  const c = readInks();
  for (const l of [...plain(c), ...tiles(c)]) {
    if (!map.getLayer(l.id)) continue;
    for (const [key, value] of Object.entries(l.paint ?? {})) if (key.endsWith('-color')) map.setPaintProperty(l.id, key as 'line-color', value as string);
  }
}

export function drawLine(map: Map, id: 'way' | 'done', points: ReadonlyArray<[number, number]>) {
  map.getSource<GeoJSONSource>(id)?.setData(points.length < 2 ? nothing : { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: [...points] } });
}
