import type { Creative, PlatformRow } from '../types';
import { fetchJson, list, num } from '../util';
import { env } from '../hosted';

/**
 * Meta (Facebook and Instagram) Marketing API.
 * Env: META_ACCESS_TOKEN, META_AD_ACCOUNT_IDS (comma-separated), optional META_API_VERSION.
 */
export const metaConfigured = () => Boolean(env('META_ACCESS_TOKEN') && env('META_AD_ACCOUNT_IDS'));

const version = () => env('META_API_VERSION') || 'v26.0';
const base = () => `https://graph.facebook.com/${version()}`;

type Insight = {
  campaign_id: string; campaign_name: string; adset_id: string; adset_name: string; ad_id: string; ad_name: string;
  spend?: string; impressions?: string; clicks?: string; inline_link_clicks?: string;
  actions?: { action_type: string; value: string }[];
  action_values?: { action_type: string; value: string }[];
};
type Page<T> = { data: T[]; paging?: { next?: string } };

async function getAll<T>(url: string, label: string): Promise<T[]> {
  const out: T[] = [];
  let next: string | undefined = url;
  let guard = 0;
  while (next && guard++ < 200) {
    const page: Page<T> = await fetchJson<Page<T>>(next, { label });
    out.push(...(page.data || []));
    next = page.paging?.next;
  }
  return out;
}

export function parseInsights(rows: Insight[], account: string): PlatformRow[] {
  return rows.map((r) => {
    const actions: Record<string, number> = {};
    const values: Record<string, number> = {};
    for (const a of r.actions || []) actions[a.action_type] = (actions[a.action_type] || 0) + num(a.value);
    for (const a of r.action_values || []) values[a.action_type] = (values[a.action_type] || 0) + num(a.value);
    return {
      source: 'Meta', account,
      campaignId: r.campaign_id, campaign: r.campaign_name,
      adgroupId: r.adset_id, adgroup: r.adset_name,
      adId: r.ad_id, ad: r.ad_name,
      spend: num(r.spend), impressions: num(r.impressions), clicks: num(r.inline_link_clicks ?? r.clicks),
      actions, values,
    };
  });
}

async function creatives(adIds: string[], token: string): Promise<Map<string, Creative>> {
  const out = new Map<string, Creative>();
  for (let i = 0; i < adIds.length; i += 50) {
    const ids = adIds.slice(i, i + 50).join(',');
    const url = `${base()}/?ids=${ids}&fields=creative{thumbnail_url,image_url,title,body,object_type,video_id,effective_object_story_id}&access_token=${encodeURIComponent(token)}`;
    try {
      const res = await fetchJson<Record<string, { creative?: { thumbnail_url?: string; image_url?: string; title?: string; body?: string; object_type?: string; effective_object_story_id?: string } }>>(url, { label: 'Meta creatives' });
      for (const [id, v] of Object.entries(res)) {
        const c = v.creative;
        if (!c) continue;
        out.set(id, {
          thumb: c.image_url || c.thumbnail_url, title: c.title, body: c.body,
          type: c.object_type ? c.object_type.toLowerCase().replace(/_/g, ' ') : undefined,
          url: c.effective_object_story_id ? `https://www.facebook.com/${c.effective_object_story_id}` : undefined,
        });
      }
    } catch { /* creatives are a nice-to-have; keep the numbers */ }
  }
  return out;
}

export async function fetchMeta(from: string, to: string): Promise<{ rows: PlatformRow[]; currency?: string }> {
  const token = env('META_ACCESS_TOKEN');
  const accounts = list(env('META_AD_ACCOUNT_IDS')).map((a) => (a.startsWith('act_') ? a : `act_${a}`));
  const rows: PlatformRow[] = [];
  let currency: string | undefined;
  for (const act of accounts) {
    const info = await fetchJson<{ name?: string; currency?: string }>(`${base()}/${act}?fields=name,currency&access_token=${encodeURIComponent(token)}`, { label: `Meta ${act}` });
    currency ||= info.currency;
    const fields = 'campaign_id,campaign_name,adset_id,adset_name,ad_id,ad_name,spend,impressions,clicks,inline_link_clicks,actions,action_values';
    const params = new URLSearchParams({
      level: 'ad', fields, limit: '500',
      time_range: JSON.stringify({ since: from, until: to }),
      access_token: token,
    });
    const insights = await getAll<Insight>(`${base()}/${act}/insights?${params}`, `Meta ${act} insights`);
    rows.push(...parseInsights(insights, info.name || act));
  }
  if (!rows.length) return { rows, currency };
  const cmap = await creatives([...new Set(rows.map((r) => r.adId))], token);
  for (const r of rows) r.creative = cmap.get(r.adId);
  return { rows, currency };
}

