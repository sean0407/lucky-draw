import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type postgres from 'postgres';
import { startPg } from '../scripts/pg.mjs';
import { migrate } from '../scripts/migrate.mjs';
import * as C from '@/lib/campaigns';
import { db } from '@/lib/db';
import { workspaceOf } from '@/lib/workspace';
import { activeWinners, runDraw } from '@/lib/draw';
import { cleanCampaign } from '@/lib/validate';
import { verifyDraw } from '@/lib/verify';
import { randomnessOf, roundTime } from '@/lib/drand';
import { lockedInput } from './fixtures';

const R1 = 1000000, SIG = '83ad29e4c409f9470fc2ef02f90214df49e02b441a1a241a82d622d9f608ef98fd8b11a029f1bee9d9e83b45088abe72';
let pg: ReturnType<typeof startPg>, sql: postgres.Sql, ws = '', ws2 = '';
const newWs = async (email: string) => workspaceOf((await sql`insert into auth_users (name, email, "emailVerified") values ('', ${email}, true) returning id`)[0].id);
beforeAll(async () => {
  pg = startPg(path.join(mkdtempSync(path.join(tmpdir(), 'ld-pg-')), 'data'), 54391);
  process.env.DATABASE_URL = pg.url;
  await migrate(pg.url); await migrate(pg.url);
  sql = db();
  // 資料庫的時鐘固定在第 R1 輪之前，才能用真實的舊簽章測試
  await sql.unsafe(`create or replace function app_now() returns timestamptz language sql as 'select to_timestamp(${(roundTime(R1) - 12000) / 1000})'`);
  ws = await newWs('a@test.local'); ws2 = await newWs('b@test.local');
});
afterAll(async () => { await sql?.end(); pg?.stop(); });
// 用真實的第 1000000 輪：鎖定時把時鐘撥到該輪之前，開獎時撥到之後
const before = () => vi.setSystemTime(roundTime(R1) - 12000), after = () => vi.setSystemTime(roundTime(R1) + 1000);
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] }); before();
  C.beacon.future = async () => R1;
  C.beacon.get = async round => ({ round, signature: SIG });
  C.beacon.cooldown = 0;
});
const seen = { version: 1, people: 12 }, tick = () => new Promise(r => setTimeout(r, 10));
const make = () => C.createCampaign(ws, lockedInput());

it('鎖定 → 等待 → 開獎，公開資料可獨立重算，且不含個資', async () => {
  const c = await make();
  expect((await C.publicCampaign(c.slug))!.status).toBe('draft');
  await C.lockCampaign(c.id, ws, seen);
  expect((await C.publicCampaign(c.slug))!.draws[0].result).toBeNull();
  after();
  const p = (await C.publicCampaign(c.slug))!, d = p.draws[0];
  expect(p.people).toBe(12);
  expect(p.excluded).toEqual({ dup: 1, host: 1 });
  expect(runDraw(d.spec, p.tickets, randomnessOf(d.signature!))).toEqual(d.result);
  expect(d.result!.map(x => x.winners.length)).toEqual([1, 2]);
  const s = JSON.stringify(p);
  for (const secret of ['參加者', '祕密留言', '主辦帳號', 'uid-', c.id, ws, 'a@test.local']) expect(s).not.toContain(secret);
  const o = await C.ownerCampaign(c.id, ws);
  expect(Object.values(o.draws[0].names).every(n => n.startsWith('參加者'))).toBe(true);
});

it('AC3：別的工作區看不到、改不了、列不出來', async () => {
  const c = await make(), theirs = await C.createCampaign(ws2, lockedInput());
  for (const k of ['', ws2, '00000000-0000-0000-0000-000000000000']) {
    await expect(C.ownerCampaign(c.id, k)).rejects.toMatchObject({ status: 404 });
    await expect(C.lockCampaign(c.id, k, seen)).rejects.toMatchObject({ status: 404 });
    await expect(C.updateCampaign(c.id, k, lockedInput(), 1)).rejects.toMatchObject({ status: 404 });
    await expect(C.redraw(c.id, k, '頭獎', 1, 'x')).rejects.toMatchObject({ status: 404 });
  }
  const mine = (await C.listCampaigns(ws)).map(x => x.id);
  expect(mine).toContain(c.id); expect(mine).not.toContain(theirs.id);
  expect((await C.listCampaigns(ws2)).map(x => x.id)).toEqual([theirs.id]);
});

