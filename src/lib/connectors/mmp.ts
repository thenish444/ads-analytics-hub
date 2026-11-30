import type { AttributionRow } from '../types';
import { chunkDates, ConnectorError, fetchJson, list, num, parseCsv, pick, sleep, str } from '../util';

/* ---------------------------------------------------------------- AppsFlyer */

/**
 * AppsFlyer. Uses the Master API (campaign, ad set and ad level) and falls back to the
 * aggregate Pull API (campaign level) if your plan doesn't include Master API.
 * Env: APPSFLYER_API_TOKEN (V2), APPSFLYER_APP_IDS (comma-separated),
 * optional APPSFLYER_EXTRA_KPIS (extra Master API KPIs, comma-separated).
 */
export const appsflyerConfigured = () => Boolean(process.env.APPSFLYER_API_TOKEN && process.env.APPSFLYER_APP_IDS);

const AF_CHANNELS: Record<string, string> = {
  'facebook ads': 'Meta', 'googleadwords_int': 'Google Ads', 'tiktokglobal_int': 'TikTok', 'snapchat_int': 'Snapchat',
  'apple search ads': 'Apple Search Ads', 'organic': 'Organic', 'restricted': 'Restricted', 'af_app_invites': 'Referrals',
};
export const afChannel = (pid?: string) => (pid ? AF_CHANNELS[pid.toLowerCase()] || pid : undefined);

export function parseAppsflyer(records: Record<string, unknown>[], extraKpis: string[] = []): AttributionRow[] {
  return records.map((r) => {
    const events: Record<string, number> = {};
    for (const k of extraKpis) { const v = pick(r, k); if (v !== undefined) events[`AppsFlyer · ${k}`] = num(v); }
    return {
      tool: 'AppsFlyer',
      channel: afChannel(str(pick(r, 'pid', 'Media Source', 'media_source', 'Media Source (pid)'))),
      campaign: str(pick(r, 'c', 'Campaign', 'Campaign (c)', 'campaign')),
      campaignId: str(pick(r, 'af_c_id', 'Campaign ID', 'campaign_id')),
      adgroup: str(pick(r, 'af_adset', 'Adset', 'Ad Set', 'adset')),
      adgroupId: str(pick(r, 'af_adset_id', 'Adset ID', 'adset_id')),
      ad: str(pick(r, 'af_ad', 'Ad', 'ad')),
      adId: str(pick(r, 'af_ad_id', 'Ad ID', 'ad_id')),
      installs: num(pick(r, 'installs', 'Installs', 'Install')),
      revenue: num(pick(r, 'revenue', 'Total Revenue', 'Revenue')),
      events,
    };
  }).filter((r) => r.installs || r.revenue || Object.values(r.events || {}).some(Boolean));
}

function toRecords(body: unknown): Record<string, unknown>[] {
  if (Array.isArray(body)) return body as Record<string, unknown>[];
  if (typeof body === 'string') return parseCsv(body);
  const b = body as { data?: unknown; results?: unknown };
  if (Array.isArray(b?.data)) return b.data as Record<string, unknown>[];
  if (Array.isArray(b?.results)) return b.results as Record<string, unknown>[];
  return [];
}

export async function fetchAppsflyer(from: string, to: string): Promise<AttributionRow[]> {
  const token = process.env.APPSFLYER_API_TOKEN!;
  const host = process.env.APPSFLYER_HOST || 'hq1.appsflyer.com';
  const extra = list(process.env.APPSFLYER_EXTRA_KPIS);
  const out: AttributionRow[] = [];
  for (const app of list(process.env.APPSFLYER_APP_IDS)) {
    for (const [f, t] of chunkDates(from, to, 31)) {
      const params = new URLSearchParams({
        from: f, to: t, format: 'json',
        groupings: 'pid,c,af_c_id,af_adset,af_adset_id,af_ad,af_ad_id',
        kpis: ['installs', 'revenue', ...extra].join(','),
      });
      try {
        const body = await fetchJson(`https://${host}/api/master-agg-data/v4/app/${encodeURIComponent(app)}?${params}`, {
          headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' }, label: `AppsFlyer ${app}`,
        });
        out.push(...parseAppsflyer(toRecords(body), extra));
      } catch (e) {
        if (!/HTTP (401|403|404)/.test((e as Error).message)) throw e;
        // Master API not on this plan: fall back to the campaign-level aggregate report.
        const csv = await fetchJson<string>(`https://${host}/api/agg-data/export/app/${encodeURIComponent(app)}/partners_report/v5?from=${f}&to=${t}`, {
          headers: { Authorization: `Bearer ${token}`, Accept: 'text/csv' }, label: `AppsFlyer ${app} (aggregate)`,
        });
        out.push(...parseAppsflyer(toRecords(csv)));
      }
    }
  }
  return out;
}

