import 'server-only';
import type postgres from 'postgres';
import { owned } from './campaigns';
import { db } from './db';

export type Kind = 'view' | 'signup' | 'click';
export type Stat = { day: string; kind: Kind; key: string; n: number };
// 來源名稱只留短代碼，避免有人把個資塞進網址
export const cleanSource = (s: unknown) => (typeof s === 'string' && /^[a-z0-9_-]{1,24}$/i.test(s) && !/\d{6}/.test(s) ? s.toLowerCase() : 'direct');
export async function count(sql: postgres.Sql, id: string, kind: Kind, key: string) {
  // 亂填來源也不會讓資料表無限長大：每天每種最多 40 個，超過歸到 other
  await sql`insert into campaign_stats (campaign_id, day, kind, key, n) select ${id}, (now() at time zone 'Asia/Taipei')::date, ${kind},
    case when exists (select 1 from campaign_stats where campaign_id = ${id} and day = (now() at time zone 'Asia/Taipei')::date and kind = ${kind} and key = ${key}) or (select count(*) from campaign_stats where campaign_id = ${id} and day = (now() at time zone 'Asia/Taipei')::date and kind = ${kind}) < 40 then ${key} else 'other' end, 1
    on conflict (campaign_id, day, kind, key) do update set n = campaign_stats.n + 1`;
}
export async function hit(slug: string, kind: 'view' | 'click', key: string) {
  if (!/^[a-z0-9]{10}$/.test(slug)) return;
  const [c] = await db()`select id, page from campaigns where slug = ${slug} and status = 'draft' and page_open`;
  if (c && (kind === 'view' || (/^\d$/.test(key) && c.page.links?.[+key]))) await count(db(), c.id, kind, key);
}
export async function statsOf(id: string, ws: string): Promise<Stat[]> {
  await owned(id, ws);
  return (await db()`select to_char(day, 'YYYY-MM-DD') as day, kind, key, n from campaign_stats where campaign_id = ${id} order by day, kind, key`) as unknown as Stat[];
}
