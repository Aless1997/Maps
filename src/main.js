import { Map as GLMap, Marker, AttributionControl, setWorkerUrl } from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import { LocateFixed, Satellite, Box, Crosshair, Plus, Minus, List, Navigation } from 'lucide';
import 'maplibre-gl/dist/maplibre-gl.css';
import '@fontsource/barlow/400.css';
import '@fontsource/barlow/600.css';
import '@fontsource/barlow-condensed/600.css';
import './app.css';
import { buildStyle, addTextures, setSatellite } from './style.js';
import { Fog } from './fog.js';
import { Quests, ARRIVE_M, LEVEL_POINTS, ZONE_M, levelOf, distance, offset } from './quests.js';
import { $, h, icon, metres, toast, guard } from './ui.js';
import { badge, createPanels } from './panels.js';

setWorkerUrl(workerUrl);
const START = [12.4795, 41.9125]; // Roma, vicino a Villa Borghese

let saved = null;
try { saved = JSON.parse(localStorage.getItem('player')); } catch { /* si riparte */ }
let pos = Array.isArray(saved) ? saved : START;

const map = new GLMap({
  container: 'map', style: buildStyle(), center: pos, zoom: 16.1, pitch: 50, bearing: -18,
  minZoom: 3, maxZoom: 19.5, maxPitch: 60, keyboard: false, attributionControl: false,
});
map.addControl(new AttributionControl({ compact: true }), 'bottom-left');
map.on('style.load', () => addTextures(map));
// Su telefono i crediti partono raccolti nell'icona, per non coprire la mappa.
if (innerWidth <= 700) map.once('load', () => document.querySelector('.maplibregl-ctrl-attrib')?.classList.remove('maplibregl-compact-show'));
map.on('styleimagemissing', () => addTextures(map));

const fog = new Fog(map, 'sim');
const quests = new Quests();
const panels = createPanels({
  map, quests, pos: () => pos,
  focus(center, padding, zoom) { follow = false; target = null; map.easeTo({ center, zoom: Math.max(map.getZoom(), zoom), padding }); },
  resetFog() { fog.reset(); fog.visit(pos); updateHud(); },
});
if (import.meta.env.DEV) Object.assign(window, { map, fog, quests });

/* ---------- giocatore e movimento ---------- */
const arrow = h('div', { class: 'me' });
arrow.innerHTML = '<svg viewBox="0 0 40 40"><path d="M20 4 33 34 20 27 7 34Z"/></svg>';
const me = new Marker({ element: arrow, rotationAlignment: 'map', pitchAlignment: 'map' }).setLngLat(pos).addTo(map);
let follow = true, target = null, gpsId = null, lastSave = 0;
const keys = new Set();

function moveTo(next, heading) {
  pos = next;
  me.setLngLat(pos);
  if (heading != null) me.setRotation(heading);
  fog.visit(pos);
  if (follow && !map.isMoving()) map.setCenter(pos);
  if (gpsId == null && performance.now() - lastSave > 1000) { lastSave = performance.now(); localStorage.setItem('player', JSON.stringify(pos)); }
  updateHud();
}

const DIRS = { KeyW: [0, 1], ArrowUp: [0, 1], KeyS: [0, -1], ArrowDown: [0, -1], KeyA: [-1, 0], ArrowLeft: [-1, 0], KeyD: [1, 0], ArrowRight: [1, 0] };
const typing = (e) => /INPUT|TEXTAREA|SELECT/.test(e.target.tagName);
addEventListener('keydown', (e) => {
  if (e.key === 'Escape') return panels.close();
  if (typing(e) || e.ctrlKey || e.metaKey || e.altKey || !DIRS[e.code]) return;
  e.preventDefault(); keys.add(e.code); start();
});
addEventListener('keyup', (e) => keys.delete(e.code));
addEventListener('blur', () => keys.clear());

let running = false, last = 0;
function start() { if (!running && gpsId == null) { running = true; last = performance.now(); requestAnimationFrame(step); } }
function step(now) {
  const dt = Math.min(0.1, Math.max(0, (now - last) / 1000)); last = now;
  let dx = 0, dy = 0;
  for (const k of keys) { dx += DIRS[k][0]; dy += DIRS[k][1]; }
  const speed = 45; // m/s: volutamente rapido, è una simulazione
  if (gpsId != null) { running = false; return; }
  if (dx || dy) {
    target = null; follow = true;
    const heading = map.getBearing() + Math.atan2(dx, dy) * 180 / Math.PI;
    moveTo(offset(pos, speed * dt, heading), heading);
  } else if (target) {
    const d = distance(pos, target), r = Math.PI / 180;
    const heading = Math.atan2((target[0] - pos[0]) * Math.cos(pos[1] * r), target[1] - pos[1]) / r;
    if (d <= speed * dt) { moveTo(target, heading); target = null; } else moveTo(offset(pos, speed * dt, heading), heading);
  } else if (!keys.size) { running = false; return; }
  requestAnimationFrame(step);
}

map.on('dragstart', () => { follow = false; });
map.on('click', (e) => {
  if (panels.place([e.lngLat.lng, e.lngLat.lat])) return;
  if (gpsId != null) return;
  target = [e.lngLat.lng, e.lngLat.lat]; follow = true; start();
});

