/**
 * Hosted mode (HOSTED=1): the tool runs behind the tools portal, which signs people in and holds their
 * API keys. Each request carries the signed-in user (set by the reverse proxy after the portal checks the
 * session); data lives in a folder per user; keys come from the portal instead of the environment.
 * With HOSTED unset nothing here changes behaviour: keys come from the environment as before.
 *
 * This file is shared by the tools; keep the copies identical.
 */
import { AsyncLocalStorage } from 'node:async_hooks';
import dns from 'dns/promises';
import fs from 'fs';
import net from 'net';
import path from 'path';

export const HOSTED = process.env.HOSTED === '1';
export const RETENTION_DAYS = Number(process.env.RETENTION_DAYS || 7);
export const PORTAL_PUBLIC_URL = (process.env.PORTAL_PUBLIC_URL || '').replace(/\/+$/, '');
const PORTAL = (process.env.PORTAL_INTERNAL_URL || 'http://portal:3000').replace(/\/+$/, '');
const INTERNAL_TOKEN = process.env.INTERNAL_TOKEN || '';
const PROXY_SECRET = process.env.PROXY_SECRET || '';

export type UserCtx = { uid: string; email: string; keys: Record<string, string> };

const g = globalThis as unknown as { __hostedAls?: AsyncLocalStorage<UserCtx> };
const als = (g.__hostedAls ||= new AsyncLocalStorage<UserCtx>());

export class HostedError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

export const currentUserCtx = () => als.getStore();
export function runAs<T>(ctx: UserCtx, fn: () => T): T { return als.run(ctx, fn); }

/** Folder-safe form of a user id. The portal uses the same rule to measure storage. */
export const safeId = (id: string) => id.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 80);

const SECRET_NAME = /(_KEY|_TOKEN|_SECRET|_JSON|PASSWORD)$/;

/**
 * Read a setting. Self-hosted: the environment. Hosted: the signed-in user's saved value, falling back to
 * the server environment only for non-secret settings (a hosted server never lends its own keys).
 */
export function env(name: string): string {
  if (!HOSTED) return process.env[name] || '';
  const v = als.getStore()?.keys[name];
  if (v) return v;
  return SECRET_NAME.test(name) ? '' : process.env[name] || '';
}

/** Per-user data folder in hosted mode; the base folder otherwise. */
export function userDataDir(base: string): string {
  if (!HOSTED) return base;
  const c = als.getStore();
  if (!c) throw new HostedError(401, 'No signed-in user for this request.');
  return path.join(base, 'users', safeId(c.uid));
}

/** User folders that exist under a base data folder (hosted mode). */
export function userFolders(base: string): string[] {
  try { return fs.readdirSync(path.join(base, 'users')).filter((d) => !d.startsWith('.')); } catch { return []; }
}

/* ------------------------------------------------------------------ portal */

const keyCache = new Map<string, { at: number; keys: Record<string, string> }>();

async function portalJson<T>(p: string): Promise<T> {
  const r = await fetch(`${PORTAL}${p}`, { headers: { 'x-internal-token': INTERNAL_TOKEN }, cache: 'no-store', signal: AbortSignal.timeout(10_000) });
  if (!r.ok) throw new HostedError(r.status === 404 ? 401 : 502, r.status === 404 ? 'Your account was not found. Sign in again.' : 'The account service is not responding. Try again in a moment.');
  return (await r.json()) as T;
}

export async function keysFor(uid: string, fresh = false): Promise<Record<string, string>> {
  const hit = keyCache.get(uid);
  if (!fresh && hit && Date.now() - hit.at < 30_000) return hit.keys;
  const { keys } = await portalJson<{ keys: Record<string, string> }>(`/internal/keys?uid=${encodeURIComponent(uid)}`);
  keyCache.set(uid, { at: Date.now(), keys });
  return keys;
}

/** A user context for background work (the scheduler), with keys loaded fresh. */
export async function ctxForUser(uid: string): Promise<UserCtx> {
  return { uid, email: '', keys: await keysFor(uid, true) };
}

async function ctxFromHeaders(h: Headers): Promise<UserCtx> {
  if (PROXY_SECRET && h.get('x-tools-proxy') !== PROXY_SECRET) throw new HostedError(403, 'Direct access is not allowed.');
  const uid = h.get('x-user-id');
  if (!uid) throw new HostedError(401, 'Please sign in again.');
  return { uid, email: h.get('x-user-email') || '', keys: await keysFor(uid) };
}

