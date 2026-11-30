import { NextResponse, type NextRequest } from 'next/server';
import { COOKIE, passwordSet, validToken } from '@/lib/auth';

export async function proxy(request: NextRequest) {
  if (!passwordSet()) return NextResponse.next();
  if (await validToken(request.cookies.get(COOKIE)?.value)) return NextResponse.next();
  if (request.nextUrl.pathname.startsWith('/api/')) return Response.json({ error: 'Sign in required' }, { status: 401 });
  const url = new URL('/login', request.url);
  return NextResponse.redirect(url);
}

export const config = {
  matcher: ['/((?!login|api/login|_next/static|_next/image|favicon.ico|icon.svg|robots.txt|llms.txt).*)'],
};
