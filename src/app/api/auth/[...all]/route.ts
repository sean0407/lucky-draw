import { route } from '@/lib/api';
import { auth, safeNext } from '@/lib/auth';
import { ApiError, rateLimit, sameSite } from '@/lib/http';

// 只開放用得到的端點，其餘一律 404
// Email 連結的驗證不在這裡：只能走 api/login/verify，避免別的網站把人導進另一個帳號
const GETS = /^\/api\/auth\/callback\/google$/, POSTS = /^\/api\/auth\/(sign-in\/social|sign-out)$/;
const run = (req: Request, allow: RegExp) => route(async () => {
  if (!allow.test(new URL(req.url).pathname)) throw new ApiError(404, 'notFound');
  if (req.method === 'POST' && !sameSite(req)) throw new ApiError(403, 'origin');
  await rateLimit(req, 'auth', 30);
  // 轉址目標自己再檢查一次，只准站內路徑
  const q = new URL(req.url).searchParams, b = req.method === 'POST' ? await req.clone().json().catch(() => ({})) : {};
  for (const k of ['callbackURL', 'errorCallbackURL', 'newUserCallbackURL']) for (const v of [q.get(k), b?.[k]]) if (v != null && safeNext(v, '') !== v) throw new ApiError(403, 'origin');
  return auth().handler(req);
});
export const GET = (req: Request) => run(req, GETS);
export const POST = (req: Request) => run(req, POSTS);
