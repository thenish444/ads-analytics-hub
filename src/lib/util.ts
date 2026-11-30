/** Small helpers shared by the connectors. */

export function num(v: unknown): number {
  if (v === null || v === undefined || v === '') return 0;
  const n = typeof v === 'number' ? v : Number(String(v).replace(/[^0-9.eE-]/g, ''));
  return Number.isFinite(n) ? n : 0;
}

export function list(v?: string): string[] {
  return (v || '').split(',').map((s) => s.trim()).filter(Boolean);
}

/** Lower-case a key and strip everything but letters and digits, so "Media Source (pid)" → "mediasourcepid". */
export function keyNorm(k: string): string {
  return k.toLowerCase().replace(/[^a-z0-9]/g, '');
}

/** Find the first value in an object whose normalised key matches one of the candidates. */
export function pick(obj: Record<string, unknown>, ...candidates: string[]): unknown {
  const map = new Map(Object.keys(obj).map((k) => [keyNorm(k), k]));
  for (const c of candidates) {
    const k = map.get(keyNorm(c));
    if (k !== undefined) return obj[k];
  }
  return undefined;
}

export function str(v: unknown): string | undefined {
  if (v === null || v === undefined) return undefined;
  const s = String(v).trim();
  return s && s.toLowerCase() !== 'none' && s !== 'null' ? s : undefined;
}

/** Minimal RFC 4180 CSV parser that handles quotes and commas inside fields. */
export function parseCsv(text: string): Record<string, string>[] {
  const rows: string[][] = [];
  let row: string[] = [], field = '', q = false;
  const t = text.replace(/^﻿/, '');
  for (let i = 0; i < t.length; i++) {
    const ch = t[i];
    if (q) {
      if (ch === '"') { if (t[i + 1] === '"') { field += '"'; i++; } else q = false; }
      else field += ch;
    } else if (ch === '"') q = true;
    else if (ch === ',') { row.push(field); field = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && t[i + 1] === '\n') i++;
      row.push(field); field = '';
      if (row.some((f) => f !== '')) rows.push(row);
      row = [];
    } else field += ch;
  }
  row.push(field);
  if (row.some((f) => f !== '')) rows.push(row);
  if (rows.length < 2) return [];
  const head = rows[0].map((h) => h.trim());
  return rows.slice(1).map((r) => Object.fromEntries(head.map((h, i) => [h, r[i] ?? ''])));
}

/** Split [from, to] into chunks of at most `days` days (inclusive), for APIs with range limits. */
export function chunkDates(from: string, to: string, days: number): [string, string][] {
  const out: [string, string][] = [];
  const end = new Date(to + 'T00:00:00Z');
  let start = new Date(from + 'T00:00:00Z');
  while (start <= end) {
    const stop = new Date(Math.min(end.getTime(), start.getTime() + (days - 1) * 86400000));
    out.push([start.toISOString().slice(0, 10), stop.toISOString().slice(0, 10)]);
    start = new Date(stop.getTime() + 86400000);
  }
  return out;
}

export class ConnectorError extends Error {}

/** fetch wrapper that turns non-2xx responses into readable errors without leaking secrets. */
export async function fetchJson<T = unknown>(url: string, init: RequestInit & { label: string }): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, { ...init, cache: 'no-store', signal: init.signal || AbortSignal.timeout(90_000) });
  } catch (e) {
    throw new ConnectorError(`${init.label}: network error (${(e as Error).message})`);
  }
  const text = await res.text();
  if (!res.ok) {
    let detail = text.slice(0, 300);
    try {
      const j = JSON.parse(text);
      detail = j?.error?.message || j?.error?.error_user_msg || j?.message || j?.[0]?.error?.message || detail;
      const gErr = j?.[0]?.error?.details?.[0]?.errors?.[0]?.message || j?.error?.details?.[0]?.errors?.[0]?.message;
      if (gErr) detail = gErr;
    } catch { /* not JSON */ }
    throw new ConnectorError(`${init.label}: HTTP ${res.status}. ${detail}`);
  }
  try { return JSON.parse(text) as T; } catch { return text as unknown as T; }
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
