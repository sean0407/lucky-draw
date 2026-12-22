import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { startPg } from '../scripts/pg.mjs';
import { migrate } from '../scripts/migrate.mjs';
import { reply, state, T0 } from '../e2e/discord-mock.mjs';
import * as D from '@/lib/discord';
import * as C from '@/lib/campaigns';
import { db } from '@/lib/db';
import { draftFrom, EMPTY, entriesOf } from '@/lib/draft';
import { applyRules } from '@/lib/filter';
import { DEFAULT_RULES, type Entry } from '@/lib/types';
import { cleanCampaign } from '@/lib/validate';
import { roundAt } from '@/lib/drand';
import { removeAccount } from '@/lib/retention';
import { workspaceOf } from '@/lib/workspace';

const dir = mkdtempSync(path.join(tmpdir(), 'ld-dc-'));
let pg: ReturnType<typeof startPg>, ws: string, ws2: string;
const err = (p: Promise<unknown>) => p.then(() => 'ok', (e: any) => e.code ?? e.message);
const link = (g: number, c: number, m?: number) => `https://discord.com/channels/${g}/${c}${m ? '/' + m : ''}`;
const join = (w: string, uid: string, g = '100') => db()`insert into discord_guilds (workspace_id, guild_id, name, discord_user_id) values (${w}, ${g}, 's', ${uid}) on conflict (workspace_id, guild_id) do update set discord_user_id = excluded.discord_user_id`;
beforeAll(async () => {
  pg = startPg(path.join(dir, 'data'), 54394);
  Object.assign(process.env, { DATABASE_URL: pg.url, CAMPAIGNS_ENABLED: '1', APP_URL: 'https://draw.test', BETTER_AUTH_SECRET: 'x'.repeat(40), DISCORD_CLIENT_ID: 'app', DISCORD_CLIENT_SECRET: 's', DISCORD_BOT_TOKEN: 'b' });
  await migrate(pg.url);
  const mk = async (e: string) => workspaceOf((await db()`insert into auth_users (name, email, "emailVerified") values ('', ${e}, true) returning id`)[0].id);
  ws = await mk('a@x.test'); ws2 = await mk('b@x.test');
});
afterAll(async () => { await db().end(); pg?.stop(); });
beforeEach(() => vi.stubGlobal('fetch', async (u: string, o: any = {}) => { const [s, b] = reply(o.method ?? 'GET', u, o.headers, String(o.body ?? '')) as [number, unknown]; return new Response(b === null ? null : JSON.stringify(b), { status: s }); }));
afterEach(async () => { vi.unstubAllGlobals(); Object.assign(state, { manage2: true, limited: 0, token401: false, muted: null, botBlind: false, blindAt: 0, revokeFail: 0, botOut: false }); await db()`delete from discord_guilds`; });

it('AC7：連結時確認本人與管理權限；網址上的伺服器代碼造假無效；權杖用完就作廢、不保存', async () => {
  expect(await D.finishConnect(ws, 'as-3', '100')).toBe('noManage'); expect(await D.finishConnect(ws, 'as-1', '200')).toBe('noManage'); expect(await D.finishConnect(ws, 'as-1', '999')).toBe('noManage');
  expect(await D.listGuilds(ws)).toEqual([]);
  Object.assign(state, { botOut: true }); expect(await err(D.finishConnect(ws, 'as-1', '100'))).toBe('discordNotFound'); expect(await D.listGuilds(ws)).toEqual([]); Object.assign(state, { botOut: false }); state.revoked.pop();
  expect(await D.finishConnect(ws, 'as-2', '100')).toBe('ok'); expect(await D.finishConnect(ws, 'as-1', '100')).toBe('ok');
  expect(await D.listGuilds(ws)).toEqual([{ id: '100', name: '測試伺服器' }]); expect(await D.listGuilds(ws2)).toEqual([]);
  expect(state.revoked.slice(-5)).toEqual(['tok-3', 'tok-1', 'tok-1', 'tok-2', 'tok-1']);
  expect(JSON.stringify(await db()`select * from discord_guilds`)).not.toContain('tok-');
  expect(await err(D.finishConnect(ws, 'bad', '100'))).toBe('discordDown');
});

