import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type postgres from 'postgres';
import { startPg } from '../scripts/pg.mjs';
import { migrate } from '../scripts/migrate.mjs';
import * as C from '@/lib/campaigns';
import * as R from '@/lib/retention';
import * as S from '@/lib/signups';
import sharp from 'sharp';
import { db } from '@/lib/db';
import { netOf } from '@/lib/http';
import { logErr } from '@/lib/log';
import { roundTime } from '@/lib/drand';
import { cleanCampaign, cleanPage, cleanSignup, emailKey, isEmail } from '@/lib/validate';
import { verifyDraw } from '@/lib/verify';
import { workspaceOf } from '@/lib/workspace';
import { POST } from '@/app/api/e/[slug]/route';
import { prove } from './fixtures';
import { GET as image } from '@/app/api/e/[slug]/image/route';

const R1 = 1000000, SIG = '83ad29e4c409f9470fc2ef02f90214df49e02b441a1a241a82d622d9f608ef98fd8b11a029f1bee9d9e83b45088abe72';
let pg: ReturnType<typeof startPg>, sql: postgres.Sql, ws = '', ws2 = '';
beforeAll(async () => {
  pg = startPg(path.join(mkdtempSync(path.join(tmpdir(), 'ld-su-')), 'data'), 54393);
  Object.assign(process.env, { DATABASE_URL: pg.url, CAMPAIGNS_ENABLED: '1', APP_URL: 'http://localhost:5999', BETTER_AUTH_SECRET: 'test-secret-test-secret-test-secret' });
  await migrate(pg.url); sql = db();
  await sql.unsafe(`create or replace function app_now() returns timestamptz language sql as 'select to_timestamp(${(roundTime(R1) - 12000) / 1000})'`);
  for (const e of ['a@test.local', 'b@test.local']) { const id = await workspaceOf((await sql`insert into auth_users (name, email, "emailVerified") values ('', ${e}, true) returning id`)[0].id); if (ws) ws2 = id; else ws = id; }
});
afterAll(async () => { await sql?.end(); pg?.stop(); });
const before = () => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(roundTime(R1) - 12000); };
afterEach(() => { vi.useRealTimers(); });
beforeEach(async () => { await sql`delete from rate_limits`; C.beacon.future = async () => R1; C.beacon.get = async round => ({ round, signature: SIG }); C.beacon.cooldown = 0; });

const soon = () => new Date(Date.now() + 86400000).toISOString();
const pageIn = (o = {}) => cleanPage({ intro: '介紹', terms: '辦法', contact: 'help@brand.test', fields: [{ label: '地區', required: true }, { label: '備註' }], open: true, closesAt: soon(), retentionDays: 30, ...o });
const camp = async (entries: object[] = []) => C.createCampaign(ws, cleanCampaign({ title: '活動', organizer: '品牌', prizes: [{ name: '獎', qty: 1 }], entries }));
const opened = async (entries: object[] = []) => { const c = await camp(entries), { rev } = await S.savePage(c.id, ws, pageIn()); return { ...c, rev }; };
const one = (i: number | string, rev: number, o = {}) => cleanSignup({ name: `報名者${i}`, email: `p${i}@mail.test`, answers: ['台北', ''], consent: true, rev, ...o });
const list = async (id: string, ws: string) => (await S.listSignups(id, ws))!;
const err = (p: Promise<unknown>) => p.then(() => 'ok', (e: any) => e.code ?? e.message);

it('AC4：沒填主辦單位、辦法、聯絡方式或截止時間，不能開放報名', async () => {
  for (const [o, code] of [[{ terms: ' ' }, 'terms'], [{ contact: '' }, 'contact'], [{ contact: 'x' }, 'contact'], [{ closesAt: null }, 'closes'], [{ retentionDays: 91 }, 'retention']] as const) expect(() => pageIn(o)).toThrow(code);
  const c = await C.createCampaign(ws, cleanCampaign({ title: 'x', organizer: '', prizes: [{ name: '獎', qty: 1 }], entries: [] }));
  expect(await err(S.savePage(c.id, ws, pageIn()))).toBe('organizer');
  expect(await err(S.savePage((await camp()).id, ws, pageIn({ closesAt: '2020-01-01T00:00:00Z' })))).toBe('closes');
  expect(await S.entryPage(c.slug)).toBeNull(); // 沒開放過就看不到
});

