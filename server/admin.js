// Gestione da terminale: npm run admin -- <comando>
import { openDb } from './db.js';
import { askRestore, backup, listBackups } from './backup.js';
import { readConfig } from './config.js';
const cfg = readConfig(), db = openDb(cfg.file);
const [cmd, arg] = process.argv.slice(2);
const set = (sql) => console.log(db.prepare(sql).run(arg ?? '').changes ? 'Fatto.' : 'Nessun risultato.');
if (cmd === 'reports') console.table(db.prepare(`SELECT datetime(r.created / 1000, 'unixepoch') quando, a.name da, r.reason motivo, r.quest, q.title titolo, coalesce(t.name, o.name) segnalato
  FROM reports r JOIN users a ON a.id = r.author LEFT JOIN quests q ON q.id = r.quest LEFT JOIN users t ON t.id = r.target LEFT JOIN users o ON o.id = q.owner ORDER BY r.id DESC LIMIT 100`).all());
else if (cmd === 'hide') set('UPDATE quests SET hidden = 1 WHERE id = ?');
else if (cmd === 'show') set('UPDATE quests SET hidden = 0 WHERE id = ?');
else if (cmd === 'ban') { set('UPDATE users SET banned = 1 WHERE name = ?'); db.prepare("UPDATE quests SET hidden = 1 WHERE owner = (SELECT id FROM users WHERE name = ?)").run(arg ?? ''); }
else if (cmd === 'unban') set('UPDATE users SET banned = 0 WHERE name = ?');
else if (cmd === 'backup') console.log(`Creata: ${backup(db, cfg.backups, undefined, true)}`);
else if (cmd === 'backups') console.log(listBackups(cfg.backups).join('\n') || 'Nessuna copia.');
else if (cmd === 'restore') { try { askRestore(cfg.backups, arg ?? ''); console.log('Pronto. Riavvia il server per completare il ripristino.'); } catch (e) { console.error(e.message); process.exitCode = 1; } }
else console.log('Uso: npm run admin -- reports | hide <quest> | show <quest> | ban <nome> | unban <nome> | backup | backups | restore <copia>');
db.close();
