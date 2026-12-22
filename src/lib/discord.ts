import 'server-only';
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { appUrl, safeNext } from './auth';
import { db } from './db';
import { ApiError } from './http';

// 測試用的假 Discord 只能是本機網址，設錯時權杖也不會送到別的地方；其他情況一律連 discord.com
const site = () => (!process.env.DEPLOYED && /^http:\/\/localhost:\d+$/.exec(process.env.DISCORD_MOCK ?? '')?.[0]) || 'https://discord.com';
const api = () => site() + '/api/v10';
export const discordOn = () => Boolean(process.env.DISCORD_CLIENT_ID && process.env.DISCORD_CLIENT_SECRET && process.env.DISCORD_BOT_TOKEN);
const need = () => { if (!discordOn()) throw new ApiError(503, 'discordOff'); };
const P = { admin: 1n << 3n, manage: 1n << 5n, view: 1n << 10n, history: 1n << 16n, connect: 1n << 20n };

// ---------- 連結伺服器 ----------
export const COOKIE = 'ld-discord';
const sign = (s: string) => createHmac('sha256', process.env.BETTER_AUTH_SECRET!).update('discord:' + s).digest('hex');
export function startConnect(ws: string, next: unknown): { url: string; cookie: string } {
  need();
  const state = randomBytes(24).toString('hex'), data = `${state}.${ws}.${Date.now() + 600_000}.${encodeURIComponent(safeNext(next, ''))}`;
  const q = new URLSearchParams({ client_id: process.env.DISCORD_CLIENT_ID!, response_type: 'code', scope: 'identify guilds bot', permissions: String(P.view | P.history), redirect_uri: appUrl() + '/api/discord/callback', state });
  return { url: `${site()}/oauth2/authorize?${q}`, cookie: `${data}.${sign(data)}` };
}
// 回來的人必須是當初按下連結的同一個瀏覽器、同一個工作區，而且在 10 分鐘內
export function readState(cookie: string | undefined, state: string | null, ws: string | null): { ok: boolean; next: string } {
  const i = (cookie ?? '').lastIndexOf('.'), data = (cookie ?? '').slice(0, i), sig = Buffer.from((cookie ?? '').slice(i + 1)), want = Buffer.from(sign(data));
  if (i < 0 || sig.length !== want.length || !timingSafeEqual(sig, want)) return { ok: false, next: '' };
  const [s, w, exp, ...n] = data.split('.');
  return { ok: Boolean(state) && s === state && w === ws && +exp > Date.now(), next: safeNext(decodeURIComponent(n.join('.')), '') };
}

const form = (path: string, b: Record<string, string>) => fetch(api() + path, { method: 'POST', body: new URLSearchParams({ client_id: process.env.DISCORD_CLIENT_ID!, client_secret: process.env.DISCORD_CLIENT_SECRET!, ...b }), signal: AbortSignal.timeout(10000) });
export async function finishConnect(ws: string, code: string, guildId: string): Promise<'ok' | 'noManage'> {
  need();
  const r = await form('/oauth2/token', { grant_type: 'authorization_code', code, redirect_uri: appUrl() + '/api/discord/callback' });
  const token = r.ok ? (await r.json()).access_token : null;
  if (!token) throw new ApiError(502, 'discordDown');
  try {
    const as = async (p: string) => { const x = await fetch(api() + p, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(10000) }); if (!x.ok) throw new ApiError(502, 'discordDown'); return x.json(); };
    const [me, guilds] = [await as('/users/@me'), await as('/users/@me/guilds')];
    // 網址上的 guild_id 可以被改，要在本人的伺服器清單裡、而且有管理權限才算
    const g = guilds.find((x: any) => x.id === guildId), p = BigInt(g?.permissions ?? 0);
    if (!g || !(g.owner || p & P.admin || p & P.manage)) return 'noManage';
    await bot(`/guilds/${g.id}`); // 機器人沒有真的加入時會失敗，不留下不能用的連結
    await db()`insert into discord_guilds ${db()({ workspace_id: ws, guild_id: g.id, name: String(g.name).slice(0, 100), discord_user_id: me.id })} on conflict (workspace_id, guild_id) do update set name = excluded.name, discord_user_id = excluded.discord_user_id`;
    return 'ok';
  } finally {
    // 只用這一次，立刻作廢；失敗再試一次，還是不行就留下紀錄（權杖本來就沒有保存）
    const revoke = () => form('/oauth2/token/revoke', { token, token_type_hint: 'access_token' }).then(x => x.ok, () => false);
    if (!(await revoke()) && !(await revoke())) console.error('discord token revoke failed');
  }
}

