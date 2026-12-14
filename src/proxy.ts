import { NextRequest, NextResponse } from 'next/server';
import { accessRequired, ownerConfig, ownerOnly, principalFor, sessionCookie } from '@/lib/access';
import { platformEnabled } from '@/lib/platform-db';

export async function proxy(request: NextRequest) {
  const path = request.nextUrl.pathname;
  const api = path.startsWith('/api/');
  const headers = { 'Cache-Control': 'private, no-store' };
  const failure = (error: string, status: number) => NextResponse.json({ error }, { status, headers });
  if (!['GET', 'HEAD', 'OPTIONS'].includes(request.method)) {
    const origin = request.headers.get('origin');
    const host = request.headers.get('host') || request.nextUrl.host;
    const scheme = process.env.VERCEL ? 'https:' : request.nextUrl.protocol;
    const expectedOrigin = process.env.ERP_ORIGIN || `${scheme}//${host}`;
    if ((origin && origin !== expectedOrigin) || request.headers.get('sec-fetch-site') === 'cross-site') {
      return failure('Cross-site requests are not allowed.', 403);
    }
  }

  const platformRoute = path === '/platform' || path.startsWith('/platform/') || path === '/api/platform' || path.startsWith('/api/platform/');
  if (platformRoute && !platformEnabled()) return new NextResponse(null, { status: 404, headers });
  const publicRoute = ['/login', '/api/auth/login', '/api/auth/logout', '/api/health', '/api/cron/refills'].includes(path);
  if (!publicRoute && accessRequired()) {
    if (!ownerConfig()) {
      if (api) return failure('The workspace owner must configure sign-in first.', 503);
      return NextResponse.redirect(new URL('/login', request.url), { headers });
    }
    let principal;
    try {
      principal = await principalFor(request.cookies.get(sessionCookie)?.value);
    } catch {
      return failure('The workspace is temporarily unavailable.', 503);
    }
    if (!principal) {
      if (api) return failure('Sign in to continue.', 401);
      return NextResponse.redirect(new URL('/login', request.url), { headers });
    }
    if (platformRoute && principal.role !== 'platform') {
      if (api) return failure('Only the platform admin can manage pharmacies.', 403);
      return NextResponse.redirect(new URL('/', request.url), { headers });
    }
    if (principal.role === 'platform' && !platformRoute && path !== '/api/auth/session') {
      if (api) return failure('Sign in to a pharmacy workspace to access store data.', 403);
      return NextResponse.redirect(new URL('/platform', request.url), { headers });
    }
    if (principal.role === 'staff' && ownerOnly(path, request.method)) {
      if (api) return failure('Only the workspace admin can access this area.', 403);
      return NextResponse.redirect(new URL('/pos', request.url), { headers });
    }
  }

  const response = NextResponse.next();
  response.headers.set('Cache-Control', headers['Cache-Control']);
  return response;
}

export const config = { matcher: ['/((?!_next/static|favicon.ico).*)'] };
