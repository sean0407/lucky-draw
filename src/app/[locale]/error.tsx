'use client';
import { useApp } from '@/components/ui';
export default function ErrorPage({ reset }: { reset: () => void }) { const { t } = useApp(); return <main className="page narrow"><div className="empty"><h1>{t.crash}</h1><button className="btn" onClick={reset}>{t.retry}</button></div></main>; }
