import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

/** Add new entries to the end; never edit one that has already run. */
const MIGRATIONS = [
  `CREATE TABLE guild_settings (
     guild_id         TEXT PRIMARY KEY,
     volume           INTEGER,
     loop             TEXT NOT NULL DEFAULT 'off',
     stay_connected   INTEGER NOT NULL DEFAULT 0,
     voice_channel_id TEXT,
     panel_channel_id TEXT,
     panel_message_id TEXT
   );
   CREATE TABLE sessions (
     guild_id   TEXT PRIMARY KEY,
     data       TEXT NOT NULL,
     updated_at INTEGER NOT NULL
   );`,
  `CREATE TABLE spotify_auth (
     id            INTEGER PRIMARY KEY CHECK (id = 1),
     refresh_token TEXT NOT NULL
   );`,
  `ALTER TABLE guild_settings ADD COLUMN dj_role_id TEXT;`,
  `CREATE TABLE playlists (
     user_id    TEXT NOT NULL,
     name_key   TEXT NOT NULL,
     name       TEXT NOT NULL,
     tracks     TEXT NOT NULL,
     updated_at INTEGER NOT NULL,
     PRIMARY KEY (user_id, name_key)
   );`,
  `ALTER TABLE guild_settings ADD COLUMN sound TEXT;`,
];

export function openDatabase(path) {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA busy_timeout = 3000;');
  let version = db.prepare('PRAGMA user_version').get().user_version;
  for (; version < MIGRATIONS.length; version++) {
    db.exec(`BEGIN; ${MIGRATIONS[version]} PRAGMA user_version = ${version + 1}; COMMIT;`);
  }
  return db;
}