export type Guild = { id: string; name: string };
export const listGuilds = async (ws: string): Promise<Guild[]> => (await db()`select guild_id as id, name from discord_guilds where workspace_id = ${ws} order by name, guild_id`).map(x => ({ id: x.id, name: x.name }));
// 解除連結；沒有其他人在用這個伺服器時，機器人也離開
export async function disconnect(ws: string, guildId: unknown) {
  if (!/^\d{1,20}$/.test(String(guildId ?? ''))) throw new ApiError(400, 'invalid');
  await leave((await db()`delete from discord_guilds where workspace_id = ${ws} and guild_id = ${String(guildId)} returning guild_id`).map(x => x.guild_id));
}
export async function leave(ids: string[]) {
  if (discordOn()) for (const id of ids) if (!(await db()`select 1 from discord_guilds where guild_id = ${id}`).length) await fetch(`${api()}/users/@me/guilds/${id}`, { method: 'DELETE', headers: { Authorization: `Bot ${process.env.DISCORD_BOT_TOKEN}` }, signal: AbortSignal.timeout(5000) }).catch(() => {});
}

// ---------- 讀取 ----------
async function bot(path: string, end = Date.now() + 20000): Promise<any> {
  for (;;) {
    let r: Response;
    try { r = await fetch(api() + path, { headers: { Authorization: `Bot ${process.env.DISCORD_BOT_TOKEN}` }, signal: AbortSignal.timeout(8000) }); } catch { throw new ApiError(502, 'discordDown'); }
    if (r.ok) return r.json().catch(() => { throw new ApiError(502, 'discordDown'); });
    if (r.status === 429) {
      const wait = Math.ceil(Number((await r.json().catch(() => ({}))).retry_after ?? 1) * 1000) + 50;
      if (Date.now() + wait > end) throw new ApiError(429, 'discordBusy');
      await new Promise(x => setTimeout(x, wait)); continue;
    }
    if (r.status === 401) { console.error('discord bot token rejected'); throw new ApiError(503, 'discordOff'); }
    if (r.status === 403) throw new ApiError(403, 'discordAccess');
    if (r.status === 404) throw new ApiError(404, 'discordNotFound');
    throw new ApiError(502, 'discordDown');
  }
}

