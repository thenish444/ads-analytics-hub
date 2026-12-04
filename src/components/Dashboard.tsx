'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import type { AttributionRow, ConnectorStatus, Level, ReportResponse } from '@/lib/types';
import { aggregate, conversionsTotal, mergeRows, totals, type AggRow } from '@/lib/merge';
import { count, div, money, PRESETS, presetRange, ratio, type Preset } from '@/lib/format';
import { META_ACTION_LABELS } from '@/lib/connectors/meta-labels';
import { csvToAttribution } from '@/lib/csv';
import { BRAND } from '@/lib/brand';
import { buildColumns, type Col } from './columns';

const LEVELS: { id: Level; label: string }[] = [
  { id: 'campaign', label: 'Campaigns' }, { id: 'adgroup', label: 'Ad groups / ad sets' }, { id: 'ad', label: 'Ads & creatives' },
];
const PREFERRED_ACTIONS = ['purchase', 'omni_purchase', 'offsite_conversion.fb_pixel_purchase', 'lead', 'onsite_conversion.lead_grouped', 'offsite_conversion.fb_pixel_lead', 'mobile_app_install', 'complete_registration'];
const NOISY_ACTIONS = /^(link_click|post_engagement|page_engagement|video_view|post_reaction|comment|like|post|photo_view|landing_page_view|onsite_conversion\.post_save)$/;

function actionLabel(a: string) {
  return META_ACTION_LABELS[a] || a.replace(/^offsite_conversion\.(fb_pixel_)?/, '').replace(/^onsite_conversion\./, '').replace(/_/g, ' ');
}

