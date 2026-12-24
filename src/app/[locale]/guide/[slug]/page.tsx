import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { FingerprintDemo } from '@/components/FingerprintDemo';
import { guide, GUIDE_DATE, isSlug, SLUGS } from '@/lib/guides';
import { dict, isLocale } from '@/lib/i18n';
import { JsonLd, pageMeta } from '@/lib/seo';
import { siteUrl } from '@/lib/site';

type P = { params: Promise<{ locale: string; slug: string }> };
export async function generateMetadata({ params }: P): Promise<Metadata> {
  const { locale, slug } = await params;
  if (!isLocale(locale) || !isSlug(slug)) return {};
  const g = guide(locale, slug);
  return pageMeta(locale, `/guide/${slug}`, g.title, g.desc, 'article');
}
export default async function Page({ params }: P) {
  const { locale, slug } = await params;
  if (!isLocale(locale) || !isSlug(slug)) notFound();
  const t = dict(locale), g = guide(locale, slug), u = siteUrl();
  return <main className="page narrow prose plain">
    <JsonLd data={{ '@context': 'https://schema.org', '@type': 'Article', headline: g.title, description: g.desc, inLanguage: locale === 'en' ? 'en' : 'zh-Hant-TW', dateModified: GUIDE_DATE, mainEntityOfPage: `${u}/${locale}/guide/${slug}`, image: `${u}/og-${locale}.png`, author: { '@type': 'Organization', name: t.brand, url: `${u}/${locale}` }, publisher: { '@type': 'Organization', name: t.brand, url: `${u}/${locale}` } }} />
    <h1>{g.title}</h1><p className="lead">{g.lead}</p>
    {slug === 'fair-draw' && <FingerprintDemo />}
    {g.blocks.map(b => <section key={b.h}><h2>{b.h}</h2>
      {b.table && <table><thead><tr>{b.table[0].map((c, i) => (c ? <th scope="col" key={i}>{c}</th> : <td key={i} />))}</tr></thead><tbody>{b.table.slice(1).map(r => <tr key={r[0]}><th scope="row">{r[0]}</th>{r.slice(1).map((c, i) => <td key={i}>{c}</td>)}</tr>)}</tbody></table>}
      {b.pre && <p className="pre post">{b.pre}</p>}
      {b.p?.map(x => <p key={x}>{x}</p>)}{b.ol && <ol>{b.ol.map(x => <li key={x}>{x}</li>)}</ol>}{b.ul && <ul>{b.ul.map(x => <li key={x}>{x}</li>)}</ul>}</section>)}
    <div className="more"><Link className="go" href={`/${locale}`}>{t.guideGo}</Link></div>
    {g.src.length > 0 && <section><h2>{t.guideSrc}</h2><ul>{g.src.map(([n, h]) => <li key={h}><a href={h} rel="noreferrer">{n}</a></li>)}</ul></section>}
    <p className="mute src">{t.guideDate}</p>
    <nav className="band" aria-label={t.guides}><h2>{t.guides}</h2><div className="guides">{SLUGS.filter(s => s !== slug).map(s => <Link key={s} href={`/${locale}/guide/${s}`}>{guide(locale, s).title}</Link>)}</div></nav>
  </main>;
}
