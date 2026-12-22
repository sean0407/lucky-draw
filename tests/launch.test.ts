import { trusted } from '../worker/headers';
import { secretNames } from '../scripts/secrets.mjs';
import { crc32 } from 'node:zlib';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type postgres from 'postgres';
import sharp from 'sharp';
import { startPg } from '../scripts/pg.mjs';
import { migrate } from '../scripts/migrate.mjs';
import * as B from '@/lib/brand';
import * as C from '@/lib/campaigns';
import { contrast, theme } from '@/lib/color';
import { db } from '@/lib/db';
import { disposable } from '@/lib/disposable';
import { roundTime } from '@/lib/drand';
import { cleanJpeg, cleanPng } from '@/lib/image';
import { planOf } from '@/lib/plan';
import { solve, solved } from '@/lib/pow';
import * as R from '@/lib/retention';
import * as S from '@/lib/signups';
import * as T from '@/lib/stats';
import { cleanCampaign, cleanPage, cleanSignup } from '@/lib/validate';
import { verifyDraw } from '@/lib/verify';
import { workspaceOf } from '@/lib/workspace';
import { POST as join } from '@/app/api/e/[slug]/route';
import { POST as hit } from '@/app/api/e/[slug]/hit/route';
import { prove } from './fixtures';

const R1 = 1000000, SIG = '83ad29e4c409f9470fc2ef02f90214df49e02b441a1a241a82d622d9f608ef98fd8b11a029f1bee9d9e83b45088abe72';
let pg: ReturnType<typeof startPg>, sql: postgres.Sql, ws = '', ws2 = '';
beforeAll(async () => {
  pg = startPg(path.join(mkdtempSync(path.join(tmpdir(), 'ld-la-')), 'data'), 54396);
  Object.assign(process.env, { DATABASE_URL: pg.url, CAMPAIGNS_ENABLED: '1', APP_URL: 'http://localhost:5999', BETTER_AUTH_SECRET: 'test-secret-test-secret-test-secret' });
  await migrate(pg.url); sql = db();
  await sql.unsafe(`create or replace function app_now() returns timestamptz language sql as 'select to_timestamp(${(roundTime(R1) - 12000) / 1000})'`);
  for (const e of ['a@test.local', 'b@test.local']) { const id = await workspaceOf((await sql`insert into auth_users (name, email, "emailVerified") values ('', ${e}, true) returning id`)[0].id); if (ws) ws2 = id; else ws = id; }
});
afterAll(async () => { await sql?.end(); pg?.stop(); });
beforeEach(async () => { await sql`delete from rate_limits`; await sql`delete from campaigns where status = 'draft'`; C.beacon.future = async () => R1; C.beacon.get = async round => ({ round, signature: SIG }); C.beacon.cooldown = 0; });
afterEach(() => { vi.useRealTimers(); });

const err = (p: Promise<unknown>) => p.then(() => 'ok', (e: any) => e.code ?? e.message);
const pageIn = (o = {}) => cleanPage({ intro: '', terms: '辦法', contact: 'help@brand.test', fields: [], open: true, closesAt: new Date(Date.now() + 86400000).toISOString(), retentionDays: 30, ...o });
const make = () => C.createCampaign(ws, cleanCampaign({ title: '活動', organizer: '品牌', prizes: [{ name: '獎', qty: 1 }], entries: [] }));
const opened = async (o = {}) => { const c = await make(), { rev } = await S.savePage(c.id, ws, pageIn(o)); return { ...c, rev }; };
const one = (i: number | string, rev: number, o = {}) => cleanSignup({ name: `報名者${i}`, email: `p${i}@mail.test`, answers: [], consent: true, rev, ...o });
const drawn = async (id: string) => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(roundTime(R1) - 12000); await C.lockCampaign(id, ws, { version: 1, people: 0 }); vi.setSystemTime(roundTime(R1) + 1000); };

it('邀請加碼：每帶來一人多一次機會，有上限；公開頁寫明規則，而且驗算通過', async () => {
  const c = await opened({ invite: 2 }), a = await S.signUp(c.slug, one('a', c.rev));
  expect(a.share).not.toBe(a.code);
  for (let i = 0; i < 4; i++) await S.signUp(c.slug, one(i, c.rev, { ref: a.share }));
  await S.signUp(c.slug, one('z', c.rev, { ref: 'zzzzzzzz' })); // 不存在的邀請代碼不影響報名
  await S.signUp(c.slug, one('y', c.rev, { ref: a.code })); // 報名編號不能當邀請代碼
  expect((await S.listSignups(c.id, ws))!.map(x => [x.name, x.invited]).filter(x => x[1])).toEqual([['報名者a', 4]]);
  await drawn(c.id);
  const p = (await C.publicCampaign(c.slug))!;
  expect(p.draws[0].spec.rules).toMatchObject({ invite: 2 });
  expect(p.tickets.map(t => t.w).sort()).toEqual([1, 1, 1, 1, 1, 1, 3]);
  expect(verifyDraw(p, 1).every(x => x.ok)).toBe(true);
  expect(JSON.stringify(p)).not.toContain(a.share);
});