/* ---------------------------------------------------------------- Singular */

/**
 * Singular Reporting API (async reports).
 * Env: SINGULAR_API_KEY, optional SINGULAR_DIMENSIONS, SINGULAR_METRICS.
 */
export const singularConfigured = () => Boolean(process.env.SINGULAR_API_KEY);

export function parseSingular(records: Record<string, unknown>[]): AttributionRow[] {
  return records.map((r) => ({
    tool: 'Singular',
    channel: str(pick(r, 'source', 'unified_source', 'Source')),
    campaign: str(pick(r, 'unified_campaign_name', 'adn_campaign_name', 'tracker_campaign_name', 'campaign_name')),
    campaignId: str(pick(r, 'unified_campaign_id', 'adn_campaign_id', 'tracker_campaign_id', 'campaign_id')),
    adgroup: str(pick(r, 'adn_sub_campaign_name', 'sub_campaign_name', 'tracker_sub_campaign_name')),
    adgroupId: str(pick(r, 'adn_sub_campaign_id', 'sub_campaign_id', 'tracker_sub_campaign_id')),
    ad: str(pick(r, 'adn_creative_name', 'creative_name', 'unified_creative_name')),
    adId: str(pick(r, 'adn_creative_id', 'creative_id', 'unified_creative_id')),
    installs: num(pick(r, 'custom_installs', 'installs', 'tracker_installs')),
    revenue: num(pick(r, 'revenue', 'custom_revenue', 'tracker_revenue')),
  })).filter((r) => r.installs || r.revenue);
}

export async function fetchSingular(from: string, to: string): Promise<AttributionRow[]> {
  const key = process.env.SINGULAR_API_KEY!;
  const dimensions = process.env.SINGULAR_DIMENSIONS || 'source,adn_campaign_name,adn_campaign_id,adn_sub_campaign_name,adn_sub_campaign_id';
  const metrics = process.env.SINGULAR_METRICS || 'custom_installs,revenue';
  const out: AttributionRow[] = [];
  for (const [f, t] of chunkDates(from, to, 30)) {
    const body = new URLSearchParams({ start_date: f, end_date: t, format: 'json', dimensions, metrics, time_breakdown: 'all' });
    const created = await fetchJson<{ value?: { report_id?: string } }>(`https://api.singular.net/api/v2.0/create_async_report?api_key=${encodeURIComponent(key)}`, {
      method: 'POST', body, label: 'Singular',
    });
    const id = created.value?.report_id;
    if (!id) throw new ConnectorError('Singular: no report ID returned.');
    let url: string | undefined;
    for (let i = 0; i < 45 && !url; i++) {
      await sleep(i < 5 ? 1500 : 3000);
      const s = await fetchJson<{ value?: { status?: string; download_url?: string; error?: string } }>(
        `https://api.singular.net/api/v2.0/get_report_status?api_key=${encodeURIComponent(key)}&report_id=${encodeURIComponent(id)}`, { label: 'Singular' });
      const st = (s.value?.status || '').toUpperCase();
      if (st === 'DONE') url = s.value?.download_url;
      if (st === 'FAILED') throw new ConnectorError(`Singular: report failed. ${s.value?.error || ''}`);
    }
    if (!url) throw new ConnectorError('Singular: report took too long. Try a shorter date range.');
    const data = await fetchJson(url, { label: 'Singular download' });
    out.push(...parseSingular(toRecords(data)));
  }
  return out;
}
