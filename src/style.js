// Stile originale della mappa. Dati: OpenStreetMap tramite OpenFreeMap (schema OpenMapTiles).
const REG = ['Noto Sans Regular'], BOLD = ['Noto Sans Bold'], ITAL = ['Noto Sans Italic'];
const NAME = ['coalesce', ['get', 'name:it'], ['get', 'name']];

const IS_LINE = ['in', ['geometry-type'], ['literal', ['LineString', 'MultiLineString']]];
const cls = (...c) => ['in', ['get', 'class'], ['literal', c]];
const brunnel = (b) => ['==', ['coalesce', ['get', 'brunnel'], ''], b];

// Larghezze stradali vicine al reale: `m` è in metri alle nostre latitudini, `min` in pixel da lontano.
const width = (m, min, extra = 0) => [
  'interpolate', ['exponential', 2], ['zoom'],
  8, min * 0.35 + extra * 0.3,
  13, min + extra * 0.6,
  16, m * 1.12 + extra,
  20, m * 1.12 * 16 + extra * 2,
];

const ROADS = [
  { id: 'service', c: ['service'], m: 4, min: 0.6, z: 14, fill: '#f4f0e6', edge: '#cfc5b0' },
  { id: 'minor', c: ['minor'], m: 7, min: 1.1, z: 12, fill: '#fbf8f1', edge: '#c6bba4' },
  { id: 'tertiary', c: ['tertiary'], m: 9, min: 1.8, z: 11, fill: '#fffdf8', edge: '#bbae95' },
  { id: 'secondary', c: ['secondary'], m: 10, min: 2.2, z: 9, fill: '#ffeec2', edge: '#c9a468' },
  { id: 'primary', c: ['primary', 'trunk'], m: 11.5, min: 2.8, z: 7, fill: '#ffd98a', edge: '#c58f45' },
  { id: 'motorway', c: ['motorway'], m: 13, min: 3.2, z: 5, fill: '#ffab5e', edge: '#b9652a' },
];

function roadLayers() {
  const out = [];
  const layer = (r, part, kind, filter, paint) => out.push({
    id: `road-${kind}-${r.id}-${part}`, type: 'line', source: 'osm', 'source-layer': 'transportation',
    minzoom: r.z, filter: ['all', cls(...r.c), filter],
    layout: { 'line-cap': kind === 'bridge' && part === 'edge' ? 'butt' : 'round', 'line-join': 'round' }, paint,
  });
  const ground = ['!', ['in', ['coalesce', ['get', 'brunnel'], ''], ['literal', ['tunnel', 'bridge']]]];
  for (const [kind, filter] of [['tunnel', brunnel('tunnel')], ['ground', ground], ['bridge', brunnel('bridge')]]) {
    const o = kind === 'tunnel' ? 0.35 : 1;
    for (const r of ROADS) layer(r, 'edge', kind, filter, { 'line-color': r.edge, 'line-width': width(r.m, r.min, kind === 'bridge' ? 3 : 1.6), 'line-opacity': o });
    for (const r of ROADS) layer(r, 'fill', kind, filter, { 'line-color': r.fill, 'line-width': width(r.m, r.min), 'line-opacity': o });
  }
  out.push({
    id: 'road-centre', type: 'line', source: 'osm', 'source-layer': 'transportation', minzoom: 16.5,
    filter: ['all', cls('primary', 'trunk', 'secondary', 'tertiary'), ['!=', ['get', 'oneway'], 1], ['!', brunnel('tunnel')]],
    paint: { 'line-color': '#fff', 'line-width': ['interpolate', ['exponential', 2], ['zoom'], 16, 0.8, 20, 5], 'line-dasharray': [5, 5], 'line-opacity': 0.95 },
  });
  return out;
}

