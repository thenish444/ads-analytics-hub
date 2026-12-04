import type { Metadata } from 'next';
import './globals.css';
import { BRAND } from '@/lib/brand';
import { HostedBar } from '@/components/HostedBar';

export const metadata: Metadata = {
  title: `${BRAND.appName}: Meta, Google Ads, MMP and CRM reporting in one place`,
  description: 'Open-source, self-hosted ads analytics dashboard. Connect Meta Ads, Google Ads, AppsFlyer, Singular, Mixpanel and HubSpot, then drill down from campaign to ad group to creative.',
  robots: { index: false, follow: false },
  icons: { icon: '/icon.svg' },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body><HostedBar tool="Analytics Hub" guide="analytics" />{children}</body>
    </html>
  );
}
