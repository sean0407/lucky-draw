import type { MetadataRoute } from 'next';
import { siteUrl } from '@/lib/site';
export const dynamic = 'force-dynamic';
// 抽獎頁用 noindex 擋收錄，不能在這裡擋，否則搜尋引擎讀不到 noindex
export default function robots(): MetadataRoute.Robots { return { rules: { userAgent: '*', disallow: ['/api/'] }, sitemap: `${siteUrl()}/sitemap.xml` }; }
