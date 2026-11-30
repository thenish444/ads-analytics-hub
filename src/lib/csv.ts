import type { AttributionRow } from './types';
import { num, parseCsv, pick, str, keyNorm } from './util';

const ID_COLS = ['campaign', 'campaign name', 'utm_campaign', 'campaign id', 'campaign_id', 'ad group', 'adgroup', 'ad set', 'adset', 'ad group name', 'ad set name', 'utm_term', 'ad', 'ad name', 'creative', 'utm_content', 'ad id', 'ad_id', 'source', 'channel', 'utm_source', 'date'];

/**
 * Read a CRM or spreadsheet export into attribution rows.
 * Recognised columns: campaign / utm_campaign, ad group / ad set, ad / utm_content,
 * leads, deals, revenue (or amount / deal value). Other numeric columns become custom events.
 */
export function csvToAttribution(text: string, fileName: string): AttributionRow[] {
  const records = parseCsv(text);
  if (!records.length) return [];
  const tool = fileName.replace(/\.[^.]+$/, '').slice(0, 40) || 'CSV';
  const known = new Set([...ID_COLS, 'leads', 'lead', 'deals', 'deal', 'won deals', 'revenue', 'amount', 'deal value', 'value', 'installs'].map(keyNorm));
  const extraCols = Object.keys(records[0]).filter((c) => !known.has(keyNorm(c)) && records.some((r) => r[c] !== '' && Number.isFinite(Number(r[c]))));
  return records.map((r) => {
    const events: Record<string, number> = {};
    for (const c of extraCols) events[`${tool} · ${c}`] = num(r[c]);
    const campaign = str(pick(r, 'campaign', 'campaign name', 'utm_campaign'));
    return {
      tool,
      channel: campaign ? undefined : str(pick(r, 'source', 'channel', 'utm_source')) || 'no campaign',
      campaign,
      campaignId: str(pick(r, 'campaign id', 'campaign_id')),
      adgroup: str(pick(r, 'ad group', 'adgroup', 'ad set', 'adset', 'ad group name', 'ad set name', 'utm_term')),
      ad: str(pick(r, 'ad', 'ad name', 'creative', 'utm_content')),
      adId: str(pick(r, 'ad id', 'ad_id')),
      leads: num(pick(r, 'leads', 'lead')),
      deals: num(pick(r, 'deals', 'deal', 'won deals')),
      dealRevenue: num(pick(r, 'revenue', 'amount', 'deal value', 'value')),
      installs: num(pick(r, 'installs')),
      events,
    };
  });
}
