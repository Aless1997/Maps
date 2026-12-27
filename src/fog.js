// Nebbia: un canvas sopra la mappa, "bucato" dove il giocatore è passato.
const R = 6378137, CELL = 35, REVEAL_M = 110, FADE_MS = 700, SCALE = 0.5;
const rad = Math.PI / 180;
const toMerc = ([lng, lat]) => [R * lng * rad, R * Math.log(Math.tan(Math.PI / 4 + lat * rad / 2))];
const toLngLat = (x, y) => [x / R / rad, (2 * Math.atan(Math.exp(y / R)) - Math.PI / 2) / rad];

export class Fog {
  constructor(map, mode) {
    this.map = map;
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'fog';
    map.getCanvas().after(this.canvas);
    this.g = this.canvas.getContext('2d');
    this.sprite = softDisc();
    this.noise = this.g.createPattern(cloudTile(), 'repeat');
    this.player = null;
    this.load(mode);
    map.on('render', () => this.draw());
    addEventListener('pagehide', () => this.flush());
  }

  load(mode) {
    this.flush();
    this.key = `fog:${mode}`;
    this.levels = Array.from({ length: 14 }, () => new Map()); // celle visitate, sempre più grossolane
    this.covered = new Set(); this.area = 0;
    let saved = [];
    try { saved = JSON.parse(localStorage.getItem(this.key)) || []; } catch { /* salvataggio illeggibile: si riparte */ }
    for (const [x, y] of saved) this.addCell(x, y, 0);
    this.map.triggerRepaint();
  }

  reset() { localStorage.removeItem(this.key); this.dirty = false; this.load(this.key.slice(4)); }

  flush() {
    if (!this.dirty) return;
    clearTimeout(this.timer); this.dirty = false;
    try { localStorage.setItem(this.key, JSON.stringify([...this.levels[0].values()].map((c) => [c.x, c.y]))); }
    catch { /* memoria piena: la partita continua senza salvare */ }
  }

  visit(lngLat) {
    this.player = lngLat;
    const [mx, my] = toMerc(lngLat);
    if (this.addCell(Math.floor(mx / CELL), Math.floor(my / CELL), performance.now())) {
      if (!this.dirty) { this.dirty = true; this.timer = setTimeout(() => this.flush(), 1500); }
    }
    this.map.triggerRepaint();
  }

  addCell(x, y, born) {
    if (this.levels[0].has(`${x},${y}`)) return false;
    this.levels.forEach((lv, i) => {
      const cx = x >> i, cy = y >> i, k = `${cx},${cy}`;
      if (!lv.has(k)) lv.set(k, { x: cx, y: cy, born });
    });
    // Superficie esplorata, senza contare due volte le zone sovrapposte.
    const cos = 1 / Math.cosh(((y + 0.5) * CELL) / R), side = CELL * cos, n = Math.ceil(REVEAL_M / side);
    for (let i = -n; i <= n; i++) for (let j = -n; j <= n; j++) {
      if (Math.hypot(i, j) * side > REVEAL_M * 0.8) continue;
      const k = `${x + i},${y + j}`;
      if (!this.covered.has(k)) { this.covered.add(k); this.area += side * side; }
    }
    return true;
  }

  // Trasformazione locale metri Mercatore → pixel: segue zoom, rotazione e inclinazione.
  basis(mx, my, d) {
    const p = this.map.project(toLngLat(mx, my)), e = this.map.project(toLngLat(mx + d, my)), n = this.map.project(toLngLat(mx, my + d));
    return [(e.x - p.x) / d * SCALE, (e.y - p.y) / d * SCALE, (n.x - p.x) / d * SCALE, (n.y - p.y) / d * SCALE, p.x * SCALE, p.y * SCALE];
  }

  setZones(list, metres) { this.zones = list; this.zoneM = metres; this.map.triggerRepaint(); }

  // Zone approssimative delle quest: stanno sopra la nebbia, altrimenti non si vedrebbero.
  drawZones() {
    if (!this.zones?.length || this.map.getZoom() < 13) return;
    const { g } = this, view = this.map.getBounds();
    g.globalCompositeOperation = 'source-over';
    g.fillStyle = 'rgba(255,200,61,.13)'; g.strokeStyle = 'rgba(255,200,61,.9)'; g.lineWidth = 1.2;
    for (const p of this.zones) {
      const near = Math.abs(p[1] - this.map.getCenter().lat) < 0.1 + view.getNorth() - view.getSouth();
      if (!near) continue;
      const [mx, my] = toMerc(p), r = this.zoneM / Math.cos(p[1] * rad), m = this.basis(mx, my, r);
      g.setTransform(m[0] * r, m[1] * r, m[2] * r, m[3] * r, m[4], m[5]);
      g.beginPath(); g.arc(0, 0, 1, 0, 2 * Math.PI);
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.setLineDash([5, 4]); g.fill(); g.stroke();
    }
  }

