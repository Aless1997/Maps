// Server unico per la pubblicazione: API + pagina compilata in dist/.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { gzip } from 'node:zlib';
import { createApi } from './api.js';
import { applyRestore, backup } from './backup.js';
import { readConfig } from './config.js';

const root = fileURLToPath(new URL('../dist', import.meta.url)), pack = promisify(gzip);
let cfg;
try { cfg = readConfig(); } catch (e) { console.error(e.message); process.exit(1); }

const restored = applyRestore(cfg.file, cfg.backups);
if (restored) console.log(`Ripristinata la copia ${restored}.`);
const api = createApi(cfg);
const save = () => { try { const n = backup(api.db, cfg.backups); if (n) console.log(`Copia di sicurezza creata: ${n}`); } catch (e) { console.error('Copia di sicurezza non riuscita:', e.message); } };
save(); setInterval(save, 36e5).unref();

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.woff': 'font/woff', '.svg': 'image/svg+xml' };
const files = new Map(); // i file compilati non cambiano mentre il server è acceso
async function load(file) {
  if (!files.has(file)) {
    const raw = await readFile(file), ext = extname(file);
    files.set(file, { raw, zip: ['.html', '.js', '.css', '.svg'].includes(ext) ? await pack(raw) : null, type: TYPES[ext] || 'application/octet-stream' });
  }
  return files.get(file);
}

const server = createServer(async (req, res) => {
  if (req.url.startsWith('/api/')) return api.handle(req, res);
  try {
    const path = decodeURIComponent(new URL(req.url, 'http://x').pathname), file = normalize(join(root, path === '/' ? 'index.html' : path));
    if (!file.startsWith(root + sep)) throw 0;
    const f = await load(file), zip = f.zip && /\bgzip\b/.test(req.headers['accept-encoding'] || '');
    res.writeHead(200, {
      'Content-Type': f.type, 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', Vary: 'Accept-Encoding', ...(zip && { 'Content-Encoding': 'gzip' }),
      'Cache-Control': path.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
    });
    res.end(zip ? f.zip : f.raw);
  } catch { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('Non trovato'); }
});
server.listen(cfg.port, () => console.log(`Pronto sulla porta ${cfg.port}`));
for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => { api.close(); process.exit(0); });
