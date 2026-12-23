'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Busy } from './kit';
import { useApp } from './ui';
export function Header() {
  const { t, locale, user, accounts } = useApp(), path = usePathname(), other = locale === 'en' ? 'zh-TW' : 'en';
  return <header className="top"><Link href={`/${locale}`} className="logo"><svg viewBox="0 0 32 32" aria-hidden="true"><path fill="currentColor" d="M4 7h24a2 2 0 0 1 2 2v3.5a3.5 3.5 0 0 0 0 7V23a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2v-3.5a3.5 3.5 0 0 0 0-7V9a2 2 0 0 1 2-2Z" /><path fill="var(--gold)" d="m17 10 1.9 3.9 4.3.6-3.1 3 .7 4.3-3.8-2-3.8 2 .7-4.3-3.1-3 4.3-.6z" /></svg>{t.brand}</Link>
    <nav>{accounts && (user ? <Link href={`/${locale}/campaigns`}>{t.mine}<Busy /></Link> : <Link href={`/${locale}/login`}>{t.login}<Busy /></Link>)}
    {!path.endsWith('/login/verify') && <a href={path.replace(/^\/[^/]+/, '/' + other)} hrefLang={other} lang={other} onClick={e => { e.currentTarget.search = location.search; document.cookie = `locale=${other}; path=/; max-age=31536000; samesite=lax`; }}>{t.switchLang}</a>}</nav></header>;
}
export function Footer() { const { t, locale } = useApp(); return <footer className="foot"><Link href={`/${locale}/privacy`}>{t.privacy}</Link><a href="https://github.com/sean0407/lucky-draw" rel="noreferrer">{t.openSource}</a></footer>; }