it('AC3：每一張資料表都開 RLS，公開角色拿到權限也讀不到、寫不進', async () => {
  const tables = (await sql`select tablename from pg_tables where schemaname = 'public'`).map(r => r.tablename as string);
  expect(tables.length).toBeGreaterThanOrEqual(11);
  await sql.unsafe(`do $$ begin if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon; end if; end $$; grant usage on schema public to anon; grant all on all tables in schema public to anon`);
  await make();
  for (const t of tables) {
    const seen = await sql.begin(async tx => { await tx`set local role anon`; return { rows: (await tx`select 1 from ${tx(t)}`).length, gone: (await tx`delete from ${tx(t)}`).count }; });
    expect(seen, t).toEqual({ rows: 0, gone: 0 });
    await expect(sql.begin(async tx => { await tx`set local role anon`; await tx.unsafe(`insert into "${t}" default values`); }), t).rejects.toThrow();
  }
});

it('同時按兩次鎖定只成立一次；同時結算只有一個結果', async () => {
  const c = await make();
  const r = await Promise.allSettled([1, 2, 3].map(() => C.lockCampaign(c.id, ws, seen)));
  expect(r.filter(x => x.status === 'fulfilled').length).toBe(1);
  after();
  const all = await Promise.all([1, 2, 3, 4].map(() => C.publicCampaign(c.slug)));
  expect(new Set(all.map(x => JSON.stringify(x!.draws[0].result))).size).toBe(1);
  expect((await sql`select 1 from draws where campaign_id = ${c.id}`).length).toBe(1);
});

it('鎖定後不能改名單、規則、結果或刪紀錄（API 與資料庫都擋）', async () => {
  const c = await make();
  await C.lockCampaign(c.id, ws, seen);
  await expect(C.updateCampaign(c.id, ws, lockedInput(), 1)).rejects.toMatchObject({ code: 'locked' });
  after(); await C.settle(c.id);
  await expect(sql`update campaigns set prizes = '[]' where id = ${c.id}`).rejects.toThrow('LOCKED');
  await expect(sql`update campaigns set status = 'draft' where id = ${c.id}`).rejects.toThrow('LOCKED');
  await expect(sql`delete from campaigns where id = ${c.id}`).rejects.toThrow('LOCKED');
  await expect(sql`insert into entries (campaign_id, seq, source, name) values (${c.id}, 999, 'paste', 'x')`).rejects.toThrow('LOCKED');
  await expect(sql`insert into participants (campaign_id, h, weight, label_hash) values (${c.id}, 'x', 1, 'x')`).rejects.toThrow('LOCKED');
  await expect(sql`update participants set weight = 9 where campaign_id = ${c.id}`).rejects.toThrow('IMMUTABLE');
  await expect(sql`delete from participants where campaign_id = ${c.id}`).rejects.toThrow('IMMUTABLE');
  await expect(sql`update draws set result = '[]' where campaign_id = ${c.id}`).rejects.toThrow('IMMUTABLE');
  await expect(sql`update draws set round = 1 where campaign_id = ${c.id}`).rejects.toThrow('IMMUTABLE');
  await expect(sql`delete from draws where campaign_id = ${c.id}`).rejects.toThrow('IMMUTABLE');
});

it('drand 斷線或給假簽章時不開獎，恢復後沿用同一輪', async () => {
  const c = await make();
  await C.lockCampaign(c.id, ws, seen); after();
  C.beacon.get = async () => { throw new Error('down'); };
  expect(await C.settle(c.id)).toBe('beacon'); await tick();
  C.beacon.get = async round => ({ round, signature: 'ab' + SIG.slice(2) });
  expect(await C.settle(c.id)).toBe('beacon'); await tick();
  C.beacon.get = async round => ({ round, signature: SIG });
  expect(await C.settle(c.id)).toBe('done');
  expect(Number((await sql`select round from draws where campaign_id = ${c.id}`)[0].round)).toBe(R1);
});

it('輪次已公開或亂數服務不通時，拒絕鎖定且活動仍可編輯', async () => {
  const c = await make();
  after();
  await expect(C.lockCampaign(c.id, ws, seen)).rejects.toMatchObject({ code: 'beacon' });
  C.beacon.future = async () => { throw new Error('down'); };
  await expect(C.lockCampaign(c.id, ws, seen)).rejects.toMatchObject({ code: 'beacon' });
  expect((await C.ownerCampaign(c.id, ws)).status).toBe('draft');
});

