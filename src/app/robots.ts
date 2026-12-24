import type { MetadataRoute } from 'next';
import { siteUrl } from '@/lib/site';
export const dynamic = 'force-dynamic';
// 抽獎頁用 noindex 擋收錄，不能在這裡擋，否則搜尋引擎讀不到 noindex
// 報名頁的分享圖在 /api/e/，社群平台要讀得到。搜尋與 AI 爬蟲都允許（Sean 2026-12-23 決定）
export default function robots(): MetadataRoute.Robots { return { rules: { userAgent: '*', allow: ['/api/e/'], disallow: ['/api/'] }, sitemap: `${siteUrl()}/sitemap.xml` }; }
