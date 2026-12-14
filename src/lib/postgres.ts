import { setTimeout as delay } from 'node:timers/promises';
import { attachDatabasePool } from '@vercel/functions';
import { Pool, type PoolClient, type QueryResult } from 'pg';
import type { InArgs, InStatement, ResultSet, Row, TransactionMode } from '@libsql/client';

export type DatabaseResult = Pick<ResultSet, 'rows' | 'rowsAffected'>;
export interface DatabaseTransaction {
  execute(statement: InStatement): Promise<DatabaseResult>;
  commit(): Promise<void>;
  close(): void | Promise<void>;
}
export interface StoreDatabase {
  execute(statement: InStatement, args?: InArgs): Promise<DatabaseResult>;
  batch(statements: InStatement[], mode?: TransactionMode): Promise<DatabaseResult[]>;
  transaction(mode?: TransactionMode): Promise<DatabaseTransaction>;
  close(): void | Promise<void>;
}

const numericTypes = new Set([20, 1700]); // Aggregate counts and sums in PostgreSQL.

export function schemaIdentifier(value: string) {
  if (!/^[a-z][a-z0-9_]{0,62}$/.test(value)) throw new Error('Invalid database schema.');
  return `"${value}"`;
}

export function tenantSchema(id: string) {
  if (!/^[a-f0-9]{32}$/.test(id)) throw new Error('Invalid pharmacy ID.');
  return `pharmacy_${id}`;
}

function toPostgres(statement: string) {
  let position = 0;
  return statement.replace(/'(?:[^']|'')*'|"(?:[^"]|"")*"|\?/g, (value) =>
    value === '?' ? `$${++position}` : value);
}

function resultFor(result: QueryResult): DatabaseResult {
  const rows = result.rows as Row[];
  for (const { name, dataTypeID } of result.fields) {
    if (!numericTypes.has(dataTypeID)) continue;
    for (const row of rows) {
      if (row[name] === null) continue;
      const value = Number(row[name]);
      if (!Number.isSafeInteger(value)) throw new Error('Database value exceeds the supported integer range.');
      row[name] = value;
    }
  }
  return { rows, rowsAffected: result.rowCount ?? 0 };
}

async function run(client: PoolClient, statement: InStatement, passedArgs?: InArgs) {
  const sql = typeof statement === 'string' ? statement : statement.sql;
  const args = typeof statement === 'string' ? passedArgs : statement.args;
  if (args && !Array.isArray(args)) throw new Error('Use positional SQL parameters for store queries.');
  const values = args?.map((value) => value instanceof ArrayBuffer ? Buffer.from(value) : value);
  const result = await client.query(toPostgres(sql), values);
  return Array.isArray(result) ? { rows: [], rowsAffected: 0 } : resultFor(result);
}

export class PostgresDatabase implements StoreDatabase {
  private readonly pool: Pool;
  private readonly schemaName: string;
  private readonly setSchema: string;

  constructor(connectionString: string | Pool, schema = 'pharmapilot') {
    this.schemaName = schemaIdentifier(schema);
    this.setSchema = `SET LOCAL search_path TO ${this.schemaName}, pg_catalog`;
    if (typeof connectionString !== 'string') {
      this.pool = connectionString;
      return;
    }
    let url: URL;
    try {
      url = new URL(connectionString);
      if (url.hash || !url.username || !url.password || !url.hostname) throw new Error();
      decodeURIComponent(url.password);
    } catch {
      throw new Error('DATABASE_URL is invalid. Use the pooler URI with a percent-encoded database password.');
    }
    const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
    const sslMode = url.searchParams.get('sslmode');
    url.searchParams.delete('sslmode');
    url.searchParams.delete('sslrootcert');
    url.searchParams.delete('uselibpqcompat');
    const ca = process.env.DATABASE_CA_CERT?.replaceAll('\\n', '\n');
    const hosted = process.env.VERCEL === '1';
    const supabaseSessionPool = url.hostname.endsWith('.pooler.supabase.com') && (!url.port || url.port === '5432');
    this.pool = new Pool({
      connectionString: url.href,
      ssl: local && sslMode === 'disable' ? false : { rejectUnauthorized: true, ...(ca ? { ca } : {}) },
      max: hosted && supabaseSessionPool ? 1 : 4,
      idleTimeoutMillis: hosted ? 500 : 5000,
      connectionTimeoutMillis: 10_000,
    });
    if (hosted) attachDatabasePool(this.pool);
    this.pool.on('error', (error) => console.error('Idle PostgreSQL connection closed', 'code' in error ? error.code : error.name));
  }

