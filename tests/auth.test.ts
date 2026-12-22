import { createServer } from 'node:http';
import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { startPg } from '../scripts/pg.mjs';
import { migrate } from '../scripts/migrate.mjs';
import { auth, safeNext } from '@/lib/auth';
import { db } from '@/lib/db';
import { POST as login } from '@/app/api/login/route';
import { POST as confirm } from '@/app/api/login/verify/route';
import * as one from '@/app/api/campaigns/[id]/route';
import { POST as create } from '@/app/api/campaigns/route';
import { POST as lock } from '@/app/api/campaigns/[id]/lock/route';
import { POST as redraw } from '@/app/api/campaigns/[id]/redraw/route';
import { PUT as page } from '@/app/api/campaigns/[id]/page/route';
import * as image from '@/app/api/campaigns/[id]/image/route';
import * as signups from '@/app/api/campaigns/[id]/signups/route';
import { listCampaigns } from '@/lib/campaigns';
import { workspaceOf } from '@/lib/workspace';
import { DELETE as account } from '@/app/api/account/route';
import { GET as cron } from '@/app/api/cron/route';
import { headerUser } from '@/lib/session';
import { GET, POST } from '@/app/api/auth/[...all]/route';

let jar = '';
vi.mock('next/headers', () => ({ headers: async () => new Headers({ cookie: jar }) }));
const URL0 = 'http://localhost:5999', dir = mkdtempSync(path.join(tmpdir(), 'ld-auth-')), SINK = 'http://localhost:5998', inbox: string[] = [];
const sink = createServer((q, s) => { const a: Buffer[] = []; q.on('data', x => a.push(x)); q.on('end', () => { inbox.push(Buffer.concat(a).toString()); s.end(); }); });
let pg: ReturnType<typeof startPg>;
beforeAll(async () => {
  pg = startPg(path.join(dir, 'data'), 54392);
  Object.assign(process.env, { DATABASE_URL: pg.url, CAMPAIGNS_ENABLED: '1', APP_URL: URL0, BETTER_AUTH_SECRET: 'test-only-7f3a9c1e5b8d2046aa91c37e60fd4b28', MAIL_SINK: SINK, GOOGLE_CLIENT_ID: 'gid', GOOGLE_CLIENT_SECRET: 'gsecret' });
  await migrate(pg.url); await new Promise<void>(r => sink.listen(5998, 'localhost', r));
});
afterAll(async () => { await db().end(); await (auth().options.database as any).end(); pg?.stop(); sink.close(); });
afterEach(async () => { vi.unstubAllGlobals(); await db()`delete from rate_limits`; });

const req = (p: string, o: RequestInit & { headers?: Record<string, string> } = {}) => new Request(URL0 + p, { ...o, headers: { host: 'localhost:5999', origin: URL0, 'content-type': 'application/json', ...o.headers } });
const ask = (b: object, h = {}) => login(req('/api/login', { method: 'POST', body: JSON.stringify(b), headers: h }));
const lastMail = () => JSON.parse(inbox.at(-1)!);
const linkOf = (m: { text: string }) => new URL(m.text.match(/http\S+/)![0]);
const cookies = (r: Response) => r.headers.getSetCookie().map(c => c.split(';')[0]).join('; ');
const session = (cookie: string) => auth().api.getSession({ headers: new Headers({ cookie }) });
const verify = (token: string, email: string, h = {}) => confirm(req('/api/login/verify', { method: 'POST', body: JSON.stringify({ token, email }), headers: h }));
const tokenOf = () => new URLSearchParams(linkOf(lastMail()).hash.slice(1)).get('token')!;

