import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { NextRequest } from 'next/server';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { GET as searchCatalog } from '@/app/api/catalog/route';
import { closeDb } from '@/lib/db';
import { commitImportJob, commitPurchaseInvoice, commitSaleInvoice, createMedicineMaster, createSupplier, ensureDbReady, processPurchaseReturn, getPosCatalog, undoImportJob } from '@/lib/db-service';
import { proxy } from '@/proxy';
import { createStaff, principalFor, sessionCookie, signIn, signOut, updateStaff } from '@/lib/access';
import { POST as createAccount } from '@/app/api/access/route';

let fixtureDirectory: string;

beforeEach(() => {
  fixtureDirectory = mkdtempSync(join(process.cwd(), '.deployment-test-'));
  vi.stubEnv('DATABASE_URL', `file:${join(fixtureDirectory, 'erp.db')}`);
});

afterEach(async () => {
  await closeDb();
  vi.unstubAllEnvs();
  rmSync(fixtureDirectory, { force: true, recursive: true });
});

it('publishes a searchable reference file without creating inventory or replacing a good snapshot on a bad import', async () => {
  const csv = join(fixtureDirectory, 'source.csv');
  const database = join(fixtureDirectory, 'reference.sqlite');
  vi.stubEnv('CATALOG_DB_PATH', database);
  writeFileSync(csv, 'name,composition,manufacturer,pack,barcode\n"Sample, Product",Example 50mg,Sample Lab,1 tablet,000410\n');
  const build = () => execFileSync(process.execPath,
    ['src/scripts/build-reference-catalog.mjs', csv, database, 'Synthetic release'], { stdio: 'pipe' });
  build();
  writeFileSync(csv, 'manufacturer,pack\nUnknown,1 tablet\n');
  expect(build).toThrow();

  const response = searchCatalog(new Request('http://localhost/api/catalog?q=000410'));
  expect(await response.json()).toMatchObject({
    catalog: { source: 'Synthetic release', product_count: 1 },
    products: [{ name: 'Sample, Product', barcode: '000410' }],
  });
  expect((await getPosCatalog()).catalog).toEqual([]);
});

it('posts a sale once across retries and rolls back a combined oversell', async () => {
  await commitImportJob({
    type: 'Opening Stock',
    filename: 'test.csv',
    rows: [{
      name: 'Sample Product', batchNo: 'TEST1', expiryDate: '2099-08-31',
      schedule: 'OTC', mrpPaise: 400, ptrPaise: 300, qtyBase: 3, packing: '1 TAB',
    }],
  });
  const { catalog: [item] } = await getPosCatalog();
  const line = { itemId: item.id, batchId: String(item.batches[0].id), qty: 2, unitMode: 'pack' as const };
  await expect(commitSaleInvoice({ paymentMode: 'cash', lines: [line, line] })).rejects.toThrow('Oversell prevented');
  const db = await ensureDbReady();
  expect((await db.execute('SELECT COUNT(*) AS count FROM sales_invoices')).rows[0].count).toBe(0);

  const payload = { paymentMode: 'cash' as const, requestId: randomUUID(), lines: [line] };
  const invoice = await commitSaleInvoice(payload);
  expect(await commitSaleInvoice(payload)).toEqual(invoice);
  expect((await db.execute('SELECT COUNT(*) AS count FROM sales_invoices')).rows[0].count).toBe(1);
  expect((await db.execute('SELECT current_qty_base FROM v_batch_stock')).rows[0].current_qty_base).toBe(1);
});

it('imports and rolls back supplier records without creating medicines', async () => {
  const result = await commitImportJob({
    type: 'Supplier Master', filename: 'suppliers.csv', rows: [{
      name: 'Test Supplier', stateCode: '27', batchNo: '', expiryDate: '', mrpPaise: 0, ptrPaise: 0, qtyBase: 0,
    }],
  });
  const db = await ensureDbReady();
  expect((await db.execute('SELECT name, type, state_code FROM parties')).rows[0]).toMatchObject({
    name: 'Test Supplier', type: 'supplier', state_code: '27',
  });
  expect((await getPosCatalog()).catalog).toEqual([]);
  await undoImportJob(result.jobId);
  expect((await db.execute('SELECT id FROM parties')).rows).toHaveLength(0);
});

