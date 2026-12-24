import { dict, LOCALES, type Locale } from './i18n';

// 活動辦法用選的：選項和存起來的文字一對一，所以不用另外存選項，讀文字就能還原成選單
export type Pick = { age: string; region: string; tax: string; days: string };
export const NO_PICK: Pick = { age: '', region: '', tax: '', days: '7' };
export const DAYS = ['3', '7', '14', '30'];
export const termsText = (k: Pick, invite: number, l: Locale) => dict(l).termsBuild(k, invite);
export function readTerms(text: string, invite: number): { pick: Pick; locale: Locale } | null {
  for (const l of LOCALES) {
    const o = dict(l).termsPick;
    for (const age of ['', ...o.age]) for (const region of ['', ...o.region]) for (const tax of ['', ...o.tax]) for (const days of DAYS) { const pick = { age, region, tax, days }; if (termsText(pick, invite, l) === text) return { pick, locale: l }; }
  }
  return null;
}
// 還留著沒填的空白就不能開放報名，包含舊範本留下的
export const hasBlank = (s: string) => /（請填寫|（請依當地|\(fill in|\(Fill in|\(to be/.test(s);
