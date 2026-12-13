import { NextRequest, NextResponse } from 'next/server';
import { accessRequired, principalFor, sessionCookie } from '@/lib/access';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  if (!accessRequired()) return NextResponse.json({ role: 'local' });
  const principal = await principalFor(request.cookies.get(sessionCookie)?.value);
  return principal ? NextResponse.json(principal) : NextResponse.json({ error: 'Sign in to continue.' }, { status: 401 });
}