/** Wrap a route handler so everything it does (including background work it starts) runs as the signed-in user. */
export function withUser<A extends [Request, ...unknown[]]>(handler: (...args: A) => Promise<Response> | Response) {
  return async (...args: A): Promise<Response> => {
    if (!HOSTED) return handler(...args);
    try {
      const ctx = await ctxFromHeaders(args[0].headers);
      return await als.run(ctx, () => handler(...args));
    } catch (e) {
      if (e instanceof HostedError) return Response.json({ error: e.message }, { status: e.status });
      throw e;
    }
  };
}

/** For server components: run fn as the signed-in user. */
export async function asPageUser<T>(fn: () => T | Promise<T>): Promise<T> {
  if (!HOSTED) return fn();
  const { headers } = await import('next/headers');
  const ctx = await ctxFromHeaders(await headers());
  return als.run(ctx, fn);
}

/* ------------------------------------------------------------------- quota */

let usageCache: { uid: string; at: number; bytes: number; quota: number } | null = null;

/** Throws a friendly 413 when the user's storage (all tools) plus `extraBytes` would pass their quota. */
export async function checkQuota(extraBytes = 0) {
  if (!HOSTED) return;
  const c = als.getStore();
  if (!c) return;
  let u = usageCache && usageCache.uid === c.uid && Date.now() - usageCache.at < 5_000 ? usageCache : null;
  if (!u) {
    const r = await portalJson<{ bytes: number; quotaBytes: number }>(`/internal/usage?uid=${encodeURIComponent(c.uid)}&fresh=1`);
    u = usageCache = { uid: c.uid, at: Date.now(), bytes: r.bytes, quota: r.quotaBytes };
  }
  if (u.bytes + extraBytes > u.quota) {
    const mb = (b: number) => `${Math.round(b / 1024 / 1024)} MB`;
    throw new HostedError(413, `Storage full: you're using ${mb(u.bytes)} of ${mb(u.quota)}. Delete old projects or files to make room, or download what you need first.`);
  }
}

/** Where to send someone for a missing key. */
export function missingKeyHelp(service: string, envName: string, anchor: string): string {
  return HOSTED
    ? `Add your ${service} key in Your keys (${PORTAL_PUBLIC_URL || 'the tools portal'}/keys#${anchor}), then try again.`
    : `Set ${envName} in your environment and restart.`;
}

/** Older than the retention period? (Hosted clean-up.) */
export const expired = (iso: string) => Date.now() - new Date(iso).getTime() > RETENTION_DAYS * 86400_000;

/* -------------------------------------------------- outbound links (hosted) */

function isPrivate(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number);
    return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
  }
  const v = ip.toLowerCase();
  if (v.startsWith('::ffff:')) return isPrivate(v.slice(7));
  return v === '::1' || v === '::' || v.startsWith('fc') || v.startsWith('fd') || v.startsWith('fe80');
}

/** Hosted mode: refuse links that point into the server's own network. */
export async function assertPublicUrl(raw: string) {
  if (!HOSTED) return;
  let u: URL;
  try { u = new URL(raw); } catch { throw new HostedError(400, 'That doesn\'t look like a web address.'); }
  if (!['http:', 'https:'].includes(u.protocol)) throw new HostedError(400, 'Only http and https links work.');
  const host = u.hostname.replace(/^\[|\]$/g, '');
  const addrs = net.isIP(host) ? [{ address: host }] : await dns.lookup(host, { all: true }).catch(() => []);
  if (!addrs.length) throw new HostedError(400, `Couldn't find ${host}. Check the address.`);
  if (addrs.some((a) => isPrivate(a.address))) throw new HostedError(400, 'That address points to a private network, which this server can\'t read.');
}

/** fetch() that, in hosted mode, checks every redirect hop with assertPublicUrl. */
export async function safeFetch(url: string, init: RequestInit = {}): Promise<Response> {
  if (!HOSTED) return fetch(url, init);
  let current = url;
  for (let hop = 0; hop < 6; hop++) {
    await assertPublicUrl(current);
    const res = await fetch(current, { ...init, redirect: 'manual' });
    const loc = res.headers.get('location');
    if (res.status >= 300 && res.status < 400 && loc) { current = new URL(loc, current).toString(); continue; }
    return res;
  }
  throw new HostedError(400, 'Too many redirects.');
}