it('邀請加碼：移除假報名後，加碼跟著扣回；沒開放時不加碼、也不寫進規則', async () => {
  const c = await opened({ invite: 5 }), a = await S.signUp(c.slug, one('a', c.rev));
  await S.signUp(c.slug, one('fake', c.rev, { ref: a.share }));
  await R.removeSignups(c.id, ws, (await S.listSignups(c.id, ws))!.filter(x => x.name === '報名者fake').map(x => x.id));
  const z = await opened({ invite: 2 }); await S.signUp(z.slug, one('q', z.rev)); await R.removeSignups(z.id, ws, (await S.listSignups(z.id, ws))!.map(x => x.id)); expect(await err(S.savePage(z.id, ws, pageIn({ invite: 5 })))).toBe('inviteUsed'); // 全部移除後也不能改規則
  await drawn(c.id); expect((await C.publicCampaign(c.slug))!.tickets.map(t => t.w)).toEqual([1]);
  vi.useRealTimers();
  const d = await opened(), b = await S.signUp(d.slug, one('b', d.rev)); await S.signUp(d.slug, one('c', d.rev, { ref: b.share }));
  expect((await sql`select count(ref)::int as n from signups where campaign_id = ${d.id}`)[0].n).toBe(0);
  await drawn(d.id); const p = (await C.publicCampaign(d.slug))!; expect(p.tickets.map(t => t.w)).toEqual([1, 1]); expect(p.draws[0].spec.rules).not.toHaveProperty('invite');
});

it('邀請代碼只在同一個活動有效；有人報名後不能改加碼規則；不合理的次數與連結會擋', async () => {
  const c = await opened({ invite: 3 }), d = await opened({ invite: 3 }), a = await S.signUp(c.slug, one('a', c.rev));
  await S.signUp(d.slug, one('b', d.rev, { ref: a.share })); expect((await sql`select ref from signups where campaign_id = ${d.id}`)[0].ref).toBeNull();
  expect(await err(S.savePage(c.id, ws, pageIn({ invite: 0 })))).toBe('inviteUsed'); expect(await err(S.savePage(c.id, ws, pageIn({ invite: 3 })))).toBe('ok');
  for (const x of [-1, 11, 1.5]) expect(() => pageIn({ invite: x })).toThrow('invalid');
  for (const url of ['javascript:alert(1)', 'http://x.test', 'https://user@evil.test', 'x']) expect(() => pageIn({ links: [{ id: 'aaaaaaaa', label: '官網', url }] }), url).toThrow('links');
  expect(() => pageIn({ links: [{ id: 'aaaaaaaa', label: '', url: 'https://x.test' }] })).toThrow('links');
  expect(pageIn({ links: [{ id: 'aaaaaaaa', label: '官網', url: 'https://x.test' }, { label: '', url: '' }] }).page.links).toEqual([{ id: 'aaaaaaaa', label: '官網', url: 'https://x.test/' }]);
});

it('防灌水：沒算題目、答案重複用、別的活動的題目、過期、竄改都不能報名；拋棄式信箱會擋', async () => {
  const c = await opened(), d = await opened();
  const send = async (proof: object, email = 'a@mail.test') => { const r = await join(new Request('http://localhost:5999/api/e/x', { method: 'POST', headers: { host: 'localhost:5999', origin: 'http://localhost:5999', 'x-real-ip': '9.9.9.9' }, body: JSON.stringify({ name: 'n', email, answers: [], consent: true, rev: c.rev, ...proof }) }), { params: Promise.resolve({ slug: c.slug }) }); return [r.status, (await r.json()).error]; };
  const ok = prove(c.slug);
  expect(await send({})).toEqual([400, 'proof']);
  expect(await send(prove(d.slug))).toEqual([400, 'proof']);
  expect(await send(prove(c.slug, Date.now() - 2 * 3600000))).toEqual([400, 'proof']);
  expect(await send({ ...ok, challenge: ok.challenge.replace(/\.(\d+)\./, (_, x) => `.${+x + 9999}.`) })).toEqual([400, 'proof']);
  expect((await send(ok))[0]).toBe(201); expect(await send(ok, 'b@mail.test')).toEqual([400, 'proof']);
  expect(await send(prove(c.slug), 'x@mailinator.com')).toEqual([400, 'disposable']);
  expect(['a@sub.mailinator.com', 'a@mailinator.com.', 'a@ＭＡＩＬＩＮＡＴＯＲ.com', 'a@GMAIL.com', 'a@mail-inator-shop.com'].map(disposable)).toEqual([true, true, true, false, false]);
  expect(solved('abc', await solve('abc'))).toBe(true);
});

