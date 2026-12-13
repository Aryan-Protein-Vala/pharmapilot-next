import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export const dynamic = 'force-dynamic';

const pageSize = 25;
const searchLimit = 1000;

export function GET(request: Request) {
  const file = process.env.CATALOG_DB_PATH || resolve('data', 'reference.sqlite');
  if (!existsSync(file)) {
    return Response.json({ catalog: null, products: [], hasMore: false });
  }

  const params = new URL(request.url).searchParams;
  const query = (params.get('q') || '').trim().slice(0, 100);
  const tokens = (query.match(/[\p{L}\p{N}\p{M}]+/gu) || []).slice(0, 8);
  const searchable = tokens.join('').length >= 2;
  const offset = Number(params.get('offset') || 0);
  const id = params.has('id') ? Number(params.get('id')) : undefined;
  if (!Number.isSafeInteger(offset) || offset < 0 || offset > (query ? searchLimit : 10_000_000) ||
      (id !== undefined && (!Number.isSafeInteger(id) || id < 1))) {
    return Response.json({ error: 'Invalid catalog page or product.' }, { status: 400 });
  }

  try {
    const database = new DatabaseSync(file, { readOnly: true });
    try {
      const catalog = database.prepare('SELECT * FROM catalog_metadata').get() ?? null;

      if (id !== undefined) {
        const product = database.prepare('SELECT * FROM products WHERE id = ?').get(id);
        return product ? Response.json({ catalog, product }) :
          Response.json({ error: 'This catalog product is unavailable.' }, { status: 404 });
      }

      const products = !query ? database.prepare('SELECT * FROM products ORDER BY id LIMIT ? OFFSET ?')
        .all(pageSize + 1, offset) : searchable ? database.prepare(`
          SELECT p.*
          FROM product_search
          JOIN products p ON p.id = product_search.rowid
          WHERE product_search MATCH ?
          ORDER BY rank
          LIMIT ? OFFSET ?
        `).all(tokens.map((token) => `"${token}"*`).join(' AND '), pageSize + 1, offset) : [];
      const capped = !!query && offset >= searchLimit && products.length > pageSize;
      return Response.json({ catalog, products: products.slice(0, pageSize), hasMore: !capped && products.length > pageSize, capped });
    } finally {
      database.close();
    }
  } catch (error) {
    console.error('Reference catalog query failed', error);
    return Response.json({ error: 'The medicine catalog is temporarily unavailable.' }, { status: 503 });
  }
}