it('Email 連結：寄出、登入一次、不能重複使用、可以登出', async () => {
  expect((await ask({ email: ' Me@Example.test ', locale: 'en', next: '/en' })).status).toBe(200);
  const m = lastMail(), u = linkOf(m), q = new URLSearchParams(u.hash.slice(1)), token = q.get('token')!;
  expect(m.to).toBe('me@example.test'); expect(m.subject).toContain('sign-in');
  expect(u.pathname).toBe('/en/login/verify'); expect(u.search).toBe(''); expect(q.get('next')).toBe('/en');
  // 資料庫只有雜湊
  expect(JSON.stringify(await db()`select * from auth_verifications`)).not.toContain(token);
  expect(q.get('email')).toBe('me@example.test');
  const r = await verify(token, 'me@example.test'), c = cookies(r);
  expect(r.status).toBe(200);
  expect(r.headers.getSetCookie()[0]).toMatch(/HttpOnly/i);
  expect((await session(c))?.user.email).toBe('me@example.test');
  const again = await verify(token, 'me@example.test');
  expect(again.status).toBe(400); expect(await session(cookies(again))).toBeNull();
  expect((await POST(req('/api/auth/sign-out', { method: 'POST', body: '{}', headers: { cookie: c } }))).status).toBe(200);
  expect(await session(c)).toBeNull();
});

it('過期的連結不能登入', async () => {
  await ask({ email: 'late@example.test' });
  const token = tokenOf();
  await db()`update auth_verifications set "expiresAt" = now() - interval '1 second'`;
  const r = await verify(token, 'late@example.test');
  expect(r.status).toBe(400); expect(r.headers.getSetCookie()).toEqual([]);
});

it('別的網站不能把人導進另一個帳號：沒有 GET 登入、跨站 POST 會擋、畫面上的 Email 必須相符', async () => {
  await ask({ email: 'mallory@example.test' });
  const token = tokenOf();
  const g = await GET(req('/api/auth/magic-link/verify?' + new URLSearchParams({ token, callbackURL: '/en' })));
  expect(g.status).toBe(404); expect(g.headers.getSetCookie()).toEqual([]);
  expect((await verify(token, 'mallory@example.test', { origin: 'https://evil.com' })).status).toBe(403);
  const wrong = await verify(token, 'me@example.test');
  expect(wrong.status).toBe(400); expect(wrong.headers.getSetCookie()).toEqual([]);
  expect((await db()`select 1 from auth_sessions s join auth_users u on u.id = s."userId" where u.email = 'mallory@example.test'`).length).toBe(0);
});

it('寄信失敗時，紀錄裡沒有收件人與連結', async () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {});
  process.env.MAIL_SINK = 'http://localhost:1'; // 連不上
  try {
    expect((await ask({ email: 'secret-person@example.test' })).status).toBeGreaterThanOrEqual(500);
    expect(log.mock.calls.length).toBeGreaterThan(0);
    expect(log.mock.calls.map(c => c.map(String).join(' ')).join()).not.toMatch(/secret-person|token/);
  } finally { process.env.MAIL_SINK = SINK; log.mockRestore(); }
});

it('登入後只能回站內網址', async () => {
  for (const x of ['https://evil.com', '//evil.com', '/\\evil.com', '/\t/evil.com', 'javascript:alert(1)', '/en/..//evil.com', '/en/../..//evil.com', '/en/%2e%2e//evil.com', '/enx', '/api/login', '', null]) expect(safeNext(x, '/ok'), String(x)).toBe('/ok');
  expect(safeNext('/en/campaigns/1?a=b', '/ok')).toBe('/en/campaigns/1?a=b');
  await ask({ email: 'x@example.test', next: 'https://evil.com' });
  expect(linkOf(lastMail()).hash).not.toContain('evil');
  expect((await POST(req('/api/auth/sign-in/social', { method: 'POST', body: JSON.stringify({ provider: 'google', callbackURL: '//evil.com' }) }))).status).toBe(403);
});

