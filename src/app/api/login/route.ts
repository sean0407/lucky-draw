import { route } from '@/lib/api';
import { auth, safeNext } from '@/lib/auth';
import { ApiError, body, ipOf, json, limitKey, rateLimit } from '@/lib/http';
import { isLocale } from '@/lib/i18n';
import { mailEnabled } from '@/lib/mail';
import { emailKey } from '@/lib/validate';

export const POST = (req: Request) => route(async () => {
  const b = await body(req, 2000), email = String(b?.email ?? '').trim().toLowerCase();
  if (!mailEnabled()) throw new ApiError(503, 'mailOff');
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new ApiError(400, 'email');
  const locale = isLocale(b?.locale) ? b.locale : 'zh-TW';
  await rateLimit(req, 'login', 5);
  // 同一來源對同一信箱每小時 5 封；同一信箱（含 + 與點的變形）總共 20 封，避免被轟炸，也不會輕易被別人鎖住
  await limitKey('login-from', `${ipOf(req)} ${emailKey(email)}`, 5, 3600);
  await limitKey('login-to', emailKey(email), 20, 3600);
  try { await auth().api.signInMagicLink({ body: { email, callbackURL: safeNext(b?.next, `/${locale}/campaigns`), metadata: { locale } }, headers: req.headers }); }
  catch (e: any) { console.error('login mail failed', e?.code, e?.responseCode); // 不記錄收件人
    throw new ApiError(502, 'mailFail'); }
  return json({ ok: true });
});
