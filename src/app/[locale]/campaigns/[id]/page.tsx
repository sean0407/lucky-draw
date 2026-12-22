import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';
import { Manager } from '@/components/Manager';
import { campaignsEnabled } from '@/lib/db';
import { getUser } from '@/lib/session';
export const metadata: Metadata = { robots: { index: false } };
export default async function Page({ params }: { params: Promise<{ locale: string; id: string }> }) {
  const { locale, id } = await params;
  if (!campaignsEnabled()) notFound();
  if (!(await getUser())) redirect(`/${locale}/login?next=${encodeURIComponent(`/${locale}/campaigns/${id}`)}`);
  return <Manager id={id} />;
}
