import { NextRequest, NextResponse } from 'next/server';
import { AccessError, createStaff, listStaff, principalFor, sessionCookie, updateStaff, type Principal } from '@/lib/access';
import { changePharmacyAccount, createPharmacyStaff, listPharmacyAccounts } from '@/lib/platform';

export const dynamic = 'force-dynamic';

async function run(request: NextRequest, action?: (owner: Principal) => Promise<void>) {
  try {
    const owner = await principalFor(request.cookies.get(sessionCookie)?.value);
    if (owner?.role !== 'admin') throw new AccessError('Only the workspace admin can manage access.', 403);
    if (action) await action(owner);
    return NextResponse.json({ accounts: owner.pharmacyId ? await listPharmacyAccounts(owner.pharmacyId, owner) : await listStaff() });
  } catch (error) {
    return NextResponse.json({ error: error instanceof AccessError ? error.message : 'Access management is temporarily unavailable.' },
      { status: error instanceof AccessError ? error.status : 503 });
  }
}

export const GET = (request: NextRequest) => run(request);
export const POST = (request: NextRequest) => run(request, async (owner) => {
  const input = await request.json();
  if (owner.pharmacyId) await createPharmacyStaff(input, owner.pharmacyId, owner);
  else await createStaff(input);
});
export const PATCH = (request: NextRequest) => run(request, async (owner) => {
  const input = await request.json();
  if (owner.pharmacyId) await changePharmacyAccount(owner.pharmacyId, input, owner);
  else await updateStaff(input);
});
