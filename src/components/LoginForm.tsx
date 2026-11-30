'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';

export default function LoginForm() {
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const router = useRouter();
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setError('');
    const res = await fetch('/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password }) });
    if (res.ok) { router.replace('/'); router.refresh(); return; }
    setError(((await res.json().catch(() => ({}))) as { error?: string }).error || 'Sign-in failed.');
    setBusy(false);
  }
  return (
    <form onSubmit={submit} className="mt-5 space-y-3">
      <label className="label" htmlFor="pw">Password</label>
      <input id="pw" type="password" autoComplete="current-password" className="input" value={password} onChange={(e) => setPassword(e.target.value)} autoFocus />
      {error && <p role="alert" className="text-[15px] text-bad">{error}</p>}
      <button type="submit" className="btn btn-primary w-full" disabled={busy || !password}>{busy ? 'Signing in…' : 'Sign in'}</button>
    </form>
  );
}
