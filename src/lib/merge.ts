import type { AttributionRow, HubRow, Level, Metrics, PlatformRow } from './types';

export const NOT_IDENTIFIED_ADGROUP = '(ad group not reported)';
export const NOT_IDENTIFIED_AD = '(ad not reported)';

export function emptyMetrics(): Metrics {
  return { spend: 0, impressions: 0, clicks: 0, actions: {}, values: {}, installs: 0, revenue: 0, leads: 0, deals: 0, dealRevenue: 0, events: {} };
}

/** Lower-case, trim and collapse whitespace so "Summer Sale " matches "summer  sale". */
export function norm(s?: string): string {
  return (s || '').toLowerCase().replace(/\s+/g, ' ').trim();
}

function addMap(into: Record<string, number>, from?: Record<string, number>) {
  if (!from) return;
  for (const [k, v] of Object.entries(from)) into[k] = (into[k] || 0) + (Number(v) || 0);
}

export function addMetrics(into: Metrics, from: Metrics) {
  into.spend += from.spend; into.impressions += from.impressions; into.clicks += from.clicks;
  into.installs += from.installs; into.revenue += from.revenue;
  into.leads += from.leads; into.deals += from.deals; into.dealRevenue += from.dealRevenue;
  addMap(into.actions, from.actions); addMap(into.values, from.values); addMap(into.events, from.events);
}

function addAttribution(m: Metrics, a: AttributionRow) {
  m.installs += a.installs || 0;
  m.revenue += a.revenue || 0;
  m.leads += a.leads || 0;
  m.deals += a.deals || 0;
  m.dealRevenue += a.dealRevenue || 0;
  addMap(m.events, a.events);
}

function fromPlatform(p: PlatformRow): HubRow {
  const m = emptyMetrics();
  m.spend = p.spend; m.impressions = p.impressions; m.clicks = p.clicks;
  m.actions = { ...p.actions }; m.values = { ...p.values };
  return {
    key: `${p.source}|${p.campaignId}|${p.adgroupId}|${p.adId}`,
    source: p.source, account: p.account,
    campaignId: p.campaignId, campaign: p.campaign,
    adgroupId: p.adgroupId, adgroup: p.adgroup,
    adId: p.adId, ad: p.ad, creative: p.creative, m,
  };
}

/**
 * Join attribution outcomes onto ad-platform rows.
 * Each attribution row is matched as deep as it can be: ad (by ID, then by
 * campaign + ad group + ad name, then campaign + ad name), else ad group,
 * else campaign. A match above ad level is kept on its own placeholder row
 * under that ad group or campaign, so totals stay correct without inventing
 * an ad-level split. Rows that match nothing are kept as their own rows.
 */
