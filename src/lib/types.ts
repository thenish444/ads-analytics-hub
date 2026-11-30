/** A row from an ad platform (Meta, Google Ads) at the most granular level we can get: one ad. */
export type PlatformRow = {
  source: 'Meta' | 'Google Ads';
  account: string;
  campaignId: string;
  campaign: string;
  adgroupId: string;
  adgroup: string;
  adId: string;
  ad: string;
  /** Optional creative preview for the ad. */
  creative?: Creative;
  /** Set on rows that only exist at campaign or ad-group level (e.g. Performance Max remainder). */
  synthetic?: boolean;
  spend: number;
  impressions: number;
  clicks: number;
  /** Platform-reported conversions by action type. Google rows use the key "conversions". */
  actions: Record<string, number>;
  /** Platform-reported conversion value by action type. */
  values: Record<string, number>;
};

export type Creative = {
  thumb?: string;
  title?: string;
  body?: string;
  type?: string;
  url?: string;
};

/** A row of outcomes from an attribution or CRM source (AppsFlyer, Singular, Mixpanel, HubSpot, CSV). */
export type AttributionRow = {
  /** Which tool reported it, e.g. "AppsFlyer". */
  tool: string;
  /** The media source / channel as the tool names it, e.g. "Facebook Ads", "googleadwords_int". */
  channel?: string;
  campaignId?: string;
  campaign?: string;
  adgroupId?: string;
  adgroup?: string;
  adId?: string;
  ad?: string;
  installs?: number;
  revenue?: number;
  leads?: number;
  deals?: number;
  dealRevenue?: number;
  /** Any other counted events, keyed by a readable label like "Mixpanel · Purchase". */
  events?: Record<string, number>;
};

export type Metrics = {
  spend: number;
  impressions: number;
  clicks: number;
  actions: Record<string, number>;
  values: Record<string, number>;
  installs: number;
  revenue: number;
  leads: number;
  deals: number;
  dealRevenue: number;
  events: Record<string, number>;
};

/** A merged row: platform data with attribution outcomes joined on. */
export type HubRow = {
  key: string;
  source: string;
  account: string;
  campaignId: string;
  campaign: string;
  adgroupId: string;
  adgroup: string;
  adId: string;
  ad: string;
  creative?: Creative;
  /** True when no ad platform row matched this attribution row. */
  unmatched?: boolean;
  m: Metrics;
};

export type ConnectorStatus = {
  id: string;
  name: string;
  state: 'ok' | 'error' | 'off';
  message?: string;
  rows?: number;
};

export type ReportResponse = {
  from: string;
  to: string;
  currency: string;
  demo: boolean;
  fetchedAt: string;
  connectors: ConnectorStatus[];
  platform: PlatformRow[];
  attribution: AttributionRow[];
};

export type Level = 'campaign' | 'adgroup' | 'ad';
