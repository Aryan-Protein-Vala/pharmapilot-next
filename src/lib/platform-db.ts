import { getDb, postgresSchema } from './db';
import { PostgresDatabase, schemaIdentifier, tenantSchema, type DatabaseTransaction } from './postgres';

export const platformEnabled = () => process.env.ERP_PLATFORM_MODE === '1';
export const pharmacyCodePattern = /^[a-z0-9][a-z0-9-]{2,39}$/;
const platformSchema = 'pharmapilot_platform';

const schema = `
CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE pharmacies (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'blocked', 'archived')),
  created_at TEXT NOT NULL
);
CREATE TABLE access_accounts (
  id TEXT PRIMARY KEY,
  pharmacy_id TEXT NOT NULL REFERENCES pharmacies(id),
  username TEXT NOT NULL,
  name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('admin', 'staff')),
  password_hash TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
  removed_at TEXT,
  created_at TEXT NOT NULL
);
CREATE UNIQUE INDEX idx_live_account_username ON access_accounts(pharmacy_id, username) WHERE removed_at IS NULL;
CREATE UNIQUE INDEX idx_pharmacy_owner ON access_accounts(pharmacy_id) WHERE role = 'admin' AND removed_at IS NULL;
CREATE TABLE access_sessions (
  token_hash TEXT PRIMARY KEY,
  account_id TEXT REFERENCES access_accounts(id) ON DELETE CASCADE,
  owner_fingerprint TEXT,
  expires_at BIGINT NOT NULL,
  CHECK ((account_id IS NULL) <> (owner_fingerprint IS NULL))
);
CREATE INDEX idx_platform_sessions_account ON access_sessions(account_id);
CREATE INDEX idx_platform_sessions_expiry ON access_sessions(expires_at);
CREATE TABLE access_attempts (key TEXT PRIMARY KEY, until_at BIGINT NOT NULL, count INTEGER NOT NULL);
CREATE INDEX idx_platform_attempts_expiry ON access_attempts(until_at);
`;

let root: PostgresDatabase | undefined;
let control: PostgresDatabase | undefined;
let ready: Promise<void> | undefined;

function postgres() {
  const db = getDb();
  if (!(db instanceof PostgresDatabase)) throw new Error('Platform mode requires PostgreSQL.');
  return db;
}

export async function platformDb() {
  const db = postgres();
  const instance = process.env.ERP_INSTANCE_ID;
  if (!instance || !/^[a-z0-9][a-z0-9-]{2,62}$/.test(instance)) throw new Error('Set ERP_INSTANCE_ID for the platform.');
  if (root !== db || !control || !ready) {
    root = db;
    control = db.forSchema(platformSchema);
    ready = control.initialize(schema, instance).catch((error) => {
      ready = undefined;
      throw error;
    });
  }
  await ready;
  return control;
}

export function pharmacyDb(id: string) {
  return postgres().forSchema(tenantSchema(id));
}

export async function provisionStore(transaction: DatabaseTransaction, id: string) {
  const target = schemaIdentifier(tenantSchema(id));
  await transaction.execute(`CREATE SCHEMA ${target}`);
  await transaction.execute(`REVOKE ALL ON SCHEMA ${target} FROM PUBLIC`);
  await transaction.execute(`SET LOCAL search_path TO ${target}, pg_catalog`);
  await transaction.execute(postgresSchema);
  await transaction.execute(`SET LOCAL search_path TO ${schemaIdentifier(platformSchema)}, pg_catalog`);
}