it('成效統計：只有次數，來源名稱會清理、不會無限長大；別人看不到', async () => {
  const c = await opened({ links: [{ id: 'aaaaaaaa', label: '官網', url: 'https://x.test' }, { id: 'bbbbbbbb', label: 'IG', url: 'https://i.test' }] });
  // 自由填寫的來源可能是姓名或電話，一律歸到 other，不會原樣存下來
  for (const s of ['LINE', 'line', '', '<script>', 'wang-xiaoming', '0912-345-678', '__proto__']) await T.hit(c.slug, 'view', s);
  for (const k of ['bbbbbbbb', 'cccccccc', '0', '__proto__']) await T.hit(c.slug, 'click', k);
  await S.signUp(c.slug, one('a', c.rev), 'line');
  const n = async (k: string, key: string) => (await T.statsOf(c.id, ws)).filter(x => x.kind === k && x.key === key).reduce((a, x) => a + x.n, 0);
  expect([await n('view', 'line'), await n('view', 'direct'), await n('view', 'other'), await n('click', 'bbbbbbbb'), await n('signup', 'line'), (await T.statsOf(c.id, ws)).length]).toEqual([2, 1, 4, 1, 1, 5]);
  // 刪掉前面的連結，後面那個的點擊數不變
  await S.savePage(c.id, ws, pageIn({ links: [{ id: 'bbbbbbbb', label: 'IG', url: 'https://i.test' }] })); await T.hit(c.slug, 'click', 'bbbbbbbb'); expect(await n('click', 'bbbbbbbb')).toBe(2);
  await sql`update campaigns set closes_at = now() - interval '1 second' where id = ${c.id}`; await T.hit(c.slug, 'view', 'line'); expect(await n('view', 'line')).toBe(2); // 截止後不再計數
  expect(await err(T.statsOf(c.id, ws2))).toBe('notFound');
  const res = await hit(new Request('http://localhost:5999/x', { method: 'POST', headers: { host: 'localhost:5999', origin: 'http://localhost:5999', 'x-real-ip': '9.9.9.9' }, body: '{"kind":"view","key":"qr"}' }), { params: Promise.resolve({ slug: 'nonono0000' }) }); expect(res.status).toBe(200); // 活動不存在也不透露
});

it('品牌：顏色與標誌；只收真的圖片；公開頁拿得到；不影響別的帳號', async () => {
  expect(await err(B.saveColor(ws, 'red;}'))).toBe('invalid'); expect((await B.saveColor(ws, '#ffee00')).color).toBe('#ffee00');
  expect(await err(B.saveLogo(ws, Buffer.from('<svg onload=alert(1)>')))).toBe('image');
  const big = await sharp({ create: { width: 200, height: 200, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } }).png().toBuffer();
  const b = await B.saveLogo(ws, big); expect(b.logo).toBeGreaterThan(0);
  const c = await opened(), m = await sharp((await B.logoOf(c.slug))!).metadata(); expect([m.format, m.height, m.hasAlpha]).toEqual(['png', 200, true]);
  expect((await S.entryPage(c.slug))!.brand).toEqual(b); expect(await B.brandOf(ws2)).toEqual({ color: null, logo: 0 });
  expect(JSON.stringify(await S.entryPage(c.slug))).not.toContain(ws);
  expect((await B.saveLogo(ws, null)).logo).toBe(0); expect(await B.logoOf(c.slug)).toBeNull();
  for (const x of ['#ffffff', '#ffee00', '#00ff88', '#000000', '#8899aa', '#c2102d']) { const t = theme(x); for (const v of [contrast(t.fill, '#ffffff'), contrast(t.stage, '#ffffff'), contrast(t.deep, '#ffffff'), contrast(t.textLight, '#ffffff'), contrast(t.textDark, '#1e191b')]) expect(v, x).toBeGreaterThanOrEqual(4.5); }
});

