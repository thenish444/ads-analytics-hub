# Ads Analytics Hub

**See all your ad results in one place.**

For performance marketers tired of jumping between Meta, Google and analytics tabs. One dashboard from campaign down to creative, so you can see what is spending, what is converting and what to fix.

**Before installing:** read the tool page at https://ansaridanish.com/tools/ads-analytics-hub and check which accounts you want to connect. You will need your own ad account access.

By [Mohd Danish](https://ansaridanish.com), Head of Performance Marketing. Free and open source, MIT licence.


**A free, open-source, self-hosted marketing dashboard that puts Meta Ads, Google Ads, your MMP (AppsFlyer or Singular), Mixpanel and your CRM (HubSpot or any CSV export) in one table, so you can drill down from campaign to ad group to individual creative.**

See spend, clicks and platform conversions next to MMP installs, product events and CRM revenue for the same campaign, without exporting spreadsheets or paying for a BI seat. You host it, you hold the keys, and your data never passes through anyone else's server.

**[About the tool →](https://ansaridanish.com/tools/ads-analytics-hub)** · Built by [Mohd Danish](https://ansaridanish.com)

---

## What you get

- **One view across platforms:** Meta (Facebook and Instagram) and Google Ads spend and delivery, side by side.
- **Real outcomes joined on:** AppsFlyer or Singular installs and revenue, Mixpanel event counts, HubSpot leads and closed-won deals, or any CRM export uploaded as CSV.
- **Drill-down:** campaigns → ad groups / ad sets → ads. Click any row to go one level deeper.
- **Creative view:** a gallery of Meta creatives with thumbnails, and Google ad headlines, with spend, CTR, CPA, ROAS and installs on each card.
- **Metrics that matter for each funnel:** CPC, CTR, cost per conversion, ROAS, CPI, MMP ROAS, cost per lead and CRM ROAS. Columns appear only when a source provides the data.
- **Pick the Meta conversion event** (purchases, leads, app installs, registrations and so on) from a dropdown.
- **Exact Google totals:** Performance Max asset groups and campaign-level remainders are kept, so campaign totals match Google Ads.
- **Honest joins:** outcomes are matched by ID first, then by name. Anything that can't be matched to a connected campaign is shown as *not matched* rather than hidden or spread across ads.
- **Export to CSV**, password protection, and sample data so you can explore before connecting anything.

## Quick start

```bash
git clone https://github.com/thenish444/ads-analytics-hub.git
cd ads-analytics-hub
cp .env.example .env      # add your keys, see below
npm install
npm run dev
```

Open http://localhost:3000. With no keys set, you'll see sample data.

## Deploy

It's a Next.js app with a small server (API keys must stay server-side), so it needs a Node host rather than a static one.

[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https://github.com/thenish444/ads-analytics-hub&env=DASHBOARD_PASSWORD&envDescription=Set%20a%20password%20for%20the%20dashboard%2C%20then%20add%20connector%20keys%20from%20.env.example)

- **Vercel:** click the button, set `DASHBOARD_PASSWORD`, then add your connector keys under Settings → Environment Variables.
- **Docker** (any VPS, Railway, Render, Fly.io):
  ```bash
  docker build -t ads-hub .
  docker run -p 3000:3000 --env-file .env ads-hub
  ```
- **Node:** `npm run build && npm start`

Point a subdomain such as `ads.yourcompany.com` at it, and **always set `DASHBOARD_PASSWORD`**.

## Connect your accounts

Add only the connectors you use. Each one shows as connected, not connected or error at the top of the dashboard; click a pill to see details.

### Meta Ads

1. In [Business Settings → System users](https://business.facebook.com/settings/system-users), create a system user (Admin or Employee) and assign it your ad accounts with "View performance".
2. Generate a token for your app with the `ads_read` permission.
3. Set `META_ACCESS_TOKEN` and `META_AD_ACCOUNT_IDS` (for example `act_1234567890,act_987654321`).

### Google Ads

1. Get a [developer token](https://developers.google.com/google-ads/api/docs/get-started/dev-token) from your manager account's API Center. Basic access is enough.
2. Create an OAuth client (type "Desktop app") in Google Cloud, with the Google Ads API enabled.
3. Generate a refresh token for a user who can see the accounts. The [OAuth Playground](https://developers.google.com/oauthplayground) with scope `https://www.googleapis.com/auth/adwords` and your own client ID works.
4. Set the `GOOGLE_ADS_*` variables. If you reach the accounts through a manager account, set `GOOGLE_ADS_LOGIN_CUSTOMER_ID` to the manager's ID.

### AppsFlyer

1. Copy your **API token V2.0** from the AppsFlyer dashboard (your user menu → API tokens). An admin may need to create it.
2. Set `APPSFLYER_API_TOKEN` and `APPSFLYER_APP_IDS`.

The hub uses the **Master API**, which breaks results down by campaign, ad set and ad. If your plan doesn't include it, it falls back automatically to the aggregate report, which is campaign-level only.

### Singular

Set `SINGULAR_API_KEY` (Settings → API Keys, the Reporting API key). The default dimensions cover campaign and sub-campaign. Add creative dimensions or custom metrics with `SINGULAR_DIMENSIONS` and `SINGULAR_METRICS`, using the names from Singular's Reporting API.

### Mixpanel

1. Create a [service account](https://docs.mixpanel.com/docs/orgs-and-projects/service-accounts) with access to the project.
2. Set the `MIXPANEL_*` variables and list the events to count in `MIXPANEL_EVENTS`.

Events are grouped by `utm_campaign` by default. Change `MIXPANEL_CAMPAIGN_PROPERTY` if you store the campaign elsewhere.

### HubSpot

1. Create a [private app](https://developers.hubspot.com/docs/api/private-apps) with `crm.objects.contacts.read` and `crm.objects.deals.read`.
2. Set `HUBSPOT_TOKEN`.

New contacts count as leads, grouped by HubSpot's original-source campaign (`hs_analytics_source_data_2`). To include closed-won deals and revenue, set `HUBSPOT_DEAL_CAMPAIGN_PROPERTY` to the deal property that holds the campaign name.

### Any other CRM (Salesforce, Zoho, LeadSquared, Pipedrive…)

Export a CSV and click **Import CRM CSV**. Recognised columns are `campaign` (or `utm_campaign`), `ad group` / `ad set`, `ad` (or `utm_content`), `leads`, `deals` and `revenue` (or `amount`). Any other number column becomes its own metric, such as "MQLs" or "Demos booked". The file is read in your browser and is not uploaded.

## How matching works

Ad platforms report spend; MMPs, analytics tools and CRMs report outcomes. The hub joins them as precisely as the data allows:

1. **Ad:** ad ID, then campaign + ad group + ad name, then campaign + ad name.
2. **Ad group:** ad group ID, then campaign + ad group name. The outcome sits on an "(ad not reported)" row inside that ad group.
3. **Campaign:** campaign ID, then campaign name. The outcome sits on an "(ad group not reported)" row inside that campaign.
4. **No match:** the row appears separately, labelled *not matched* (for example TikTok installs when TikTok Ads isn't connected).

Names are compared without case or extra spaces. **Tip:** use the same campaign names in your UTMs and MMP links as in the ad platforms, and joins become exact.

Platform conversions use each platform's own attribution and won't equal MMP or CRM numbers. That gap is often the most useful thing on the screen.

## FAQ

**Is it free?**
Yes, MIT licensed. The only costs are hosting, which can be free on Vercel's hobby tier, and any API plans you already have.

**Is my data stored anywhere?**
No database. Results are cached in memory for 15 minutes (`CACHE_MINUTES`) and disappear on restart. Keys stay in your server's environment.

**Can agencies use it for several clients?**
Yes. Put several account IDs in `META_AD_ACCOUNT_IDS` and `GOOGLE_ADS_CUSTOMER_IDS`, or run one deployment per client on its own subdomain and password.

**Does it support TikTok, LinkedIn or GA4?**
Not yet as direct connectors. TikTok and other networks appear through your MMP, and any source can be added as a CSV. Pull requests for new connectors are welcome. Each connector is a single file in `src/lib/connectors/`.

**Why are today's numbers missing?**
Date presets end yesterday because every platform's same-day data is incomplete. Choose "Custom" to include today.

**Different currencies across accounts?**
Values are summed as reported. Set `CURRENCY` for the label and keep accounts in one currency per deployment.

## Development

```bash
npm run dev     # local server with hot reload
npm test        # parser and join tests
npm run lint
```

The code is organised as follows:

- `src/lib/connectors/`: one file per data source. Each returns plain rows.
- `src/lib/merge.ts`: the join and roll-up logic.
- `src/components/Dashboard.tsx`: the UI.

## License

[MIT](LICENSE) © Mohd Danish
