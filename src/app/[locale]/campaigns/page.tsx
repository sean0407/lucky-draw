import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';
import { Dashboard } from '@/components/Dashboard';
import { brandOf } from '@/lib/brand';
import { listCampaigns } from '@/lib/campaigns';
import { campaignsEnabled } from '@/lib/db';
import { dict, isLocale } from '@/lib/i18n';
import { getUser, getWorkspace } from '@/lib/session';

type P = { params: Promise<{ locale: string }> };
export async function generateMetadata({ params }: P): Promise<Metadata> { const { locale } = await params; return isLocale(locale) ? { title: dict(locale).mine, robots: { index: false } } : {}; }
export default async function Page({ params }: P) {
  const { locale } = await params;
  if (!campaignsEnabled()) notFound();
  const user = await getUser(), ws = await getWorkspace();
  if (!user || !ws) redirect(`/${locale}/login`);
  return <Dashboard email={user.email} rows={await listCampaigns(ws)} brand={await brandOf(ws)} />;
}
