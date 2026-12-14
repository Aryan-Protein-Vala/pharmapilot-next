import { randomBytes, randomUUID } from 'node:crypto';
import { AccessError, accountPassword, accountPattern, type Principal } from './access';
import { pharmacyCodePattern, platformDb, provisionStore } from './platform-db';

type PharmacyInput = { code?: unknown; name?: unknown; ownerName?: unknown; username?: unknown; password?: unknown };
type AccountChange = { id?: unknown; active?: unknown; password?: unknown; remove?: unknown };

function field(value: unknown) {
  return typeof value === 'string' ? value.trim() : '';
}

export async function listPharmacies() {
  const db = await platformDb();
  return (await db.execute(`
    SELECT p.id, p.code, p.name, p.status, p.created_at,
      COUNT(a.id) AS account_count
    FROM pharmacies p LEFT JOIN access_accounts a ON a.pharmacy_id = p.id AND a.removed_at IS NULL
    GROUP BY p.id ORDER BY p.created_at DESC
  `)).rows;
}

export async function createPharmacy(input: PharmacyInput) {
  const code = field(input.code).toLowerCase();
  const name = field(input.name);
  const ownerName = field(input.ownerName);
  const username = field(input.username).toLowerCase();
  if (!pharmacyCodePattern.test(code) || !name || name.length > 120 ||
      !ownerName || ownerName.length > 100 || !accountPattern.test(username)) {
    throw new AccessError('Enter a pharmacy name, a valid workspace code, and the owner’s name and user ID.', 400);
  }
  const passwordHash = await accountPassword(input.password);
  const id = randomBytes(16).toString('hex');
  const now = new Date().toISOString();
  const db = await platformDb();
  const tx = await db.transaction('write');
  try {
    const created = await tx.execute({
      sql: 'INSERT INTO pharmacies (id, code, name, created_at) VALUES (?, ?, ?, ?) ON CONFLICT(code) DO NOTHING',
      args: [id, code, name, now],
    });
    if (!created.rowsAffected) throw new AccessError('That workspace code is already in use.', 409);
    await tx.execute({
      sql: "INSERT INTO access_accounts (id, pharmacy_id, username, name, role, password_hash, created_at) VALUES (?, ?, ?, ?, 'admin', ?, ?)",
      args: [randomUUID(), id, username, ownerName, passwordHash, now],
    });
    await provisionStore(tx, id);
    await tx.commit();
    return { id, code };
  } finally {
    await tx.close();
  }
}

export async function setPharmacyStatus(id: unknown, status: unknown) {
  if (typeof id !== 'string' || (status !== 'active' && status !== 'blocked' && status !== 'archived')) {
    throw new AccessError('Choose a pharmacy and an access status.', 400);
  }
  const db = await platformDb();
  const [changed] = await db.batch([
    { sql: 'UPDATE pharmacies SET status = ? WHERE id = ?', args: [status, id] },
    { sql: 'DELETE FROM access_sessions WHERE account_id IN (SELECT id FROM access_accounts WHERE pharmacy_id = ?)', args: [id] },
  ]);
  if (!changed.rowsAffected) throw new AccessError('Pharmacy not found.', 404);
}

export async function listPharmacyAccounts(pharmacyId: string, actor: Principal) {
  const canManageOwners = checkScope(pharmacyId, actor);
  const db = await platformDb();
  return (await db.execute({
    sql: `SELECT id, username, name, role, active, created_at FROM access_accounts
      WHERE pharmacy_id = ? AND removed_at IS NULL AND (role = 'staff' OR ? = 1)
      ORDER BY CASE WHEN role = 'admin' THEN 0 ELSE 1 END, username`,
    args: [pharmacyId, Number(canManageOwners)],
  })).rows;
}

function checkScope(pharmacyId: string, actor: Principal) {
  if (actor.role === 'platform') return true;
  if (actor.role !== 'admin' || actor.pharmacyId !== pharmacyId) throw new AccessError('Only an authorized admin can manage these accounts.', 403);
  return false;
}

export async function createPharmacyStaff(input: PharmacyInput, pharmacyId: string, actor: Principal) {
  checkScope(pharmacyId, actor);
  return createWorkspaceAccount(input, pharmacyId, 'staff');
}

export async function createReplacementOwner(input: PharmacyInput, pharmacyId: string, actor: Principal) {
  if (actor.role !== 'platform') throw new AccessError('Platform admin access is required.', 403);
  return createWorkspaceAccount(input, pharmacyId, 'admin');
}

async function createWorkspaceAccount(input: PharmacyInput, pharmacyId: string, role: 'admin' | 'staff') {
  const username = field(input.username).toLowerCase();
  const name = field(input.name);
  if (!accountPattern.test(username) || !name || name.length > 100) {
    throw new AccessError('Enter a display name and a user ID with 3–80 permitted characters.', 400);
  }
  const hash = await accountPassword(input.password);
  const db = await platformDb();
  const result = await db.execute({
    sql: `INSERT INTO access_accounts (id, pharmacy_id, username, name, role, password_hash, created_at)
          SELECT ?, id, ?, ?, ?, ?, ? FROM pharmacies WHERE id = ? ON CONFLICT DO NOTHING`,
    args: [randomUUID(), username, name, role, hash, new Date().toISOString(), pharmacyId],
  });
  if (!result.rowsAffected) throw new AccessError(role === 'admin'
    ? 'Could not create the owner. Check that the pharmacy has no current owner and the user ID is available.'
    : 'That user ID is already in use in this pharmacy.', 409);
}

export async function changePharmacyAccount(pharmacyId: string, input: AccountChange, actor: Principal) {
  const canManageOwners = checkScope(pharmacyId, actor);
  if (typeof input.id !== 'string' ||
      (typeof input.active !== 'boolean' && input.password === undefined && input.remove !== true)) {
    throw new AccessError('Choose an account and a change to apply.', 400);
  }
  const remove = input.remove === true;
  const hash = input.password === undefined ? null : await accountPassword(input.password);
  const db = await platformDb();
  const [changed] = await db.batch([
    {
      sql: `UPDATE access_accounts SET active = COALESCE(?, active), password_hash = COALESCE(?, password_hash),
            removed_at = ? WHERE id = ? AND pharmacy_id = ? AND removed_at IS NULL
            AND (role = 'staff' OR ? = 1)`,
      args: [remove ? 0 : typeof input.active === 'boolean' ? Number(input.active) : null,
        hash, remove ? new Date().toISOString() : null, input.id, pharmacyId, Number(canManageOwners)],
    },
    { sql: `DELETE FROM access_sessions WHERE account_id IN
      (SELECT id FROM access_accounts WHERE id = ? AND pharmacy_id = ? AND (role = 'staff' OR ? = 1))`,
      args: [input.id, pharmacyId, Number(canManageOwners)] },
  ]);
  if (!changed.rowsAffected) throw new AccessError('Account not found or cannot be changed by this admin.', 404);
}
