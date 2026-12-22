import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { cache } from 'react';
import { PublicPage } from '@/components/PublicPage';
import { campaignsEnabled, db } from '@/lib/db';

const title = cache(async (slug: string): Promise<string | null> => {
  if (!campaignsEnabled() || !/^[a-z0-9]{10}$/.test(slug)) return null;
  return (await db()`select title from campaigns where slug = ${slug}`)[0]?.title ?? null;
});
type P = { params: Promise<{ slug: string }> };
export async function generateMetadata({ params }: P): Promise<Metadata> { return { title: (await title((await params).slug)) ?? undefined, robots: { index: false } }; }
export default async function Page({ params }: P) { const { slug } = await params; if (!(await title(slug))) notFound(); return <PublicPage slug={slug} />; }
