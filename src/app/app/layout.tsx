import Script from 'next/script';
import { PULSO_URL } from '@/lib/pulso-url';
import TopNav from '@/components/TopNav';
import RenewBanner from '@/components/RenewBanner';

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <TopNav />
      <RenewBanner />
      <main className="shell">{children}</main>
      <Script src={PULSO_URL} strategy="afterInteractive" />
    </>
  );
}
