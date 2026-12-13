import { spawnSync } from 'node:child_process';
import { createWriteStream } from 'node:fs';
import { mkdir, rm } from 'node:fs/promises';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

if (process.env.VERCEL !== '1') process.exit(0);

const release = '45c86f98e5216d6302a8ce98d80bdac28b959219';
const repository = 'https://github.com/junioralive/Indian-Medicine-Dataset';
const file = 'data/vercel-reference-source.csv';
await mkdir('data', { recursive: true });

try {
  const response = await fetch(`https://raw.githubusercontent.com/junioralive/Indian-Medicine-Dataset/${release}/DATA/indian_medicine_data.csv`, {
    signal: AbortSignal.timeout(90_000),
  });
  if (!response.ok || !response.body) throw new Error(`Catalog download failed (${response.status}).`);
  await pipeline(Readable.fromWeb(response.body), createWriteStream(file));
  const build = spawnSync(process.execPath, ['src/scripts/build-reference-catalog.mjs', file, 'data/reference.sqlite',
    'Indian Medicine Dataset · public reference snapshot', `${repository}/tree/${release}`], { stdio: 'inherit' });
  if (build.error) throw build.error;
  if (build.status !== 0) throw new Error('Catalog indexing failed.');
} finally {
  await rm(file, { force: true });
}
