import type { Metadata } from 'next';
import { dict, type Locale } from './i18n';

// 可以被搜尋的頁面共用：標準網址指向自己、兩種語言互相標示、分享圖與標題一致
export function pageMeta(locale: Locale, path: string, title: string, description: string, type: 'website' | 'article' = 'website', absolute = false): Metadata {
  return {
    title: absolute ? { absolute: title } : title, description,
    alternates: { canonical: `/${locale}${path}`, languages: { 'zh-Hant-TW': `/zh-TW${path}`, en: `/en${path}`, 'x-default': `/zh-TW${path}` } },
    openGraph: { type, siteName: dict(locale).brand, title, description, url: `/${locale}${path}`, locale: locale === 'en' ? 'en_US' : 'zh_TW', images: [{ url: `/og-${locale}.png`, width: 1200, height: 630 }] },
  };
}
// 只放畫面上也看得到的事實；< 要跳脫，內容才不會提早結束標籤
export const JsonLd = ({ data }: { data: object }) => <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(data).replace(/</g, '\\u003c') }} />;