function toggleGps(btn) {
  if (gpsId != null) return stopGps(btn);
  if (!navigator.geolocation) return toast('Questo browser non offre la posizione.');
  target = null; keys.clear();
  let first = true, prev = null;
  gpsId = navigator.geolocation.watchPosition(({ coords: c }) => {
    if (c.accuracy > 80) { if (first) toast('Segnale GPS debole: aspetto una posizione più precisa.'); return; }
    const p = [c.longitude, c.latitude];
    if (first) { first = false; follow = true; fog.load('gps'); map.jumpTo({ center: p, zoom: 16.5 }); }
    // Riempie i vuoti tra due rilevazioni vicine, senza collegare i salti.
    const d = prev ? distance(prev, p) : 0;
    if (d > 20 && d < 200) for (let t = 20 / d; t < 1; t += 20 / d) fog.visit([prev[0] + (p[0] - prev[0]) * t, prev[1] + (p[1] - prev[1]) * t]);
    prev = p; moveTo(p, c.heading);
  }, (err) => {
    if (err.code === 1) { stopGps(btn); toast('Posizione non consentita. Puoi continuare con la simulazione.'); }
    else toast('Posizione non disponibile al momento.');
  }, { enableHighAccuracy: true, maximumAge: 2000, timeout: 20000 });
  btn.setAttribute('aria-pressed', 'true');
}
function stopGps(btn) {
  navigator.geolocation.clearWatch(gpsId); gpsId = null;
  btn.setAttribute('aria-pressed', 'false');
  fog.load('sim'); moveTo(pos);
}

/* ---------- comandi ---------- */
const tool = (i, label, fn, pressed) => {
  const b = h('button', { title: label, 'aria-label': label, 'aria-pressed': pressed, onclick: () => fn(b) }, icon(i));
  return b;
};
const flip = (b) => { const on = b.getAttribute('aria-pressed') !== 'true'; b.setAttribute('aria-pressed', String(on)); return on; };
$('tools').append(
  tool(LocateFixed, 'Usa la mia posizione', toggleGps, 'false'),
  tool(Crosshair, 'Torna al giocatore', () => { follow = true; map.easeTo({ center: pos, zoom: Math.max(map.getZoom(), 16) }); }),
  tool(Box, 'Vista inclinata', (b) => map.easeTo({ pitch: flip(b) ? 50 : 0 }), 'true'),
  tool(Satellite, 'Vista satellite', (b) => setSatellite(map, flip(b)), 'false'),
  tool(Plus, 'Avvicina', () => map.zoomIn()),
  tool(Minus, 'Allontana', () => map.zoomOut()),
);
$('open-list').append(icon(List), 'Side quest', h('i', { class: 'count', id: 'todo', hidden: true }));
$('open-create').append(icon(Plus), 'Crea quest');
$('open-list').onclick = () => panels.open.list();
$('open-create').onclick = () => panels.open.create();
$('player').onclick = () => panels.open.account();

/* ---------- quest sulla mappa ---------- */
const pins = new Map();
function renderPins() {
  const live = new Set();
  for (const q of quests.list) {
    if (q.status === 'done') continue;
    live.add(q.id);
    if (!pins.has(q.id)) {
      const el = h('button', { class: 'pin', 'aria-label': q.title, title: q.title, onclick: (e) => { e.stopPropagation(); panels.open.quest(q.id, true); } }, badge(q.cat));
      pins.set(q.id, new Marker({ element: el, anchor: 'bottom' }).setLngLat(q.pos).addTo(map));
    }
    const c = pins.get(q.id).getElement().classList;
    c.toggle('on', q.status !== 'open'); c.toggle('mine', q.role === 'owner');
    pins.get(q.id).setLngLat(q.pos); // da zona a punto esatto quando si viene scelti
  }
  for (const [id, m] of pins) if (!live.has(id)) { m.remove(); pins.delete(id); }
  fog.setZones(quests.list.filter((q) => q.approx && q.status !== 'done').map((q) => q.pos), ZONE_M);
}

/* ---------- HUD ---------- */
let hudKey = '';
function updateHud() {
  const u = quests.user, p = u?.points ?? 0, q = quests.active, km = fog.area / 1e6;
  $('area').textContent = `${km.toLocaleString('it', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} km²`;
  const d = q && distance(pos, q.pos), near = q && d <= ARRIVE_M;
  const key = [u?.id, p, q?.id, q?.status, near].join();
  if (key !== hudKey) {
    hudKey = key;
    $('level').textContent = levelOf(p); $('points').textContent = p.toLocaleString('it');
    $('to-next').textContent = u ? `· ${u.name}` : '· Accedi';
    $('bar').style.width = `${p % LEVEL_POINTS / LEVEL_POINTS * 100}%`;
    $('active').hidden = !q;
    if (q) $('active').replaceChildren(badge(q.cat),
      h('button', { class: 'grow', onclick: () => panels.open.quest(q.id, true) }, h('b', {}, q.title), h('small', { id: 'dist' })),
      near && q.status === 'accepted' ? h('button', { class: 'btn main', onclick: guard(() => quests.act(q.id, 'finish')) }, 'Ho finito') : h('span', { id: 'dir' }, icon(Navigation, 24)));
  }
  if (q) {
    $('dist').textContent = q.status === 'review' ? `Attendo la conferma di ${q.owner.name}` : near ? 'Sei arrivato' : `a ${metres(d)}`;
    const s = $('dir')?.firstChild;
    if (s) {
      const r = Math.PI / 180, brg = Math.atan2((q.pos[0] - pos[0]) * Math.cos(pos[1] * r), q.pos[1] - pos[1]) / r;
      s.style.transform = `rotate(${brg - map.getBearing() - 45}deg)`;
      s.style.visibility = q.status === 'review' ? 'hidden' : 'visible';
    }
  }
}
map.on('rotate', updateHud);

quests.addEventListener('change', () => {
  renderPins(); updateHud(); panels.refresh();
  $('todo').hidden = !quests.todo; $('todo').textContent = quests.todo;
});
quests.addEventListener('notice', (e) => toast(e.detail));
map.on('moveend', () => quests.look(map.getBounds()));

fog.visit(pos); updateHud(); quests.connect(); quests.look(map.getBounds());