  forSchema(schema: string) {
    return new PostgresDatabase(this.pool, schema);
  }

  private lock(client: PoolClient) {
    return client.query('SELECT pg_advisory_xact_lock(5066824, hashtext($1))', [this.schemaName]);
  }

  private async connect(): Promise<PoolClient> {
    // Retry only refused connections. No transaction or user query has run yet.
    for (const backoff of [150, 400, 800]) {
      try {
        return await this.pool.connect();
      } catch (error) {
        if (!(error instanceof Error) || !error.message.includes('EMAXCONNSESSION')) throw error;
        await delay(backoff + Math.floor(Math.random() * 100));
      }
    }
    return this.pool.connect();
  }

  private async use<T>(work: (client: PoolClient) => Promise<T>, schema = true, writer = false) {
    const client = await this.connect();
    let releaseError: Error | undefined;
    try {
      await client.query('BEGIN');
      if (schema) await client.query(this.setSchema);
      if (writer) await this.lock(client);
      const result = await work(client);
      await client.query('COMMIT');
      return result;
    } catch (error) {
      await client.query('ROLLBACK').catch((failure: Error) => { releaseError = failure; });
      throw error;
    } finally {
      client.release(releaseError);
    }
  }

  execute(statement: InStatement, args?: InArgs) {
    return this.use((client) => run(client, statement, args));
  }

  batch(statements: InStatement[], mode: TransactionMode = 'write') {
    return this.use(async (client) => {
      const results: DatabaseResult[] = [];
      for (const statement of statements) results.push(await run(client, statement));
      return results;
    }, true, mode === 'write');
  }

  async transaction(mode: TransactionMode = 'write'): Promise<DatabaseTransaction> {
    const client = await this.connect();
    let closed = false;
    function release(error?: Error) {
      if (!closed) {
        closed = true;
        client.release(error);
      }
    }
    try {
      await client.query(mode === 'read' ? 'BEGIN READ ONLY' : 'BEGIN');
      await client.query(this.setSchema);
      if (mode === 'write') await this.lock(client);
    } catch (error) {
      release(error instanceof Error ? error : new Error('Database connection setup failed.'));
      throw error;
    }

    return {
      execute: (statement) => {
        if (closed) throw new Error('Database transaction is closed.');
        return run(client, statement);
      },
      async commit() {
        if (closed) throw new Error('Database transaction is closed.');
        await client.query('COMMIT');
        release();
      },
      async close() {
        if (closed) return;
        try {
          await client.query('ROLLBACK');
          release();
        } catch (error) {
          release(error instanceof Error ? error : new Error('Database rollback failed.'));
        }
      },
    };
  }

  async initialize(schema: string, instance: string | undefined) {
    await this.use(async (client) => {
      const find = await client.query('SELECT to_regclass($1) AS settings', [`${this.schemaName}.settings`]);
      if (find.rows[0]?.settings) {
        const metadata = await client.query(`SELECT key, value FROM ${this.schemaName}.settings WHERE key IN ('deployment_instance_id', 'postgres_schema_version')`);
        const entries = new Map(metadata.rows.map(({ key, value }) => [key, value]));
        if (entries.get('deployment_instance_id') !== instance) {
          throw new Error('This PostgreSQL workspace belongs to another deployment.');
        }
        if (entries.get('postgres_schema_version') === '1') return;
        throw new Error('The PostgreSQL workspace schema version is unsupported.');
      }

      await client.query(`CREATE SCHEMA ${this.schemaName}`);
      await client.query(this.setSchema);
      await client.query(`REVOKE ALL ON SCHEMA ${this.schemaName} FROM PUBLIC`);
      await client.query(schema);
      await client.query("INSERT INTO settings (key, value) VALUES ('deployment_instance_id', $1), ('postgres_schema_version', '1')", [instance]);
    }, false, true);
  }

  close() {
    return this.pool.end();
  }
}
