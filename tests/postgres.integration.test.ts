import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createStaff, principalFor, signIn, updateStaff } from '@/lib/access';
import { closeDb } from '@/lib/db';
import {
  commitImportJob, commitPurchaseInvoice, commitSaleInvoice, createMedicineMaster, createSupplier,
  ensureDbReady, getAccountsData, getComplianceRegister, getDashboardMetrics, getDayClosingSummary,
  getGstReports, getInventoryStock, getPurchasesCatalog, getPurchaseReturnsList, getShortbookItems,
  getShopProfile, processPurchaseReturn, searchPosItemsFTS, undoImportJob, updateShopProfile,
} from '@/lib/db-service';

const url = process.env.POSTGRES_TEST_URL;

describe.skipIf(!url)('PostgreSQL store and access gateway', () => {
  beforeAll(async () => {
    const target = new URL(url!);
    if (!['127.0.0.1', 'localhost', '[::1]'].includes(target.hostname) || target.pathname !== '/pharmapilot_test') {
      throw new Error('Set POSTGRES_TEST_URL to a disposable local database named pharmapilot_test.');
    }
    vi.stubEnv('DATABASE_URL', url);
    vi.stubEnv('ERP_INSTANCE_ID', 'postgres-integration');
    vi.stubEnv('ERP_USERNAME', 'qa-owner');
    vi.stubEnv('ERP_PASSWORD', 'temporary-qa-owner-password');
    await ensureDbReady();
  });

  afterAll(async () => {
    await closeDb();
    vi.unstubAllEnvs();
  });

  it('initializes a private store and performs stock, sales, GST, and ledger operations', async () => {
    const uid = randomUUID().slice(0, 8);
    await updateShopProfile({ name: 'QA pharmacy', address: 'QA address', stateCode: '29' });
    expect((await getShopProfile()).profile.name).toBe('QA pharmacy');
    const supplier = await createSupplier({ name: `QA supplier ${uid}`, stateCode: '29' });
    const item = await createMedicineMaster({
      name: `QA Medicine ${uid}`, genericName: `Example Salt ${uid}`, packSize: 10, gstRateBp: 0,
    });
    await commitPurchaseInvoice({
      supplierId: supplier.id, supplierInvoiceNo: `QA-PUR-${uid}`, invoiceDate: '2026-12-14', paymentMode: 'credit',
      lines: [{ itemId: item.id, batchNo: `QA-${uid}`, expiryDate: '2099-08-31',
        qtyPacks: 2, freePacks: 1, ptrRupees: 25, mrpRupees: 50, discountPct: 0, gstRateBp: 0 }],
    });
    const first = (await searchPosItemsFTS(uid))[0];
    expect(first.totalStockBase).toBe(30);
    expect((await searchPosItemsFTS('', 25, `example salt ${uid}`))[0].id).toBe(item.id);
    const line = { itemId: item.id, batchId: first.batches[0].id, qty: 2, unitMode: 'pack' as const };
    const sales = await Promise.allSettled([
      commitSaleInvoice({ paymentMode: 'cash', requestId: randomUUID(), lines: [line] }),
      commitSaleInvoice({ paymentMode: 'cash', requestId: randomUUID(), lines: [line] }),
    ]);
    expect(sales.filter((sale) => sale.status === 'fulfilled')).toHaveLength(1);
    expect(sales.find((sale) => sale.status === 'rejected')).toMatchObject({ reason: { message: expect.stringMatching(/Oversell prevented/) } });
    await processPurchaseReturn({ supplierId: supplier.id, reason: 'QA return', items: [{
      batchId: line.batchId, itemId: item.id, qtyBase: 1, ratePaise: 250,
    }] });
    expect((await searchPosItemsFTS(uid))[0].totalStockBase).toBe(9);

    const job = await commitImportJob({
      type: 'Supplier Master', filename: 'qa.csv', rows: [{
        name: `QA import ${uid}`, stateCode: '29', batchNo: '', expiryDate: '', qtyBase: 0, mrpPaise: 0, ptrPaise: 0,
      }],
    });
    await undoImportJob(job.jobId);

    await Promise.all([
      getDashboardMetrics(), getInventoryStock({ query: uid }), getPurchasesCatalog(), getShortbookItems(),
      getGstReports(), getAccountsData(), getDayClosingSummary(), getPurchaseReturnsList(), getComplianceRegister({}),
    ]);
  }, 30_000);

  it('provisions staff, signs in and revokes sessions through PostgreSQL', async () => {
    const username = `qa-${randomUUID().slice(0, 8)}`;
    await createStaff({ username, name: 'QA staff', password: 'temporary-qa-staff-password' });
    const token = await signIn(username, 'temporary-qa-staff-password', username);
    expect(await principalFor(token)).toMatchObject({ username, role: 'staff' });
    const db = await ensureDbReady();
    const result = await db.execute({ sql: 'SELECT id FROM access_accounts WHERE username = ?', args: [username] });
    await updateStaff({ id: String(result.rows[0].id), active: false });
    expect(await principalFor(token)).toBeNull();
  }, 30_000);
});