it('跨站、壞 Email、沒開放的端點都會擋；登入信有來源與信箱兩層上限', async () => {
  expect((await ask({ email: 'a@b.co' }, { origin: 'https://evil.com' })).status).toBe(403);
  for (const email of ['', 'x', 'a b@c.d', 'a@b']) expect((await ask({ email })).status).toBe(400);
  expect((await POST(req('/api/auth/sign-in/social', { method: 'POST', body: '{"provider":"google"}', headers: { origin: 'https://evil.com' } }))).status).toBe(403);
  for (const p of ['get-session', 'list-sessions']) expect((await GET(req('/api/auth/' + p))).status).toBe(404);
  for (const p of ['sign-up/email', 'update-user', 'delete-user', 'sign-in/magic-link']) expect((await POST(req('/api/auth/' + p, { method: 'POST', body: '{}' }))).status).toBe(404);
  await db()`delete from rate_limits`;
  const hit = async (n: number, ip: string, email = (_: number) => 'victim@example.test') => { const r = []; for (let i = 0; i < n; i++) { await db()`delete from rate_limits where bucket like 'login:%'`; r.push((await ask({ email: email(i) }, { 'x-real-ip': ip })).status); } return r; };
  expect(await hit(6, '10.0.0.1')).toEqual([200, 200, 200, 200, 200, 429]);
  expect(await hit(1, '10.0.0.2')).toEqual([200]); // 別人用完額度，本人仍然收得到
  await db()`delete from rate_limits`;
  const all = []; for (let i = 0; i < 21; i++) all.push(...(await hit(1, `10.1.0.${i}`, () => `bomb+${i}@gmail.com`)));
  expect(all.at(-2)).toBe(200); expect(all.at(-1)).toBe(429);
});

// 模擬 Google 的回應；真的 Google 帳號要等憑證建立後另外驗證
it('Google（模擬）：登入後同一個 Email 併到同一個帳號，不保存權杖；state 不對會被擋', async () => {
  const jwt = (o: object) => [{ alg: 'none' }, o].map(x => Buffer.from(JSON.stringify(x)).toString('base64url')).join('.') + '.x';
  const claims = { iss: 'https://accounts.google.com', aud: 'gid', sub: 'g-1', email: 'me@example.test', email_verified: true, name: 'Me', exp: Math.floor(Date.now() / 1000) + 600, iat: Math.floor(Date.now() / 1000) };
  const real = fetch;
  vi.stubGlobal('fetch', async (u: any, o: any) => String(u?.url ?? u).startsWith('https://oauth2.googleapis.com/token') ? Response.json({ access_token: 'AT-secret', refresh_token: 'RT-secret', id_token: jwt(claims), token_type: 'Bearer', expires_in: 3600 }) : real(u, o));
  const start = await POST(req('/api/auth/sign-in/social', { method: 'POST', body: JSON.stringify({ provider: 'google', callbackURL: '/en' }) }));
  const to = new URL((await start.json()).url), state = to.searchParams.get('state')!;
  expect(to.origin).toBe('https://accounts.google.com');
  expect(to.searchParams.get('redirect_uri')).toBe(URL0 + '/api/auth/callback/google');
  const noCookie = await GET(req(`/api/auth/callback/google?code=c&state=${state}`));
  expect(await session(cookies(noCookie))).toBeNull();
  const start2 = await POST(req('/api/auth/sign-in/social', { method: 'POST', body: JSON.stringify({ provider: 'google', callbackURL: '/en' }) }));
  const state2 = new URL((await start2.json()).url).searchParams.get('state')!;
  const r = await GET(req(`/api/auth/callback/google?code=c&state=${state2}`, { headers: { cookie: cookies(start2) } }));
  expect(r.headers.get('location')).toMatch(/\/en$/);
  expect((await session(cookies(r)))?.user.email).toBe('me@example.test');
  expect((await db()`select 1 from auth_users where email = 'me@example.test'`).length).toBe(1);
  expect(JSON.stringify(await db()`select * from auth_accounts`)).not.toMatch(/AT-secret|RT-secret|eyJ/);
});

