import type { AttributionRow } from '../types';
import { ConnectorError, fetchJson, list, num, str } from '../util';

/* ---------------------------------------------------------------- Mixpanel */

/**
 * Mixpanel Segmentation API: counts of chosen events grouped by a campaign property (UTM by default).
 * Env: MIXPANEL_PROJECT_ID, MIXPANEL_SERVICE_ACCOUNT_USERNAME, MIXPANEL_SERVICE_ACCOUNT_SECRET,
 * MIXPANEL_EVENTS (comma-separated, e.g. "Purchase,Sign Up"),
 * optional MIXPANEL_REGION (us | eu | in), MIXPANEL_CAMPAIGN_PROPERTY (default utm_campaign).
 */
export const mixpanelConfigured = () =>
  Boolean(process.env.MIXPANEL_PROJECT_ID && process.env.MIXPANEL_SERVICE_ACCOUNT_USERNAME && process.env.MIXPANEL_SERVICE_ACCOUNT_SECRET && process.env.MIXPANEL_EVENTS);

const MP_HOST: Record<string, string> = { us: 'mixpanel.com', eu: 'eu.mixpanel.com', in: 'in.mixpanel.com' };

export function parseMixpanel(event: string, body: { data?: { values?: Record<string, Record<string, number>> } }): AttributionRow[] {
  const values = body?.data?.values || {};
  return Object.entries(values).map(([segment, byDate]) => {
    const count = Object.values(byDate || {}).reduce((s, v) => s + num(v), 0);
    const campaign = segment === 'undefined' || segment === 'null' || segment === '' ? undefined : segment;
    return { tool: 'Mixpanel', channel: campaign ? undefined : 'no campaign tag', campaign, events: { [`Mixpanel · ${event}`]: count } };
  }).filter((r) => Object.values(r.events).some(Boolean));
}

export async function fetchMixpanel(from: string, to: string): Promise<AttributionRow[]> {
  const host = MP_HOST[(process.env.MIXPANEL_REGION || 'us').toLowerCase()] || MP_HOST.us;
  const prop = process.env.MIXPANEL_CAMPAIGN_PROPERTY || 'utm_campaign';
  const auth = 'Basic ' + Buffer.from(`${process.env.MIXPANEL_SERVICE_ACCOUNT_USERNAME}:${process.env.MIXPANEL_SERVICE_ACCOUNT_SECRET}`).toString('base64');
  const out: AttributionRow[] = [];
  for (const event of list(process.env.MIXPANEL_EVENTS)) {
    const params = new URLSearchParams({
      project_id: process.env.MIXPANEL_PROJECT_ID!, event, from_date: from, to_date: to,
      on: `properties["${prop}"]`, unit: 'day', type: 'general', limit: '10000',
    });
    const body = await fetchJson<{ data?: { values?: Record<string, Record<string, number>> } }>(`https://${host}/api/query/segmentation?${params}`, {
      headers: { Authorization: auth, Accept: 'application/json' }, label: `Mixpanel "${event}"`,
    });
    out.push(...parseMixpanel(event, body));
  }
  return out;
}

/* ---------------------------------------------------------------- HubSpot */

/**
 * HubSpot CRM: new contacts as leads, and closed-won deals with revenue, grouped by campaign.
 * Env: HUBSPOT_TOKEN (private app token with crm.objects.contacts.read and crm.objects.deals.read),
 * optional HUBSPOT_CONTACT_CAMPAIGN_PROPERTY (default hs_analytics_source_data_2),
 * HUBSPOT_CONTACT_AD_PROPERTY (e.g. utm_content), HUBSPOT_DEAL_CAMPAIGN_PROPERTY (e.g. utm_campaign on deals).
 */
export const hubspotConfigured = () => Boolean(process.env.HUBSPOT_TOKEN);

type HsPage = { results: { properties: Record<string, string | null> }[]; paging?: { next?: { after?: string } }; total?: number };

async function hsSearch(object: 'contacts' | 'deals', filters: unknown[], properties: string[]): Promise<{ rows: Record<string, string | null>[]; capped: boolean }> {
  const rows: Record<string, string | null>[] = [];
  let after: string | undefined;
  let total = 0;
  do {
    const page: HsPage = await fetchJson<HsPage>(`https://api.hubapi.com/crm/v3/objects/${object}/search`, {
      method: 'POST', label: `HubSpot ${object}`,
      headers: { Authorization: `Bearer ${process.env.HUBSPOT_TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ filterGroups: [{ filters }], properties, limit: 200, ...(after ? { after } : {}) }),
    });
    total = page.total || 0;
    rows.push(...page.results.map((r) => r.properties));
    after = page.paging?.next?.after;
  } while (after && rows.length < 10000);
  return { rows, capped: total > 10000 };
}

export async function fetchHubspot(from: string, to: string): Promise<AttributionRow[]> {
  const start = String(new Date(from + 'T00:00:00Z').getTime());
  const end = String(new Date(to + 'T23:59:59Z').getTime());
  const cProp = process.env.HUBSPOT_CONTACT_CAMPAIGN_PROPERTY || 'hs_analytics_source_data_2';
  const adProp = process.env.HUBSPOT_CONTACT_AD_PROPERTY;
  const dProp = process.env.HUBSPOT_DEAL_CAMPAIGN_PROPERTY;
  const out: AttributionRow[] = [];

  const contacts = await hsSearch('contacts', [{ propertyName: 'createdate', operator: 'BETWEEN', value: start, highValue: end }], [cProp, ...(adProp ? [adProp] : []), 'hs_analytics_source']);
  if (contacts.capped) throw new ConnectorError('HubSpot: more than 10,000 contacts in this range. Pick a shorter range.');
  const leads = new Map<string, AttributionRow>();
  for (const c of contacts.rows) {
    const campaign = str(c[cProp]);
    const ad = adProp ? str(c[adProp]) : undefined;
    const channel = campaign ? undefined : (str(c.hs_analytics_source) || 'unknown source').toLowerCase().replace(/_/g, ' ');
    const k = `${campaign}|${ad}|${channel}`;
    const row = leads.get(k) || { tool: 'HubSpot', campaign, ad, channel, leads: 0 };
    row.leads! += 1;
    leads.set(k, row);
  }
  out.push(...leads.values());

  if (dProp) {
    const deals = await hsSearch('deals', [
      { propertyName: 'closedate', operator: 'BETWEEN', value: start, highValue: end },
      { propertyName: 'hs_is_closed_won', operator: 'EQ', value: 'true' },
    ], [dProp, 'amount']);
    const won = new Map<string, AttributionRow>();
    for (const d of deals.rows) {
      const campaign = str(d[dProp]);
      const k = campaign || '~';
      const row = won.get(k) || { tool: 'HubSpot', campaign, channel: campaign ? undefined : 'no campaign tag', deals: 0, dealRevenue: 0 };
      row.deals! += 1; row.dealRevenue! += num(d.amount);
      won.set(k, row);
    }
    out.push(...won.values());
  }
  return out;
}
