import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseInsights } from '../src/lib/connectors/meta';
import { buildGoogleRows } from '../src/lib/connectors/google';
import { parseAppsflyer, parseSingular } from '../src/lib/connectors/mmp';
import { parseMixpanel } from '../src/lib/connectors/product';
import { aggregate, mergeRows, totals, conversionsTotal } from '../src/lib/merge';
import { chunkDates, parseCsv } from '../src/lib/util';
import { csvToAttribution } from '../src/lib/csv';

const meta = parseInsights([
  { campaign_id: 'c1', campaign_name: 'Prospecting', adset_id: 's1', adset_name: 'Broad', ad_id: 'a1', ad_name: 'UGC 1', spend: '100.50', impressions: '10000', clicks: '300', inline_link_clicks: '200',
    actions: [{ action_type: 'purchase', value: '5' }, { action_type: 'link_click', value: '200' }], action_values: [{ action_type: 'purchase', value: '400.25' }] },
  { campaign_id: 'c1', campaign_name: 'Prospecting', adset_id: 's1', adset_name: 'Broad', ad_id: 'a2', ad_name: 'Static 2', spend: '50', impressions: '4000', clicks: '90' },
], 'Acct');

test('meta insights parse', () => {
  assert.equal(meta[0].spend, 100.5);
  assert.equal(meta[0].clicks, 200, 'uses link clicks');
  assert.equal(meta[0].actions.purchase, 5);
  assert.equal(meta[0].values.purchase, 400.25);
  assert.equal(meta[1].clicks, 90);
});

const google = buildGoogleRows('G',
  [{ customer: { descriptiveName: 'G', currencyCode: 'INR' }, campaign: { id: '9', name: 'PMax', advertisingChannelType: 'PERFORMANCE_MAX' }, metrics: { costMicros: '5000000000', impressions: '1000', clicks: '100', conversions: 10, conversionsValue: 5000 } },
   { campaign: { id: '8', name: 'Search Brand' }, metrics: { costMicros: '2000000000', impressions: '500', clicks: '50', conversions: 4, conversionsValue: 800 } }],
  [{ campaign: { id: '8', name: 'Search Brand' }, adGroup: { id: '81', name: 'Exact' }, adGroupAd: { ad: { id: '801', type: 'RESPONSIVE_SEARCH_AD', responsiveSearchAd: { headlines: [{ text: 'Buy now' }], descriptions: [{ text: 'Desc' }] } } }, metrics: { costMicros: '2000000000', impressions: '500', clicks: '50', conversions: 4, conversionsValue: 800 } }],
  [{ campaign: { id: '9', name: 'PMax' }, assetGroup: { id: '91', name: 'Bestsellers' }, metrics: { costMicros: '3000000000', impressions: '600', clicks: '60', conversions: 6, conversionsValue: 3000 } }],
);

test('google rows keep campaign totals exact', () => {
  const pmax = google.filter((r) => r.campaignId === '9');
  assert.equal(pmax.length, 2, 'asset group + remainder');
  assert.equal(pmax.reduce((s, r) => s + r.spend, 0), 5000);
  assert.equal(pmax.reduce((s, r) => s + r.actions.conversions, 0), 10);
  const search = google.filter((r) => r.campaignId === '8');
  assert.equal(search.length, 1, 'no remainder when ads cover the campaign');
  assert.equal(search[0].ad, 'Buy now');
});

test('appsflyer master api records', () => {
  const rows = parseAppsflyer([
    { 'Media Source': 'Facebook Ads', Campaign: 'Prospecting', 'Campaign ID': 'c1', Adset: 'Broad', 'Adset ID': 's1', Ad: 'UGC 1', 'Ad ID': 'a1', Installs: '40', Revenue: '120.5' },
    { pid: 'tiktokglobal_int', c: 'TT Spark', installs: 12, revenue: 0 },
    { pid: 'googleadwords_int', c: 'x', installs: 0, revenue: 0 },
  ]);
  assert.equal(rows.length, 2, 'drops empty rows');
  assert.equal(rows[0].channel, 'Meta');
  assert.equal(rows[0].adId, 'a1');
  assert.equal(rows[0].revenue, 120.5);
  assert.equal(rows[1].channel, 'TikTok');
});

