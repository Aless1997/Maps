import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

export function openDb(file) {
  if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec(`
    PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 3000;
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY, name TEXT NOT NULL UNIQUE COLLATE NOCASE, salt TEXT NOT NULL, hash TEXT NOT NULL,
      points INTEGER NOT NULL DEFAULT 0, banned INTEGER NOT NULL DEFAULT 0, created INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS sessions (
      token TEXT PRIMARY KEY, user TEXT NOT NULL REFERENCES users ON DELETE CASCADE, expires INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS quests (
      id TEXT PRIMARY KEY, owner TEXT NOT NULL REFERENCES users ON DELETE CASCADE, title TEXT NOT NULL, text TEXT NOT NULL,
      cat TEXT NOT NULL, effort TEXT NOT NULL, lng REAL NOT NULL, lat REAL NOT NULL, zlng REAL NOT NULL, zlat REAL NOT NULL,
      status TEXT NOT NULL DEFAULT 'open', helper TEXT REFERENCES users ON DELETE SET NULL,
      hidden INTEGER NOT NULL DEFAULT 0, created INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS quests_open ON quests (status, zlat, zlng);
    CREATE TABLE IF NOT EXISTS offers (
      quest TEXT NOT NULL REFERENCES quests ON DELETE CASCADE, user TEXT NOT NULL REFERENCES users ON DELETE CASCADE,
      text TEXT NOT NULL, created INTEGER NOT NULL, PRIMARY KEY (quest, user));
    CREATE TABLE IF NOT EXISTS messages (
      id INTEGER PRIMARY KEY, quest TEXT NOT NULL REFERENCES quests ON DELETE CASCADE,
      author TEXT NOT NULL REFERENCES users ON DELETE CASCADE, peer TEXT NOT NULL REFERENCES users ON DELETE CASCADE,
      text TEXT NOT NULL, created INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS messages_quest ON messages (quest);
    CREATE TABLE IF NOT EXISTS reviews (
      quest TEXT NOT NULL REFERENCES quests ON DELETE CASCADE, author TEXT NOT NULL REFERENCES users ON DELETE CASCADE,
      target TEXT NOT NULL REFERENCES users ON DELETE CASCADE, stars INTEGER NOT NULL, text TEXT NOT NULL,
      created INTEGER NOT NULL, PRIMARY KEY (quest, author));
    CREATE TABLE IF NOT EXISTS blocks (
      user TEXT NOT NULL REFERENCES users ON DELETE CASCADE, target TEXT NOT NULL REFERENCES users ON DELETE CASCADE,
      PRIMARY KEY (user, target));
    CREATE TABLE IF NOT EXISTS reports (
      id INTEGER PRIMARY KEY, author TEXT NOT NULL REFERENCES users ON DELETE CASCADE,
      quest TEXT, target TEXT, reason TEXT NOT NULL, created INTEGER NOT NULL, UNIQUE (author, quest, target));
  `);
  return db;
}
