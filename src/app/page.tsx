import Dashboard from '@/components/Dashboard';
import { passwordSet } from '@/lib/auth';
import { demoMode } from '@/lib/report';

export const dynamic = 'force-dynamic';

export default function Home() {
  return <Dashboard passwordSet={passwordSet()} demo={demoMode()} />;
}