it('活動頁設定：舊分頁不能把已關閉的報名又打開；改標題不影響；自己存過但沒收到回應可以接著存', async () => {
  const c = await camp(), at = soon(), a = pageIn({ closesAt: at }), shut = pageIn({ closesAt: at, open: false }), save = (p: any, seen: string, tried: any[] = []) => S.savePage(c.id, ws, p, { seen, tried });
  expect((await C.ownerCampaign(c.id, ws)).pageVer).toBe(c.pageVer);
  const one = await save(a, c.pageVer), two = await save(shut, one.ver);
  expect(await err(save(a, one.ver))).toBe('stale'); expect((await C.ownerCampaign(c.id, ws)).open).toBe(false); expect(await err(save(a, ''))).toBe('stale');
  await C.updateCampaign(c.id, ws, cleanCampaign({ title: '新標題', organizer: '品牌', prizes: [{ name: '獎', qty: 1 }], entries: [] }), 1); expect((await C.ownerCampaign(c.id, ws)).pageVer).toBe(two.ver);
  const b = pageIn({ closesAt: at, intro: 'B' }), d = pageIn({ closesAt: at, intro: 'D' }); await save(b, two.ver); // 回應遺失
  expect(await err(save(d, two.ver))).toBe('stale'); await save(d, two.ver, [b]); expect((await C.ownerCampaign(c.id, ws)).page.intro).toBe('D');
});

it('報名成功但回應沒送到：同一台裝置重送拿回同一個編號；只知道信箱或只有代碼都拿不到', async () => {
  const c = await opened(), k = crypto.randomUUID(), first = await S.signUp(c.slug, one('r', c.rev, { retry: k }));
  expect(await S.signUp(c.slug, one('r', c.rev, { retry: k }))).toEqual(first); expect((await S.listSignups(c.id, ws))!.length).toBe(1);
  for (const retry of [undefined, 'x', crypto.randomUUID()]) expect(await err(S.signUp(c.slug, one('r', c.rev, { retry })))).toBe('already');
  expect((await S.signUp(c.slug, one('other', c.rev, { retry: k }))).code).not.toBe(first.code); // 換另一個人報名是新的一筆
  await sql`update campaigns set closes_at = now() - interval '1 second' where id = ${c.id}`; expect(await S.signUp(c.slug, one('r', c.rev, { retry: k }))).toEqual(first); // 剛好截止也拿得回來
  expect(JSON.stringify(await sql`select * from signups where campaign_id = ${c.id}`)).not.toContain(k); // 資料庫只有雜湊
});

