import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { cache } from 'react';
import { EntryForm } from '@/components/EntryForm';
import { appUrl } from '@/lib/auth';
import { campaignsEnabled } from '@/lib/db';
import { entryPage } from '@/lib/signups';

const load = cache(async (slug: string) => (campaignsEnabled() ? entryPage(slug) : null));
type P = { params: Promise<{ locale: string; slug: string }> };
export async function generateMetadata({ params }: P): Promise<Metadata> {
  const { slug, locale } = await params, p = await load(slug);
  if (!p) return {};
  const description = p.page.intro.slice(0, 150) || p.prizes.map(x => x.name).join(', ').slice(0, 150);
  return { metadataBase: new URL(appUrl()), title: p.title, description, robots: { index: false }, openGraph: { title: p.title, description, url: `/${locale}/e/${slug}`, type: 'website', ...(p.image && { images: [`/api/e/${slug}/image?r=${p.rev}`] }) }, twitter: { card: p.image ? 'summary_large_image' : 'summary' } };
}
export default async function Page({ params }: P) { const p = await load((await params).slug); if (!p) notFound(); return <EntryForm p={p} />; }
