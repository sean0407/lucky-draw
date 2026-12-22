import 'server-only';
import { createHash } from 'node:crypto';
import { db } from './db';
import { logErr } from './log';

export class ApiError extends Error { constructor(public status: number, public code: string) { super(code); } }
export const json = (body: unknown, status = 200, headers: Record<string, string> = {}) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store', ...headers } });

export function sameSite(req: Request, allowed = process.env.ALLOWED_ORIGINS || ''): boolean {
  // 瀏覽器自己填的標頭，網頁改不了；沒送 Origin 的同源 GET 也能判斷
  if (req.headers.get('sec-fetch-site') === 'same-origin') return true;
  const src = req.headers.get('origin') || req.headers.get('referer');
  if (!src) return false;
  try {
    const o = new URL(src);
    return o.host === (req.headers.get('x-forwarded-host') || req.headers.get('host')) || allowed.split(',').map(s => s.trim()).filter(Boolean).includes(o.origin);
  } catch { return false; }
}

export function handle(fn: () => Promise<Response>): Promise<Response> {
  return fn().catch(e => {
    if (e instanceof ApiError) return json({ error: e.code }, e.status);
    if (e?.message === 'ROUND_NOT_FUTURE') return json({ error: 'beacon' }, 503);
    if (/^(LOCKED|IMMUTABLE)$/.test(e?.message)) return json({ error: 'locked' }, 409);
    logErr('api', e);
    return json({ error: 'server' }, 500);
  });
}

// 邊讀邊算大小：沒有誠實標示長度的請求也不會整份讀進記憶體
export async function raw(req: Request, max: number): Promise<Buffer> {
  if (Number(req.headers.get('content-length') || 0) > max) throw new ApiError(413, 'tooLarge');
  const parts: Uint8Array[] = []; let n = 0;
  if (req.body) for await (const p of req.body as unknown as AsyncIterable<Uint8Array>) { if ((n += p.length) > max) throw new ApiError(413, 'tooLarge'); parts.push(p); }
  return Buffer.concat(parts);
}

export async function body(req: Request, max = 4_000_000): Promise<any> {
  if (!sameSite(req)) throw new ApiError(403, 'origin');
  const text = (await raw(req, max)).toString('utf8');
  try { return JSON.parse(text); } catch { throw new ApiError(400, 'invalid'); }
}

// 跨伺服器限流：計數存在資料庫，識別值只存雜湊
export async function limitKey(name: string, key: string, max: number, seconds = 60) {
  const slot = Math.floor(Date.now() / 1000 / seconds), bucket = `${name}:${createHash('sha256').update(`${name}:${slot}:${key}`).digest('hex').slice(0, 32)}`;
  const sql = db();
  const [r] = await sql`insert into rate_limits (bucket, slot) values (${bucket}, ${slot * seconds}) on conflict (bucket, slot) do update set hits = rate_limits.hits + 1 returning hits`;
  if (r.hits === 1 && Math.random() < 0.02) await sql`delete from rate_limits where slot < ${Math.floor(Date.now() / 1000) - 86400}`;
  if (r.hits > max) throw new ApiError(429, 'rate');
}
// x-real-ip 由 worker/index.ts 用 Cloudflare 給的來源位址覆寫，訪客不能偽造
export const ipOf = (req: Request) => req.headers.get('x-real-ip') || req.headers.get('x-forwarded-for')?.split(',')[0].trim() || 'local';
// 一條 IPv6 線路會拿到整個 /64，用完整位址計數等於沒有限制
export function netOf(ip: string): string {
  if (!ip.includes(':')) return ip;
  const v4 = ip.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/i); if (v4) return v4[1];
  const [a, b] = ip.toLowerCase().split('%')[0].split('::'), head = a ? a.split(':') : [], tail = b ? b.split(':') : [];
  const all = b === undefined ? head : [...head, ...Array(Math.max(0, 8 - head.length - tail.length)).fill('0'), ...tail];
  return all.slice(0, 4).map(x => x.replace(/^0+(?=.)/, '')).join(':') + '::/64';
}
export const rateLimit = (req: Request, name: string, max: number, seconds = 60) => limitKey(name, netOf(ipOf(req)), max, seconds);