  draw() {
    const { map, canvas, g } = this, el = map.getContainer();
    const w = Math.round(el.clientWidth * SCALE), h = Math.round(el.clientHeight * SCALE);
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.globalCompositeOperation = 'copy';
    g.fillStyle = 'rgba(20,31,43,.9)'; g.fillRect(0, 0, w, h);
    g.globalCompositeOperation = 'source-over';

    const c = map.getCenter(), [cx, cy] = toMerc([c.lng, c.lat]);
    const mpp = 78271.517 / 2 ** map.getZoom(); // metri Mercatore per pixel
    const b = this.basis(cx, cy, mpp * 20);

    // Nuvole ancorate al terreno, con dissolvenza fra due scale durante lo zoom.
    const o = Math.log2(mpp * 700), k = Math.floor(o), f = o - k;
    for (const [oct, a] of [[k, 1 - f], [k + 1, f]]) {
      const period = 2 ** oct, u = period / 256, ox = ((cx % period) + period) % period / u, oy = ((cy % period) + period) % period / u;
      g.setTransform(b[0] * u, b[1] * u, b[2] * u, b[3] * u, b[4], b[5]);
      g.translate(-ox, -oy);
      g.globalAlpha = a * 0.55; g.fillStyle = this.noise; g.fillRect(-3000, -3000, 6000, 6000);
    }

    g.globalCompositeOperation = 'destination-out';
    const lvl = Math.max(0, Math.min(13, Math.ceil(Math.log2((mpp * 7) / CELL))));
    const size = CELL * 2 ** lvl, now = performance.now();
    const bd = map.getBounds(), sw = toMerc([bd.getWest(), Math.max(-85, bd.getSouth())]), ne = toMerc([bd.getEast(), Math.min(85, bd.getNorth())]);
    const r = Math.max(REVEAL_M / Math.cos(c.lat * rad), size * 1.3);
    let fading = false;
    const punch = (mx, my, alpha) => {
      const m = this.basis(mx, my, r);
      g.setTransform(m[0] * r, m[1] * r, m[2] * r, m[3] * r, m[4], m[5]);
      g.globalAlpha = alpha; g.drawImage(this.sprite, -1, -1, 2, 2);
    };
    for (const cell of this.levels[lvl].values()) {
      const mx = (cell.x + 0.5) * size, my = (cell.y + 0.5) * size;
      if (mx < sw[0] - r || mx > ne[0] + r || my < sw[1] - r || my > ne[1] + r) continue;
      const a = cell.born ? Math.min(1, (now - cell.born) / FADE_MS) : 1;
      if (a < 1) fading = true;
      punch(mx, my, a);
    }
    if (this.player) punch(...toMerc(this.player), 1);
    g.globalAlpha = 1;
    this.drawZones();
    if (fading) map.triggerRepaint();
  }
}

function softDisc() {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d'), gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  gr.addColorStop(0, '#000'); gr.addColorStop(0.5, 'rgba(0,0,0,.95)'); gr.addColorStop(0.78, 'rgba(0,0,0,.4)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
  return c;
}

// Rumore frattale ripetibile.
function cloudTile(s = 256) {
  const c = document.createElement('canvas'); c.width = c.height = s;
  const g = c.getContext('2d'), im = g.createImageData(s, s), v = new Float32Array(s * s);
  for (const [n, amp] of [[4, 0.5], [8, 0.27], [16, 0.15], [32, 0.08]]) {
    const grid = Float32Array.from({ length: n * n }, () => Math.random()), sm = (t) => t * t * (3 - 2 * t);
    for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) {
      const u = x / s * n, w = y / s * n, i = u | 0, j = w | 0, a = sm(u - i), b = sm(w - j), i1 = (i + 1) % n, j1 = (j + 1) % n;
      v[y * s + x] += amp * ((grid[j * n + i] * (1 - a) + grid[j * n + i1] * a) * (1 - b) + (grid[j1 * n + i] * (1 - a) + grid[j1 * n + i1] * a) * b);
    }
  }
  for (let i = 0; i < v.length; i++) {
    im.data.set([128, 158, 172, Math.max(0, Math.min(1, (v[i] - 0.38) * 2.6)) * 150], i * 4);
  }
  g.putImageData(im, 0, 0);
  return c;
}