it('AC5：報名一次拿到編號；同一人的 Email 變形、過期、關閉、漏填、舊版內容都會擋', async () => {
  const c = await opened(), { code: no } = await S.signUp(c.slug, one('x', c.rev, { email: 'Amy.Lin+a@gmail.com' }));
  expect(no).toMatch(/^[a-z0-9]{8}$/);
  expect(emailKey('AMY.LIN@googlemail.com')).toBe('amylin@gmail.com'); expect(emailKey('a.b@x.com')).not.toBe(emailKey('ab@x.com'));
  expect(emailKey('a@münchen.de')).toBe(emailKey('a@xn--mnchen-3ya.de')); expect(emailKey('a@x.com.')).toBe('a@x.com'); expect(emailKey('a.@x.com')).not.toBe('a@x.com'); expect(['a@x.com', 'a@münchen.de', 'a@mailinator.com/x.com', 'a@x.com:80', 'a@x<y.com', 'a@x'].map(isEmail)).toEqual([true, true, false, false, false, false]);
  expect(await err(S.signUp(c.slug, one('y', c.rev, { email: 'amylin@gmail.com' })))).toBe('already');
  expect(await err(S.signUp(c.slug, one(1, c.rev, { answers: [''] })))).toBe('required');
  expect(await err(S.signUp(c.slug, one(1, c.rev - 1)))).toBe('pageChanged');
  expect(() => one(1, 1, { consent: false })).toThrow('consent');
  // 有人報名後，不能改問題、不能延長保存期限，但可以縮短
  expect(await err(S.savePage(c.id, ws, pageIn({ fields: [] })))).toBe('fieldsUsed');
  expect(await err(S.savePage(c.id, ws, pageIn({ retentionDays: 60 })))).toBe('retentionUsed');
  const { rev } = await S.savePage(c.id, ws, pageIn({ retentionDays: 7 }));
  await sql`update campaigns set closes_at = now() - interval '1 second' where id = ${c.id}`;
  expect(await err(S.signUp(c.slug, one(2, rev)))).toBe('closed');
  expect((await S.entryPage(c.slug))!.state).toBe('closed');
  const r = await S.savePage(c.id, ws, pageIn({ open: false, retentionDays: 7 }));
  expect(await err(S.signUp(c.slug, one(2, r.rev)))).toBe('closed');
});

it('同一個 Email 同時送出 20 次，只成功一次', async () => {
  const c = await opened(), r = await Promise.all(Array.from({ length: 20 }, () => err(S.signUp(c.slug, one('same', c.rev)))));
  expect(r.filter(x => x === 'ok').length).toBe(1); expect(r.filter(x => x === 'already').length).toBe(19);
});

it('報名和鎖定同時發生：拿到編號的人一定在名單裡，鎖定後不能再報名', async () => {
  const c = await opened([{ name: '匯入的人' }]);
  await S.signUp(c.slug, one('first', c.rev));
  before();
  const [res] = await Promise.all([Promise.all(Array.from({ length: 25 }, (_, i) => S.signUp(c.slug, one(i, c.rev)).catch(() => null))), new Promise(r => setTimeout(r, 15)).then(() => C.lockCampaign(c.id, ws, { version: 1, people: 1 }))]);
  const got = res.flatMap(x => (x ? [x.code] : [])), codes = (await sql`select code from participants where campaign_id = ${c.id} and code is not null`).map(x => x.code);
  expect(codes.length).toBe(got.length + 1); for (const x of got) expect(codes).toContain(x);
  expect(await err(S.signUp(c.slug, one('late', c.rev)))).toBe('closed');
  expect(await err(sql`insert into signups (campaign_id, code, name, email, email_key, page_rev) values (${c.id}, 'zzzzzzzz', 'x', 'x@x.x', 'x@x.x', 1)`)).not.toBe('ok');
});

it('報名編號可以查詢；公開資料沒有姓名、Email、答案；主辦方看得到得獎者聯絡方式；移除數公開', async () => {
  const c = await opened(), { code: no } = await S.signUp(c.slug, one('秘密', c.rev, { answers: ['秘密地址', ''] })), { code: extra } = await S.signUp(c.slug, one('刪', c.rev));
  const gone = (await list(c.id, ws)).find(x => x.code === extra)!;
  expect(await err(R.removeSignups(c.id, ws2, [gone.id]))).toBe('notFound'); expect(await err(S.listSignups(c.id, ws2))).toBe('notFound');
  await R.removeSignups(c.id, ws, [gone.id]);
  before(); await C.lockCampaign(c.id, ws, { version: 1, people: 0 });
  vi.setSystemTime(roundTime(R1) + 1000);
  try {
    const p = (await C.publicCampaign(c.slug))!, s = JSON.stringify(p);
    for (const x of ['報名者', 'mail.test', '秘密', no, 'help@brand']) expect(s, x).not.toContain(x);
    expect(p.excluded).toEqual({ removed: 1 }); expect(verifyDraw(p, 1).every(x => x.ok)).toBe(true);
    const o = await C.ownerCampaign(c.id, ws), h = o.draws[0].result![0].winners[0];
    expect(o.draws[0].contacts[h]).toEqual({ code: no, email: 'p秘密@mail.test', answers: ['秘密地址', ''] });
  } finally { vi.useRealTimers(); }
  expect(await err(R.removeSignups(c.id, ws, [gone.id]))).toBe('notFound');
});

