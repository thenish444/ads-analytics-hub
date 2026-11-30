import type { PlatformRow } from '../types';
import { fetchJson, list, num } from '../util';

/**
 * Google Ads API (REST, GAQL via searchStream).
 * Env: GOOGLE_ADS_DEVELOPER_TOKEN, GOOGLE_ADS_CLIENT_ID, GOOGLE_ADS_CLIENT_SECRET,
 * GOOGLE_ADS_REFRESH_TOKEN, GOOGLE_ADS_CUSTOMER_IDS (comma-separated),
 * optional GOOGLE_ADS_LOGIN_CUSTOMER_ID (manager account) and GOOGLE_ADS_API_VERSION.
 */
export const googleConfigured = () =>
  Boolean(process.env.GOOGLE_ADS_DEVELOPER_TOKEN && process.env.GOOGLE_ADS_CLIENT_ID && process.env.GOOGLE_ADS_CLIENT_SECRET && process.env.GOOGLE_ADS_REFRESH_TOKEN && process.env.GOOGLE_ADS_CUSTOMER_IDS);

const version = () => process.env.GOOGLE_ADS_API_VERSION || 'v26';
const digits = (s: string) => s.replace(/\D/g, '');

let tokenCache: { token: string; exp: number } | null = null;
async function accessToken(): Promise<string> {
  if (tokenCache && tokenCache.exp > Date.now() + 60_000) return tokenCache.token;
  const body = new URLSearchParams({
    client_id: process.env.GOOGLE_ADS_CLIENT_ID!, client_secret: process.env.GOOGLE_ADS_CLIENT_SECRET!,
    refresh_token: process.env.GOOGLE_ADS_REFRESH_TOKEN!, grant_type: 'refresh_token',
  });
  const r = await fetchJson<{ access_token: string; expires_in: number }>('https://oauth2.googleapis.com/token', { method: 'POST', body, label: 'Google sign-in' });
  tokenCache = { token: r.access_token, exp: Date.now() + r.expires_in * 1000 };
  return r.access_token;
}

/* eslint-disable @typescript-eslint/no-explicit-any */
async function gaql(customerId: string, query: string): Promise<any[]> {
  const headers: Record<string, string> = {
    Authorization: `Bearer ${await accessToken()}`,
    'developer-token': process.env.GOOGLE_ADS_DEVELOPER_TOKEN!,
    'Content-Type': 'application/json',
  };
  if (process.env.GOOGLE_ADS_LOGIN_CUSTOMER_ID) headers['login-customer-id'] = digits(process.env.GOOGLE_ADS_LOGIN_CUSTOMER_ID);
  const res = await fetchJson<any[]>(`https://googleads.googleapis.com/${version()}/customers/${customerId}/googleAds:searchStream`, {
    method: 'POST', headers, body: JSON.stringify({ query }), label: `Google Ads ${customerId}`,
  });
  return (Array.isArray(res) ? res : [res]).flatMap((b) => b?.results || []);
}

const METRICS = 'metrics.cost_micros, metrics.impressions, metrics.clicks, metrics.conversions, metrics.conversions_value';

function metricsOf(r: any) {
  const m = r.metrics || {};
  return {
    spend: num(m.costMicros) / 1e6, impressions: num(m.impressions), clicks: num(m.clicks),
    conv: num(m.conversions), value: num(m.conversionsValue),
  };
}

function adText(ad: any): { title?: string; body?: string; type?: string; url?: string } {
  const rsa = ad?.responsiveSearchAd;
  const headlines: string[] = (rsa?.headlines || ad?.responsiveDisplayAd?.headlines || ad?.demandGenMultiAssetAd?.headlines || []).map((h: any) => h.text).filter(Boolean);
  const descriptions: string[] = (rsa?.descriptions || ad?.responsiveDisplayAd?.descriptions || ad?.demandGenMultiAssetAd?.descriptions || []).map((h: any) => h.text).filter(Boolean);
  return {
    title: headlines.slice(0, 3).join(' | ') || undefined,
    body: descriptions[0],
    type: ad?.type ? String(ad.type).toLowerCase().replace(/_/g, ' ') : undefined,
    url: ad?.finalUrls?.[0],
  };
}

