import 'server-only';
import type postgres from 'postgres';
import { owned } from './campaigns';
import { db } from './db';

export type Kind = 'view' | 'signup' | 'click';
export type Stat = { day: string; kind: Kind; key: string; n: number };
// 來源只收固定幾種：自由填寫的話，有人會把姓名或會員編號放進網址，統計就變成個資
export const SOURCES = ['direct', 'qr', 'invite', 'web', 'facebook', 'instagram', 'threads', 'line', 'youtube', 'discord', 'google', 'email', 'sms', 'store', 'ad', 'kol'];
export const cleanSource = (s: unknown) => { const k = typeof s === 'string' ? s.toLowerCase() : ''; return !k ? 'direct' : SOURCES.includes(k) ? k : 'other'; };
export async function count(sql: postgres.Sql, id: string, kind: Kind, key: string) {
  await sql`insert into campaign_stats (campaign_id, day, kind, key, n) values (${id}, (now() at time zone 'Asia/Taipei')::date, ${kind}, ${key}, 1) on conflict (campaign_id, day, kind, key) do update set n = campaign_stats.n + 1`;
}
export async function hit(slug: string, kind: 'view' | 'click', key: any) {
  if (!/^[a-z0-9]{10}$/.test(slug)) return;
  const [c] = await db()`select id, page from campaigns where slug = ${slug} and status = 'draft' and page_open and closes_at > now()`;
  if (c && (kind === 'view' || (c.page.links ?? []).some((l: any) => l.id === key))) await count(db(), c.id, kind, kind === 'view' ? cleanSource(key) : key);
}
export async function statsOf(id: string, ws: string): Promise<Stat[]> {
  await owned(id, ws);
  return (await db()`select to_char(day, 'YYYY-MM-DD') as day, kind, key, n from campaign_stats where campaign_id = ${id} order by day, kind, key`) as unknown as Stat[];
}