it('API：跨站、機器人欄位、同一來源過多請求會擋；圖片只收真的圖片', async () => {
  const c = await opened(), P = { params: Promise.resolve({ slug: c.slug }) };
  const ready = Array.from({ length: 151 }, () => prove(c.slug)); // 先算好，送出時才會落在同一分鐘
  const send = (i: number, b = {}, h = {}) => POST(new Request('http://localhost:5999/api/e/x', { method: 'POST', headers: { host: 'localhost:5999', origin: 'http://localhost:5999', 'x-real-ip': '9.9.9.9', ...h }, body: JSON.stringify({ ...ready[i], name: 'n', email: `q${i}@mail.test`, answers: ['台北'], consent: true, rev: c.rev, ...b }) }), P);
  expect((await send(0, {}, { origin: 'https://evil.com' })).status).toBe(403);
  expect((await send(0, { website: 'spam' })).status).toBe(400);
  // 會場 100 人共用一個網路，一分鐘內都報得進去；大量送出還是會擋
  const codes = []; for (let i = 0; i < 151; i++) codes.push((await send(i)).status);
  expect(codes.slice(0, 100)).toEqual(Array(100).fill(201)); expect(codes.at(-1)).toBe(429);
  for (const bad of [Buffer.from('<svg onload=alert(1)>'), Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0])]) expect(await err(S.saveImage(c.id, ws, bad))).toBe('image');
  const photo = await sharp({ create: { width: 1600, height: 800, channels: 3, background: 'red' } }).jpeg().withExif({ IFD0: { Copyright: 'secret-gps' } }).toBuffer();
  await S.saveImage(c.id, ws, photo);
  const get = () => image(new Request('http://localhost:5999'), P), r = await get(), out = Buffer.from(await r.arrayBuffer());
  expect(r.headers.get('content-type')).toBe('image/jpeg'); expect((await sharp(out).metadata()).width).toBe(1600); expect(out.toString('latin1')).not.toContain('secret-gps');
  const d = await camp(); await S.saveImage(d.id, ws, photo);
  expect((await image(new Request('http://localhost:5999'), { params: Promise.resolve({ slug: d.slug }) })).status).toBe(404); // 還沒開放的草稿圖片不公開
  expect(await err(S.saveImage(c.id, ws2, null))).toBe('notFound');
});

const lockNow = async (id: string, people: number, version = 1) => { before(); await C.lockCampaign(id, ws, { version, people }); vi.setSystemTime(roundTime(R1) + 1000); };
const days = (n: number, from = Date.now()) => new Date(from + n * 86400000);

it('只知道姓名查不到活動頁報名的人；用編號可以；匯入的人照樣可以用名稱查', async () => {
  const c = await opened([{ name: '匯入者' }]), { code: no } = await S.signUp(c.slug, one('甲', c.rev)); await lockNow(c.id, 1);
  expect(await C.lookup(c.slug, '報名者甲')).toEqual({ state: 'code', won: false });
  expect((await C.lookup(c.slug, no.toUpperCase().replace(/^(.{4})/, '$1-'))).state).toBe('in'); expect((await C.lookup(c.slug, '匯入者')).state).toBe('in');
});

it('拿到編號的人不會因為和被排除的帳號同名就被拿掉', async () => {
  const c = await C.createCampaign(ws, cleanCampaign({ title: '活動', organizer: '品牌', prizes: [{ name: '獎', qty: 1 }], entries: [], rules: { block: ['報名者甲'], hosts: ['報名者甲'] } })), { rev } = await S.savePage(c.id, ws, pageIn());
  const { code: no } = await S.signUp(c.slug, one('甲', rev)); await lockNow(c.id, 0); expect((await C.lookup(c.slug, no)).state).toBe('in');
});

