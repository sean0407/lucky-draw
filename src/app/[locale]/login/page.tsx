import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';
import { Login } from '@/components/Login';
import { googleEnabled, safeNext } from '@/lib/auth';
import { campaignsEnabled } from '@/lib/db';
import { dict, isLocale } from '@/lib/i18n';
import { mailEnabled } from '@/lib/mail';
import { getUser } from '@/lib/session';

type P = { params: Promise<{ locale: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };
export async function generateMetadata({ params }: P): Promise<Metadata> { const { locale } = await params; return isLocale(locale) ? { title: dict(locale).login, robots: { index: false } } : {}; }
export default async function Page({ params, searchParams }: P) {
  const { locale } = await params, q = await searchParams;
  if (!campaignsEnabled() || !isLocale(locale)) notFound();
  const next = safeNext(q.next, `/${locale}/campaigns`);
  if (await getUser()) redirect(next);
  return <Login next={next} google={googleEnabled()} mail={mailEnabled()} failed={Boolean(q.error)} />;
}