it('兌獎進度：只有主辦方能改、只能改現任得獎者；不會公開；刪除個資時一起刪', async () => {
  const c = await opened(); for (const i of [1, 2, 3]) await S.signUp(c.slug, one(i, c.rev)); await drawn(c.id);
  await C.publicCampaign(c.slug); const o = await C.ownerCampaign(c.id, ws), h = o.draws[0].result![0].winners[0], other = o.draws[0].spec && (await C.publicCampaign(c.slug))!.tickets.find(t => t.h !== h)!.h;
  expect(await err(C.setHandling(c.id, ws2, '獎', h, 'sent'))).toBe('notFound'); expect(await err(C.setHandling(c.id, ws, '獎', other, 'sent'))).toBe('replaceStale'); expect(await err(C.setHandling(c.id, ws, '獎', h, 'x'))).toBe('replaceStale');
  await C.setHandling(c.id, ws, '獎', h, 'contacted'); await C.setHandling(c.id, ws, '獎', h, 'sent'); expect(Object.values((await C.ownerCampaign(c.id, ws)).handling)).toEqual(['sent']);
  expect(JSON.stringify(await C.publicCampaign(c.slug))).not.toContain('"sent"');
  await sql.begin(tx => R.purge(tx as any, c.id)); expect((await sql`select count(*)::int as n from winner_status where campaign_id = ${c.id}`)[0].n).toBe(0);
  expect(await err(C.setHandling(c.id, ws, '獎', h, 'sent'))).toBe('purged');
});

it('兌獎進度：只刪除一位得獎者的個資時也一起刪，而且不能再寫回；和刪除同時送出也不會留下', async () => {
  for (const race of [false, true]) {
    vi.useRealTimers(); const c = await opened(); for (const i of [1, 2]) await S.signUp(c.slug, one(i, c.rev)); await drawn(c.id); await C.publicCampaign(c.slug);
    const o = await C.ownerCampaign(c.id, ws), h = o.draws[0].result![0].winners[0], id = (await S.listSignups(c.id, ws))!.find(x => x.code === o.draws[0].contacts[h].code)!.id;
    await C.setHandling(c.id, ws, '獎', h, 'contacted');
    if (race) await Promise.all([R.removeSignups(c.id, ws, [id]), ...Array.from({ length: 4 }, () => err(C.setHandling(c.id, ws, '獎', h, 'sent')))]); else await R.removeSignups(c.id, ws, [id]);
    expect((await sql`select count(*)::int as n from winner_status where campaign_id = ${c.id}`)[0].n).toBe(0); expect(await err(C.setHandling(c.id, ws, '獎', h, 'sent'))).toBe('purged');
  }
});

it('兌獎進度：換人之後，舊得獎者的進度不再回傳', async () => {
  const c = await opened(); for (const i of [1, 2, 3]) await S.signUp(c.slug, one(i, c.rev)); await drawn(c.id); await C.publicCampaign(c.slug);
  const h = (await C.ownerCampaign(c.id, ws)).draws[0].result![0].winners[0]; await C.setHandling(c.id, ws, '獎', h, 'contacted');
  await sql`update winner_status set h = ${(await C.publicCampaign(c.slug))!.tickets.find(t => t.h !== h)!.h} where campaign_id = ${c.id}`; // 不是現任得獎者的紀錄
  expect((await C.ownerCampaign(c.id, ws)).handling).toEqual({});
});

