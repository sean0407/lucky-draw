export type Source = 'paste' | 'csv' | 'youtube' | 'form' | 'discord';
export type Entry = { source: Source; id: string; name: string; text: string; time: string | null; tags: string[]; batch?: string; bonus?: number }; // batch：匯入時的名稱，重新匯入才知道要更新哪一份
// 透過平台 API 取得的資料：YouTube 規定最多保存 30 天。排程一天跑一次，所以滿 29 天就刪，才不會超過
export const SOCIAL: Source[] = ['youtube', 'discord'];
export const SOCIAL_DAYS = 29;
export type Prize = { name: string; qty: number };
export type Rules = {
  dedupe: boolean;
  uniqueWinners: boolean;
  hosts: string[];
  block: string[];
  keywords: string[];
  deadline: string | null;
  minTags: number; // 0 = 不檢查
};
export type Page = { intro: string; terms: string; contact: string; fields: { label: string; required: boolean }[]; invite: number; links: { id: string; label: string; url: string }[] }; // invite：邀請朋友最多可以多幾次機會，0 是沒有開放
export const EMPTY_PAGE: Page = { intro: '', terms: '', contact: '', fields: [], invite: 0, links: [] };
export type Reason = 'host' | 'block' | 'keyword' | 'tags' | 'late' | 'noTime' | 'dup';
export const DEFAULT_RULES: Rules = { dedupe: true, uniqueWinners: true, hosts: [], block: [], keywords: [], deadline: null, minTags: 0 };
export const LIMITS = { entries: 20000, name: 100, text: 10000, prizes: 30, winners: 500, list: 200, title: 80, reason: 200, terms: 5000, intro: 1000, fields: 5, answer: 300, invite: 10, links: 4, image: 600_000 };
