import type { MetadataRoute } from 'next';
import { siteUrl } from '@/lib/site';
export const dynamic = 'force-dynamic';
// 只放公開的介紹頁；個別抽獎頁不給搜尋引擎收錄
export default function sitemap(): MetadataRoute.Sitemap {
  const u = siteUrl(), alt = (p: string) => ({ languages: { 'zh-Hant-TW': `${u}/zh-TW${p}`, en: `${u}/en${p}` } });
  return ['', '/privacy'].flatMap(p => ['zh-TW', 'en'].map(l => ({ url: `${u}/${l}${p}`, alternates: alt(p) })));
}
