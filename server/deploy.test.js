import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApi } from './api.js';
import { applyRestore, askRestore, backup, listBackups } from './backup.js';
import { readConfig } from './config.js';
import { openDb } from './db.js';

const addUser = (db, name) => db.prepare("INSERT INTO users (id, name, salt, hash, created) VALUES (?, ?, '', '', 0)").run(name, name);
const names = (db) => db.prepare('SELECT name FROM users ORDER BY name').all().map((u) => u.name);

test('su Railway usa il volume e senza volume non parte', () => {
  assert.throws(() => readConfig({ RAILWAY_PROJECT_ID: 'x' }), /volume/i);
  const c = readConfig({ RAILWAY_PROJECT_ID: 'x', RAILWAY_VOLUME_MOUNT_PATH: '/data', PORT: '1234' });
  assert.equal(c.file, join('/data', 'quests.db')); assert.equal(c.port, 1234); assert.ok(c.secure && c.trustProxy);
  assert.equal(readConfig({}).trustProxy, false);
});

test('copie: una al giorno, ne restano sette, ripristino al riavvio', () => {
  const dir = mkdtempSync(join(tmpdir(), 'maps-')), file = join(dir, 'quests.db'), copies = join(dir, 'backups');
  try {
    let db = openDb(file); addUser(db, 'prima');
    for (let d = 1; d <= 9; d++) assert.ok(backup(db, copies, `2026-01-0${d}`));
    assert.equal(backup(db, copies, '2026-01-09'), null);
    assert.equal(listBackups(copies).length, 7); assert.equal(listBackups(copies)[0], 'quests-2026-01-03.db');
    addUser(db, 'dopo');
    assert.throws(() => askRestore(copies, '../quests.db')); assert.throws(() => askRestore(copies, 'boh.db'));
    askRestore(copies, 'quests-2026-01-09.db'); db.close();
    assert.equal(applyRestore(file, copies), 'quests-2026-01-09.db');
    db = openDb(file); assert.deepEqual(names(db), ['prima']); db.close();
    assert.equal(applyRestore(file, copies), null, 'non si ripete al riavvio successivo');
    const old = openDb(join(copies, listBackups(copies).find((f) => f.startsWith('prima')))); assert.deepEqual(names(old), ['dopo', 'prima']); old.close();
    writeFileSync(join(copies, 'quests-2026-01-08.db'), 'rovinato'); assert.throws(() => askRestore(copies, 'quests-2026-01-08.db'));
    assert.ok(readFileSync(file).length > 0);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('dietro un proxy: salute, host originale, limite per indirizzo reale', async () => {
  const api = createApi({ file: ':memory:', secure: true, trustProxy: true }), server = createServer(api.handle);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${server.address().port}/api/`;
  const reg = (name, ip, origin = 'https://app.example') => fetch(`${url}register`, { method: 'POST', headers: { 'content-type': 'application/json', origin, 'x-forwarded-host': 'app.example', 'x-real-ip': ip }, body: JSON.stringify({ name, password: 'breve', adult: true }) });
  try {
    assert.equal((await fetch(`${url}health`)).status, 200);
    assert.equal((await reg('uno', '1.1.1.1', 'https://altro.example')).status, 403);
    for (let i = 0; i < 10; i++) assert.equal((await reg('uno', '1.1.1.1')).status, 400);
    assert.equal((await reg('uno', '1.1.1.1')).status, 429);
    assert.equal((await reg('uno', '2.2.2.2')).status, 400);
  } finally { api.close(); server.closeAllConnections(); server.close(); }
});
