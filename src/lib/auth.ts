/** Password gate for a self-hosted dashboard. Works in the proxy and in route handlers (Web Crypto only). */
export const COOKIE = 'hub_session';

export const passwordSet = () => Boolean(process.env.DASHBOARD_PASSWORD);

async function hmac(message: string): Promise<string> {
  const secret = process.env.SESSION_SECRET || process.env.DASHBOARD_PASSWORD || '';
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(message));
  return Array.from(new Uint8Array(sig)).map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Session token = expiry + HMAC(expiry). Changing the password invalidates all sessions. */
export async function makeToken(days = 30): Promise<string> {
  const exp = String(Date.now() + days * 86400000);
  return `${exp}.${await hmac(`${exp}.${process.env.DASHBOARD_PASSWORD}`)}`;
}

export async function validToken(token?: string): Promise<boolean> {
  if (!passwordSet()) return true;
  if (!token) return false;
  const [exp, sig] = token.split('.');
  if (!exp || !sig || Number(exp) < Date.now()) return false;
  const expected = await hmac(`${exp}.${process.env.DASHBOARD_PASSWORD}`);
  if (expected.length !== sig.length) return false;
  let diff = 0;
  for (let i = 0; i < sig.length; i++) diff |= sig.charCodeAt(i) ^ expected.charCodeAt(i);
  return diff === 0;
}

export function safeEqual(a: string, b: string): boolean {
  const len = Math.max(a.length, b.length);
  let diff = a.length ^ b.length;
  for (let i = 0; i < len; i++) diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return diff === 0;
}
