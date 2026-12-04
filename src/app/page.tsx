import Dashboard from '@/components/Dashboard';
import { passwordSet } from '@/lib/auth';
import { demoMode } from '@/lib/report';
import { asPageUser, HOSTED, PORTAL_PUBLIC_URL } from '@/lib/hosted';

export const dynamic = 'force-dynamic';

export default async function Home() {
  const demo = await asPageUser(() => demoMode());
  return <Dashboard passwordSet={HOSTED || passwordSet()} demo={demo} keysUrl={HOSTED ? `${PORTAL_PUBLIC_URL}/keys` : ''} />;
}