// Piccole texture ripetibili: chiome, prato, acqua.
export function addTextures(map) {
  const make = (name, size, base, paint) => {
    const c = document.createElement('canvas'); c.width = c.height = size;
    const g = c.getContext('2d', { willReadFrequently: true });
    let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    g.fillStyle = base; g.fillRect(0, 0, size, size);
    const wrap = (x, y, r, fn) => { for (const dx of [-size, 0, size]) for (const dy of [-size, 0, size]) if (x + dx > -r && x + dx < size + r && y + dy > -r && y + dy < size + r) fn(x + dx, y + dy); };
    paint(g, rnd, wrap, size);
    if (!map.hasImage(name)) map.addImage(name, g.getImageData(0, 0, size, size), { pixelRatio: 2 });
  };
  const disc = (g, x, y, r, f) => { g.fillStyle = f; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); };
  make('tex-wood', 256, '#6f9f58', (g, rnd, wrap, s) => {
    for (let i = 0; i < 150; i++) {
      const x = rnd() * s, y = rnd() * s, r = 8 + rnd() * 9, h = 92 + rnd() * 24, l = 34 + rnd() * 11;
      wrap(x, y, r + 6, (a, b) => {
        disc(g, a + 3, b + 4, r, 'rgba(32,60,38,.33)');
        disc(g, a, b, r, `hsl(${h} 31% ${l}%)`);
        disc(g, a - r * 0.28, b - r * 0.3, r * 0.55, `hsl(${h} 36% ${l + 7}%)`);
      });
    }
  });
  make('tex-grass', 256, '#a9c97e', (g, rnd, wrap, s) => {
    for (let i = 0; i < 700; i++) {
      const x = rnd() * s, y = rnd() * s;
      wrap(x, y, 5, (a, b) => disc(g, a, b, 1 + rnd() * 2, i % 2 ? 'rgba(84,130,60,.14)' : 'rgba(225,238,170,.2)'));
    }
  });
  make('tex-water', 256, '#3aaebd', (g, rnd, wrap, s) => {
    g.lineWidth = 1.6; g.lineCap = 'round';
    for (let i = 0; i < 70; i++) {
      const x = rnd() * s, y = rnd() * s, w = 8 + rnd() * 18;
      g.strokeStyle = i % 3 ? 'rgba(190,240,240,.2)' : 'rgba(12,95,120,.16)';
      wrap(x, y, 30, (a, b) => { g.beginPath(); g.moveTo(a, b); g.quadraticCurveTo(a + w / 2, b - 4, a + w, b); g.stroke(); });
    }
  });
}

const fillL = (id, layer, filter, paint, extra = {}) => ({ id, type: 'fill', source: 'osm', 'source-layer': layer, filter, paint, ...extra });

