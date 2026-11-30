import { conversions, type AggRow } from '@/lib/merge';
import { count, div, money, pct, ratio } from '@/lib/format';
import type { Metrics } from '@/lib/types';

export type Col = {
  id: string;
  label: string;
  title?: string;
  value: (r: { source: string; m: Metrics }) => number;
  fmt: (v: number) => string;
  /** Lower is better (costs), used for colouring nothing but sort hints. */
  cost?: boolean;
};

/** Build the metric columns that have data in this report. */
export function buildColumns(rows: AggRow[], metaAction: string, metaLabel: string, currency: string): Col[] {
  const m = (v: number) => money(v, currency);
  const conv = (r: { source: string; m: Metrics }) => conversions(r, metaAction);
  const cols: Col[] = [
    { id: 'spend', label: 'Spend', value: (r) => r.m.spend, fmt: m },
    { id: 'impressions', label: 'Impr.', title: 'Impressions', value: (r) => r.m.impressions, fmt: (v) => count(v) },
    { id: 'clicks', label: 'Clicks', value: (r) => r.m.clicks, fmt: (v) => count(v) },
    { id: 'ctr', label: 'CTR', value: (r) => div(r.m.clicks, r.m.impressions), fmt: pct },
    { id: 'cpc', label: 'CPC', value: (r) => div(r.m.spend, r.m.clicks), fmt: m, cost: true },
    { id: 'conv', label: 'Conv.', title: `Platform-reported conversions. Meta: ${metaLabel}. Google: primary conversions.`, value: (r) => conv(r).count, fmt: (v) => count(v) },
    { id: 'cpa', label: 'Cost/conv.', value: (r) => div(r.m.spend, conv(r).count), fmt: m, cost: true },
    { id: 'convValue', label: 'Conv. value', title: 'Platform-reported conversion value', value: (r) => conv(r).value, fmt: m },
    { id: 'roas', label: 'ROAS', title: 'Platform-reported conversion value ÷ spend', value: (r) => div(conv(r).value, r.m.spend), fmt: ratio },
  ];
  const has = (f: (m: Metrics) => number) => rows.some((r) => f(r.m) > 0);
  if (has((x) => x.installs)) cols.push(
    { id: 'installs', label: 'Installs', title: 'Installs from your MMP', value: (r) => r.m.installs, fmt: (v) => count(v) },
    { id: 'cpi', label: 'CPI', title: 'Spend ÷ MMP installs', value: (r) => div(r.m.spend, r.m.installs), fmt: m, cost: true },
  );
  if (has((x) => x.revenue)) cols.push(
    { id: 'mmpRevenue', label: 'MMP revenue', value: (r) => r.m.revenue, fmt: m },
    { id: 'mmpRoas', label: 'MMP ROAS', title: 'MMP revenue ÷ spend', value: (r) => div(r.m.revenue, r.m.spend), fmt: ratio },
  );
  const eventKeys = [...new Set(rows.flatMap((r) => Object.keys(r.m.events)))].sort();
  for (const k of eventKeys) {
    if (!has((x) => x.events[k] || 0)) continue;
    const short = k.split(' · ').pop() || k;
    cols.push(
      { id: `ev:${k}`, label: short, title: k, value: (r) => r.m.events[k] || 0, fmt: (v) => count(v) },
      { id: `cpe:${k}`, label: `Cost/${short}`, title: `Spend ÷ ${k}`, value: (r) => div(r.m.spend, r.m.events[k] || 0), fmt: m, cost: true },
    );
  }
  if (has((x) => x.leads)) cols.push(
    { id: 'leads', label: 'CRM leads', value: (r) => r.m.leads, fmt: (v) => count(v) },
    { id: 'cpl', label: 'Cost/lead', value: (r) => div(r.m.spend, r.m.leads), fmt: m, cost: true },
  );
  if (has((x) => x.deals)) cols.push(
    { id: 'deals', label: 'Deals won', value: (r) => r.m.deals, fmt: (v) => count(v) },
    { id: 'dealRevenue', label: 'Deal revenue', value: (r) => r.m.dealRevenue, fmt: m },
    { id: 'crmRoas', label: 'CRM ROAS', title: 'Closed-won deal revenue ÷ spend', value: (r) => div(r.m.dealRevenue, r.m.spend), fmt: ratio },
  );
  // Drop platform-conversion columns if nothing reports them.
  const anyConv = rows.some((r) => conv(r).count > 0);
  const anyValue = rows.some((r) => conv(r).value > 0);
  return cols.filter((c) => (anyConv || !['conv', 'cpa'].includes(c.id)) && (anyValue || !['convValue', 'roas'].includes(c.id)));
}