it('AC3：用另一個帳號的真實登入直接打每個 API，都拿不到也改不了', async () => {
  const signIn = async (email: string) => { await ask({ email }); return cookies(await verify(tokenOf(), email)); };
  const a = await signIn('a@example.test'), b = await signIn('b@example.test'), camp = { as: 'a@example.test', title: 'A 的抽獎', prizes: [{ name: '獎', qty: 1 }], entries: [{ name: '甲' }] };
  const r = (m: string, x?: object) => req('/api/campaigns/x', { method: m, ...(x && { body: JSON.stringify(x) }) });
  jar = a; const { id } = await (await create(r('POST', camp))).json(), P = { params: Promise.resolve({ id }) };
  expect((await one.GET(r('GET'), P)).status).toBe(200);
  const pg = { terms: 'x', contact: '', open: false, retentionDays: 30, fields: [] };
  const all = () => Promise.all([one.GET(r('GET'), P), one.PUT(r('PUT', { ...camp, version: 1 }), P), one.DELETE(r('DELETE'), P), image.GET(r('GET'), P), lock(r('POST', { version: 1, people: 1 }), P), redraw(r('POST', { prize: '獎', qty: 1, reason: '棄獎' }), P), page(r('PUT', pg), P), image.PUT(r('PUT', {}), P), image.DELETE(r('DELETE'), P), signups.GET(r('GET'), P), signups.DELETE(r('DELETE', { id }), P)]).then(x => x.map(y => y.status));
  jar = b; expect((await create(r('POST', camp))).status).toBe(409); // 畫面顯示的是 A，實際登入的是 B
  expect(await all()).toEqual(Array(11).fill(404)); expect(await listCampaigns(await workspaceOf((await session(b))!.user.id))).toEqual([]);
  jar = ''; expect(await all()).toEqual(Array(11).fill(401));
});

it('登入服務故障時，頁首當作沒登入，不會讓整站出錯', async () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {}), old = (globalThis as any).__auth;
  (globalThis as any).__auth = { api: { getSession: async () => { throw new Error('db down'); } } };
  try { expect(await headerUser()).toBeNull(); } finally { (globalThis as any).__auth = old; log.mockRestore(); }
});

it('AC12：刪除帳號要輸入自己的 Email；刪除後登入失效，信箱與登入資料都不留', async () => {
  await ask({ email: 'bye@example.test' }); jar = cookies(await verify(tokenOf(), 'bye@example.test'));
  await ask({ email: 'bye@example.test' }); // 還有一封沒用掉的登入信
  const del = (email: string) => account(req('/api/account', { method: 'DELETE', body: JSON.stringify({ email }) }));
  await create(req('/api/campaigns', { method: 'POST', body: JSON.stringify({ as: 'bye@example.test', title: 'x', prizes: [{ name: 'p', qty: 1 }], entries: [{ name: '甲' }] }) }));
  expect((await del('me@example.test')).status).toBe(400);
  expect((await del('Bye@example.test')).status).toBe(200);
  expect(await session(jar)).toBeNull();
  for (const t of ['auth_users', 'auth_sessions', 'auth_accounts', 'auth_verifications']) expect(JSON.stringify(await db().unsafe(`select * from ${t}`)), t).not.toContain('bye@example.test');
  jar = '';
});

it('排程網址沒有正確密鑰不能呼叫', async () => {
  const hit = (h = {}) => cron(req('/api/cron', { headers: h })).then(x => x.status);
  delete process.env.CRON_SECRET; expect(await hit({ authorization: 'Bearer ' })).toBe(401);
  process.env.CRON_SECRET = 'cron-secret-for-tests-only'; expect(await hit()).toBe(401); expect(await hit({ authorization: 'Bearer nope' })).toBe(401);
  expect(await hit({ authorization: 'Bearer cron-secret-for-tests-only' })).toBe(200);
});
