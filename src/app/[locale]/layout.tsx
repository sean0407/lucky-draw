import type { Metadata, Viewport } from 'next';
import { headers } from 'next/headers';
import { Noto_Sans_TC } from 'next/font/google';
import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';
import { Footer, Header } from '@/components/Header';
import { Providers } from '@/components/ui';
import { campaignsEnabled } from '@/lib/db';
import { dict, isLocale } from '@/lib/i18n';
import { siteUrl } from '@/lib/site';
import { headerUser } from '@/lib/session';
import '../globals.css';

// 標題用的粗體字。建置時下載並切成小檔，瀏覽器只抓畫面上用到的字，不連外部網站
const display = Noto_Sans_TC({ weight: '900', preload: false, variable: '--display', display: 'swap' });
export const viewport: Viewport = { themeColor: [{ media: '(prefers-color-scheme: light)', color: '#f8d9d6' }, { media: '(prefers-color-scheme: dark)', color: '#1d1114' }] }; // 和 globals.css 的 --ground 相同
type P = { params: Promise<{ locale: string }> };
export async function generateMetadata({ params }: P): Promise<Metadata> {
  const { locale } = await params;
  if (!isLocale(locale)) return {};
  const t = dict(locale);
  return { metadataBase: new URL(siteUrl()), openGraph: { type: 'website', siteName: t.brand, title: t.metaTitle, description: t.metaDesc, locale: locale === 'en' ? 'en_US' : 'zh_TW', images: [{ url: `/og-${locale}.png`, width: 1200, height: 630 }] }, twitter: { card: 'summary_large_image' }, title: { default: `${t.metaTitle} | ${t.brand}`, template: `%s | ${t.brand}` }, description: t.metaDesc, icons: { icon: [{ url: '/icon.svg', type: 'image/svg+xml' }, { url: '/favicon.ico', sizes: '32x32' }], apple: '/apple-icon.png' } };
}
export default async function Layout({ children, params }: P & { children: ReactNode }) {
  const { locale } = await params;
  await headers(); // CSP nonce 需要逐次產生頁面
  if (!isLocale(locale)) notFound();
  return <html lang={locale === 'zh-TW' ? 'zh-Hant-TW' : 'en'} className={display.variable}><body><Providers locale={locale} accounts={campaignsEnabled()} youtube={Boolean(process.env.YT_API_KEY)} user={(await headerUser())?.email ?? ''}><Header />{children}<Footer /></Providers></body></html>;
}
