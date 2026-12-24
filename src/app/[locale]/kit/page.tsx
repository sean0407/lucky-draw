import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { KitPage } from '@/components/KitPage';
export const metadata: Metadata = { title: 'Kit', robots: { index: false } };
// 元件總覽只在本機開發與測試環境打開，正式站是 404
export default function Page() { if (process.env.NODE_ENV === 'production' && process.env.TEST_IP !== '1') notFound(); return <KitPage />; }