export const buildStyle = () => ({
  version: 8,
  glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
  light: { anchor: 'viewport', position: [1.4, 215, 40], color: '#fff3dc', intensity: 0.42 },
  sources: {
    osm: { type: 'vector', url: 'https://tiles.openfreemap.org/planet' },
    dem: {
      type: 'raster-dem', encoding: 'terrarium', tileSize: 256, maxzoom: 14,
      tiles: ['https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png'],
      attribution: 'Rilievi: <a href="https://github.com/tilezen/joerd/blob/master/docs/attribution.md">Tilezen Joerd</a>',
    },
    sat: {
      type: 'raster', tileSize: 256, maxzoom: 19,
      tiles: ['https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'],
      attribution: 'Immagini © Esri, Maxar, Earthstar Geographics',
    },
  },
  layers: [
    { id: 'land', type: 'background', paint: { 'background-color': '#e8dec8' } },
    fillL('urban', 'landuse', cls('residential', 'suburb', 'neighbourhood'), { 'fill-color': '#e2d6c0', 'fill-opacity': 0.8 }),
    fillL('business', 'landuse', cls('commercial', 'retail', 'industrial', 'railway'), { 'fill-color': '#d9ccba' }),
    fillL('civic', 'landuse', cls('school', 'university', 'college', 'hospital', 'cemetery'), { 'fill-color': '#e5d3b0' }),
    fillL('farmland', 'landcover', cls('farmland'), { 'fill-color': '#d3d294' }),
    fillL('sand', 'landcover', cls('sand'), { 'fill-color': '#f6e3ae' }),
    fillL('rock', 'landcover', cls('rock'), { 'fill-color': '#c8bca9' }),
    fillL('ice', 'landcover', cls('ice'), { 'fill-color': '#f5fafa' }),
    fillL('park', 'park', ['==', ['geometry-type'], 'Polygon'], { 'fill-color': '#a9c97e', 'fill-opacity': 0.45 }),
    fillL('grass-far', 'landcover', cls('grass', 'wetland'), { 'fill-color': '#a9c97e' }, { maxzoom: 14 }),
    fillL('grass', 'landcover', cls('grass', 'wetland'), { 'fill-pattern': 'tex-grass' }, { minzoom: 14 }),
    fillL('wood-far', 'landcover', cls('wood'), { 'fill-color': '#6f9f58' }, { maxzoom: 13 }),
    fillL('wood', 'landcover', cls('wood'), { 'fill-pattern': 'tex-wood' }, { minzoom: 13 }),
    fillL('pitch', 'landuse', cls('pitch', 'stadium', 'playground', 'track'), { 'fill-color': '#7fbd83', 'fill-outline-color': '#f3f7e6' }),
    { id: 'relief', type: 'hillshade', source: 'dem', paint: { 'hillshade-exaggeration': 0.38, 'hillshade-shadow-color': '#54422f', 'hillshade-highlight-color': '#fff6de', 'hillshade-accent-color': '#6d7a4c' } },
    { id: 'shore', type: 'line', source: 'osm', 'source-layer': 'water', filter: ['!=', ['get', 'brunnel'], 'tunnel'], paint: { 'line-color': '#f3e6c0', 'line-width': ['interpolate', ['linear'], ['zoom'], 8, 0.5, 16, 7], 'line-blur': 2 } },
    fillL('water-far', 'water', ['!=', ['get', 'brunnel'], 'tunnel'], { 'fill-color': '#3aaebd' }, { maxzoom: 13 }),
    fillL('water', 'water', ['!=', ['get', 'brunnel'], 'tunnel'], { 'fill-pattern': 'tex-water' }, { minzoom: 13 }),
    { id: 'stream', type: 'line', source: 'osm', 'source-layer': 'waterway', filter: ['!=', ['get', 'brunnel'], 'tunnel'], paint: { 'line-color': '#3aaebd', 'line-width': ['interpolate', ['exponential', 2], ['zoom'], 10, 0.6, 18, 8] } },
    { id: 'satellite', type: 'raster', source: 'sat', layout: { visibility: 'none' }, paint: { 'raster-saturation': 0.12, 'raster-brightness-min': 0.1 } },
    fillL('runway', 'aeroway', ['==', ['geometry-type'], 'Polygon'], { 'fill-color': '#cfc9bf' }),
    fillL('plaza', 'transportation', ['==', ['geometry-type'], 'Polygon'], { 'fill-color': '#efe4d0' }),
    { id: 'path', type: 'line', source: 'osm', 'source-layer': 'transportation', minzoom: 14.5, filter: ['all', cls('path', 'track'), ['!', brunnel('tunnel')]], layout: { 'line-cap': 'round' }, paint: { 'line-color': '#fbf3df', 'line-width': ['interpolate', ['exponential', 2], ['zoom'], 14, 0.8, 19, 9] } },
    ...roadLayers(),
    { id: 'rail', type: 'line', source: 'osm', 'source-layer': 'transportation', minzoom: 11, filter: ['all', cls('rail', 'transit'), ['!', brunnel('tunnel')]], paint: { 'line-color': '#746a63', 'line-width': ['interpolate', ['linear'], ['zoom'], 11, 0.6, 18, 3] } },
    { id: 'rail-ties', type: 'line', source: 'osm', 'source-layer': 'transportation', minzoom: 14.5, filter: ['all', cls('rail'), ['!', brunnel('tunnel')]], paint: { 'line-color': '#746a63', 'line-width': ['interpolate', ['linear'], ['zoom'], 14.5, 4, 18, 11], 'line-dasharray': [0.2, 1.2] } },
    {
      id: 'buildings', type: 'fill-extrusion', source: 'osm', 'source-layer': 'building', minzoom: 14,
      filter: ['!=', ['get', 'hide_3d'], true],
      paint: {
        // Intonaci diversi da edificio a edificio, più freddi sui palazzi alti.
        'fill-extrusion-color': ['coalesce', ['get', 'colour'], ['step', ['coalesce', ['get', 'render_height'], 5],
          ['match', ['%', ['to-number', ['id'], 0], 7], 0, '#eee3d2', 1, '#e6d3b8', 2, '#f3ece0', 3, '#e3c8ae', 4, '#e4dfd6', 5, '#ead9bf', '#d9d3c8'],
          40, '#d5d8d5', 100, '#b9ccd3']],
        'fill-extrusion-height': ['interpolate', ['linear'], ['zoom'], 14, 0, 15, ['coalesce', ['get', 'render_height'], 5]],
        'fill-extrusion-base': ['interpolate', ['linear'], ['zoom'], 14, 0, 15, ['coalesce', ['get', 'render_min_height'], 0]],
        'fill-extrusion-vertical-gradient': true, 'fill-extrusion-opacity': 0.96,
      },
    },
    {
      id: 'road-names', type: 'symbol', source: 'osm', 'source-layer': 'transportation_name', minzoom: 14.5,
      layout: { 'symbol-placement': 'line', 'text-field': NAME, 'text-font': REG, 'text-size': ['interpolate', ['linear'], ['zoom'], 14, 10.5, 18, 14], 'symbol-spacing': 380 },
      paint: { 'text-color': '#4a4038', 'text-halo-color': '#fffaf0', 'text-halo-width': 1.6 },
    },
    ...['line', 'point'].map((placement) => ({
      id: `water-names-${placement}`, type: 'symbol', source: 'osm', 'source-layer': 'water_name',
      filter: placement === 'line' ? IS_LINE : ['!', IS_LINE],
      layout: { 'text-field': NAME, 'text-font': ITAL, 'text-size': placement === 'line' ? 14 : ['match', ['get', 'class'], 'lake', 11, 15], 'text-letter-spacing': 0.1, 'symbol-placement': placement },
      paint: { 'text-color': '#07515f', 'text-halo-color': 'rgba(190,240,240,.7)', 'text-halo-width': 1.2 },
    })),
    {
      id: 'poi', type: 'symbol', source: 'osm', 'source-layer': 'poi', minzoom: 15.5, filter: ['<=', ['get', 'rank'], 6],
      layout: { 'text-field': NAME, 'text-font': REG, 'text-size': 11, 'text-max-width': 8, 'text-padding': 12 },
      paint: { 'text-color': '#7a3f2b', 'text-halo-color': '#fffaf0', 'text-halo-width': 1.4 },
    },
    {
      id: 'districts', type: 'symbol', source: 'osm', 'source-layer': 'place', minzoom: 11, maxzoom: 16, filter: cls('suburb', 'neighbourhood', 'quarter'),
      layout: { 'text-field': NAME, 'text-font': BOLD, 'text-size': 13, 'text-transform': 'uppercase', 'text-letter-spacing': 0.14, 'text-max-width': 8 },
      paint: { 'text-color': '#5b4637', 'text-halo-color': '#fff6e2', 'text-halo-width': 1.6 },
    },
    {
      id: 'towns', type: 'symbol', source: 'osm', 'source-layer': 'place', maxzoom: 14, filter: cls('city', 'town', 'village', 'country'),
      layout: { 'text-field': NAME, 'text-font': BOLD, 'text-size': ['match', ['get', 'class'], 'country', 20, 'city', 19, 'town', 15, 12], 'symbol-sort-key': ['get', 'rank'] },
      paint: { 'text-color': '#2f2722', 'text-halo-color': '#fff6e2', 'text-halo-width': 2 },
    },
  ],
});

const KEEP_ON_SATELLITE = /^(land|satellite|road-names|water-names-line|water-names-point|poi|districts|towns)$/;
export function setSatellite(map, on) {
  for (const l of map.getStyle().layers) {
    if (l.id === 'satellite') map.setLayoutProperty(l.id, 'visibility', on ? 'visible' : 'none');
    else if (!KEEP_ON_SATELLITE.test(l.id)) map.setLayoutProperty(l.id, 'visibility', on ? 'none' : 'visible');
  }
}