it('protects workspace access, restricts account creation, and revokes outstanding sessions', async () => {
  const password = 'admin-password-only-abcdef';
  const staffPassword = 'staff-test-password-abcdef';
  vi.stubEnv('ERP_USERNAME', 'owner');
  vi.stubEnv('ERP_PASSWORD', password);
  vi.stubEnv('ERP_ORIGIN', 'https://erp.example.test');
  const url = 'https://erp.example.test/api/pos';
  const ownerToken = await signIn('owner', password, 'synthetic-source');
  const authorized = { cookie: `${sessionCookie}=${ownerToken}`, origin: 'https://erp.example.test' };
  expect((await proxy(new NextRequest(url))).status).toBe(401);
  expect((await proxy(new NextRequest(url, { method: 'POST', headers: { ...authorized, origin: 'https://foreign.example.test' } }))).status).toBe(403);
  expect((await proxy(new NextRequest(url, { method: 'POST', headers: authorized }))).status).toBe(200);
  const accessUrl = 'https://erp.example.test/api/access';
  const create = (headers: Record<string, string>) => createAccount(new NextRequest(accessUrl, {
    method: 'POST', headers, body: JSON.stringify({ username: 'counter1', name: 'Counter One', password: staffPassword }),
  }));
  expect((await create({})).status).toBe(403);
  const created = await create(authorized);
  expect(created.status).toBe(200);
  const { accounts } = await created.json();
  expect(accounts[0]).not.toHaveProperty('password_hash');
  const staffToken = await signIn('counter1', staffPassword, 'synthetic-source');
  const staff = { cookie: `${sessionCookie}=${staffToken}` };
  expect(await principalFor(staffToken)).toMatchObject({ username: 'counter1', role: 'staff' });
  expect((await proxy(new NextRequest(url, { headers: staff }))).status).toBe(200);
  expect((await proxy(new NextRequest(accessUrl, { headers: staff }))).status).toBe(403);
  expect((await create(staff)).status).toBe(403);
  const replacement = 'another-staff-password-6789';
  await updateStaff({ id: accounts[0].id, password: replacement });
  expect(await principalFor(staffToken)).toBeNull();
  await expect(signIn('counter1', staffPassword, 'synthetic-source')).rejects.toThrow('incorrect');
  const nextToken = await signIn('counter1', replacement, 'synthetic-source');
  await updateStaff({ id: accounts[0].id, active: false });
  expect(await principalFor(nextToken)).toBeNull();
  await expect(signIn('counter1', replacement, 'synthetic-source')).rejects.toThrow('incorrect');
  await signOut(ownerToken);
  expect(await principalFor(ownerToken)).toBeNull();
});

it('rate limits repeated account attempts across sources', async () => {
  vi.stubEnv('ERP_USERNAME', 'owner');
  vi.stubEnv('ERP_PASSWORD', 'admin-password-only-abcdef');
  await createStaff({ username: 'counter1', name: 'Counter One', password: 'staff-test-password-abcdef' });
  for (let attempt = 0; attempt < 8; attempt++) {
    await expect(signIn('counter1', 'wrong-password', String(attempt))).rejects.toMatchObject({ status: 401 });
  }
  await expect(signIn('counter1', 'staff-test-password-abcdef', 'new-source')).rejects.toMatchObject({ status: 429 });
}, 15000);


