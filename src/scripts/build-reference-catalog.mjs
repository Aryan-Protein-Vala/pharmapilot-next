import { createReadStream } from 'node:fs';
import { rename, rm } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { parse } from 'csv-parse';

const [inputPath, outputPath, source, sourceUrl] = process.argv.slice(2);
if (!inputPath || !outputPath || !source?.trim() || resolve(inputPath) === resolve(outputPath)) {
  throw new Error('Usage: npm run catalog:build -- input.csv output.sqlite "Dataset name and release"');
}

const url = sourceUrl ? new URL(sourceUrl) : null;
if (url && url.protocol !== 'https:') throw new Error('Use an HTTPS source URL.');

const target = resolve(outputPath);
const staging = `${target}.${randomUUID()}.tmp`;
const database = new DatabaseSync(staging);

try {
  database.exec(`
    CREATE TABLE products (
      id INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      composition TEXT NOT NULL,
      manufacturer TEXT NOT NULL,
      pack TEXT NOT NULL,
      barcode TEXT NOT NULL,
      status TEXT NOT NULL,
      UNIQUE (name, composition, manufacturer, pack, barcode, status)
    );
    CREATE TABLE catalog_metadata (source TEXT NOT NULL, built_at TEXT NOT NULL, product_count INTEGER NOT NULL, source_url TEXT);
  `);

  const insert = database.prepare('INSERT OR IGNORE INTO products (name, composition, manufacturer, pack, barcode, status) VALUES (?, ?, ?, ?, ?, ?)');
  let count = 0;
  let rowNumber = 1;
  const input = createReadStream(inputPath);
  const parser = parse({
    bom: true,
    columns: (headers) => {
      const keys = headers.map((header) => header.trim().toLowerCase());
      if (!keys.includes('name') || new Set(keys).size !== keys.length) {
        throw new Error('Expected a name column and unique CSV headers.');
      }
      return keys;
    },
    skip_empty_lines: true,
    trim: true,
    max_record_size: 64 * 1024,
  });
  input.on('error', (error) => parser.destroy(error));
  input.pipe(parser);

  database.exec('BEGIN');
  try {
    for await (const row of parser) {
      rowNumber++;
      const composition = row.composition ?? [row.short_composition1, row.short_composition2].filter(Boolean).join(' + ');
      const status = (row.is_discontinued ?? '').toLowerCase() === 'true' ? 'discontinued' : 'unspecified';
      const fields = [row.name, composition, row.manufacturer ?? row.manufacturer_name,
        row.pack ?? row.pack_size_label, row.barcode, status].map((field) => (field ?? '').trim());
      if (!fields[0] || fields.some((field) => field.length > 1000)) {
        throw new Error(`Invalid product in CSV record ${rowNumber}. A name is required and fields must be at most 1000 characters.`);
      }
      count += Number(insert.run(...fields).changes);
    }
  } finally {
    input.destroy();
  }
  if (!count) throw new Error('The input contains no products.');

  database.exec(`
    CREATE VIRTUAL TABLE product_search USING fts5(
      name, composition, manufacturer, pack, barcode,
      content='products', content_rowid='id', prefix='2 3'
    );
    INSERT INTO product_search(product_search) VALUES ('rebuild');
    INSERT INTO product_search(product_search) VALUES ('optimize');
  `);
  database.prepare('INSERT INTO catalog_metadata VALUES (?, ?, ?, ?)').run(source.trim(), new Date().toISOString(), count, url?.href ?? null);
  database.exec('COMMIT');
  if (database.prepare('PRAGMA quick_check').get()?.quick_check !== 'ok') {
    throw new Error('The generated catalog failed its integrity check.');
  }
  database.close();
  await rename(staging, target);
  console.log(`Published ${count.toLocaleString('en-IN')} products to ${target}.`);
} catch (error) {
  if (database.isOpen) database.close();
  throw error;
} finally {
  await rm(staging, { force: true });
}