/** Turn the three GAQL result sets into ad rows plus remainder rows, so campaign totals match Google exactly. */
export function buildGoogleRows(account: string, campaigns: any[], ads: any[], assetGroups: any[]): PlatformRow[] {
  const rows: PlatformRow[] = [];
  const covered = new Map<string, { spend: number; impressions: number; clicks: number; conv: number; value: number }>();
  const cover = (cid: string, m: ReturnType<typeof metricsOf>) => {
    const c = covered.get(cid) || { spend: 0, impressions: 0, clicks: 0, conv: 0, value: 0 };
    c.spend += m.spend; c.impressions += m.impressions; c.clicks += m.clicks; c.conv += m.conv; c.value += m.value;
    covered.set(cid, c);
  };
  for (const r of ads) {
    const m = metricsOf(r);
    const ad = r.adGroupAd?.ad || {};
    const text = adText(ad);
    const cid = String(r.campaign?.id);
    cover(cid, m);
    rows.push({
      source: 'Google Ads', account, campaignId: cid, campaign: r.campaign?.name,
      adgroupId: String(r.adGroup?.id), adgroup: r.adGroup?.name,
      adId: String(ad.id), ad: ad.name || text.title || `Ad ${ad.id}`,
      creative: { title: text.title, body: text.body, type: text.type, url: text.url },
      spend: m.spend, impressions: m.impressions, clicks: m.clicks,
      actions: { conversions: m.conv }, values: { conversions: m.value },
    });
  }
  for (const r of assetGroups) {
    const m = metricsOf(r);
    const cid = String(r.campaign?.id);
    cover(cid, m);
    rows.push({
      source: 'Google Ads', account, campaignId: cid, campaign: r.campaign?.name,
      adgroupId: `ag-${r.assetGroup?.id}`, adgroup: `${r.assetGroup?.name} (asset group)`,
      adId: `ag-${r.assetGroup?.id}`, ad: '(Performance Max assets)', synthetic: true,
      creative: { type: 'performance max asset group' },
      spend: m.spend, impressions: m.impressions, clicks: m.clicks,
      actions: { conversions: m.conv }, values: { conversions: m.value },
    });
  }
  for (const r of campaigns) {
    const m = metricsOf(r);
    const cid = String(r.campaign?.id);
    const c = covered.get(cid) || { spend: 0, impressions: 0, clicks: 0, conv: 0, value: 0 };
    const rest = { spend: m.spend - c.spend, impressions: m.impressions - c.impressions, clicks: m.clicks - c.clicks, conv: m.conv - c.conv, value: m.value - c.value };
    if (rest.spend > 0.01 || rest.impressions > 0 || rest.conv > 0.01) {
      rows.push({
        source: 'Google Ads', account, campaignId: cid, campaign: r.campaign?.name,
        adgroupId: `rest-${cid}`, adgroup: '(campaign-level only)',
        adId: `rest-${cid}`, ad: '(no ad-level breakdown)', synthetic: true,
        creative: { type: String(r.campaign?.advertisingChannelType || '').toLowerCase().replace(/_/g, ' ') || undefined },
        spend: Math.max(0, rest.spend), impressions: Math.max(0, rest.impressions), clicks: Math.max(0, rest.clicks),
        actions: { conversions: Math.max(0, rest.conv) }, values: { conversions: Math.max(0, rest.value) },
      });
    }
  }
  return rows;
}

export async function fetchGoogle(from: string, to: string): Promise<{ rows: PlatformRow[]; currency?: string }> {
  const where = `segments.date BETWEEN '${from}' AND '${to}'`;
  const rows: PlatformRow[] = [];
  let currency: string | undefined;
  for (const raw of list(process.env.GOOGLE_ADS_CUSTOMER_IDS)) {
    const id = digits(raw);
    const [campaigns, ads, assetGroups] = await Promise.all([
      gaql(id, `SELECT customer.descriptive_name, customer.currency_code, campaign.id, campaign.name, campaign.advertising_channel_type, ${METRICS} FROM campaign WHERE ${where} AND metrics.impressions > 0`),
      gaql(id, `SELECT campaign.id, campaign.name, ad_group.id, ad_group.name, ad_group_ad.ad.id, ad_group_ad.ad.name, ad_group_ad.ad.type, ad_group_ad.ad.final_urls, ad_group_ad.ad.responsive_search_ad.headlines, ad_group_ad.ad.responsive_search_ad.descriptions, ${METRICS} FROM ad_group_ad WHERE ${where} AND metrics.impressions > 0`),
      gaql(id, `SELECT campaign.id, campaign.name, asset_group.id, asset_group.name, ${METRICS} FROM asset_group WHERE ${where} AND metrics.impressions > 0`).catch(() => []),
    ]);
    const account = campaigns[0]?.customer?.descriptiveName || id;
    currency ||= campaigns[0]?.customer?.currencyCode;
    rows.push(...buildGoogleRows(account, campaigns, ads, assetGroups));
  }
  return { rows, currency };
}