it('有人報名後不能換主辦單位；參加者同意的那一版內容有留存、不能改；只存名單不會讓填到一半的人失效', async () => {
  const c = await opened(), base = { title: '活動', organizer: '品牌', prizes: [{ name: '獎', qty: 1 }], entries: [{ name: 'x' }] };
  await S.signUp(c.slug, one('甲', c.rev));
  expect(await err(C.updateCampaign(c.id, ws, cleanCampaign({ ...base, organizer: '別家' }), 1))).toBe('organizerUsed');
  await C.updateCampaign(c.id, ws, cleanCampaign(base), 1); await S.signUp(c.slug, one('乙', c.rev)); // rev 沒變
  await C.updateCampaign(c.id, ws, cleanCampaign({ ...base, prizes: [{ name: '換掉', qty: 1 }] }), 2);
  expect(await err(S.signUp(c.slug, one('丙', c.rev)))).toBe('pageChanged');
  const [v] = await sql`select content from page_versions where campaign_id = ${c.id} and rev = ${c.rev}`;
  expect(v.content).toMatchObject({ organizer: '品牌', prizes: [{ name: '獎' }], page: { terms: '辦法' }, retentionDays: 30 });
  expect(await err(sql`update page_versions set content = '{}' where campaign_id = ${c.id}`)).not.toBe('ok');
});

it('等鎖的時候跨過截止時間，不能報名成功', async () => {
  const c = await opened(); let done: Promise<string>;
  await sql.begin(async tx => {
    await tx`update campaigns set closes_at = clock_timestamp() + interval '400 ms' where id = ${c.id}`;
    done = err(S.signUp(c.slug, one('late', c.rev))); await new Promise(r => setTimeout(r, 700));
  });
  expect(await done!).toBe('closed');
});

it('搶最後一個名額：剛好到上限，不會超收', async () => {
  const c = await opened(); await sql`insert into entries (campaign_id, seq, source, name) select ${c.id}, g, 'paste', 'n' || g from generate_series(0, 19997) g`;
  const r = await Promise.all(Array.from({ length: 8 }, (_, i) => err(S.signUp(c.slug, one(i, c.rev)))));
  expect(r.filter(x => x !== 'full').length).toBe(2);
});

it('AC12：開獎後到期自動刪除全部個資，公開頁仍可驗算；期限前不動', async () => {
  const c = await opened([{ name: '匯入的秘密' }]); await S.signUp(c.slug, one('秘密', c.rev)); await lockNow(c.id, 1);
  const p0 = (await C.publicCampaign(c.slug))!; expect(verifyDraw(p0, 1).every(x => x.ok)).toBe(true);
  const [{ locked_at }] = await sql`select locked_at from campaigns where id = ${c.id}`;
  await R.sweep({ id: c.id }, days(29.9, +locked_at)); expect((await list(c.id, ws)).length).toBe(1);
  expect(await R.sweep({ id: c.id }, days(30.1, +locked_at))).toMatchObject({ purged: 1 }); expect(await R.sweep({ id: c.id }, days(31, +locked_at))).toMatchObject({ purged: 0 });
  for (const t of ['signups', 'entries', 'page_versions', 'participants', 'draws', 'campaigns']) expect(JSON.stringify(await sql.unsafe(`select * from ${t} where ${t === 'campaigns' ? 'id' : 'campaign_id'} = '${c.id}'`)), t).not.toMatch(/秘密|mail\.test|help@brand|報\*/);
  const p = (await C.publicCampaign(c.slug))!; expect(verifyDraw(p, 1).every(x => x.ok)).toBe(true); expect(p.draws[0].result).toEqual(p0.draws[0].result);
  expect((await C.lookup(c.slug, '匯入的秘密')).state).toBe('expired'); expect(await S.entryPage(c.slug)).toBeNull();
  expect(await C.ownerCampaign(c.id, ws)).toMatchObject({ purged: true, deleteAt: null, socialUntil: null });
  expect(await err(C.redraw(c.id, ws, '獎', 1, '棄獎'))).toBe('purged');
  expect(await err(sql`update campaigns set purged_at = null where id = ${c.id}`)).toBe('P0001');
});

