import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { dict, isLocale } from '@/lib/i18n';
import { pageMeta } from '@/lib/seo';
type P = { params: Promise<{ locale: string }> };
export async function generateMetadata({ params }: P): Promise<Metadata> { const { locale } = await params; return isLocale(locale) ? pageMeta(locale, '/privacy', dict(locale).privacy, dict(locale).privacyDesc) : {}; }
export default async function Page({ params }: P) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const t = dict(locale);
  return <main className="page narrow prose"><h1>{t.privacy}</h1><p className="mute">{t.privacyUpdated}</p>{t.privacyBody.map(([h, b], i) => <section key={h}><h2>{h}</h2><p>{i === t.privacyBody.length - 1 && process.env.CONTACT_EMAIL ? t.privacyContact(process.env.CONTACT_EMAIL) : b}</p></section>)}</main>;
}