it('授權回來時核對瀏覽器、工作區與時效；只要最小權限', () => {
  const { url, cookie } = D.startConnect(ws, '/zh-TW/campaigns/1'), u = new URL(url), s = u.searchParams.get('state')!;
  expect(u.origin).toBe('https://discord.com'); expect(u.searchParams.get('permissions')).toBe('66560'); expect(u.searchParams.get('redirect_uri')).toBe('https://draw.test/api/discord/callback');
  expect(D.readState(cookie, s, ws)).toEqual({ ok: true, next: '/zh-TW/campaigns/1' });
  for (const [c, a, w] of [[cookie, 'x', ws], [cookie, null, ws], [cookie, s, ws2], [cookie, s, null], [undefined, s, ws], [cookie.replace(ws, ws2), s, ws2]] as const) expect(D.readState(c, a, w).ok).toBe(false);
  vi.useFakeTimers({ now: Date.now() + 601_000 }); expect(D.readState(cookie, s, ws).ok).toBe(false); vi.useRealTimers();
  expect(D.readState(D.startConnect(ws, 'https://evil.test').cookie, 'x', ws).next).toBe('');
});

it('AC7：每次匯入都重查權限：沒連結、被撤銷管理權、看不到的頻道、別的伺服器的頻道都不能讀', async () => {
  expect(await err(D.look(ws, link(100, 110, 111)))).toBe('discordGuild');
  await join(ws, '2'); expect(await err(D.look(ws2, link(100, 110, 111)))).toBe('discordGuild');
  expect(await err(D.look(ws, link(100, 110, 111)))).toBe('ok');
  expect(await err(D.look(ws, link(100, 210)))).toBe('discordNotFound'); // 頻道其實在別的伺服器
  for (const c of [120, 130, 140]) expect(await err(D.look(ws, link(100, c)))).toBe('discordAccess');
  state.manage2 = false; expect(await err(D.look(ws, link(100, 110, 111)))).toBe('discordManage'); expect(await err(D.reactors(ws, link(100, 110, 111), { id: null, name: '🎉' }, null))).toBe('discordManage'); expect(await err(D.posters(ws, link(100, 110), new Date(T0), new Date(T0 + 1e6), null))).toBe('discordManage');
  await join(ws, '55'); expect(await err(D.look(ws, link(100, 110, 111)))).toBe('discordManage'); // 已離開伺服器
  await join(ws, '1'); expect(await err(D.look(ws, link(100, 120)))).toBe('ok'); // 擁有者看得到全部
  for (const bad of ['', 'https://evil.com/channels/1/2', 'https://discord.com/channels/@me/2', 'https://discord.com/channels/1/2/../../x']) expect(await err(D.look(ws, bad))).toBe('discordUrl');
  for (const e of [{ name: '..' }, { name: 'a/b' }, { id: '1/2', name: 'x' }, null]) expect(await err(D.reactors(ws, link(100, 110, 111), e, null))).toBe('invalid');
  state.token401 = true; expect(await err(D.look(ws, link(100, 110, 111)))).toBe('discordOff');
});

it('反應者：分頁讀到完、含超級反應、不含機器人；被限流會等', async () => {
  await join(ws, '1'); state.limited = 2;
  const ids: string[] = []; let cursor: string | null = null, n = 0;
  do { const r: D.Chunk = await D.reactors(ws, link(100, 110, 111), { id: null, name: '🎉' }, cursor); ids.push(...r.people.map(p => p.id)); cursor = r.next; n++; } while (cursor);
  expect(n).toBe(2); expect(new Set(ids).size).toBe(1151); expect(ids).toContain('9001'); expect(ids).not.toContain('9000');
  expect((await D.reactors(ws, link(100, 110, 111), { id: '999', name: 'party' }, null)).people).toEqual([{ id: '5000', name: 'user5000', text: '成員5000' }]);
});

it('發言者：只算期間內、每人一次，不含機器人、Webhook、系統訊息；前端帶的位置不能超出期間', async () => {
  await join(ws, '1'); const at = (m: number) => new Date(T0 + m * 60000).toISOString();
  const r = await D.posters(ws, link(100, 110), at(5), at(20), null);
  expect(r.next).toBeNull(); expect(r.people.map(p => +p.id - 1000).sort((a, b) => a - b)).toEqual([5, 6, 8, 10, 12, 13, 14, 15, 16, 17, 18, 19]);
  const a = await D.posters(ws, link(100, 110), at(0), at(1250), null), b = await D.posters(ws, link(100, 110), at(0), at(1250), a.next);
  expect(a.next).not.toBeNull(); expect(b.next).toBeNull(); expect(new Set([...a.people, ...b.people].map(p => p.id)).size).toBe(40);
  expect((await D.posters(ws, link(100, 110), at(5), at(6), '9'.repeat(19))).people.length).toBe(1);
  expect(await err(D.posters(ws, link(100, 110), at(5), at(5), null))).toBe('discordRange');
});