it('重抽：保留舊紀錄、排除既有得獎者、等待中不能再抽', async () => {
  const c = await make();
  await C.lockCampaign(c.id, ws, seen);
  await expect(C.redraw(c.id, ws, '頭獎', 1, '棄獎')).rejects.toMatchObject({ code: 'pending' });
  after(); await C.settle(c.id); before();
  await C.redraw(c.id, ws, '頭獎', 1, '得獎者棄獎');
  after();
  const p = (await C.publicCampaign(c.slug))!;
  expect(p.draws.length).toBe(2);
  expect(p.draws[1].spec.reason).toBe('得獎者棄獎');
  const old = p.draws[0].result!.flatMap(x => x.winners);
  expect(old).not.toContain(p.draws[1].result![0].winners[0]);
  expect(runDraw(p.draws[1].spec, p.tickets, p.draws[1].randomness!)).toEqual(p.draws[1].result);
});

it('遞補：指定換掉誰會寫進公開承諾；換過的人不能再換；不是得獎者、人數不符都會擋', async () => {
  const c = await make(); await C.lockCampaign(c.id, ws, seen); after(); await C.settle(c.id); before();
  const first = (await C.publicCampaign(c.slug))!, [a] = first.draws[0].result![0].winners, other = first.draws[0].result![1].winners[0], loser = first.tickets.find(t => !first.draws[0].result!.some(r => r.winners.includes(t.h)))!.h;
  for (const [qty, r] of [[1, [loser]], [1, [other]], [2, [a]], [2, [a, a]]] as const) await expect(C.redraw(c.id, ws, '頭獎', qty, '棄獎', [...r])).rejects.toMatchObject({ code: 'replaceStale' });
  await C.redraw(c.id, ws, '頭獎', 1, '棄獎', [a]); after();
  const p = (await C.publicCampaign(c.slug))!, now = p.draws[1].result![0].winners;
  expect(p.draws[1].spec.replaces).toEqual([a]); expect(p.draws[0].result![0].winners).toEqual([a]); expect(activeWinners(p.draws, '頭獎')).toEqual(now);
  // 被換掉的人查詢時不能再說中獎，遞補的人才是
  const o = await C.ownerCampaign(c.id, ws); expect(await C.lookup(c.slug, o.draws[0].names[a])).toEqual({ state: 'in', won: false }); expect(await C.lookup(c.slug, o.draws[1].names[now[0]])).toEqual({ state: 'in', won: true }); expect(await C.drawCount(c.slug)).toBe(2);
  before(); await expect(C.redraw(c.id, ws, '頭獎', 1, '棄獎', [a])).rejects.toMatchObject({ code: 'replaceStale' });
  // 兩次用同一輪是測試限制，所以只有 history 不通過；規則本身另外由竄改測試確認
  expect(verifyDraw(p, 2).filter(x => !x.ok).map(x => x.id)).toEqual(['history']);
  const x = structuredClone(p); x.draws[1].spec.replaces = [loser]; expect(verifyDraw(x, 2).filter(k => !k.ok).map(k => k.id)).toContain('commit');
});

it('T10 審查：剩下的人不夠遞補時不能一次換掉很多人，竄改成這樣也驗不過', async () => {
  const c = await C.createCampaign(ws, { ...lockedInput(), prizes: [{ name: '頭獎', qty: 11 }] }); await C.lockCampaign(c.id, ws, seen); after(); await C.settle(c.id); before();
  const won = (await C.publicCampaign(c.slug))!.draws[0].result![0].winners; expect(won.length).toBe(11);
  await expect(C.redraw(c.id, ws, '頭獎', 2, '棄獎', won.slice(0, 2))).rejects.toMatchObject({ code: 'replaceFew' });
  await C.redraw(c.id, ws, '頭獎', 1, '棄獎', won.slice(0, 1));
  // 等待期間原得獎者還在
  expect(activeWinners((await C.publicCampaign(c.slug))!.draws, '頭獎')).toEqual(won);
  // 驗算端也要擋：同一份紀錄，人數夠時歷史檢查通過，不夠補時不通過（輪次改成下一輪，避開測試共用同一輪的限制）
  after(); const p = (await C.publicCampaign(c.slug))!; p.draws[1].round++; const history = () => verifyDraw(p, 2).find(x => x.id === 'history')!.ok;
  expect(history()).toBe(true); p.draws[1].spec.people = p.draws[1].spec.exclude.length; expect(history()).toBe(false);
});

