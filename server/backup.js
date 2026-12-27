// Copie giornaliere del database, nella cartella backups accanto al file.
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const DAILY = /^quests-\d{4}-\d{2}-\d{2}\.db$/, KEEP = 7;
export const listBackups = (dir) => (existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.db')).sort() : []);

// VACUUM INTO produce una copia coerente anche mentre il server lavora.
export function backup(db, dir, day = new Date().toISOString().slice(0, 10), force = false) {
  mkdirSync(dir, { recursive: true });
  const name = `quests-${day}.db`, file = join(dir, name), tmp = `${file}.tmp`;
  if (existsSync(file) && !force) return null;
  rmSync(tmp, { force: true });
  db.prepare('VACUUM INTO ?').run(tmp);
  renameSync(tmp, file);
  for (const old of listBackups(dir).filter((f) => DAILY.test(f)).slice(0, -KEEP)) rmSync(join(dir, old));
  return name;
}

const request = (dir) => join(dir, 'ripristina.txt');
// Il ripristino avviene al riavvio, mai mentre il server ha il database aperto.
export function askRestore(dir, name) {
  if (name !== basename(name) || !listBackups(dir).includes(name)) throw new Error('Copia non trovata. Usa "backups" per vedere l’elenco.');
  const copy = new DatabaseSync(join(dir, name), { readOnly: true });
  try { if (copy.prepare('PRAGMA integrity_check').get().integrity_check !== 'ok') throw new Error('Questa copia è danneggiata.'); } finally { copy.close(); }
  writeFileSync(request(dir), name);
}
export function applyRestore(file, dir) {
  if (!existsSync(request(dir))) return null;
  const name = readFileSync(request(dir), 'utf8').trim(), from = join(dir, basename(name));
  if (!existsSync(from)) { rmSync(request(dir)); return null; }
  if (existsSync(file)) {
    const db = new DatabaseSync(file), saved = join(dir, `prima-del-ripristino-${Date.now()}.db`);
    try { db.prepare('VACUUM INTO ?').run(saved); }
    catch { copyFileSync(file, saved); } // database rovinato: si conserva così com'è
    finally { db.close(); }
  }
  for (const end of ['-wal', '-shm']) rmSync(file + end, { force: true });
  copyFileSync(from, file);
  rmSync(request(dir));
  return name;
}