test('appsflyer aggregate CSV fallback', () => {
  const csv = 'Agency/PMD (af_prt),Media Source (pid),Campaign (c),Impressions,Clicks,Installs,Total Revenue,Total Cost\nNone,Facebook Ads,Prospecting,1,2,30,"1,200.50",0\n';
  const rows = parseAppsflyer(parseCsv(csv));
  assert.equal(rows[0].campaign, 'Prospecting');
  assert.equal(rows[0].installs, 30);
  assert.equal(rows[0].revenue, 1200.5);
});

test('singular rows', () => {
  const rows = parseSingular([{ source: 'Facebook', adn_campaign_name: 'Prospecting', adn_campaign_id: 'c1', adn_sub_campaign_name: 'Broad', custom_installs: 7, revenue: 10 }]);
  assert.equal(rows[0].campaignId, 'c1');
  assert.equal(rows[0].adgroup, 'Broad');
  assert.equal(rows[0].installs, 7);
});

test('mixpanel segmentation', () => {
  const rows = parseMixpanel('Purchase', { data: { values: { Prospecting: { '2026-11-01': 3, '2026-11-02': 2 }, undefined: { '2026-11-01': 9 } } } });
  assert.equal(rows.find((r) => r.campaign === 'Prospecting')!.events!['Mixpanel · Purchase'], 5);
  assert.equal(rows.find((r) => !r.campaign)!.channel, 'no campaign tag');
});

test('merge joins at the deepest level available and keeps totals', () => {
  const attr = [
    ...parseAppsflyer([{ pid: 'Facebook Ads', c: 'Prospecting', af_c_id: 'c1', af_adset: 'Broad', af_ad: 'UGC 1', af_ad_id: 'a1', installs: 40 }]),
    { tool: 'HubSpot', campaign: 'prospecting ', leads: 9 },          // campaign-level, case/space differences
    { tool: 'HubSpot', campaign: 'Search Brand', adgroup: 'Exact', leads: 2 }, // ad-group level
    { tool: 'AppsFlyer', channel: 'TikTok', campaign: 'TT Spark', installs: 12 }, // no match
  ];
  const rows = mergeRows([...meta, ...google], attr);
  const t = totals(rows);
  assert.equal(t.installs, 52);
  assert.equal(t.leads, 11);
  assert.equal(rows.find((r) => r.adId === 'a1')!.m.installs, 40, 'ad-level match by ID');
  const camp = aggregate(rows, 'campaign');
  assert.equal(camp.find((c) => c.campaign === 'Prospecting')!.m.leads, 9);
  assert.equal(camp.find((c) => c.campaign === 'Prospecting')!.m.spend, 150.5);
  assert.ok(camp.find((c) => c.campaign === 'TT Spark')!.unmatched);
  const ag = aggregate(rows, 'adgroup');
  assert.equal(ag.find((a) => a.adgroup === 'Exact')!.m.leads, 2, 'ad-group placeholder stays under its ad group');
  assert.equal(conversionsTotal(rows, 'purchase').count, 5 + 10 + 4);
});

test('date chunks', () => {
  assert.deepEqual(chunkDates('2026-01-01', '2026-02-15', 30), [['2026-01-01', '2026-01-30'], ['2026-01-31', '2026-02-15']]);
});

test('crm csv import', () => {
  const rows = csvToAttribution('utm_campaign,Leads,Won deals,Amount,MQLs\nProspecting,4,1,"2,500",3\n,2,0,0,1\n', 'crm.csv');
  assert.equal(rows[0].campaign, 'Prospecting');
  assert.equal(rows[0].dealRevenue, 2500);
  assert.equal(rows[0].events!['crm · MQLs'], 3);
  assert.equal(rows[1].channel, 'no campaign');
});