export function parseLink(v: unknown): { guild: string; channel: string; message: string | null } | null {
  const m = String(v ?? '').trim().match(/^(?:https?:\/\/)?(?:(?:www|ptb|canary)\.)?discord(?:app)?\.com\/channels\/(\d{1,20})\/(\d{1,20})(?:\/(\d{1,20}))?\/?(?:[?#].*)?$/i);
  return m && { guild: m[1], channel: m[2], message: m[3] ?? null };
}

type Role = { id: string; permissions: string };
type Over = { id: string; type: number; allow: string; deny: string };
type Member = { roles: string[]; communication_disabled_until?: string | null };
// 依官方順序計算：角色合計 → 頻道的全體設定 → 角色設定 → 個人設定
function rights(guild: { id: string; owner_id: string; roles: Role[] }, uid: string, m: Member, ow: Over[]) {
  const roles = new Set([guild.id, ...m.roles]), base = guild.roles.filter(x => roles.has(x.id)).reduce((a, x) => a | BigInt(x.permissions), 0n);
  const all = guild.owner_id === uid || Boolean(base & P.admin);
  let p = base;
  const apply = (xs: Over[]) => { p = (p & ~xs.reduce((a, x) => a | BigInt(x.deny), 0n)) | xs.reduce((a, x) => a | BigInt(x.allow), 0n); };
  apply(ow.filter(x => x.id === guild.id)); apply(ow.filter(x => x.type === 0 && x.id !== guild.id && roles.has(x.id))); apply(ow.filter(x => x.type === 1 && x.id === uid));
  // 被禁言的人只剩看訊息的權限，不能管理伺服器
  const muted = !all && Date.parse(m.communication_disabled_until ?? '') > Date.now();
  return { all, manage: all || (!muted && Boolean(base & P.manage)), has: (x: bigint) => all || (p & x) === x };
}
let self: { token: string; id: string } | null = null;
async function botId(): Promise<string> { const token = process.env.DISCORD_BOT_TOKEN!; if (self?.token !== token) self = { token, id: (await bot('/users/@me')).id }; return self!.id; }

// 每次讀取都重新確認：工作區連結過這個伺服器、連結的人現在仍有管理權限、頻道真的屬於這個伺服器，而且他本人和機器人都看得到
async function open(ws: string, link: unknown) {
  need();
  const l = parseLink(link);
  if (!l) throw new ApiError(400, 'discordUrl');
  const [row] = await db()`select discord_user_id from discord_guilds where workspace_id = ${ws} and guild_id = ${l.guild}`;
  if (!row) throw new ApiError(403, 'discordGuild');
  const uid = row.discord_user_id, denied = (e: any) => { throw e.code === 'discordNotFound' ? new ApiError(403, 'discordManage') : e; };
  const guild = await bot(`/guilds/${l.guild}`), member = await bot(`/guilds/${l.guild}/members/${uid}`).catch(denied);
  if (!rights(guild, uid, member, []).manage) throw new ApiError(403, 'discordManage');
  const ch = await bot(`/channels/${l.channel}`);
  if (ch.guild_id !== l.guild) throw new ApiError(404, 'discordNotFound');
  const at = [10, 11, 12].includes(ch.type) ? await bot(`/channels/${ch.parent_id}`) : ch, ow: Over[] = at.permission_overwrites ?? [];
  // 語音頻道的訊息還要有連線權限
  const read = P.view | P.history, want = read | ([2, 13].includes(at.type) ? P.connect : 0n), me = rights(guild, uid, member, ow);
  const denies = (x: typeof me) => { if (!x.has(want)) throw new ApiError(403, x.has(read) ? 'discordVoice' : 'discordAccess'); };
  denies(me);
  if (ch.type === 12 && !me.all) throw new ApiError(403, 'discordAccess'); // 私人討論串：無法確認本人在不在裡面
  // 機器人少了「讀取訊息歷史」時，Discord 回的是空清單而不是錯誤，不查就會把讀到一半當成讀完
  const id = await botId(), mine = await bot(`/guilds/${l.guild}/members/${id}`);
  denies(rights(guild, id, mine, ow));
  return l;
}

export type Emoji = { id: string | null; name: string };
export type Look = { at: { guild: string; channel: string; message: string | null }; message: boolean; reactions: { emoji: Emoji; count: number }[] };
export async function look(ws: string, link: unknown): Promise<Look> {
  const l = await open(ws, link);
  if (!l.message) return { at: l, message: false, reactions: [] };
  const m = await bot(`/channels/${l.channel}/messages/${l.message}`);
  return { at: l, message: true, reactions: (m.reactions ?? []).filter((r: any) => r.emoji?.name).map((r: any) => ({ emoji: { id: r.emoji.id ?? null, name: r.emoji.name }, count: r.count })) };
}

const PAGES = 10; // 一次請求最多讀 10 頁，其餘由畫面接著要，不會因為時間限制漏人
export type Person = { id: string; name: string; text: string };
export type Chunk = { people: Person[]; next: string | null };
// 帳號名稱在 Discord 是唯一的，用它當名稱才聯絡得到得獎者；顯示名稱放在說明
const person = (u: any): Person => ({ id: u.id, name: u.username, text: u.global_name ?? '' });

const emojiPath = (e: any) => {
  const id = e?.id == null ? null : String(e.id), name = String(e?.name ?? '');
  if (id ? !/^\d{1,20}$/.test(id) || !/^\w{1,40}$/.test(name) : !/[^\x00-\x7f]/.test(name) || name.length > 40) throw new ApiError(400, 'invalid');
  return encodeURIComponent(id ? `${name}:${id}` : name);
};
export async function reactors(ws: string, link: unknown, emoji: unknown, cursor: unknown): Promise<Chunk> {
  const l = await open(ws, link), e = emojiPath(emoji), m = String(cursor || '0:0').match(/^([01]):(\d{1,20})$/);
  if (!l.message || !m) throw new ApiError(400, 'discordUrl');
  let type = +m[1], after = m[2], people: Person[] = [];
  const end = Date.now() + 30000;
  for (let i = 0; i < PAGES; i++) {
    if (Date.now() > end) break;
    // 一般反應與超級反應是兩份名單，兩份都要讀
    const list: any[] = await bot(`/channels/${l.channel}/messages/${l.message}/reactions/${e}?limit=100&type=${type}${after === '0' ? '' : `&after=${after}`}`, end + 15000);
    people.push(...list.filter(u => !u.bot).map(person));
    if (list.length === 100) after = list.at(-1).id;
    else if (type === 0) { type = 1; after = '0'; }
    else { await open(ws, link); return { people, next: null }; } // 讀完再確認一次權限，途中被拿掉就整批不算
  }
  return { people, next: `${type}:${after}` };
}

const snow = (ms: number) => String(BigInt(Math.max(0, ms - 1420070400000)) << 22n);
export async function posters(ws: string, link: unknown, from: unknown, to: unknown, cursor: unknown): Promise<Chunk> {
  const l = await open(ws, link), a = Date.parse(String(from)), b = Date.parse(String(to));
  if (!(a < b)) throw new ApiError(400, 'discordRange');
  const lo = BigInt(snow(a)), c = String(cursor || snow(b));
  if (!/^\d{1,20}$/.test(c)) throw new ApiError(400, 'invalid');
  // 前端帶回來的位置不能超出選定的期間
  let before = BigInt(c) < BigInt(snow(b)) ? c : snow(b);
  const people = new Map<string, Person>(), end = Date.now() + 30000, done = async (next: string | null) => { if (!next) await open(ws, link); return { people: [...people.values()], next }; };
  for (let i = 0; i < PAGES && Date.now() < end; i++) {
    const list: any[] = await bot(`/channels/${l.channel}/messages?limit=100&before=${before}`, end + 15000);
    for (const m of list) {
      if (BigInt(m.id) < lo) return done(null);
      // 只算真人的一般訊息與回覆，不算機器人、Webhook 與系統訊息
      if (!m.author.bot && !m.webhook_id && (m.type === 0 || m.type === 19)) people.set(m.author.id, person(m.author));
    }
    if (list.length < 100) return done(null);
    before = list.at(-1).id;
  }
  return done(before);
}
