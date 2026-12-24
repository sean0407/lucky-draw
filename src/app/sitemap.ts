import type { MetadataRoute } from 'next';
import { GUIDE_DATE, SLUGS } from '@/lib/guides';
import { siteUrl } from '@/lib/site';
export const dynamic = 'force-dynamic';
// 只放公開的介紹頁與教學頁；個別抽獎頁不給搜尋引擎收錄
export default function sitemap(): MetadataRoute.Sitemap {
  const u = siteUrl(), alt = (p: string) => ({ languages: { 'zh-Hant-TW': `${u}/zh-TW${p}`, en: `${u}/en${p}`, 'x-default': `${u}/zh-TW${p}` } });
  return ['', '/privacy', ...SLUGS.map(s => `/guide/${s}`)].flatMap(p => ['zh-TW', 'en'].map(l => ({ url: `${u}/${l}${p}`, alternates: alt(p), ...(p.startsWith('/guide') && { lastModified: GUIDE_DATE }) })));
}
