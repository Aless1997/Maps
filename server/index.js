// Server unico per la pubblicazione: API + pagina compilata in dist/.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApi } from './api.js';

const root = fileURLToPath(new URL('../dist', import.meta.url));
// SECURE=0 solo per prove locali senza HTTPS.
const api = createApi({ file: process.env.DB_FILE || fileURLToPath(new URL('../data/quests.db', import.meta.url)), secure: process.env.SECURE !== '0', trustProxy: process.env.TRUST_PROXY === '1' });
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.woff': 'font/woff', '.svg': 'image/svg+xml' };

const server = createServer(async (req, res) => {
  if (req.url.startsWith('/api/')) return api.handle(req, res);
  try {
    const path = decodeURIComponent(new URL(req.url, 'http://x').pathname), file = normalize(join(root, path === '/' ? 'index.html' : path));
    if (!file.startsWith(root + sep)) throw 0;
    const data = await readFile(file);
    res.writeHead(200, { 'Content-Type': TYPES[extname(file)] || 'application/octet-stream', 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Cache-Control': path.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache' });
    res.end(data);
  } catch { res.writeHead(404).end('Non trovato'); }
});
const port = Number(process.env.PORT) || 8080;
server.listen(port, () => console.log(`Pronto su http://localhost:${port}`));
for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => { api.close(); process.exit(0); });
