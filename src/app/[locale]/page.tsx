import type { Metadata } from 'next';
import { QuickDraw } from '@/components/QuickDraw';
import { campaignsEnabled } from '@/lib/db';
export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> { return { alternates: { canonical: `/${(await params).locale}`, languages: { 'zh-Hant-TW': '/zh-TW', en: '/en' } } }; }
export default function Page() { return <QuickDraw campaigns={campaignsEnabled()} />; }
