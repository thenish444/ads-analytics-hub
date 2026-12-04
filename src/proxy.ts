import { NextResponse, type NextRequest } from 'next/server';
import { COOKIE, passwordSet, validToken } from '@/lib/auth';

export async function proxy(request: NextRequest) {
  // Hosted behind the tools portal: the reverse proxy has already checked the sign-in.
  if (process.env.HOSTED === '1') {
    if (request.nextUrl.pathname === '/login') {
      const portal = (process.env.PORTAL_PUBLIC_URL || '').replace(/\/+$/, '');
      return NextResponse.redirect(portal ? `${portal}/signin` : new URL('/', request.url));
    }
    return NextResponse.next();
  }
  if (request.nextUrl.pathname === '/login') return NextResponse.next();
  if (!passwordSet()) return NextResponse.next();
  if (await validToken(request.cookies.get(COOKIE)?.value)) return NextResponse.next();
  if (request.nextUrl.pathname.startsWith('/api/')) return Response.json({ error: 'Sign in required' }, { status: 401 });
  const url = new URL('/login', request.url);
  return NextResponse.redirect(url);
}

export const config = {
  matcher: ['/((?!api/login|_next/static|_next/image|favicon.ico|icon.svg|robots.txt|llms.txt).*)'],
};