it('解除連結：最後一個連結的人離開時，機器人才離開伺服器', async () => {
  await join(ws, '1'); await join(ws2, '2'); state.left.length = 0;
  await D.disconnect(ws, '100'); expect(state.left).toEqual([]); await D.disconnect(ws2, '100'); expect(state.left).toEqual(['100']);
  await join(ws, '1'); for (const x of ['', null, undefined, 'x']) expect(await err(D.disconnect(ws, x))).toBe('invalid'); expect((await D.listGuilds(ws)).length).toBe(1);
});

it('AC8：多來源合併：Discord 同一人只算一次，留言條件不套用；存檔後批次名稱還在，重新匯入是更新', async () => {
  const e = (source: Entry['source'], id: string, name: string, text = ''): Entry => ({ source, id, name, text, time: null, tags: [] });
  const f = applyRules([e('discord', '1', 'amy'), e('discord', '1', 'amy'), e('youtube', '1', 'amy', 'hi'), e('youtube', '2', 'bob', '+1'), e('discord', '3', 'mod')], { ...DEFAULT_RULES, keywords: ['+1'], block: ['mod'] });
  expect(f.people.map(p => p.key)).toEqual(['discord#1', 'youtube#2']); expect(f.out.map(o => o.reason)).toEqual(['dup', 'keyword', 'block']);
  const d = { ...EMPTY, batches: [{ id: '1', label: '甲', source: 'discord' as const, entries: [e('discord', '1', 'amy')] }, { id: '2', label: '乙', source: 'discord' as const, entries: [e('discord', '2', 'ben')] }] };
  const c = await C.createCampaign(ws, cleanCampaign({ title: 't', prizes: [{ name: 'p', qty: 1 }], entries: entriesOf(d), importedAt: new Date().toISOString() }));
  expect(draftFrom((await C.ownerCampaign(c.id, ws))!, '先前').batches.map(b => [b.label, b.entries.length])).toEqual([['甲', 1], ['乙', 1]]);
});

it('T7 審查：禁言中、語音頻道沒有連線權限、機器人途中看不到訊息，都不能當成讀完', async () => {
  await join(ws, '2'); const at = (m: number) => new Date(T0 + m * 60000).toISOString();
  state.muted = new Date(Date.now() + 60000).toISOString() as any; expect(await err(D.look(ws, link(100, 110)))).toBe('discordManage');
  state.muted = new Date(Date.now() - 60000).toISOString() as any; expect(await err(D.look(ws, link(100, 110)))).toBe('ok');
  expect(await err(D.look(ws, link(100, 150)))).toBe('discordVoice'); await join(ws, '1'); expect(await err(D.look(ws, link(100, 150)))).toBe('ok');
  // 讀到第 3 頁時權限被拿掉：Discord 回空清單，不能當成讀完
  Object.assign(state, { blindAt: 3 }); expect(await err(D.posters(ws, link(100, 110), at(0), at(1250), null))).toBe('discordAccess');
});

it('T10 審查：網址大小寫不同也要認出同一個來源，由伺服器回傳代碼', async () => {
  await join(ws, '1'); expect((await D.look(ws, 'https://discord.com/CHANNELS/100/110/111')).at).toEqual({ guild: '100', channel: '110', message: '111' });
});

it('T7 審查：假 Discord 只能是本機網址；作廢權杖失敗會再試一次', async () => {
  for (const [v, want] of [['https://evil.test', 'https://discord.com'], ['http://localhost:5175.evil.test', 'https://discord.com'], ['http://localhost:5175', 'http://localhost:5175']]) { process.env.DISCORD_MOCK = v; expect(new URL(D.startConnect(ws, '').url).origin).toBe(want); }
  delete process.env.DISCORD_MOCK;
  const n = state.revoked.length; state.revokeFail = 1; expect(await D.finishConnect(ws, 'as-1', '100')).toBe('ok'); expect(state.revoked.length).toBe(n + 1);
});

it('T7 審查：刪帳號被擋下時，Discord 連結要還在', async () => {
  const [u] = await db()`insert into auth_users (name, email, "emailVerified") values ('', 'gone@x.test', true) returning id`, uid: string = u.id, w = await workspaceOf(uid); await join(w, '1');
  const c = await C.createCampaign(w, cleanCampaign({ title: 't', prizes: [{ name: 'p', qty: 1 }], entries: [{ name: '甲' }] }));
  C.beacon.future = async () => roundAt(Date.now() + 15000); await C.lockCampaign(c.id, w, { version: 1, people: 1 });
  expect(await err(removeAccount(u.id, 'gone@x.test'))).toBe('pending'); expect((await D.listGuilds(w)).length).toBe(1);
});
