import 'server-only';
import type { AttributionRow, ConnectorStatus, PlatformRow, ReportResponse } from './types';
import { demoReport } from './demo';
import { fetchMeta, metaConfigured } from './connectors/meta';
import { fetchGoogle, googleConfigured } from './connectors/google';
import { appsflyerConfigured, fetchAppsflyer, fetchSingular, singularConfigured } from './connectors/mmp';
import { fetchHubspot, fetchMixpanel, hubspotConfigured, mixpanelConfigured } from './connectors/product';
import { currentUserCtx, env } from './hosted';

type Platform = { id: string; name: string; on: () => boolean; run: (f: string, t: string) => Promise<{ rows: PlatformRow[]; currency?: string }> };
type Attr = { id: string; name: string; on: () => boolean; run: (f: string, t: string) => Promise<AttributionRow[]> };

const PLATFORMS: Platform[] = [
  { id: 'meta', name: 'Meta Ads', on: metaConfigured, run: fetchMeta },
  { id: 'google', name: 'Google Ads', on: googleConfigured, run: fetchGoogle },
];
const ATTRIBUTION: Attr[] = [
  { id: 'appsflyer', name: 'AppsFlyer', on: appsflyerConfigured, run: fetchAppsflyer },
  { id: 'singular', name: 'Singular', on: singularConfigured, run: fetchSingular },
  { id: 'mixpanel', name: 'Mixpanel', on: mixpanelConfigured, run: fetchMixpanel },
  { id: 'hubspot', name: 'HubSpot', on: hubspotConfigured, run: fetchHubspot },
];

export const anyConnector = () => [...PLATFORMS, ...ATTRIBUTION].some((c) => c.on());
export const demoMode = () => env('DEMO_MODE') === 'true' || !anyConnector();

function keyFingerprint() {
  const k = currentUserCtx()?.keys || {};
  return Object.keys(k).sort().map((n) => `${n}:${k[n].length}:${k[n].slice(-4)}`).join(',');
}

const cache = new Map<string, { at: number; data: ReportResponse }>();
const TTL = () => Number(env('CACHE_MINUTES') || 15) * 60_000;

export async function getReport(from: string, to: string, refresh = false): Promise<ReportResponse> {
  if (demoMode()) return demoReport(from, to);
  // Per user in hosted mode, and per set of keys, so a changed key never serves an old report.
  const key = `${currentUserCtx()?.uid || ''}|${keyFingerprint()}|${from}|${to}`;
  const hit = cache.get(key);
  if (!refresh && hit && Date.now() - hit.at < TTL()) return hit.data;

  const connectors: ConnectorStatus[] = [];
  const platform: PlatformRow[] = [];
  const attribution: AttributionRow[] = [];
  let currency: string | undefined = env('CURRENCY') || undefined;

  await Promise.all([
    ...PLATFORMS.map(async (c) => {
      if (!c.on()) { connectors.push({ id: c.id, name: c.name, state: 'off' }); return; }
      try {
        const res = await c.run(from, to);
        platform.push(...res.rows);
        currency ||= res.currency;
        connectors.push({ id: c.id, name: c.name, state: 'ok', rows: res.rows.length });
      } catch (e) {
        connectors.push({ id: c.id, name: c.name, state: 'error', message: (e as Error).message });
      }
    }),
    ...ATTRIBUTION.map(async (c) => {
      if (!c.on()) { connectors.push({ id: c.id, name: c.name, state: 'off' }); return; }
      try {
        const rows = await c.run(from, to);
        attribution.push(...rows);
        connectors.push({ id: c.id, name: c.name, state: 'ok', rows: rows.length });
      } catch (e) {
        connectors.push({ id: c.id, name: c.name, state: 'error', message: (e as Error).message });
      }
    }),
  ]);

  const order = [...PLATFORMS, ...ATTRIBUTION].map((c) => c.id);
  connectors.sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
  const data: ReportResponse = { from, to, currency: currency || 'USD', demo: false, fetchedAt: new Date().toISOString(), connectors, platform, attribution };
  if (!connectors.some((c) => c.state === 'error')) cache.set(key, { at: Date.now(), data });
  return data;
}
