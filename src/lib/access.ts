import { createHash, randomBytes, randomUUID, scrypt, timingSafeEqual } from 'node:crypto';
import { ensureDbReady } from './db-service';

export const sessionCookie = 'pharmapilot_session';
export const sessionLifetimeSeconds = 12 * 60 * 60;
const accountPattern = /^[a-z0-9][a-z0-9._-]{2,79}$/;
const tokenPattern = /^[a-zA-Z0-9_-]{43}$/;
const digest = (text: string) => createHash('sha256').update(text).digest('hex');
const equal = (a: string, b: string) => timingSafeEqual(Buffer.from(digest(a), 'hex'), Buffer.from(digest(b), 'hex'));

export function ownerConfig() {
  const username = process.env.ERP_USERNAME?.trim().toLowerCase();
  const password = process.env.ERP_PASSWORD;
  return username && accountPattern.test(username) && password && password.length >= 24
    ? { username, password, fingerprint: digest(`pharmapilot.owner:${username}:${password}`) }
    : null;
}

export const accessRequired = () =>
  process.env.NODE_ENV === 'production' || Boolean(process.env.ERP_USERNAME || process.env.ERP_PASSWORD);

function passwordKey(password: string, salt: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(password, salt, 32, { N: 32768, r: 8, p: 3, maxmem: 48 * 1024 * 1024 }, (error, key) => {
      if (error) reject(error);
      else resolve(key);
    });
  });
}

async function hashPassword(password: string) {
  const salt = randomBytes(16);
  return `${salt.toString('hex')}:${(await passwordKey(password, salt)).toString('hex')}`;
}

export class AccessError extends Error {
  constructor(message: string, readonly status: number) { super(message); }
}

export type Principal = { username: string; name: string; role: 'admin' | 'staff' };

export function ownerOnly(path: string, method = 'GET') {
  if (path === '/api/settings' && ['GET', 'HEAD'].includes(method)) return false;
  return path === '/' || ['/dashboard', '/api/dashboard', '/access', '/settings', '/accounts', '/import', '/gst-reports', '/compliance',
    '/api/access', '/api/settings', '/api/accounts', '/api/import', '/api/gst-reports', '/api/compliance']
    .some((route) => path === route || path.startsWith(route + '/'));
}

export async function signIn(rawUsername: unknown, password: unknown, source: string) {
  const owner = ownerConfig();
  if (!owner) throw new AccessError('The workspace owner must configure sign-in first.', 503);
  const username = typeof rawUsername === 'string' ? rawUsername.trim().toLowerCase() : '';
  if (!accountPattern.test(username) || typeof password !== 'string' || password.length < 1 || password.length > 256) {
    throw new AccessError('Enter a valid user ID and password.', 400);
  }
  const db = await ensureDbReady();
  const now = Math.floor(Date.now() / 1000);
  const windowEnd = (Math.floor(now / 900) + 1) * 900;
  const limits = await db.batch([
    { sql: 'DELETE FROM access_attempts WHERE until_at <= ?', args: [now] },
    ...[`account:${username}`, `source:${source.slice(0, 128)}`].map((key) => ({
      sql: `INSERT INTO access_attempts (key, until_at, count) VALUES (?, ?, 1)
            ON CONFLICT(key) DO UPDATE SET count = access_attempts.count + 1 RETURNING count`,
      args: [digest(key), windowEnd],
    })),
  ], 'write');
  if (Number(limits[1].rows[0]?.count) > 8 || Number(limits[2].rows[0]?.count) > 40) {
    throw new AccessError('Too many sign-in attempts. Try again in 15 minutes.', 429);
  }

  const token = randomBytes(32).toString('base64url');
  const sessionHash = digest(token);
  const expires = now + sessionLifetimeSeconds;
  if (equal(username, owner.username) && equal(password, owner.password)) {
    await db.execute({
      sql: 'INSERT INTO access_sessions (token_hash, owner_fingerprint, expires_at) VALUES (?, ?, ?)',
      args: [sessionHash, owner.fingerprint, expires],
    });
  } else {
    const account = (await db.execute({
      sql: 'SELECT id, password_hash FROM access_accounts WHERE username = ? AND active = 1',
      args: [username],
    })).rows[0];
    const [salt, stored] = String(account?.password_hash || `${'0'.repeat(32)}:${'0'.repeat(64)}`).split(':');
    const key = await passwordKey(password, Buffer.from(salt, 'hex'));
    if (username === owner.username || !account || !equal(key.toString('hex'), stored)) throw new AccessError('The user ID or password is incorrect.', 401);
    const [saved] = await db.batch([{
      sql: `INSERT INTO access_sessions (token_hash, account_id, expires_at)
            SELECT ?, id, ? FROM access_accounts WHERE id = ? AND password_hash = ? AND active = 1`,
      args: [sessionHash, expires, account.id, account.password_hash],
    }], 'write');
    if (!saved.rowsAffected) throw new AccessError('Sign-in details changed. Try again.', 401);
  }
  await db.batch([
    { sql: 'DELETE FROM access_attempts WHERE key = ?', args: [digest(`account:${username}`)] },
    { sql: 'DELETE FROM access_sessions WHERE expires_at <= ?', args: [now] },
  ], 'write');
  return token;
}

