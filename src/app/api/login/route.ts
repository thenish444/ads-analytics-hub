import { cookies } from 'next/headers';
import { COOKIE, makeToken, passwordSet, safeEqual } from '@/lib/auth';

const attempts = new Map<string, { n: number; at: number }>();

export async function POST(request: Request) {
  if (!passwordSet()) return Response.json({ ok: true });
  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'local';
  const a = attempts.get(ip);
  if (a && a.n >= 10 && Date.now() - a.at < 15 * 60_000) return Response.json({ error: 'Too many attempts. Try again in 15 minutes.' }, { status: 429 });
  const { password } = (await request.json().catch(() => ({}))) as { password?: string };
  if (!password || !safeEqual(password, process.env.DASHBOARD_PASSWORD!)) {
    attempts.set(ip, { n: (a && Date.now() - a.at < 15 * 60_000 ? a.n : 0) + 1, at: Date.now() });
    return Response.json({ error: 'Wrong password.' }, { status: 401 });
  }
  attempts.delete(ip);
  (await cookies()).set(COOKIE, await makeToken(), {
    httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', path: '/', maxAge: 30 * 86400,
  });
  return Response.json({ ok: true });
}
