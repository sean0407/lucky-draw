import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';
import { Footer, Header } from '@/components/Header';
import { Providers } from '@/components/ui';
import { campaignsEnabled } from '@/lib/db';
import { dict, isLocale } from '@/lib/i18n';
import { siteUrl } from '@/lib/site';
import { headerUser } from '@/lib/session';
import '../globals.css';

type P = { params: Promise<{ locale: string }> };
export async function generateMetadata({ params }: P): Promise<Metadata> {
  const { locale } = await params;
  if (!isLocale(locale)) return {};
  const t = dict(locale);
  return { metadataBase: new URL(siteUrl()), openGraph: { type: 'website', siteName: t.brand, title: t.heroTitle, description: t.heroLead, locale: locale === 'en' ? 'en_US' : 'zh_TW', images: [{ url: `/og-${locale}.png`, width: 1200, height: 630 }] }, twitter: { card: 'summary_large_image' }, title: { default: `${t.heroTitle} | ${t.brand}`, template: `%s | ${t.brand}` }, description: t.heroLead };
}
export default async function Layout({ children, params }: P & { children: ReactNode }) {
  const { locale } = await params;
  await headers(); // CSP nonce 需要逐次產生頁面
  if (!isLocale(locale)) notFound();
  return <html lang={locale === 'zh-TW' ? 'zh-Hant-TW' : 'en'}><body><Providers locale={locale} accounts={campaignsEnabled()} youtube={Boolean(process.env.YT_API_KEY)} user={(await headerUser())?.email ?? ''}><Header />{children}<Footer /></Providers></body></html>;
}