export default function Dashboard({ passwordSet, demo, keysUrl = '' }: { passwordSet: boolean; demo: boolean; keysUrl?: string }) {
  const [preset, setPreset] = useState<Preset>('7d');
  const [range, setRange] = useState(() => presetRange('7d'));
  const [data, setData] = useState<ReportResponse | null>(null);
  const [localError, setError] = useState('');
  const [chosenAction, setMetaAction] = useState('');
  const router = useRouter();
  const [level, setLevel] = useState<Level>('campaign');
  const [drillCampaign, setDrillCampaign] = useState<AggRow | null>(null);
  const [drillAdgroup, setDrillAdgroup] = useState<AggRow | null>(null);
  const [search, setSearch] = useState('');
  const [source, setSource] = useState('all');
  const [sort, setSort] = useState<{ col: string; dir: 1 | -1 }>({ col: 'spend', dir: -1 });
  const [view, setView] = useState<'table' | 'gallery'>('table');
  const [csv, setCsv] = useState<{ name: string; rows: AttributionRow[] }[]>([]);
  const [showStatus, setShowStatus] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const [nonce, setNonce] = useState(0);
  const [loaded, setLoaded] = useState<{ key: string; error: string }>({ key: '', error: '' });
  const reqKey = `${range.from}|${range.to}|${nonce}`;
  const loading = loaded.key !== reqKey;
  const error = localError || (loaded.key === reqKey ? loaded.error : '');

  useEffect(() => {
    let cancelled = false;
    const refresh = nonce > 0 ? '&refresh=1' : '';
    fetch(`/api/report?from=${range.from}&to=${range.to}${refresh}`, { cache: 'no-store' })
      .then(async (res) => {
        if (res.status === 401) { router.replace('/login'); return; }
        const j = await res.json();
        if (!res.ok) throw new Error(j.error || `HTTP ${res.status}`);
        if (!cancelled) { setData(j); setLoaded({ key: reqKey, error: '' }); }
      })
      .catch((e: Error) => { if (!cancelled) setLoaded({ key: reqKey, error: e.message }); });
    return () => { cancelled = true; };
  }, [reqKey, range.from, range.to, nonce, router]);

  const merged = useMemo(() => (data ? mergeRows(data.platform, [...data.attribution, ...csv.flatMap((c) => c.rows)]) : []), [data, csv]);

  const actionOptions = useMemo(() => {
    const t: Record<string, number> = {};
    for (const r of merged) if (r.source === 'Meta') for (const [k, v] of Object.entries(r.m.actions)) t[k] = (t[k] || 0) + v;
    return Object.entries(t).filter(([k, v]) => v > 0 && !NOISY_ACTIONS.test(k)).sort((a, b) => b[1] - a[1]).map(([k]) => k);
  }, [merged]);

  const metaAction = actionOptions.includes(chosenAction) ? chosenAction : PREFERRED_ACTIONS.find((a) => actionOptions.includes(a)) || actionOptions[0] || '';

  const sources = useMemo(() => [...new Set(merged.map((r) => r.source))].sort(), [merged]);

  const scoped = useMemo(() => merged.filter((r) => {
    if (source !== 'all' && r.source !== source) return false;
    if (drillCampaign && (r.source !== drillCampaign.source || (r.campaignId || r.campaign) !== (drillCampaign.campaignId || drillCampaign.campaign))) return false;
    if (drillAdgroup && (r.adgroupId || r.adgroup) !== (drillAdgroup.adgroupId || drillAdgroup.adgroup)) return false;
    return true;
  }), [merged, source, drillCampaign, drillAdgroup]);

  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    const agg = aggregate(scoped, level);
    return q ? agg.filter((r) => [r.campaign, r.adgroup, r.ad, r.source].some((s) => s?.toLowerCase().includes(q))) : agg;
  }, [scoped, level, search]);

  const currency = data?.currency || 'USD';
  const metaLabel = actionLabel(metaAction);
  const columns = useMemo(() => buildColumns(aggregate(merged, 'ad'), metaAction, metaLabel, currency), [merged, metaAction, metaLabel, currency]);

  const sorted = useMemo(() => {
    const col = columns.find((c) => c.id === sort.col) || columns[0];
    return [...rows].sort((a, b) => {
      const va = col.value(a), vb = col.value(b);
      const na = Number.isFinite(va) ? va : -Infinity, nb = Number.isFinite(vb) ? vb : -Infinity;
      return (na - nb) * sort.dir;
    });
  }, [rows, columns, sort]);

  const total = useMemo(() => totals(scoped), [scoped]);
  const conv = useMemo(() => conversionsTotal(scoped, metaAction), [scoped, metaAction]);

  function drill(r: AggRow) {
    if (r.level === 'campaign') { setDrillCampaign(r); setDrillAdgroup(null); setLevel('adgroup'); }
    else if (r.level === 'adgroup') {
      if (!drillCampaign) setDrillCampaign({ ...r, level: 'campaign', id: '', adgroup: '', adgroupId: '' });
      setDrillAdgroup(r); setLevel('ad');
    }
    setSearch('');
  }
  function resetDrill(to: 'all' | 'campaign') {
    if (to === 'all') { setDrillCampaign(null); setDrillAdgroup(null); setLevel('campaign'); }
    else { setDrillAdgroup(null); setLevel('adgroup'); }
  }

  function choosePreset(p: Preset) {
    setPreset(p);
    if (p !== 'custom') setRange(presetRange(p));
  }

  async function importCsv(file?: File) {
    if (!file) return;
    const rowsIn = csvToAttribution(await file.text(), file.name);
    if (!rowsIn.length) { setError(`Couldn't read ${file.name}. It needs a header row with a campaign column.`); return; }
    setCsv((c) => [...c.filter((x) => x.name !== file.name), { name: file.name, rows: rowsIn }]);
    if (fileRef.current) fileRef.current.value = '';
  }

  function exportCsv() {
    const head = ['Source', 'Campaign', ...(level !== 'campaign' ? ['Ad group'] : []), ...(level === 'ad' ? ['Ad'] : []), ...columns.map((c) => c.title || c.label)];
    const esc = (s: string) => (/[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
    const lines = sorted.map((r) => [r.source, r.campaign, ...(level !== 'campaign' ? [r.adgroup] : []), ...(level === 'ad' ? [r.ad] : []), ...columns.map((c) => { const v = c.value(r); return Number.isFinite(v) ? String(Math.round(v * 10000) / 10000) : ''; })].map((x) => esc(String(x ?? ''))).join(','));
    const url = URL.createObjectURL(new Blob([[head.map(esc).join(','), ...lines].join('\n')], { type: 'text/csv' }));
    const a = document.createElement('a'); a.href = url; a.download = `ads-${level}-${range.from}-to-${range.to}.csv`; a.click(); URL.revokeObjectURL(url);
  }

  const kpis = [
    { label: 'Spend', value: money(total.spend, currency, true) },
    { label: 'Impressions', value: count(total.impressions, true), sub: `CPM ${money(div(total.spend, total.impressions) * 1000, currency)}` },
    { label: 'Clicks', value: count(total.clicks, true), sub: `CTR ${(div(total.clicks, total.impressions) * 100).toFixed(2)}%` },
    ...(conv.count ? [{ label: 'Conversions', value: count(conv.count, true), sub: `${money(div(total.spend, conv.count), currency)} each`, title: `Meta: ${metaLabel}. Google: primary conversions.` }] : []),
    ...(conv.value ? [{ label: 'Conv. value', value: money(conv.value, currency, true), sub: `ROAS ${ratio(div(conv.value, total.spend))}` }] : []),
    ...(total.installs ? [{ label: 'Installs (MMP)', value: count(total.installs, true), sub: `CPI ${money(div(total.spend, total.installs), currency)}` }] : []),
    ...(total.revenue ? [{ label: 'MMP revenue', value: money(total.revenue, currency, true), sub: `ROAS ${ratio(div(total.revenue, total.spend))}` }] : []),
    ...(total.leads ? [{ label: 'CRM leads', value: count(total.leads, true), sub: `${money(div(total.spend, total.leads), currency)} per lead` }] : []),
    ...(total.dealRevenue ? [{ label: 'Deal revenue', value: money(total.dealRevenue, currency, true), sub: `${count(total.deals)} deals · ROAS ${ratio(div(total.dealRevenue, total.spend))}` }] : []),
  ];

  const errors = data?.connectors.filter((c) => c.state === 'error') || [];
  const nameCol = level === 'campaign' ? 'Campaign' : level === 'adgroup' ? 'Ad group / ad set' : 'Ad';

  return (
    <div className="flex min-h-screen flex-col">
      <header className="sticky top-0 z-20 border-b border-line bg-white">
        <div className="mx-auto flex max-w-[1400px] flex-wrap items-center justify-between gap-3 px-4 py-3 md:px-6">
          <div className="flex items-center gap-2.5 font-semibold">
            <span aria-hidden="true" className="grid h-8 w-8 place-items-center rounded-lg bg-ink font-mono text-sm text-white">A</span>
            {BRAND.appName}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select aria-label="Date range" className="input !min-h-[40px] !w-auto !py-1.5" value={preset} onChange={(e) => choosePreset(e.target.value as Preset)}>
              {PRESETS.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
            </select>
            {preset === 'custom' && (
              <>
                <input aria-label="From" type="date" className="input !min-h-[40px] !w-auto !py-1.5" value={range.from} max={range.to} onChange={(e) => setRange({ ...range, from: e.target.value })} />
                <input aria-label="To" type="date" className="input !min-h-[40px] !w-auto !py-1.5" value={range.to} min={range.from} onChange={(e) => setRange({ ...range, to: e.target.value })} />
              </>
            )}
            <button type="button" className="btn btn-secondary !min-h-[40px]" onClick={() => setNonce((n) => n + 1)} disabled={loading}>{loading ? 'Loading…' : 'Refresh'}</button>
            {passwordSet && !keysUrl && <button type="button" className="btn btn-secondary !min-h-[40px]" onClick={async () => { await fetch('/api/logout', { method: 'POST' }); router.replace('/login'); router.refresh(); }}>Sign out</button>}
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-[1400px] flex-1 px-4 py-6 md:px-6">
        {demo && (
          <p className="mb-4 rounded-xl border border-line-strong bg-signal-soft px-4 py-3 text-[15px]">
            You&apos;re looking at <strong>sample data</strong>. {keysUrl ? <>To see your own accounts, <a className="font-semibold text-signal underline" href={`${keysUrl}#meta`}>connect Meta or Google Ads in Your keys</a>, then reload this page.</> : <>Add your API keys to <code className="font-mono text-sm">.env</code> and restart to see your own accounts.</>} <a className="text-signal underline-offset-2 hover:underline" href={`${BRAND.repoUrl}#connect-your-accounts`} target="_blank" rel="noreferrer">Setup guide</a>
          </p>
        )}
        {!passwordSet && !demo && (
          <p role="alert" className="mb-4 rounded-xl bg-bad/10 px-4 py-3 text-[15px] text-bad">
            No <code className="font-mono text-sm">DASHBOARD_PASSWORD</code> is set, so anyone with this URL can see your ad data. Set one before sharing the link.
          </p>
        )}

        {data && (
          <div className="mb-5 flex flex-wrap items-center gap-2 text-sm">
            {data.connectors.map((c) => <StatusPill key={c.id} c={c} onClick={() => setShowStatus((s) => !s)} />)}
            <span className="ml-1 text-muted">{range.from} to {range.to}</span>
          </div>
        )}
        {(showStatus || errors.length > 0) && data && (
          <ul className="mb-5 space-y-2">
            {(showStatus ? data.connectors : errors).map((c) => (
              <li key={c.id} className={`rounded-lg px-3 py-2 text-[14px] ${c.state === 'error' ? 'bg-bad/10 text-bad' : 'bg-inset text-ink-2'}`}>
                <strong>{c.name}:</strong> {c.state === 'off' ? (keysUrl ? 'not connected. Add it in Your keys.' : 'not connected. Add its keys to .env.') : c.state === 'ok' ? `connected${c.rows !== undefined ? `, ${c.rows} rows` : ''}. ${c.message || ''}` : c.message}
              </li>
            ))}
          </ul>
        )}
        {error && <p role="alert" className="mb-4 rounded-lg bg-bad/10 px-3 py-2 text-[15px] text-bad">{error}</p>}

        <section aria-label="Totals" className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5 xl:grid-cols-6">
          {(loading && !data ? Array.from({ length: 5 }, (_, i) => ({ label: '', value: '', sub: '', key: i })) : kpis).map((k, i) => (
            <div key={i} className="card p-4" title={'title' in k ? (k as { title?: string }).title : undefined}>
              <p className="text-[13px] font-medium text-muted">{k.label || ' '}</p>
              <p className={`mt-1 font-mono text-2xl font-semibold tabular-nums ${loading ? 'opacity-50' : ''}`}>{k.value || ' '}</p>
              {k.sub && <p className="mt-0.5 text-[13px] text-ink-2">{k.sub}</p>}
            </div>
          ))}
        </section>

        <section className="card mt-5">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line p-4">
            <div role="tablist" aria-label="Level" className="flex flex-wrap gap-1.5">
              {LEVELS.map((l) => (
                <button key={l.id} role="tab" aria-selected={level === l.id} className="chip !min-h-[36px]"
                  onClick={() => { setLevel(l.id); if (l.id === 'campaign') { setDrillCampaign(null); setDrillAdgroup(null); } if (l.id === 'adgroup') setDrillAdgroup(null); }}>
                  {l.label}
                </button>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {actionOptions.length > 0 && (
                <label className="flex items-center gap-2 text-sm">
                  <span className="text-muted">Meta conversion</span>
                  <select className="input !min-h-[36px] !w-auto !py-1 !text-sm" value={metaAction} onChange={(e) => setMetaAction(e.target.value)}>
                    {actionOptions.map((a) => <option key={a} value={a}>{actionLabel(a)}</option>)}
                  </select>
                </label>
              )}
              {sources.length > 1 && (
                <select aria-label="Source" className="input !min-h-[36px] !w-auto !py-1 !text-sm" value={source} onChange={(e) => setSource(e.target.value)}>
                  <option value="all">All sources</option>
                  {sources.map((s) => <option key={s} value={s}>{s}</option>)}
                </select>
              )}
              <input aria-label="Search" placeholder="Search names" className="input !min-h-[36px] !w-44 !py-1 !text-sm" value={search} onChange={(e) => setSearch(e.target.value)} />
              {level === 'ad' && (
                <div className="flex gap-1">
                  <button type="button" className="chip !min-h-[36px]" aria-pressed={view === 'table'} onClick={() => setView('table')}>Table</button>
                  <button type="button" className="chip !min-h-[36px]" aria-pressed={view === 'gallery'} onClick={() => setView('gallery')}>Creatives</button>
                </div>
              )}
            </div>
          </div>

          <nav aria-label="Drill-down" className="flex flex-wrap items-center gap-1.5 px-4 pt-3 text-sm">
            <button type="button" className={drillCampaign ? 'text-signal hover:underline' : 'font-semibold'} onClick={() => resetDrill('all')}>All campaigns</button>
            {drillCampaign && <><span className="text-muted">›</span><button type="button" className={drillAdgroup ? 'text-signal hover:underline' : 'font-semibold'} onClick={() => resetDrill('campaign')}>{drillCampaign.campaign}</button></>}
            {drillAdgroup && <><span className="text-muted">›</span><span className="font-semibold">{drillAdgroup.adgroup}</span></>}
            <span className="ml-auto text-muted">{sorted.length} {sorted.length === 1 ? 'row' : 'rows'}</span>
          </nav>

          {level === 'ad' && view === 'gallery' ? (
            <Gallery rows={sorted} columns={columns} />
          ) : (
            <div className="overflow-x-auto p-2">
              <table className="w-full border-separate border-spacing-0 text-[14px]">
                <thead>
                  <tr>
                    <th scope="col" className="sticky left-0 z-10 min-w-[200px] md:min-w-[260px] bg-white px-3 py-2 text-left font-semibold">{nameCol}</th>
                    {columns.map((c) => (
                      <th key={c.id} scope="col" title={c.title} className="whitespace-nowrap px-3 py-2 text-right font-semibold">
                        <button type="button" className="inline-flex items-center gap-1 hover:text-signal" onClick={() => setSort((s) => ({ col: c.id, dir: s.col === c.id ? (s.dir === 1 ? -1 : 1) : c.cost ? 1 : -1 }))}>
                          {c.label}{sort.col === c.id && <span aria-hidden="true">{sort.dir === -1 ? '↓' : '↑'}</span>}
                        </button>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  <tr className="bg-inset font-semibold">
                    <td className="sticky left-0 z-10 bg-inset px-3 py-2">Total</td>
                    {columns.map((c) => <td key={c.id} className="whitespace-nowrap px-3 py-2 text-right font-mono tabular-nums">{c.fmt(c.value({ source: 'Meta', m: { ...total, actions: { [metaAction]: conv.count }, values: { [metaAction]: conv.value } } }))}</td>)}
                  </tr>
                  {sorted.map((r) => (
                    <tr key={r.id} className="group">
                      <td className="sticky left-0 z-10 border-t border-line bg-white px-3 py-2 group-hover:bg-inset">
                        <RowName r={r} onDrill={r.level !== 'ad' ? () => drill(r) : undefined} />
                      </td>
                      {columns.map((c) => <td key={c.id} className="whitespace-nowrap border-t border-line px-3 py-2 text-right font-mono tabular-nums group-hover:bg-inset">{c.fmt(c.value(r))}</td>)}
                    </tr>
                  ))}
                </tbody>
              </table>
              {!loading && sorted.length === 0 && <p className="px-3 py-10 text-center text-muted">No data for these filters and dates.</p>}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2 border-t border-line p-4 text-sm">
            <button type="button" className="btn btn-secondary !min-h-[38px]" onClick={exportCsv}>Export CSV</button>
            <button type="button" className="btn btn-secondary !min-h-[38px]" onClick={() => fileRef.current?.click()}>Import CRM CSV</button>
            <input ref={fileRef} type="file" accept=".csv,text/csv" className="sr-only" onChange={(e) => importCsv(e.target.files?.[0])} />
            {csv.map((c) => (
              <span key={c.name} className="inline-flex items-center gap-2 rounded-full bg-inset px-3 py-1.5">
                {c.name} · {c.rows.length} rows
                <button type="button" aria-label={`Remove ${c.name}`} className="text-muted hover:text-bad" onClick={() => setCsv((x) => x.filter((y) => y.name !== c.name))}>×</button>
              </span>
            ))}
            <span className="text-muted">Columns: campaign, ad group, ad, leads, deals, revenue. Stays in your browser.</span>
          </div>
        </section>

        <p className="mt-4 text-[13px] leading-relaxed text-muted">
          Platform conversions are what Meta and Google report, using their own attribution. MMP, Mixpanel and CRM numbers are joined by campaign, ad group and ad ID or name, so they will not add up to platform numbers. Rows marked <em>not matched</em> come from a tool but have no matching campaign in a connected ad account.
        </p>
      </main>

      {BRAND.showCredit && (
        <footer className="border-t border-line">
          <div className="mx-auto flex max-w-[1400px] flex-wrap items-center justify-between gap-2 px-6 py-5 text-sm text-muted">
            <span>Built by <a className="font-medium text-ink underline-offset-2 hover:underline" href={BRAND.creditUrl} target="_blank" rel="noreferrer">{BRAND.creditName}</a>, performance marketing for founders.</span>
            <a className="underline-offset-2 hover:underline" href={BRAND.repoUrl} target="_blank" rel="noreferrer">Open source on GitHub</a>
          </div>
        </footer>
      )}
    </div>
  );
}

function StatusPill({ c, onClick }: { c: ConnectorStatus; onClick: () => void }) {
  const dot = c.state === 'ok' ? 'bg-good' : c.state === 'error' ? 'bg-bad' : 'bg-line-strong';
  return (
    <button type="button" onClick={onClick} title={c.message || (c.state === 'off' ? 'Not connected' : 'Connected')}
      className={`inline-flex min-h-[32px] items-center gap-1.5 rounded-full border px-3 ${c.state === 'off' ? 'border-line text-muted' : 'border-line-strong'}`}>
      <span aria-hidden="true" className={`h-2 w-2 rounded-full ${dot}`} />
      {c.name}<span className="sr-only">: {c.state === 'ok' ? 'connected' : c.state === 'error' ? 'error' : 'not connected'}</span>
    </button>
  );
}

function RowName({ r, onDrill }: { r: AggRow; onDrill?: () => void }) {
  const name = r.level === 'campaign' ? r.campaign : r.level === 'adgroup' ? r.adgroup : r.ad;
  const sub = r.level === 'campaign' ? r.source : r.level === 'adgroup' ? `${r.source} · ${r.campaign}` : `${r.adgroup}`;
  return (
    <div className="flex items-center gap-3">
      {r.level === 'ad' && (r.creative?.thumb
        // eslint-disable-next-line @next/next/no-img-element
        ? <img src={r.creative.thumb} alt="" className="h-10 w-10 shrink-0 rounded-md bg-inset object-cover" loading="lazy" />
        : <span aria-hidden="true" className="grid h-10 w-10 shrink-0 place-items-center rounded-md bg-inset font-mono text-[10px] uppercase text-muted">{r.source === 'Google Ads' ? 'G' : '–'}</span>)}
      <div className="min-w-0">
        {onDrill
          ? <button type="button" onClick={onDrill} className="max-w-[340px] truncate text-left font-medium text-ink hover:text-signal hover:underline" title={`${name} (open)`}>{name}</button>
          : <p className="max-w-[340px] truncate font-medium" title={name}>{name}</p>}
        <p className="max-w-[340px] truncate text-[12px] text-muted">
          {sub}{r.children > 1 && onDrill ? ` · ${r.children} ${r.level === 'campaign' ? 'ad groups' : 'ads'}` : ''}
          {r.unmatched && <span className="ml-1.5 rounded bg-ok/10 px-1.5 py-0.5 text-ok">not matched</span>}
        </p>
      </div>
    </div>
  );
}

function Gallery({ rows, columns }: { rows: AggRow[]; columns: Col[] }) {
  const show = ['spend', 'ctr', 'conv', 'cpa', 'roas', 'installs', 'cpi', 'leads', 'cpl'].map((id) => columns.find((c) => c.id === id)).filter(Boolean) as Col[];
  return (
    <ul className="grid gap-4 p-4 sm:grid-cols-2 lg:grid-cols-4 2xl:grid-cols-5">
      {rows.map((r) => (
        <li key={r.id} className="overflow-hidden rounded-xl border border-line">
          {r.creative?.thumb
            // eslint-disable-next-line @next/next/no-img-element
            ? <img src={r.creative.thumb} alt="" className="aspect-square w-full bg-inset object-cover" loading="lazy" />
            : (
              <div className="flex aspect-square w-full flex-col justify-center gap-2 bg-inset p-5">
                <p className="text-[12px] uppercase tracking-wide text-muted">{r.creative?.type || r.source}</p>
                {r.creative?.title && <p className="font-semibold leading-snug text-signal">{r.creative.title}</p>}
                {r.creative?.body && <p className="text-[14px] text-ink-2">{r.creative.body}</p>}
              </div>
            )}
          <div className="p-3">
            <p className="truncate font-medium" title={r.ad}>{r.ad}</p>
            <p className="truncate text-[12px] text-muted">{r.source} · {r.campaign}</p>
            <dl className="mt-2 grid grid-cols-3 gap-x-2 gap-y-1.5 text-[12px]">
              {show.map((c) => (
                <div key={c.id}><dt className="text-muted">{c.label}</dt><dd className="font-mono font-semibold tabular-nums">{c.fmt(c.value(r))}</dd></div>
              ))}
            </dl>
            {r.creative?.url && <a href={r.creative.url} target="_blank" rel="noreferrer" className="mt-2 inline-block text-[13px] text-signal hover:underline">Open ad</a>}
          </div>
        </li>
      ))}
    </ul>
  );
}
