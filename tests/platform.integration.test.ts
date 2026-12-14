import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { principalFor, signIn } from '@/lib/access';
import { closeDb } from '@/lib/db';
import { createPharmacy, changePharmacyAccount, createPharmacyStaff, createReplacementOwner, listPharmacyAccounts, setPharmacyStatus } from '@/lib/platform';
import { pharmacyDb } from '@/lib/platform-db';

const url = process.env.POSTGRES_TEST_URL;
const password = 'qa-initial-password-06';
const resetPassword = 'qa-reset-owner-password-06';

describe.skipIf(!url)('Multi-pharmacy platform on PostgreSQL', () => {
  beforeAll(() => {
    const target = new URL(url!);
    if (!['localhost', '127.0.0.1', '[::1]'].includes(target.hostname) || target.pathname !== '/pharmapilot_test') {
      throw new Error('Use a disposable local PostgreSQL test database.');
    }
    vi.stubEnv('DATABASE_URL', url);
    vi.stubEnv('ERP_INSTANCE_ID', 'platform-integration');
    vi.stubEnv('ERP_PLATFORM_MODE', '1');
    vi.stubEnv('ERP_USERNAME', 'platform-owner');
    vi.stubEnv('ERP_PASSWORD', 'qa-platform-password-very-long-06');
  });

  afterAll(async () => {
    await closeDb();
    vi.unstubAllEnvs();
  });

  it('isolates store records and accounts and revokes blocked or changed access', async () => {
    const suffix = randomUUID().slice(0, 8);
    const alpha = await createPharmacy({ code: 'alpha-' + suffix, name: 'Alpha', ownerName: 'First owner', username: 'owner', password });
    const beta = await createPharmacy({ code: 'beta-' + suffix, name: 'Beta', ownerName: 'Second owner', username: 'owner', password });
    const global = await principalFor(await signIn('platform-owner', 'qa-platform-password-very-long-06', 'platform-test'));
    expect(global).toMatchObject({ role: 'platform' });
    expect(global?.pharmacyId).toBeUndefined();
    const alphaToken = await signIn('owner', password, 'alpha-test', alpha.code);
    const betaToken = await signIn('owner', password, 'beta-test', beta.code);
    const alphaOwner = (await principalFor(alphaToken))!;
    expect(alphaOwner).toMatchObject({ role: 'admin', pharmacyId: alpha.id });
    expect(await principalFor(betaToken)).toMatchObject({ role: 'admin', pharmacyId: beta.id });
    await expect(signIn('owner', password, 'no-workspace-test')).rejects.toMatchObject({ status: 401 });
    await expect(listPharmacyAccounts(beta.id, alphaOwner)).rejects.toMatchObject({ status: 403 });

    await pharmacyDb(alpha.id).execute("INSERT INTO settings (key, value) VALUES ('tenant_test_marker', 'alpha')");
    expect((await pharmacyDb(beta.id).execute("SELECT value FROM settings WHERE key = 'tenant_test_marker'")).rows).toEqual([]);
    expect((await pharmacyDb(alpha.id).execute("SELECT value FROM settings WHERE key = 'tenant_test_marker'")).rows[0]).toMatchObject({ value: 'alpha' });

    await createPharmacyStaff({ username: 'counter', name: 'Counter user', password }, alpha.id, alphaOwner);
    const staffToken = await signIn('counter', password, 'staff-test', alpha.code);
    expect(await principalFor(staffToken)).toMatchObject({ role: 'staff', pharmacyId: alpha.id });
    const staff = (await listPharmacyAccounts(alpha.id, alphaOwner))[0];
    await expect(changePharmacyAccount(beta.id, { id: staff.id, active: false }, global!)).rejects.toMatchObject({ status: 404 });
    expect(await principalFor(staffToken)).not.toBeNull();
    await changePharmacyAccount(alpha.id, { id: staff.id, remove: true }, global!);
    expect(await principalFor(staffToken)).toBeNull();
    expect(await listPharmacyAccounts(alpha.id, alphaOwner)).toEqual([]);

    const owner = (await listPharmacyAccounts(alpha.id, global!))[0];
    await changePharmacyAccount(alpha.id, { id: owner.id, password: resetPassword }, global!);
    expect(await principalFor(alphaToken)).toBeNull();
    const renewedToken = await signIn('owner', resetPassword, 'alpha-test', alpha.code);
    await setPharmacyStatus(alpha.id, 'blocked');
    expect(await principalFor(renewedToken)).toBeNull();
    await expect(signIn('owner', resetPassword, 'alpha-test', alpha.code)).rejects.toMatchObject({ status: 401 });
    expect(await principalFor(betaToken)).not.toBeNull();
    await setPharmacyStatus(alpha.id, 'archived');
    await setPharmacyStatus(alpha.id, 'active');
    expect((await pharmacyDb(alpha.id).execute("SELECT value FROM settings WHERE key = 'tenant_test_marker'")).rows).toHaveLength(1);
    expect(await principalFor(renewedToken)).toBeNull();
    await changePharmacyAccount(alpha.id, { id: owner.id, remove: true }, global!);
    await createReplacementOwner({ username: 'new-owner', name: 'Replacement', password }, alpha.id, global!);
    const replacement = await signIn('new-owner', password, 'replacement-test', alpha.code);
    expect(await principalFor(replacement)).toMatchObject({ role: 'admin', pharmacyId: alpha.id });
    expect((await pharmacyDb(alpha.id).execute("SELECT value FROM settings WHERE key = 'tenant_test_marker'")).rows).toHaveLength(1);
  }, 30_000);
});
