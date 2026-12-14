import { NextRequest, NextResponse } from 'next/server';
import { AccessError, principalFor, sessionCookie, type Principal } from '@/lib/access';
import { changePharmacyAccount, createPharmacy, createReplacementOwner, listPharmacies, listPharmacyAccounts, setPharmacyStatus } from '@/lib/platform';
import { platformEnabled } from '@/lib/platform-db';

async function run(request: NextRequest, action: (admin: Principal) => Promise<unknown>) {
  if (!platformEnabled()) return new NextResponse(null, { status: 404 });
  try {
    const admin = await principalFor(request.cookies.get(sessionCookie)?.value);
    if (admin?.role !== 'platform') throw new AccessError('Platform admin access is required.', 403);
    return NextResponse.json(await action(admin));
  } catch (error) {
    if (!(error instanceof AccessError)) console.error('Platform management request failed', error);
    return NextResponse.json({ error: error instanceof AccessError ? error.message : 'Platform management is temporarily unavailable.' },
      { status: error instanceof AccessError ? error.status : 503 });
  }
}

export const GET = (request: NextRequest) => run(request, async (admin) => {
  const pharmacyId = request.nextUrl.searchParams.get('pharmacy');
  return pharmacyId ? { accounts: await listPharmacyAccounts(pharmacyId, admin) } : { pharmacies: await listPharmacies() };
});

export const POST = (request: NextRequest) => run(request, async (admin) => {
  const input = await request.json();
  if (typeof input.pharmacyId === 'string') {
    await createReplacementOwner(input, input.pharmacyId, admin);
    return { pharmacies: await listPharmacies(), accounts: await listPharmacyAccounts(input.pharmacyId, admin) };
  }
  return { created: await createPharmacy(input), pharmacies: await listPharmacies() };
});

export const PATCH = (request: NextRequest) => run(request, async (admin) => {
  const input = await request.json();
  if (typeof input.pharmacyId !== 'string') throw new AccessError('Choose a pharmacy.', 400);
  if (input.account) {
    await changePharmacyAccount(input.pharmacyId, input.account, admin);
    return { pharmacies: await listPharmacies(), accounts: await listPharmacyAccounts(input.pharmacyId, admin) };
  }
  await setPharmacyStatus(input.pharmacyId, input.status);
  return { pharmacies: await listPharmacies() };
});