it('T10 審查：整個抽獎比社群資料更早刪除時，只顯示較早的日期', () => {
  const at = new Date('2026-12-01T00:00:00Z'), c = { purged_at: null, locked_at: at, retention_days: 7, closes_at: null, updated_at: at, social_at: at };
  expect(C.datesOf(c, false)).toEqual({ deleteAt: '2026-12-08T00:00:00.000Z', socialUntil: null }); expect(C.datesOf({ ...c, retention_days: 60 }, false).socialUntil).toBe('2026-12-30T00:00:00.000Z');
});

it('查詢是否在名單內；個資清空後仍可驗算', async () => {
  const c = await make();
  await C.lockCampaign(c.id, ws, seen); after();
  expect((await C.lookup(c.slug, ' 參加者3 ')).state).toBe('in');
  expect((await C.lookup(c.slug, '路人')).state).toBe('out');
  await C.settle(c.id);
  await sql`delete from entries where campaign_id = ${c.id}`;
  await sql`update participants set name = null, lookup = null, salt = null, person_key = null, label = null, label_nonce = null where campaign_id = ${c.id}`;
  expect((await C.lookup(c.slug, '參加者3')).state).toBe('expired');
  await sql`update draws set labels = null where campaign_id = ${c.id}`; // 名稱已清空後才允許
  const p = (await C.publicCampaign(c.slug))!;
  expect(p.draws[0].labels).toBeNull();
  expect(verifyDraw(p, 1).every(x => x.ok)).toBe(true);
});

// 以下是審查問題的回歸測試
it('別的分頁先存過：舊分頁存檔與鎖定都被擋，鎖到的一定是確認過的名單', async () => {
  const c = await make(), other = cleanCampaign({ title: 'B', prizes: [{ name: 'x', qty: 1 }], entries: [{ name: '只有我' }] });
  expect(await C.updateCampaign(c.id, ws, other, 1)).toMatchObject({ version: 2, people: 1 });
  await expect(C.updateCampaign(c.id, ws, lockedInput(), 1)).rejects.toMatchObject({ code: 'stale' });
  await expect(C.lockCampaign(c.id, ws, seen)).rejects.toMatchObject({ code: 'stale' });
  await expect(C.lockCampaign(c.id, ws, { version: 2, people: 12 })).rejects.toMatchObject({ code: 'stale' });
  expect((await C.ownerCampaign(c.id, ws)).entries.map(e => e.name)).toEqual(['只有我']);
  await C.lockCampaign(c.id, ws, { version: 2, people: 1 });
});

it('資料庫拒絕補造開獎：輪次已公布、未鎖定、跳號、已帶結果', async () => {
  const c = await make(), row = (o: object) => ({ campaign_id: c.id, seq: 1, round: R1, spec: sql.json({}), commitment: 'x', ...o });
  const add = (o: object = {}) => sql`insert into draws ${sql(row(o) as any)}`;
  await expect(add()).rejects.toThrow('NOT_LOCKED');
  await C.lockCampaign(c.id, ws, seen);
  await expect(add({ seq: 2 })).rejects.toThrow('IMMUTABLE');
  after(); await C.settle(c.id);
  await expect(add({ seq: 2, round: 5 })).rejects.toThrow('ROUND_NOT_FUTURE');
  await expect(add({ seq: 2, created_at: new Date(0), round: 10 })).rejects.toThrow('ROUND_NOT_FUTURE');
  await expect(add({ seq: 3 })).rejects.toThrow('IMMUTABLE');
  await expect(add({ seq: 2, result: sql.json([]) })).rejects.toThrow('IMMUTABLE');
});

it('結算後不能換掉得獎者名稱；鎖定的名單不能搬到別的活動', async () => {
  const c = await make(), d = await make();
  await C.lockCampaign(c.id, ws, seen); after(); await C.settle(c.id);
  for (const v of ['{}', null, '{"假":{}}']) await expect(sql`update draws set labels = ${v}::text::jsonb where campaign_id = ${c.id}`).rejects.toThrow('IMMUTABLE');
  await expect(sql`update draws set labels = labels || '{"多的":{}}' where campaign_id = ${c.id}`).rejects.toThrow('IMMUTABLE');
  await expect(sql`update participants set label = '假' where campaign_id = ${c.id}`).rejects.toThrow('IMMUTABLE');
  await expect(sql`update entries set campaign_id = ${d.id}, seq = seq + 100 where campaign_id = ${c.id}`).rejects.toThrow('IMMUTABLE');
});