it('creates a medicine and opening stock atomically in a fresh store', async () => {
  const db = await ensureDbReady();
  const create = (expiryDate: string) => createMedicineMaster({
    name: 'Unstocked test medicine', gstRateBp: 0, packSize: 10,
    initialBatch: { batchNo: 'OPENING001', expiryDate, mrpPaise: 5000, ptrPaise: 3000, quantity: 10 },
  });
  await expect(create('bad date')).rejects.toThrow();
  expect((await db.execute('SELECT id FROM items')).rows).toHaveLength(0);

  await create('2099-08-31');
  expect((await db.execute('SELECT gst_rate_bp FROM items')).rows[0].gst_rate_bp).toBe(0);
  expect((await db.execute('SELECT current_qty_base FROM v_batch_stock')).rows[0].current_qty_base).toBe(10);
});

it('receives billed and free packs from a newly created supplier and prevents an excessive return', async () => {
  const supplier = await createSupplier({ name: 'Test Stockist', stateCode: '29' });
  const item = await createMedicineMaster({ name: 'Example Test Medicine', packSize: 10, gstRateBp: 0 });
  const receipt = await commitPurchaseInvoice({
    supplierId: supplier.id, supplierInvoiceNo: 'QA-001', invoiceDate: '2026-12-14', paymentMode: 'credit',
    lines: [{ itemId: item.id, batchNo: 'QA-BATCH', expiryDate: '2099-08-31', qtyPacks: 2, freePacks: 1,
      ptrRupees: 25, mrpRupees: 50, discountPct: 0, gstRateBp: 0 }],
  });
  expect(receipt.totalPaise).toBe(5000);
  const db = await ensureDbReady();
  const batch = (await db.execute('SELECT batch_id, current_qty_base FROM v_batch_stock')).rows[0];
  expect(batch.current_qty_base).toBe(30);
  const makeReturn = (qtyBase: number) => processPurchaseReturn({ supplierId: supplier.id,
    reason: 'Test return', items: [{ itemId: item.id, batchId: String(batch.batch_id), qtyBase, ratePaise: 250 }] });
  await expect(makeReturn(31)).rejects.toThrow('Insufficient stock');
  expect((await db.execute('SELECT id FROM purchase_returns')).rows).toHaveLength(0);
  await makeReturn(10);
  expect((await db.execute('SELECT current_qty_base FROM v_batch_stock')).rows[0].current_qty_base).toBe(20);
});

it('browses the reference index and returns a matching product by its id', async () => {
  const csv = join(fixtureDirectory, 'source.csv');
  const database = join(fixtureDirectory, 'reference.sqlite');
  vi.stubEnv('CATALOG_DB_PATH', database);
  writeFileSync(csv, 'name,manufacturer_name,pack_size_label,short_composition1,short_composition2,Is_discontinued\nFirst Medicine,Lab,10 tablets,Ingredient A,Ingredient B,FALSE\nOld Medicine,Lab,10 tablets,Ingredient A,,TRUE\n');
  execFileSync(process.execPath, ['src/scripts/build-reference-catalog.mjs', csv, database, 'Test reference'], { stdio: 'pipe' });
  const base = 'http://localhost/api/catalog';
  const page = await searchCatalog(new Request(base)).json();
  expect(page.products.map((item: { name: string }) => item.name)).toEqual(['First Medicine', 'Old Medicine']);
  const result = await searchCatalog(new Request(base + '?id=2')).json();
  expect(result.product).toMatchObject({ name: 'Old Medicine', manufacturer: 'Lab', status: 'discontinued' });
});


it('rejects a database that is already bound to a different client deployment', async () => {
  vi.stubEnv('ERP_INSTANCE_ID', 'client-one');
  const db = await ensureDbReady();
  expect((await db.execute("SELECT value FROM settings WHERE key = 'deployment_instance_id'")).rows[0].value).toBe('client-one');

  await closeDb();
  vi.stubEnv('ERP_INSTANCE_ID', 'client-two');
  await expect(ensureDbReady()).rejects.toThrow('belongs to a different deployment');
});
