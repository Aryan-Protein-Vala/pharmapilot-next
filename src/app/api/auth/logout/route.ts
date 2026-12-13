import { NextRequest, NextResponse } from 'next/server';
import { sessionCookie, signOut } from '@/lib/access';

export async function POST(request: NextRequest) {
  try {
    await signOut(request.cookies.get(sessionCookie)?.value);
  } catch {
    return NextResponse.json({ error: 'Could not end your session. Try again.' }, { status: 503 });
  }
  const response = NextResponse.json({ ok: true });
  response.cookies.delete(sessionCookie);
  return response;
}
