// 第一次上線：npm run setup。可以重跑，已經設定過的密鑰會保留。
// 輸入的內容不顯示、不寫進檔案，只送到資料庫與 Cloudflare。
import { execFileSync, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import postgres from 'postgres';
import { migrate } from './migrate.mjs';

const W = 'node_modules/.bin/wrangler', env = { ...process.env, WRANGLER_SEND_METRICS: 'false' };
const run = (...a) => { if (spawnSync(W, a, { stdio: 'inherit', env }).status) process.exit(1); };
const out = (a, input) => { const r = spawnSync(W, a, { input, encoding: 'utf8', env }); return { ok: r.status === 0, text: r.stdout + r.stderr }; };
function ask(label, ok, bad) {
  process.stdout.write(label); let s = '';
  return new Promise(done => {
    const i = process.stdin; i.setRawMode(true); i.resume(); i.setEncoding('utf8');
    const on = t => { for (const c of t.replace(/\x1b\[20[01]~/g, '')) {
      if (c === '\x03') { i.setRawMode(false); console.log(); process.exit(1); }
      if (c === '\r' || c === '\n') { const v = s.trim(); if (!ok(v)) { s = ''; process.stdout.write(`\n${bad}\n${label}`); continue; } i.off('data', on); i.setRawMode(false); i.pause(); console.log(v ? '（已收到）' : '（略過）'); return done(v); }
      s = c === '\x7f' ? s.slice(0, -1) : s + c;
    } }; i.on('data', on);
  });
}

if (!process.stdin.isTTY) { console.error('請在終端機執行'); process.exit(1); }
console.log('\n1/4 登入 Cloudflare'); if (!out(['whoami']).ok) run('login');
const have = out(['secret', 'list', '--format', 'json']); let names = []; if (have.ok) try { names = JSON.parse(have.text.slice(have.text.indexOf('['), have.text.lastIndexOf(']') + 1)).map(x => x.name); } catch {}
const set = {};

console.log('\n2/4 資料庫');
const url = await ask(names.includes('DATABASE_URL') ? 'Neon 連線字串（不改就直接按 Enter）：' : 'Neon 連線字串（postgresql:// 開頭）：', v => (!v && names.includes('DATABASE_URL')) || /^postgres(ql)?:\/\/\S+:\S+@\S+\/\S+$/.test(v), '格式不對，請從 Neon 的 Connect 視窗整串複製');
if (url) {
  try { const sql = postgres(url, { max: 1, prepare: false, connect_timeout: 15 }); await sql`select 1`; await sql.end(); } catch (e) { console.error('連不上資料庫：' + (e.code ?? '請確認連線字串')); process.exit(1); }
  await migrate(url); set.DATABASE_URL = url;
}
for (const [k, n] of [['BETTER_AUTH_SECRET', 32], ['CRON_SECRET', 32]]) if (!names.includes(k)) set[k] = randomBytes(n).toString('hex');

console.log('\n3/4 部署');
execFileSync('node_modules/.bin/opennextjs-cloudflare', ['build'], { stdio: ['ignore', 'ignore', 'inherit'], env });
const dep = spawnSync(W, ['deploy', '--keep-vars'], { encoding: 'utf8', stdio: ['inherit', 'pipe', 'inherit'], env }); process.stdout.write(dep.stdout);
const site = dep.stdout.match(/https:\/\/[\w.-]+\.workers\.dev/)?.[0]; if (dep.status || !site) { console.error('部署沒有完成'); process.exit(1); }
if (!names.includes('APP_URL')) set.APP_URL = site;

console.log(`\n4/4 Google 登入\n在 https://console.cloud.google.com/auth/clients 建立「網頁應用程式」用戶端，重新導向 URI 填：\n${site}/api/auth/callback/google\n`);
if (!names.includes('GOOGLE_CLIENT_ID')) {
  const id = await ask('用戶端 ID（之後再設就按 Enter）：', v => !v || v.endsWith('.apps.googleusercontent.com'), '應該以 .apps.googleusercontent.com 結尾');
  if (id) { set.GOOGLE_CLIENT_ID = id; set.GOOGLE_CLIENT_SECRET = await ask('用戶端密鑰：', v => v.length > 10, '看起來不完整'); }
}
if (Object.keys(set).length) { const r = out(['secret', 'bulk'], JSON.stringify(set)); if (!r.ok) { console.error('密鑰沒有存成功，請重跑一次'); process.exit(1); } }
console.log(`\n完成：${site}`);
