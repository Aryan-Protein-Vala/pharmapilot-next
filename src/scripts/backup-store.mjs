import { chmod, link, mkdtemp, rm } from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const [databasePath, outputPath] = process.argv.slice(2);
if (!databasePath || !outputPath || resolve(databasePath) === resolve(outputPath)) {
  throw new Error('Usage: npm run db:backup -- path/to/store.db path/to/backup.sqlite');
}

const target = resolve(outputPath);
const staging = await mkdtemp(join(dirname(target), '.pharmapilot-backup-'));
const snapshot = join(staging, 'snapshot.sqlite');

try {
  const source = new DatabaseSync(databasePath, { readOnly: true });
  try {
    if (!source.prepare("SELECT 1 FROM sqlite_schema WHERE name = 'sales_invoices' AND type = 'table'").get()) {
      throw new Error('The source does not contain the PharmaPilot store schema.');
    }
    source.exec('PRAGMA busy_timeout = 5000');
    source.prepare('VACUUM INTO ?').run(snapshot);
  } finally {
    source.close();
  }

  const backup = new DatabaseSync(snapshot, { readOnly: true });
  try {
    const { integrity_check: status } = backup.prepare('PRAGMA integrity_check').get();
    if (status !== 'ok') throw new Error('Backup failed integrity verification.');
  } finally {
    backup.close();
  }

  await chmod(snapshot, 0o600);
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(snapshot)) hash.update(chunk);
  await link(snapshot, target);
  console.log(`SHA-256 ${hash.digest('hex')}  ${target}`);
} finally {
  await rm(staging, { recursive: true });
}
