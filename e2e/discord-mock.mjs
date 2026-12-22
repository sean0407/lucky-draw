// 假的 Discord：依官方文件的網址與欄位回應，只給自動測試用。不能當成真實串接已驗證。
import { createServer } from 'node:http';

export const EPOCH = 1420070400000, sf = (ms, n = 0) => String((BigInt(ms - EPOCH) << 22n) + BigInt(n));
export const T0 = Date.parse('2026-12-01T00:00:00Z');
const VIEW = 1024 + 65536, user = (id, o = {}) => ({ id: String(id), username: 'user' + id, global_name: '成員' + id, ...o });
// 1 = 擁有者，2 = 有管理權限但看不到私人頻道，3 = 一般成員
export const state = { manage2: true, muted: null, botBlind: false, revokeFail: 0, hits: 0, limited: 0, revoked: [], left: [], token401: false };
const guilds = {
  100: { id: '100', name: '測試伺服器', owner_id: '1', roles: [{ id: '100', permissions: String(VIEW + 1048576) }, { id: '101', permissions: '32' }] },
  200: { id: '200', name: '別人的伺服器', owner_id: '9', roles: [{ id: '200', permissions: String(VIEW) }] },
};
const members = { '100/50': [], '100/1': [], '100/2': ['101'], '100/3': [], '200/9': [], '200/1': [] };
const channels = {
  110: { id: '110', type: 0, guild_id: '100', permission_overwrites: [] }, 210: { id: '210', type: 0, guild_id: '200' },
  120: { id: '120', type: 0, guild_id: '100', permission_overwrites: [{ id: '100', type: 0, allow: '0', deny: '1024' }, { id: '50', type: 1, allow: '1024', deny: '0' }] },
  150: { id: '150', type: 2, guild_id: '100', permission_overwrites: [{ id: '101', type: 0, allow: '0', deny: '1048576' }] },
  130: { id: '130', type: 11, guild_id: '100', parent_id: '120' }, 140: { id: '140', type: 12, guild_id: '100', parent_id: '110' },
};
// 每分鐘一則，共 1,250 則、40 人輪流；另有機器人、Webhook、系統訊息
const msgs = Array.from({ length: 1250 }, (_, i) => ({ id: sf(T0 + i * 60000), type: i === 7 ? 7 : 0, author: user(1000 + (i % 40)), ...(i === 9 && { webhook_id: '5', author: user(66) }), ...(i === 11 && { author: user(77, { bot: true }) }), ...(i === 7 && { author: user(88) }) })).reverse();
const normal = [...Array.from({ length: 1150 }, (_, i) => user(5000 + i)), user(9000, { bot: true })], burst = [user(5001), user(9001)];

export function reply(method, url, headers = {}, body = '') {
  const u = new URL(url, 'http://x'), q = u.searchParams, p = decodeURIComponent(u.pathname.replace('/api/v10', '')), auth = headers.authorization ?? headers.Authorization ?? '', ok = b => [200, b];
  state.hits++;
  if (p === '/oauth2/authorize') { const to = new URL(q.get('redirect_uri')); to.searchParams.set('code', 'as-1'); to.searchParams.set('state', q.get('state')); to.searchParams.set('guild_id', '100'); return [302, null, { Location: to.href }]; }
  if (p === '/oauth2/token') { const c = new URLSearchParams(body).get('code'); return /^as-\d$/.test(c) ? ok({ access_token: 'tok-' + c.slice(3) }) : [400, { error: 'invalid_grant' }]; }
  if (p === '/oauth2/token/revoke') { if (state.revokeFail > 0) { state.revokeFail--; return [500, {}]; } state.revoked.push(new URLSearchParams(body).get('token')); return ok({}); }
  if (auth.startsWith('Bearer tok-')) {
    const id = auth.slice(11);
    if (p === '/users/@me') return ok(user(id));
    if (p === '/users/@me/guilds') return ok(Object.values(guilds).filter(g => `${g.id}/${id}` in members).map(g => ({ id: g.id, name: g.name, owner: g.owner_id === id, permissions: id === '2' ? String(VIEW + 32) : String(VIEW) })));
  }
  if (!auth.startsWith('Bot ') || state.token401) return [401, { message: '401: Unauthorized' }];
  if (state.limited > 0) { state.limited--; return [429, { retry_after: 0.01 }]; }
  let m;
  if (p === '/users/@me') return ok(user(50, { bot: true }));
  if (method === 'DELETE' && (m = p.match(/^\/users\/@me\/guilds\/(\d+)$/))) { state.left.push(m[1]); return [204, null]; }
  if ((m = p.match(/^\/guilds\/(\d+)$/))) return guilds[m[1]] && !state.botOut ? ok(guilds[m[1]]) : [404, {}];
  if ((m = p.match(/^\/guilds\/(\d+)\/members\/(\d+)$/))) { const r = members[`${m[1]}/${m[2]}`]; return r ? ok({ user: user(m[2]), communication_disabled_until: m[2] === '2' ? state.muted : null, roles: m[2] === '2' && !state.manage2 ? [] : r }) : [404, {}]; }
  if ((m = p.match(/^\/channels\/(\d+)$/))) return channels[m[1]] ? ok(state.botBlind ? { ...channels[m[1]], permission_overwrites: [{ id: '50', type: 1, allow: '0', deny: '65536' }] } : channels[m[1]]) : [404, {}];
  if ((m = p.match(/^\/channels\/(\d+)\/messages$/))) { const b = BigInt(q.get('before')); if (state.blindAt && --state.blindAt === 0) state.botBlind = true; if (state.botBlind) return ok([]); return ok(m[1] === '110' ? msgs.filter(x => BigInt(x.id) < b).slice(0, +q.get('limit')) : []); }
  if ((m = p.match(/^\/channels\/(\d+)\/messages\/(\d+)$/))) return m[2] === '111' ? ok({ id: '111', reactions: [{ emoji: { id: null, name: '🎉' }, count: 1153 }, { emoji: { id: '999', name: 'party' }, count: 1 }] }) : m[2] === '112' ? ok({ id: '112' }) : [404, {}];
  if ((m = p.match(/^\/channels\/110\/messages\/111\/reactions\/(.+)$/))) {
    if (m[1] === 'party:999') return ok(q.get('type') === '0' ? [user(5000)] : []);
    if (m[1] !== '🎉') return [400, {}];
    const a = BigInt(q.get('after') ?? 0); return ok((q.get('type') === '0' ? normal : burst).filter(x => BigInt(x.id) > a).slice(0, +q.get('limit')));
  }
  return [404, {}];
}
export const serve = port => createServer((req, res) => {
  let b = ''; req.on('data', x => (b += x)).on('end', () => { const [s, j, h] = reply(req.method, req.url, req.headers, b); res.writeHead(s, { 'content-type': 'application/json', ...h }); res.end(j === null ? undefined : JSON.stringify(j)); });
}).listen(port, 'localhost');