it('驗算：竄改任何一項都驗不過，前一次驗不過時後一次也不通過', async () => {
  const c = await make();
  await C.lockCampaign(c.id, ws, seen); after(); await C.settle(c.id); before();
  await C.redraw(c.id, ws, '頭獎', 1, '棄獎'); after();
  const p = (await C.publicCampaign(c.slug))!;
  // 兩次用同一輪是測試限制（只有一組真簽章）；真實情況輪次必定遞增，所以第二次的 history 應該不通過
  expect(verifyDraw(p, 1).filter(x => !x.ok)).toEqual([]);
  expect(verifyDraw(p, 2).filter(x => !x.ok).map(x => x.id)).toEqual(['history']);
  const bad = (f: (x: any) => void, seq = 1) => { const x = structuredClone(p); f(x); return verifyDraw(x, seq).filter(k => !k.ok).map(k => k.id); };
  const w = p.draws[0].result![0].winners[0], loser = p.tickets.find(t => !p.draws[0].result!.some(r => r.winners.includes(t.h)))!.h;
  expect(bad(x => { x.draws[0].labels[w].label = '陳*華'; })).toEqual(['names']);
  expect(bad(x => { x.draws[0].result[0].winners = [loser]; })).toEqual(expect.arrayContaining(['winners', 'names']));
  expect(bad(x => { x.tickets.pop(); })).toEqual(expect.arrayContaining(['list', 'winners']));
  expect(bad(x => { x.tickets[0].w = 5; })).toEqual(expect.arrayContaining(['list', 'winners']));
  expect(bad(x => { x.draws[0].signature = 'ab' + x.draws[0].signature.slice(2); })).toContain('beacon');
  expect(bad(x => { x.draws[0].round++; })).toEqual(expect.arrayContaining(['commit', 'beacon']));
  expect(bad(x => { x.draws[0].createdAt = new Date(roundTime(R1) + 1).toISOString(); })).toEqual(['order']);
  expect(bad(x => { x.draws[0].spec.reason = '改過'; })).toContain('commit');
  expect(bad(x => { x.slug = 'zzzzzzzzzz'; })).toContain('commit');
  expect(bad(x => { x.draws.shift(); }, 2)).toContain('history');
  expect(bad(x => { x.draws[0].labels[w].label = '假'; }, 2)).toContain('history');
});

it('同時重抽兩次只成立一次；存檔與鎖定同時發生時名單一致', async () => {
  const c = await make();
  await C.lockCampaign(c.id, ws, seen); after(); await C.settle(c.id); before();
  const r = await Promise.allSettled([1, 2].map(() => C.redraw(c.id, ws, '頭獎', 1, 'x')));
  expect(r.filter(x => x.status === 'fulfilled').length).toBe(1);
  const d = await make(), one = cleanCampaign({ title: 'B', prizes: [{ name: 'x', qty: 1 }], entries: [{ name: '只有我' }] });
  const [save, lock] = await Promise.allSettled([C.updateCampaign(d.id, ws, one, 1), C.lockCampaign(d.id, ws, seen)]);
  expect([save.status, lock.status].sort()).toEqual(['fulfilled', 'rejected']);
  const o = await C.ownerCampaign(d.id, ws);
  expect(o.status === 'locked' ? o.people : o.entries.length).toBe(o.status === 'locked' ? 12 : 1);
});

it('同名不同帳號：查詢不會告訴每個人都中獎；全形與 @ 都查得到', async () => {
  const c = await C.createCampaign(ws, cleanCampaign({ title: 'T', prizes: [{ name: 'x', qty: 1 }], entries: [{ name: 'Amy', id: '1' }, { name: 'Amy', id: '2' }, { name: '@Bob' }] }));
  await C.lockCampaign(c.id, ws, { version: 1, people: 3 }); after();
  expect(await C.lookup(c.slug, 'amy')).toEqual({ state: 'many', won: false });
  expect((await C.lookup(c.slug, 'ｂｏｂ')).state).toBe('in');
  const wins = (await C.publicCampaign(c.slug))!.draws[0].result![0].winners.length;
  expect(wins).toBe(1);
});

it('活動代碼格式不對回 404，不是系統錯誤', async () => {
  await expect(C.ownerCampaign('-'.repeat(36), 'k')).rejects.toMatchObject({ status: 404 });
});

