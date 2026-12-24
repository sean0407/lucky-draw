'use client';
import { useApp } from './ui';
export function NotFoundBody() { const { t, locale } = useApp(); return <main className="page narrow"><div className="empty"><h1>{t.notFound}</h1><p>{t.notFoundHint}</p><a className="btn" href={`/${locale}`}>{t.home}</a></div></main>; }