it('AC12：沒開獎的到期整個刪除；社群資料 30 天刪除，其他人保留，驗算仍通過', async () => {
  const a = await opened(); await S.signUp(a.slug, one('甲', a.rev)); const b = await camp([{ name: 'x' }]);
  await R.sweep({ id: a.id }, days(30)); expect(await S.entryPage(a.slug)).not.toBeNull(); expect(await R.sweep({ id: a.id }, days(32))).toMatchObject({ deleted: 1 });
  await R.sweep({ id: b.id }, days(89)); expect((await sql`select 1 from campaigns where id = ${b.id}`).length).toBe(1); await R.sweep({ id: b.id }, days(91)); expect((await sql`select 1 from campaigns where id = ${b.id}`).length).toBe(0);
  const mix = [{ source: 'youtube', id: 'UC-secret', name: 'YT觀眾' }, { source: 'youtube', name: '沒有代碼的YT' }, { name: '貼上的人' }];
  const c = await C.createCampaign(ws, cleanCampaign({ title: 'm', prizes: [{ name: '獎', qty: 3 }], entries: mix })); await lockNow(c.id, 3); await C.publicCampaign(c.slug);
  const at = new Date(+(await sql`select social_at from campaigns where id = ${c.id}`)[0].social_at);
  expect(await R.sweep({ id: c.id }, days(28.9, +at))).toMatchObject({ social: 0 }); expect(await R.sweep({ id: c.id }, days(29.1, +at))).toMatchObject({ social: 1, purged: 0 });
  const p = (await C.publicCampaign(c.slug))!; expect(verifyDraw(p, 1).every(x => x.ok)).toBe(true); expect(Object.keys(p.draws[0].labels!).length).toBe(1);
  expect((await C.lookup(c.slug, 'YT觀眾')).state).toBe('expired'); expect((await C.lookup(c.slug, '貼上的人')).state).toBe('in');
  expect(JSON.stringify([await sql`select * from participants where campaign_id = ${c.id}`, await sql`select * from entries where campaign_id = ${c.id}`])).not.toMatch(/YT|UC-secret/);
  // 過期的社群名單不能從舊分頁存回來
  expect(cleanCampaign({ title: 'm', prizes: [{ name: '獎', qty: 1 }], entries: mix, importedAt: days(-31).toISOString() }).entries.map(x => x.name)).toEqual(['貼上的人']);
});

it('AC12：主辦方手動刪除、參加者要求刪除單人、別的工作區不能刪', async () => {
  const d = await camp([{ name: 'x' }]); expect(await err(R.removeCampaign(d.id, ws2))).toBe('notFound'); expect(await R.removeCampaign(d.id, ws)).toBe('deleted');
  const c = await opened(); await S.signUp(c.slug, one('甲', c.rev)); await lockNow(c.id, 0);
  expect(await err(R.removeCampaign(c.id, ws))).toBe('pending'); await C.publicCampaign(c.slug);
  await R.removeSignups(c.id, ws, [(await list(c.id, ws))[0].id]);
  const p = (await C.publicCampaign(c.slug))!; expect(p.draws[0].labels).toBeNull(); expect(p.excluded).toEqual({}); expect(verifyDraw(p, 1).every(x => x.ok)).toBe(true);
  expect(JSON.stringify(await sql`select * from participants where campaign_id = ${c.id}`)).not.toContain('報名者');
  expect(await R.removeCampaign(c.id, ws)).toBe('purged');
});

