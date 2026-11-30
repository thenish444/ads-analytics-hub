export function money(v: number, currency: string, compact = false): string {
  if (!Number.isFinite(v)) return '–';
  try {
    return new Intl.NumberFormat('en', { style: 'currency', currency, maximumFractionDigits: compact || Math.abs(v) >= 1000 ? 0 : 2, notation: compact && Math.abs(v) >= 100000 ? 'compact' : 'standard' }).format(v);
  } catch {
    return `${currency} ${v.toFixed(2)}`;
  }
}

export function count(v: number, compact = false): string {
  if (!Number.isFinite(v)) return '–';
  return new Intl.NumberFormat('en', { maximumFractionDigits: v < 10 && v % 1 ? 1 : 0, notation: compact && Math.abs(v) >= 100000 ? 'compact' : 'standard' }).format(v);
}

export function pct(v: number): string {
  return Number.isFinite(v) ? `${(v * 100).toFixed(2)}%` : '–';
}

export function ratio(v: number): string {
  return Number.isFinite(v) ? `${v.toFixed(2)}x` : '–';
}

export const div = (a: number, b: number) => (b ? a / b : NaN);

export function isoDate(d: Date): string {
  const y = d.getFullYear(), m = String(d.getMonth() + 1).padStart(2, '0'), day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export type Preset = '7d' | '14d' | '30d' | 'mtd' | 'lastmonth' | 'custom';
export const PRESETS: { id: Preset; label: string }[] = [
  { id: '7d', label: 'Last 7 days' }, { id: '14d', label: 'Last 14 days' }, { id: '30d', label: 'Last 30 days' },
  { id: 'mtd', label: 'This month' }, { id: 'lastmonth', label: 'Last month' }, { id: 'custom', label: 'Custom' },
];

/** Ranges end yesterday, because today's numbers are incomplete on every platform. */
export function presetRange(p: Preset, now = new Date()): { from: string; to: string } {
  const y = new Date(now); y.setDate(y.getDate() - 1);
  const back = (n: number) => { const d = new Date(y); d.setDate(d.getDate() - (n - 1)); return d; };
  if (p === '14d') return { from: isoDate(back(14)), to: isoDate(y) };
  if (p === '30d') return { from: isoDate(back(30)), to: isoDate(y) };
  if (p === 'mtd') {
    const start = new Date(now.getFullYear(), now.getMonth(), 1);
    return now.getDate() === 1 ? { from: isoDate(start), to: isoDate(start) } : { from: isoDate(start), to: isoDate(y) };
  }
  if (p === 'lastmonth') {
    const s = new Date(now.getFullYear(), now.getMonth() - 1, 1), e = new Date(now.getFullYear(), now.getMonth(), 0);
    return { from: isoDate(s), to: isoDate(e) };
  }
  return { from: isoDate(back(7)), to: isoDate(y) };
}