it('圖片：只留影像資料；夾帶內容、尺寸過大、截斷、壞掉的檢查碼都會處理', async () => {
  const make = (w: number, h: number) => sharp({ create: { width: w, height: h, channels: 3, background: 'red' } });
  for (const progressive of [false, true]) {
    const j = await make(800, 600).jpeg({ progressive }).withExif({ IFD0: { Copyright: 'secret-gps' } }).toBuffer(), out = cleanJpeg(Buffer.concat([j, Buffer.from('<script>tail</script>')]), 1600), m = await sharp(out).metadata();
    expect([m.format, m.width, m.height, m.exif]).toEqual(['jpeg', 800, 600, undefined]); expect(out.toString('latin1')).not.toMatch(/secret-gps|script/); expect((await sharp(out).raw().toBuffer()).equals(await sharp(j).raw().toBuffer())).toBe(true);
    expect(() => cleanJpeg(j.subarray(0, j.length - 2), 1600)).toThrow('image'); expect(() => cleanJpeg(j, 799)).toThrow('image');
  }
  const p = await make(300, 100).png().withMetadata({ density: 72 }).toBuffer(), q = cleanPng(Buffer.concat([p, Buffer.from('tail')]), 480, 240); expect((await sharp(q).metadata()).width).toBe(300); expect(q.toString('latin1')).not.toMatch(/tail|pHYs|eXIf/);
  // 夾在 JFIF 區段的縮圖、IEND 的內容、空的影像資料
  const j = await make(20, 20).jpeg().toBuffer(), extra = Buffer.from('hidden-data');
  const jfif = Buffer.concat([Buffer.from([0xff, 0xe0, 0, 16 + extra.length]), Buffer.from('JFIF\0'), Buffer.from([1, 1, 0, 0, 1, 0, 1, 1, 1]), extra]), slim = cleanJpeg(Buffer.concat([j.subarray(0, 2), jfif, j.subarray(2)]), 1600);
  expect(slim.toString('latin1')).toContain('JFIF'); expect(slim.toString('latin1')).not.toContain('hidden-data'); expect((await sharp(slim).metadata()).width).toBe(20);
  const chunk = (t: string, d: Buffer) => { const x = Buffer.concat([Buffer.from(t), d]), n = Buffer.alloc(4), k = Buffer.alloc(4); n.writeUInt32BE(d.length); k.writeUInt32BE(crc32(x)); return Buffer.concat([n, x, k]); }, body = p.subarray(0, p.length - 12);
  expect(() => cleanPng(Buffer.concat([body, chunk('IEND', extra)]), 480, 240)).toThrow('image'); expect(() => cleanPng(Buffer.concat([p.subarray(0, 33), chunk('IDAT', Buffer.alloc(0)), chunk('IEND', Buffer.alloc(0))]), 480, 240)).toThrow('image');
  const broken = Buffer.from(p); broken[broken.length - 20] ^= 1; for (const x of [broken, p.subarray(0, 40), Buffer.alloc(0), Buffer.from('GIF89a')]) expect(() => cleanPng(x, 480, 240)).toThrow('image'); expect(() => cleanPng(p, 299, 240)).toThrow('image');
});

it('免費方案：準備中的抽獎有上限，同時建立也不會超過', async () => {
  const max = planOf('free').drafts, r = await Promise.all(Array.from({ length: max + 5 }, () => err(make())));
  expect(r.filter(x => x === 'ok').length).toBe(max); expect(r.filter(x => x === 'tooManyDrafts').length).toBe(5);
});

it('005 可以復原後再套用', async () => {
  const f = (n: string) => readFileSync(new URL(`../db/${n}`, import.meta.url), 'utf8');
  await sql.begin(async tx => { await tx.unsafe(f('005_launch.down.sql')); await tx.unsafe(f('005_launch.sql')); });
  expect((await sql`select count(*)::int as n from campaign_stats`)[0].n).toBe(0);
});

it('正式環境一律覆寫來源位址；設定腳本讀不到清單時不會當成空的', async () => {
  const req = new Request('http://x.test', { headers: { 'x-real-ip': '6.6.6.6', 'x-forwarded-for': '6.6.6.6', 'x-forwarded-host': 'evil.test', 'cf-connecting-ip': '1.2.3.4' } });
  for (const env of [{ DEPLOYED: '1', TEST_IP: '1' }, { DEPLOYED: '1' }, {}]) { const h = trusted(req, env); expect([h.get('x-real-ip'), h.get('x-forwarded-for'), h.get('x-forwarded-host')]).toEqual(['1.2.3.4', null, null]); }
  expect(trusted(new Request('http://x.test', { headers: { 'x-real-ip': '6.6.6.6' } }), {}).get('x-real-ip')).toBe(null); expect(trusted(req, { DEPLOYED: '', TEST_IP: '1' }).get('x-real-ip')).toBe('6.6.6.6');
  expect(secretNames({ status: 0, stdout: '[{"name":"A","type":"secret_text"}]\n', stderr: '[WARNING] old [version]' })).toEqual(['A']); expect(secretNames({ status: 0, stdout: '[]', stderr: '' })).toEqual([]);
  expect(secretNames({ status: 1, stdout: '', stderr: 'This Worker does not exist on your account. [code: 10007]' })).toEqual([]);
  for (const x of [{ status: 1, stdout: '', stderr: 'fetch failed' }, { status: 0, stdout: '<html>', stderr: '' }, { status: null, stdout: '', stderr: '' }]) expect(secretNames(x as any)).toBe(null);
});
