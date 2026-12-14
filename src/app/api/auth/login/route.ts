import { NextRequest, NextResponse } from 'next/server';
import { AccessError, sessionCookie, sessionLifetimeSeconds, signIn } from '@/lib/access';

export async function POST(request: NextRequest) {
  try {
    const { username, password, workspace } = await request.json();
    const source = process.env.VERCEL ? request.headers.get('x-vercel-forwarded-for') || 'unknown' : 'local';
    const token = await signIn(username, password, source, workspace);
    const response = NextResponse.json({ ok: true });
    response.cookies.set(sessionCookie, token, {
      httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax', path: '/', maxAge: sessionLifetimeSeconds,
    });
    return response;
  } catch (error) {
    return NextResponse.json({ error: error instanceof AccessError ? error.message : 'Sign-in is temporarily unavailable.' },
      { status: error instanceof AccessError ? error.status : 503 });
  }
}
