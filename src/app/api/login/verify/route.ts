import { route } from '@/lib/api';
import { auth } from '@/lib/auth';
import { db } from '@/lib/db';
import { ApiError, body, json, rateLimit } from '@/lib/http';

// 使用者在確認頁按下「登入」才會走到這裡。權杖放在 POST 內容，不進網址與存取紀錄。
export const POST = (req: Request) => route(async () => {
  const b = await body(req, 2000);
  await rateLimit(req, 'verify', 20);
  if (typeof b?.token !== 'string' || !/^[\w-]{16,128}$/.test(b.token)) throw new ApiError(400, 'link');
  const r = await auth().api.magicLinkVerify({ query: { token: b.token }, headers: new Headers({ host: req.headers.get('host') ?? '' }), asResponse: true }).catch(() => null);
  const j = r?.ok ? await r.json().catch(() => null) : null;
  if (!r || !j?.user) throw new ApiError(400, 'link');
  // 畫面上顯示的 Email 必須就是登入的帳號，否則作廢
  if (j.user.email !== String(b.email).toLowerCase()) { await db()`delete from auth_sessions where token = ${j.token}`; throw new ApiError(400, 'link'); }
  const res = json({ ok: true });
  for (const c of r.headers.getSetCookie()) res.headers.append('set-cookie', c);
  return res;
});