it('公開資料出現重複或跳號的開獎序號，全部驗算不通過', async () => {
  const c = await make(); await C.lockCampaign(c.id, ws, seen); after();
  const p = (await C.publicCampaign(c.slug))!, bad = (draws: typeof p.draws) => draws.every(d => verifyDraw({ ...p, draws }, d.seq).some(x => !x.ok));
  expect(verifyDraw(p, 1).every(x => x.ok)).toBe(true);
  const fake = structuredClone(p.draws[0]); fake.result![0].winners = [p.tickets[0].h];
  expect(bad([p.draws[0], fake])).toBe(true); expect(bad([{ ...p.draws[0], seq: 2 }])).toBe(true);
});

it('開著交易等到亂數公布後才提交，會被資料庫擋下', async () => {
  const c = await make(); await C.lockCampaign(c.id, ws, seen);
  const [d] = await sql`select * from draws where campaign_id = ${c.id}`, copy = await make();
  const late = sql.begin(async tx => {
    await tx`update campaigns set status = 'locked', locked_at = now() where id = ${copy.id}`;
    await tx`insert into draws (campaign_id, seq, round, spec, commitment) values (${copy.id}, 1, ${R1}, ${tx.json(d.spec)}, 'x')`;
    await tx.unsafe(`create or replace function app_now() returns timestamptz language sql as 'select to_timestamp(${roundTime(R1) / 1000 + 5})'`);
  });
  await expect(late).rejects.toThrow('ROUND_NOT_FUTURE');
});

it('重複又很長的獎項名稱，存好之後還能再存', () => {
  const p = [{ name: 'x'.repeat(100), qty: 1 }, { name: 'x'.repeat(100), qty: 1 }], once = cleanCampaign({ title: 't', prizes: p, entries: [] }).prizes;
  expect(new Set(once.map(x => x.name)).size).toBe(2); expect(cleanCampaign({ title: 't', prizes: once, entries: [] }).prizes).toEqual(once);
});

it('儲存成功但回應遺失：重送不會被當成別的分頁改過，也不會放行真的衝突', async () => {
  const c = await make(), x = lockedInput();
  await C.updateCampaign(c.id, ws, x, 1, { id: 'a', attempt: 1 });
  await expect(C.updateCampaign(c.id, ws, x, 1, { id: 'b', attempt: 1 })).rejects.toThrow('stale');
  await expect(C.updateCampaign(c.id, ws, x, 1, { id: '', attempt: 9 })).rejects.toThrow('stale');
  expect((await C.updateCampaign(c.id, ws, { ...x, title: '後來打的字' }, 1, { id: 'a', attempt: 2 })).version).toBe(3);
  // 連續第二次也沒收到回應，還是接得上；晚到的舊請求不會蓋掉新的
  expect((await C.updateCampaign(c.id, ws, { ...x, title: '再後來' }, 1, { id: 'a', attempt: 4 })).version).toBe(4);
  await expect(C.updateCampaign(c.id, ws, x, 1, { id: 'a', attempt: 3 })).rejects.toThrow('stale');
});

it('AC6：不完整的 YouTube 名單存檔後仍有標示，鎖定後公開並寫進承諾；重新存檔不會延後 30 天期限', async () => {
  const at = new Date(Date.now() - 5 * 86400000).toISOString(), e = { source: 'youtube', id: 'c1', name: 'u1' };
  const c = await C.createCampaign(ws, cleanCampaign({ title: 't', prizes: [{ name: 'p', qty: 1 }], entries: [e], partial: ['youtube', 'csv'], importedAt: at }));
  const save = (o: object, v: number) => C.updateCampaign(c.id, ws, cleanCampaign({ title: 't', prizes: [{ name: 'p', qty: 1 }], entries: [e], ...o }), v);
  await save({ partial: ['youtube'] }, 1);
  expect(await C.ownerCampaign(c.id, ws)).toMatchObject({ partial: ['youtube'], importedAt: at });
  await C.lockCampaign(c.id, ws, { version: 2, people: 1 });
  expect((await C.publicCampaign(c.slug))!.draws[0].spec.rules).toMatchObject({ partial: ['youtube'] });
  await expect(sql`update campaigns set partial = '{}' where id = ${c.id}`).rejects.toThrow('LOCKED');
  // 社群名單拿掉後，標示和期限都清掉
  expect(cleanCampaign({ title: 't', prizes: [{ name: 'p', qty: 1 }], entries: [{ name: 'x' }], partial: ['youtube'], importedAt: at })).toMatchObject({ partial: [], importedAt: null });
});
