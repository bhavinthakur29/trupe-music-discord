import { mkdirSync, readdirSync, rmSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { config, ROOT } from '../src/config/index.js';

const KEEP = 7;
const dir = join(ROOT, 'backups');
mkdirSync(dir, { recursive: true });

const target = join(dir, `trupe-${new Date().toISOString().slice(0, 10)}.db`);
rmSync(target, { force: true });
const db = new DatabaseSync(config.dbPath);
db.exec('PRAGMA busy_timeout = 5000');
db.exec(`VACUUM INTO '${target.replaceAll("'", "''")}'`);
db.close();

for (const old of readdirSync(dir).filter((f) => /^trupe-.*\.db$/.test(f)).sort().slice(0, -KEEP)) {
  unlinkSync(join(dir, old));
}
console.log(`Backed up to ${target}`);