it('IPv6 以 /64 計算來源；姓名去掉看不見的字元；批次移除；名單沒變不重送；截止後仍可改說明', async () => {
  expect(netOf('2001:db8:1:2:3:4:5:6')).toBe(netOf('2001:0db8:1:2::9')); expect(netOf('2001:db8:1:3::9')).not.toBe(netOf('2001:db8:1:2::9')); expect(netOf('::ffff:1.2.3.4')).toBe('1.2.3.4'); expect(netOf('1.2.3.4')).toBe('1.2.3.4');
  const c = await opened(); expect(() => cleanSignup({ name: '\u200b\u3164', email: 'a@b.co', consent: true, rev: 1 })).toThrow(); expect(cleanSignup({ name: '王\u202e小明', email: 'a@b.co', consent: true, rev: 1 }).name).toBe('王小明');
  for (const n of ['a', 'b', 'c']) await S.signUp(c.slug, one(n, c.rev));
  const l = await list(c.id, ws), seen = `3-${l[2].id}`; expect(await S.listSignups(c.id, ws, seen)).toBeNull();
  await R.removeSignups(c.id, ws, l.slice(0, 2).map(x => x.id)); expect((await S.listSignups(c.id, ws, seen))!.length).toBe(1);
  expect((await sql`select removed from campaigns where id = ${c.id}`)[0].removed).toBe(2);
  const past = new Date(Date.now() - 1000).toISOString(); await sql`update campaigns set closes_at = ${past} where id = ${c.id}`;
  expect(await err(S.savePage(c.id, ws, pageIn({ closesAt: past })))).toBe('ok'); expect(await err(S.savePage(c.id, ws, pageIn({ closesAt: new Date(Date.now() - 9000).toISOString() })))).toBe('closes');
  await lockNow(c.id, 0); expect(await err(S.saveImage(c.id, ws, null))).toBe('locked');
});

it('T6 審查：報名中的活動不會被當成閒置草稿刪掉；有人報名後不能清掉或一直延後截止時間', async () => {
  const far = days(200).toISOString(), c = await opened(); await S.savePage(c.id, ws, pageIn({ closesAt: far }));
  await R.sweep({ id: c.id }, days(150)); expect(await S.entryPage(c.slug)).not.toBeNull(); expect(await R.sweep({ id: c.id }, days(291))).toMatchObject({ deleted: 1 });
  const d = await opened(); await S.signUp(d.slug, one('甲', d.rev)); const [{ closes_at }] = await sql`select closes_at from campaigns where id = ${d.id}`;
  await S.savePage(d.id, ws, pageIn({ open: false, closesAt: null })); expect(+(await sql`select closes_at from campaigns where id = ${d.id}`)[0].closes_at).toBe(+closes_at);
  expect(await err(S.savePage(d.id, ws, pageIn({ closesAt: days(400).toISOString() })))).toBe('closesFar');
  expect(await err(S.savePage(d.id, ws, pageIn({ open: false, closesAt: days(-40).toISOString() })))).toBe('closes'); // 填成過去會馬上被刪
  const keep = await S.savePage(d.id, ws, pageIn({ open: false, closesAt: closes_at.toISOString() })); expect(keep.dates.deleteAt).toBe((await C.ownerCampaign(d.id, ws))!.deleteAt);
  expect(await R.sweep({ id: d.id }, days(31, +closes_at))).toMatchObject({ deleted: 1 });
});