export async function principalFor(token: string | undefined): Promise<Principal | null> {
  if (!token || !tokenPattern.test(token)) return null;
  const owner = ownerConfig();
  if (!owner) return null;
  const db = await ensureDbReady();
  const result = await db.execute({
    sql: `SELECT s.owner_fingerprint, a.username, a.name, a.active
          FROM access_sessions s LEFT JOIN access_accounts a ON a.id = s.account_id
          WHERE s.token_hash = ? AND s.expires_at > ?`,
    args: [digest(token), Math.floor(Date.now() / 1000)],
  });
  const row = result.rows[0];
  if (typeof row?.owner_fingerprint === 'string' && equal(row.owner_fingerprint, owner.fingerprint)) {
    return { username: owner.username, name: 'Workspace admin', role: 'admin' };
  }
  return row?.active === 1
    ? { username: String(row.username), name: String(row.name), role: 'staff' }
    : null;
}

export async function signOut(token?: string) {
  if (token && tokenPattern.test(token)) {
    const db = await ensureDbReady();
    await db.execute({ sql: 'DELETE FROM access_sessions WHERE token_hash = ?', args: [digest(token)] });
  }
}

export async function listStaff() {
  const db = await ensureDbReady();
  return (await db.execute('SELECT id, username, name, active, created_at FROM access_accounts ORDER BY username')).rows;
}

async function accountPassword(value: unknown) {
  if (typeof value !== 'string' || value.length < 14 || value.length > 256) {
    throw new AccessError('Use a password with 14–256 characters.', 400);
  }
  return hashPassword(value);
}

export async function createStaff(input: { username?: unknown; name?: unknown; password?: unknown }) {
  const username = typeof input.username === 'string' ? input.username.trim().toLowerCase() : '';
  const name = typeof input.name === 'string' ? input.name.trim() : '';
  if (!accountPattern.test(username) || username === ownerConfig()?.username || !name || name.length > 100) {
    throw new AccessError('Enter a display name and a unique user ID with 3–80 permitted characters.', 400);
  }
  const hash = await accountPassword(input.password);
  const db = await ensureDbReady();
  const result = await db.execute({
    sql: `INSERT INTO access_accounts (id, username, name, password_hash, created_at)
          VALUES (?, ?, ?, ?, ?) ON CONFLICT(username) DO NOTHING`,
    args: [randomUUID(), username, name, hash, new Date().toISOString()],
  });
  if (!result.rowsAffected) throw new AccessError('That user ID is already in use.', 409);
}

export async function updateStaff(input: { id?: unknown; active?: unknown; password?: unknown }) {
  if (typeof input.id !== 'string' || (typeof input.active !== 'boolean' && input.password === undefined)) {
    throw new AccessError('Choose a staff account and a change to apply.', 400);
  }
  const hash = input.password === undefined ? null : await accountPassword(input.password);
  const db = await ensureDbReady();
  const [changed] = await db.batch([
    { sql: 'UPDATE access_accounts SET active = COALESCE(?, active), password_hash = COALESCE(?, password_hash) WHERE id = ?',
      args: [typeof input.active === 'boolean' ? Number(input.active) : null, hash, input.id] },
    { sql: 'DELETE FROM access_sessions WHERE account_id = ?', args: [input.id] },
  ], 'write');
  if (!changed.rowsAffected) throw new AccessError('Staff account not found.', 404);
}
