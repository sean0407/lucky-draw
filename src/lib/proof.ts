import 'server-only';
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { db } from './db';
import { ApiError } from './http';
import { solved } from './pow';

const MINUTES = 60;
const sign = (s: string) => { const k = process.env.BETTER_AUTH_SECRET ?? ''; if (k.length < 32) throw new Error('BETTER_AUTH_SECRET missing or shorter than 32 characters'); return createHmac('sha256', k).update('pow:' + s).digest('hex').slice(0, 32); };
// 題目綁定活動與到期時間，由伺服器簽章，不用先存資料庫
export function challenge(slug: string, now = Date.now()): string { const s = `${slug}.${Math.floor(now / 1000) + MINUTES * 60}.${randomBytes(9).toString('hex')}`; return `${s}.${sign(s)}`; }
export async function useProof(slug: string, c: unknown, nonce: unknown) {
  if (typeof c !== 'string' || typeof nonce !== 'string' || c.length > 200 || nonce.length > 20) throw new ApiError(400, 'proof');
  const i = c.lastIndexOf('.'), s = c.slice(0, i), got = Buffer.from(c.slice(i + 1)), want = Buffer.from(sign(s)), [who, exp] = s.split('.');
  if (got.length !== want.length || !timingSafeEqual(got, want) || who !== slug || !(+exp > Date.now() / 1000) || !solved(c, nonce)) throw new ApiError(400, 'proof');
  // 一題只能用一次。和限流放同一張表，到期一天後一起清掉
  const r = await db()`insert into rate_limits (bucket, slot) values (${'pow:' + createHash('sha256').update(s).digest('hex').slice(0, 32)}, ${+exp}) on conflict do nothing returning 1`;
  if (!r.length) throw new ApiError(400, 'proof');
}
