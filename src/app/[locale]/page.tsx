import type { Metadata } from 'next';
import { QuickDraw } from '@/components/QuickDraw';
import { campaignsEnabled } from '@/lib/db';
import { dict, isLocale } from '@/lib/i18n';
import { JsonLd, pageMeta } from '@/lib/seo';
import { siteUrl } from '@/lib/site';
type P = { params: Promise<{ locale: string }> };
export async function generateMetadata({ params }: P): Promise<Metadata> { const { locale } = await params; if (!isLocale(locale)) return {}; const t = dict(locale); return pageMeta(locale, '', `${t.metaTitle} | ${t.brand}`, t.metaDesc, 'website', true); }
export default async function Page({ params }: P) {
  const { locale } = await params, l = isLocale(locale) ? locale : 'zh-TW', t = dict(l);
  return <><JsonLd data={{ '@context': 'https://schema.org', '@type': 'WebApplication', name: t.brand, description: t.metaDesc, url: `${siteUrl()}/${l}`, applicationCategory: 'UtilitiesApplication', operatingSystem: 'Web', inLanguage: l === 'en' ? 'en' : 'zh-Hant-TW', offers: { '@type': 'Offer', price: '0', priceCurrency: 'TWD' } }} /><QuickDraw campaigns={campaignsEnabled()} /></>;
}