it('T6 審查：排除帳號清單一起刪除；等待開獎時不能刪單人；清除失敗就不回傳過期資料；圖片處理途中鎖定會回報', async () => {
  const c = await C.createCampaign(ws, cleanCampaign({ title: 't', organizer: '品牌', prizes: [{ name: 'p', qty: 1 }], entries: [{ name: '甲' }], rules: { hosts: ['host-secret'], block: ['block-secret@x.test'] } })), { rev } = await S.savePage(c.id, ws, pageIn());
  await S.signUp(c.slug, one('乙', rev)); await lockNow(c.id, 1);
  const [f] = await list(c.id, ws); expect(await err(R.removeSignups(c.id, ws, [f.id]))).toBe('pending');
  // 到期時還沒結算：先結算再刪，抽獎結果仍完整
  const [{ locked_at }] = await sql`select locked_at from campaigns where id = ${c.id}`; await R.sweep({ id: c.id }, days(31, +locked_at)); const p = (await C.publicCampaign(c.slug))!; expect(p.draws[0].result).not.toBeNull(); expect(verifyDraw(p, 1).every(x => x.ok)).toBe(true);
  expect(JSON.stringify(await sql`select * from campaigns where id = ${c.id}`)).not.toMatch(/secret/); expect(p.draws[0].spec.rules).toMatchObject({ hosts: 1, block: 1 });
  expect(await err(sql`update campaigns set rules = rules || '{"dedupe":false}' where id = ${c.id}`)).toBe('P0001');
  const d = await camp([{ source: 'youtube', name: 'x' }]); await sql`update campaigns set social_at = ${days(-40)}, partial = '{youtube}' where id = ${d.id}`;
  await sql.unsafe(`create function boom() returns trigger language plpgsql as $$ begin raise exception 'boom'; end $$; create trigger boom before delete on entries for each row execute function boom()`);
  const log = vi.spyOn(console, 'error').mockImplementation(() => {}); expect(await err(C.ownerCampaign(d.id, ws))).toBe('server'); log.mockRestore();
  await sql.unsafe('drop trigger boom on entries; drop function boom()'); expect((await C.ownerCampaign(d.id, ws))!).toMatchObject({ entries: [], partial: [], socialUntil: null });
});

it('錯誤紀錄不含資料庫欄位內容', async () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {});
  await sql`select ${'secret@x.test'}::uuid`.catch(e => logErr('x', e)); expect(log).toHaveBeenCalled(); expect(JSON.stringify(log.mock.calls)).not.toContain('secret'); log.mockRestore();
});

it('AC15：大量並行請求：同一來源、換很多來源都有上限，計數存在資料庫、跨伺服器共用', async () => {
  process.env.YT_API_KEY = 'k'; vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ items: [] })));
  const { GET } = await import('@/app/api/youtube/route'), { POST } = await import('@/app/api/e/[slug]/route'), count = (r: Response[]): Record<string, number> => r.reduce((a: Record<string, number>, x) => ({ ...a, [x.status]: (a[x.status] ?? 0) + 1 }), {});
  const yt = (ip: string) => GET(new Request('https://draw.test/api/youtube?v=dQw4w9WgXcQ', { headers: { 'x-real-ip': ip, 'sec-fetch-site': 'same-origin', host: 'draw.test' } }));
  expect(count(await Promise.all(Array.from({ length: 40 }, () => yt('198.51.100.7'))))).toEqual({ 200: 5, 429: 35 });
  const many = count(await Promise.all(Array.from({ length: 250 }, (_, i) => yt(`203.0.${i >> 8}.${i & 255}`)))); expect(many[200]).toBe(175); expect(many[429]).toBe(75);
  const c = await opened(), ready = Array.from({ length: 200 }, () => prove(c.slug)), join = (i: number) => POST(new Request(`https://draw.test/api/e/${c.slug}`, { method: 'POST', headers: { origin: 'https://draw.test', host: 'draw.test', 'content-type': 'application/json', 'x-real-ip': '198.51.100.9' }, body: JSON.stringify({ ...ready[i], name: 'b' + i, email: `b${i}@x.test`, answers: ['台北', ''], consent: true, rev: c.rev }) }), { params: Promise.resolve({ slug: c.slug }) });
  const r = count(await Promise.all(Array.from({ length: 200 }, (_, i) => join(i)))); expect(r[429]).toBe(50); expect((await list(c.id, ws)).length).toBe(150);
  vi.unstubAllGlobals(); delete process.env.YT_API_KEY;
}, 60000);

