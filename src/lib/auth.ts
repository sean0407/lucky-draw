import 'server-only';
import { betterAuth } from 'better-auth';
import { magicLink } from 'better-auth/plugins/magic-link';
import { Pool } from 'pg';
import { dict, isLocale } from './i18n';
import { sendMail } from './mail';

export const LINK_MINUTES = 15;
export const googleEnabled = () => Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);
export function appUrl(): string {
  // 上線時漏設要直接看到錯誤，不能悄悄寄出 localhost 的連結
  if (!process.env.APP_URL && process.env.DEPLOYED) throw new Error('APP_URL missing');
  return process.env.APP_URL || 'http://localhost:5173';
}

function make() {
  if ((process.env.BETTER_AUTH_SECRET ?? '').length < 32) throw new Error('BETTER_AUTH_SECRET missing or shorter than 32 characters');
  const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 3, idleTimeoutMillis: 20000 });
  pool.on('error', e => console.error('auth db', e.message)); // 閒置連線斷掉時不讓整個程式停掉
  return betterAuth({
    database: pool,
    secret: process.env.BETTER_AUTH_SECRET, baseURL: appUrl(), basePath: '/api/auth',
    user: { modelName: 'auth_users' }, account: { modelName: 'auth_accounts' }, verification: { modelName: 'auth_verifications' },
    session: { modelName: 'auth_sessions', expiresIn: 60 * 60 * 24 * 30, disableSessionRefresh: true },
    advanced: { database: { generateId: 'uuid' }, ipAddress: { disableIpTracking: true } },
    rateLimit: { enabled: false }, // 用自己的跨伺服器限流，見 api/login 與 api/auth
    telemetry: { enabled: false },
    // 只拿來確認身分，不保存 Google 的權杖
    databaseHooks: { account: {
      create: { before: async a => ({ data: { ...a, accessToken: null, refreshToken: null, idToken: null } }) },
      update: { before: async a => ({ data: { ...a, accessToken: null, refreshToken: null, idToken: null } }) },
    } },
    socialProviders: googleEnabled() ? { google: { clientId: process.env.GOOGLE_CLIENT_ID!, clientSecret: process.env.GOOGLE_CLIENT_SECRET!, prompt: 'select_account' } } : {},
    plugins: [magicLink({
      expiresIn: LINK_MINUTES * 60, storeToken: 'hashed',
      // 連結先到我們自己的頁面，按下按鈕才登入：信箱的自動掃描會打開連結，不能因此用掉它。
      // 權杖放在 # 後面，不會送到伺服器紀錄。
      sendMagicLink: async ({ email, url, token, metadata }) => {
        const l = isLocale(String(metadata?.locale)) ? (metadata!.locale as 'en' | 'zh-TW') : 'zh-TW', t = dict(l);
        const next = new URL(url).searchParams.get('callbackURL') || `/${l}/campaigns`;
        await sendMail(email, t.mailSubject, t.mailBody(`${appUrl()}/${l}/login/verify#${new URLSearchParams({ token, email, next })}`, LINK_MINUTES));
      },
    })],
  });
}
const g = globalThis as unknown as { __auth?: ReturnType<typeof make> };
export const auth = () => (g.__auth ??= make());

// 登入後要回去的位置只能是站內、有語系開頭的路徑；正規化之後再檢查，避免 /en/..//evil.com 這類寫法
export function safeNext(v: unknown, fallback: string): string {
  if (typeof v !== 'string' || v.length > 300) return fallback;
  try {
    const u = new URL(v, 'http://x.test'), out = u.pathname + u.search;
    return u.origin === 'http://x.test' && v.startsWith('/') && /^\/(zh-TW|en)(?=[/?]|$)/.test(out) && !out.includes('//') && !out.includes('\\') ? out : fallback;
  } catch { return fallback; }
}
