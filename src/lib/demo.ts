import type { AttributionRow, PlatformRow, ReportResponse } from './types';

/** Deterministic sample data so the dashboard is explorable before any keys are added. */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}

const PALETTE = ['#3b5bdb', '#0ca678', '#f08c00', '#e64980', '#7048e8', '#1098ad', '#d6336c', '#2b8a3e'];
function thumb(label: string, i: number): string {
  const c = PALETTE[i % PALETTE.length];
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 240"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${c}"/><stop offset="1" stop-color="#18181b"/></linearGradient></defs><rect width="240" height="240" fill="url(#g)"/><text x="16" y="216" font-family="system-ui,sans-serif" font-size="18" font-weight="700" fill="#fff">${label.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</text></svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

export function demoReport(from: string, to: string): ReportResponse {
  const days = Math.max(1, Math.round((new Date(to).getTime() - new Date(from).getTime()) / 86400000) + 1);
  const r = rng(days * 7919);
  const platform: PlatformRow[] = [];
  const attribution: AttributionRow[] = [];
  let n = 0;

  const meta: [string, string, [string, string, string][]][] = [
    ['M1', 'Prospecting | Broad | Purchases', [['Broad 25-45', 'UGC unboxing 15s', 'video'], ['Broad 25-45', 'Founder story 30s', 'video'], ['Interest: skincare', 'Before/after static', 'photo'], ['Interest: skincare', 'Review carousel', 'share']]],
    ['M2', 'Retargeting | 30d visitors', [['Site visitors 30d', 'Offer static 20% off', 'photo'], ['Site visitors 30d', 'Testimonial reel', 'video'], ['Add to cart 7d', 'Cart reminder static', 'photo']]],
    ['M3', 'Advantage+ Shopping | Catalogue', [['Advantage+ audience', 'Catalogue carousel', 'share'], ['Advantage+ audience', 'Collection ad', 'share']]],
  ];
  for (const [cid, campaign, ads] of meta) {
    ads.forEach(([adset, ad, type], i) => {
      const spend = Math.round((180 + r() * 900) * days / 7 * 100) / 100;
      const impressions = Math.round(spend * (55 + r() * 40));
      const clicks = Math.round(impressions * (0.008 + r() * 0.02));
      const purchases = Math.round(clicks * (0.015 + r() * 0.04));
      const value = Math.round(purchases * (38 + r() * 30) * 100) / 100;
      const id = `${cid}-${i}`;
      platform.push({
        source: 'Meta', account: 'Sample brand (Meta)', campaignId: cid, campaign, adgroupId: `${cid}-${adset}`, adgroup: adset, adId: id, ad,
        creative: { thumb: thumb(ad, n++), title: ad, body: 'Sample creative', type },
        spend, impressions, clicks,
        actions: { purchase: purchases, add_to_cart: Math.round(purchases * 3.2), lead: 0, mobile_app_install: Math.round(clicks * 0.05), landing_page_view: Math.round(clicks * 0.8) },
        values: { purchase: value },
      });
      attribution.push({ tool: 'AppsFlyer', channel: 'Meta', campaignId: cid, campaign, adgroup: adset, adId: id, ad, installs: Math.round(clicks * (0.04 + r() * 0.03)), revenue: Math.round(value * (0.25 + r() * 0.2)) });
      attribution.push({ tool: 'Mixpanel', campaign, events: { 'Mixpanel · Purchase': Math.round(purchases * (0.8 + r() * 0.3)) } });
    });
    attribution.push({ tool: 'HubSpot', campaign, leads: Math.round(10 + r() * 40 * days / 7), deals: Math.round(2 + r() * 6), dealRevenue: Math.round(1500 + r() * 6000) });
  }

  const google: [string, string, [string, string][]][] = [
    ['G1', 'Search | Brand', [['Brand exact', 'RSA brand core'], ['Brand exact', 'RSA brand offer']]],
    ['G2', 'Search | Non-brand | Serums', [['Vitamin C serum', 'RSA vitamin c'], ['Niacinamide', 'RSA niacinamide'], ['Generic skincare', 'RSA generic']]],
  ];
  for (const [cid, campaign, ads] of google) {
    ads.forEach(([adgroup, ad], i) => {
      const spend = Math.round((90 + r() * 500) * days / 7 * 100) / 100;
      const clicks = Math.round(spend / (0.6 + r() * 1.4));
      const impressions = Math.round(clicks / (0.04 + r() * 0.08));
      const conv = Math.round(clicks * (0.03 + r() * 0.06) * 10) / 10;
      const id = `${cid}-${i}`;
      platform.push({
        source: 'Google Ads', account: 'Sample brand (Google)', campaignId: cid, campaign, adgroupId: `${cid}-${adgroup}`, adgroup, adId: id, ad,
        creative: { title: `${adgroup} | Free shipping | Shop now`, body: 'Dermatologist tested. Results in 4 weeks.', type: 'responsive search ad' },
        spend, impressions, clicks, actions: { conversions: conv }, values: { conversions: Math.round(conv * 52 * 100) / 100 },
      });
      attribution.push({ tool: 'AppsFlyer', channel: 'Google Ads', campaign, adgroup, installs: Math.round(clicks * 0.03) });
    });
    attribution.push({ tool: 'HubSpot', campaign, leads: Math.round(5 + r() * 25), deals: Math.round(1 + r() * 4), dealRevenue: Math.round(800 + r() * 4000) });
  }
  // Performance Max: asset groups plus a campaign-level remainder, as the real connector returns.
  for (const [i, ag] of ['Bestsellers', 'New launches'].entries()) {
    const spend = Math.round((300 + r() * 700) * days / 7 * 100) / 100;
    const clicks = Math.round(spend / 0.9);
    platform.push({
      source: 'Google Ads', account: 'Sample brand (Google)', campaignId: 'G3', campaign: 'PMax | All products', adgroupId: `ag-${i}`, adgroup: `${ag} (asset group)`,
      adId: `ag-${i}`, ad: '(Performance Max assets)', creative: { type: 'performance max asset group' },
      spend, impressions: clicks * 60, clicks, actions: { conversions: Math.round(clicks * 0.035) }, values: { conversions: Math.round(clicks * 0.035 * 49) },
    });
  }
  attribution.push({ tool: 'AppsFlyer', channel: 'TikTok', campaign: 'TT | Spark ads | Installs', adgroup: 'Creators 18-34', installs: Math.round(120 * days / 7), revenue: Math.round(900 * days / 7) });
  attribution.push({ tool: 'HubSpot', channel: 'organic search', leads: Math.round(30 * days / 7) });

  return {
    from, to, currency: 'USD', demo: true, fetchedAt: new Date().toISOString(),
    connectors: [
      { id: 'meta', name: 'Meta Ads', state: 'ok', message: 'Sample data', rows: platform.filter((p) => p.source === 'Meta').length },
      { id: 'google', name: 'Google Ads', state: 'ok', message: 'Sample data', rows: platform.filter((p) => p.source === 'Google Ads').length },
      { id: 'appsflyer', name: 'AppsFlyer', state: 'ok', message: 'Sample data' },
      { id: 'singular', name: 'Singular', state: 'off' },
      { id: 'mixpanel', name: 'Mixpanel', state: 'ok', message: 'Sample data' },
      { id: 'hubspot', name: 'HubSpot', state: 'ok', message: 'Sample data' },
    ],
    platform, attribution,
  };
}
