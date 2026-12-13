import { NextRequest, NextResponse } from 'next/server';
import { AccessError, createStaff, listStaff, principalFor, sessionCookie, updateStaff } from '@/lib/access';

export const dynamic = 'force-dynamic';

async function run(request: NextRequest, action: () => Promise<unknown>) {
  try {
    const owner = await principalFor(request.cookies.get(sessionCookie)?.value);
    if (owner?.role !== 'admin') throw new AccessError('Only the workspace admin can manage access.', 403);
    return NextResponse.json(await action());
  } catch (error) {
    return NextResponse.json({ error: error instanceof AccessError ? error.message : 'Access management is temporarily unavailable.' },
      { status: error instanceof AccessError ? error.status : 503 });
  }
}

export const GET = (request: NextRequest) => run(request, async () => ({ accounts: await listStaff() }));
export const POST = (request: NextRequest) => run(request, async () => {
  await createStaff(await request.json());
  return { accounts: await listStaff() };
});
export const PATCH = (request: NextRequest) => run(request, async () => {
  await updateStaff(await request.json());
  return { accounts: await listStaff() };
});
