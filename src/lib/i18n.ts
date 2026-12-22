import zh, { type Dict } from '@/messages/zh-TW';
import en from '@/messages/en';
export const LOCALES = ['zh-TW', 'en'] as const;
export type Locale = (typeof LOCALES)[number];
export const isLocale = (s: string): s is Locale => (LOCALES as readonly string[]).includes(s);
export const dict = (l: Locale): Dict => (l === 'en' ? en : zh);
export function negotiate(header: string | null): Locale {
  const first = (header ?? '').split(',').map(s => { const [t, q] = s.trim().split(';q='); return { t: t.toLowerCase(), q: q ? +q : 1 }; }).filter(x => x.t).sort((a, b) => b.q - a.q)[0];
  return !first || first.t.startsWith('zh') ? 'zh-TW' : 'en';
}
