'use client';
/**
 * The strip at the top of a tool when it runs on the hosted tools server. It reads /__account/status,
 * which only exists there; self-hosted, that request fails and nothing is shown.
 * Shared by the tools (inline styles so it looks the same in each); keep the copies identical.
 */
import { useEffect, useState } from 'react';

type Status = { signedIn: boolean; email?: string; name?: string; usedBytes?: number; quotaBytes?: number; retentionDays?: number; portalUrl: string; keys?: string[] };

const mb = (b = 0) => (b < 1024 * 1024 * 1024 ? `${Math.round(b / 1024 / 1024)} MB` : `${(b / 1024 / 1024 / 1024).toFixed(1)} GB`);

export function HostedBar({ tool, guide }: { tool: string; guide: string }) {
  const [s, setS] = useState<Status | null>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    let live = true;
    const load = () => fetch('/__account/status', { cache: 'no-store', credentials: 'include' })
      .then((r) => (r.ok && (r.headers.get('content-type') || '').includes('json') ? r.json() : null))
      .then((j) => { if (live && j?.portalUrl) setS(j); })
      .catch(() => {});
    load();
    const t = setInterval(load, 60_000);
    return () => { live = false; clearInterval(t); };
  }, []);

  if (!s?.signedIn) return null;
  const pct = s.quotaBytes ? Math.min(100, Math.round(((s.usedBytes || 0) / s.quotaBytes) * 100)) : 0;
  const link: React.CSSProperties = { color: '#fff', textDecoration: 'none', fontWeight: 600, padding: '10px 8px', display: 'inline-flex', alignItems: 'center', minHeight: 40 };

  return (
    <div style={{ background: '#18181b', color: '#e4e4e7', fontSize: 14, fontFamily: 'Inter, ui-sans-serif, system-ui, sans-serif' }} className="no-print" role="region" aria-label="Your account">
      <div style={{ maxWidth: 1280, margin: '0 auto', padding: '0 16px', display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 4, justifyContent: 'space-between' }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 4 }}>
          <a href={s.portalUrl} style={link}>← All tools</a>
          <a href={`${s.portalUrl}/keys`} style={link}>Your keys</a>
          <a href={`${s.portalUrl}/guide/${guide}`} style={link}>How to use {tool}</a>
          <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} style={{ ...link, background: 'none', border: 0, cursor: 'pointer', font: 'inherit', fontWeight: 600 }}>About this test server {open ? '▴' : '▾'}</button>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '6px 0' }} title={`${mb(s.usedBytes)} of ${mb(s.quotaBytes)} used`}>
          <span style={{ color: '#a1a1aa' }}>Storage {mb(s.usedBytes)} / {mb(s.quotaBytes)}</span>
          <span aria-hidden style={{ width: 80, height: 6, background: '#3f3f46', borderRadius: 99, overflow: 'hidden' }}>
            <span style={{ display: 'block', height: '100%', width: `${Math.max(pct, 2)}%`, background: pct > 90 ? '#f87171' : '#a5b4fc' }} />
          </span>
          <span style={{ color: '#a1a1aa' }}>{s.email}</span>
        </div>
      </div>
      {open && (
        <div style={{ maxWidth: 1280, margin: '0 auto', padding: '4px 16px 14px', color: '#d4d4d8', lineHeight: 1.6 }}>
          You&apos;re using the free hosted version. It runs on your own API keys (saved encrypted in Your keys), so providers bill you directly.
          Files are deleted {s.retentionDays || 7} days after they&apos;re created, so download what you want to keep. Publishing to Meta and Google is off here.
          The tools are open source if you want to run them on your own server without limits.
        </div>
      )}
    </div>
  );
}