export function mergeRows(platform: PlatformRow[], attribution: AttributionRow[]): HubRow[] {
  const rows: HubRow[] = platform.map(fromPlatform);
  const byKey = new Map(rows.map((r) => [r.key, r]));

  const adById = new Map<string, HubRow>();
  const adByPath = new Map<string, HubRow>();
  const adByCampAd = new Map<string, HubRow | null>();
  const agById = new Map<string, HubRow>();
  const agByPath = new Map<string, HubRow>();
  const campById = new Map<string, HubRow>();
  const campByName = new Map<string, HubRow | null>();

  for (const r of rows) {
    if (r.adId) adById.set(r.adId, r);
    adByPath.set(`${norm(r.campaign)}|${norm(r.adgroup)}|${norm(r.ad)}`, r);
    const ca = `${norm(r.campaign)}|${norm(r.ad)}`;
    adByCampAd.set(ca, adByCampAd.has(ca) && adByCampAd.get(ca) !== r ? null : r); // null = ambiguous
    if (r.adgroupId) agById.set(r.adgroupId, r);
    agByPath.set(`${norm(r.campaign)}|${norm(r.adgroup)}`, r);
    if (r.campaignId) campById.set(r.campaignId, r);
    const cn = norm(r.campaign);
    const prev = campByName.get(cn);
    campByName.set(cn, prev === undefined ? r : prev && prev.source === r.source && prev.campaignId === r.campaignId ? prev : null);
  }

  function placeholder(base: HubRow, level: 'adgroup' | 'campaign'): HubRow {
    const adgroupId = level === 'campaign' ? '' : base.adgroupId;
    const adgroup = level === 'campaign' ? NOT_IDENTIFIED_ADGROUP : base.adgroup;
    const key = `${base.source}|${base.campaignId}|${level === 'campaign' ? '~' : base.adgroupId}|~`;
    let row = byKey.get(key);
    if (!row) {
      row = { key, source: base.source, account: base.account, campaignId: base.campaignId, campaign: base.campaign, adgroupId, adgroup, adId: '', ad: NOT_IDENTIFIED_AD, m: emptyMetrics() };
      byKey.set(key, row); rows.push(row);
    }
    return row;
  }

  for (const a of attribution) {
    const c = norm(a.campaign), g = norm(a.adgroup), ad = norm(a.ad);
    let target: HubRow | undefined | null =
      (a.adId && adById.get(a.adId)) ||
      (ad && adByPath.get(`${c}|${g}|${ad}`)) ||
      (ad && c && adByCampAd.get(`${c}|${ad}`)) || undefined;
    if (!target) {
      const ag = (a.adgroupId && agById.get(a.adgroupId)) || (g && agByPath.get(`${c}|${g}`));
      if (ag) target = placeholder(ag, 'adgroup');
    }
    if (!target) {
      const camp = (a.campaignId && campById.get(a.campaignId)) || (c && campByName.get(c));
      if (camp) target = placeholder(camp, 'campaign');
    }
    if (!target) {
      const source = a.channel ? `${a.tool} · ${a.channel}` : a.tool;
      const key = `${source}|${c || '~'}|${g || '~'}|${ad || '~'}`;
      target = byKey.get(key);
      if (!target) {
        target = {
          key, source, account: a.tool, unmatched: true,
          campaignId: a.campaignId || '', campaign: a.campaign || '(no campaign)',
          adgroupId: a.adgroupId || '', adgroup: a.adgroup || NOT_IDENTIFIED_ADGROUP,
          adId: a.adId || '', ad: a.ad || NOT_IDENTIFIED_AD, m: emptyMetrics(),
        };
        byKey.set(key, target); rows.push(target);
      }
    }
    addAttribution(target.m, a);
  }
  return rows;
}

export type AggRow = {
  id: string;
  level: Level;
  source: string;
  account: string;
  campaignId: string;
  campaign: string;
  adgroupId: string;
  adgroup: string;
  adId: string;
  ad: string;
  creative?: HubRow['creative'];
  unmatched?: boolean;
  children: number;
  m: Metrics;
};

/** Roll merged rows up to campaign, ad group or ad level. */
export function aggregate(rows: HubRow[], level: Level): AggRow[] {
  const out = new Map<string, AggRow>();
  const kids = new Map<string, Set<string>>();
  for (const r of rows) {
    const camp = `${r.source}|${r.campaignId || norm(r.campaign)}`;
    const ag = `${camp}|${r.adgroupId || norm(r.adgroup)}`;
    const id = level === 'campaign' ? camp : level === 'adgroup' ? ag : r.key;
    let a = out.get(id);
    if (!a) {
      a = {
        id, level, source: r.source, account: r.account,
        campaignId: r.campaignId, campaign: r.campaign,
        adgroupId: level === 'campaign' ? '' : r.adgroupId, adgroup: level === 'campaign' ? '' : r.adgroup,
        adId: level === 'ad' ? r.adId : '', ad: level === 'ad' ? r.ad : '',
        creative: level === 'ad' ? r.creative : undefined,
        unmatched: r.unmatched, children: 0, m: emptyMetrics(),
      };
      out.set(id, a);
    }
    addMetrics(a.m, r.m);
    if (level !== 'ad') {
      const set = kids.get(id) || new Set<string>();
      set.add(level === 'campaign' ? ag : r.key);
      kids.set(id, set);
    }
  }
  for (const [id, set] of kids) out.get(id)!.children = set.size;
  return [...out.values()];
}

export function totals(rows: { m: Metrics }[]): Metrics {
  const t = emptyMetrics();
  for (const r of rows) addMetrics(t, r.m);
  return t;
}

/** Conversions for a row: Google rows use their primary conversions; Meta rows use the chosen action type. */
export function conversions(row: { source: string; m: Metrics }, metaAction: string): { count: number; value: number } {
  if (row.source === 'Google Ads') return { count: row.m.actions.conversions || 0, value: row.m.values.conversions || 0 };
  if (row.source === 'Meta') return { count: row.m.actions[metaAction] || 0, value: row.m.values[metaAction] || 0 };
  return { count: 0, value: 0 };
}

export function conversionsTotal(rows: { source: string; m: Metrics }[], metaAction: string) {
  let count = 0, value = 0;
  for (const r of rows) { const c = conversions(r, metaAction); count += c.count; value += c.value; }
  return { count, value };
}
