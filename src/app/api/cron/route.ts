import { timingSafeEqual } from 'node:crypto';
import { route } from '@/lib/api';
import { ApiError, json } from '@/lib/http';
import { sweep } from '@/lib/retention';

export const maxDuration = 60;
// Vercel 排程每天呼叫一次，會帶上 CRON_SECRET
export const GET = (req: Request) => route(async () => {
  const want = Buffer.from(`Bearer ${process.env.CRON_SECRET ?? ''}`), got = Buffer.from(req.headers.get('authorization') ?? '');
  if ((process.env.CRON_SECRET ?? '').length < 16 || want.length !== got.length || !timingSafeEqual(want, got)) throw new ApiError(401, 'login');
  const n = await sweep();
  return json(n, n.failed || n.left ? 500 : 200);
});
