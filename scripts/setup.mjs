// 第一次上線：npm run setup。可以重跑，已經設定過的密鑰會保留。
// 輸入的內容不顯示、不寫進檔案，只送到資料庫與 Cloudflare。
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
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
// 只顯示錯誤代碼；驅動程式的錯誤內容可能帶到連線資訊
const stop = (m, e) => { console.error(m + (e?.code ? `（${e.code}）` : '')); process.exit(1); };

console.log('\n1/4 登入 Cloudflare'); if (!out(['whoami']).ok) run('login');
// 讀不到清單就停：當成空的會把正式環境的密鑰換掉，所有人都會被登出
function listed() {
  const r = out(['secret', 'list', '--format', 'json']);
  if (!r.ok) { if (/10007|does not exist/i.test(r.text)) return []; stop('讀不到 Cloudflare 上已設定的項目，請稍後重跑'); }
  try { return JSON.parse(r.text.slice(r.text.indexOf('['), r.text.lastIndexOf(']') + 1)).map(x => x.name); } catch { stop('看不懂 Cloudflare 回傳的清單，先不繼續'); }
}
const names = listed(), set = {}, missing = k => !names.includes(k);

console.log('\n2/4 資料庫');
const url = await ask(missing('DATABASE_URL') ? 'Neon 連線字串（postgresql:// 開頭）：' : 'Neon 連線字串（不改就直接按 Enter）：', v => (!v && !missing('DATABASE_URL')) || /^postgres(ql)?:\/\/\S+:\S+@\S+\/\S+$/.test(v), '格式不對，請從 Neon 的 Connect 視窗整串複製');
if (url) { try { await migrate(url); } catch (e) { stop('資料庫連不上，或更新沒有完成。已經完成的部分會保留，可以重跑', e); } set.DATABASE_URL = url; }
for (const k of ['BETTER_AUTH_SECRET', 'CRON_SECRET']) if (missing(k)) set[k] = randomBytes(32).toString('hex');
if (missing('CONTACT_EMAIL')) { const v = await ask('隱私權頁要公開的聯絡信箱（之後再設就按 Enter）：', x => !x || /^\S+@\S+\.\S+$/.test(x), '看起來不是信箱'); if (v) set.CONTACT_EMAIL = v; }

console.log('\n3/4 部署（約兩分鐘）');
const built = spawnSync('node_modules/.bin/opennextjs-cloudflare', ['build'], { encoding: 'utf8', env }); if (built.status) { console.error((built.stdout + built.stderr).slice(-3000)); stop('建置沒有完成'); }
// 密鑰從標準輸入交給 wrangler，和程式同一次上線，不會有只上一半的時候
const args = ['deploy', '--keep-vars', ...(Object.keys(set).length ? ['--secrets-file', '/dev/stdin'] : [])], dep = out(args, JSON.stringify(set));
const site = dep.text.match(/https:\/\/[\w.-]+\.workers\.dev/)?.[0];
if (!dep.ok || !site) { console.error(dep.text.slice(-3000)); stop('部署沒有完成，可以重跑'); }
const put = o => { if (!out(['secret', 'bulk'], JSON.stringify(o)).ok) stop('設定沒有存成功，請重跑一次'); };
if (missing('APP_URL')) put({ APP_URL: site });
console.log('已部署：' + site);

const google = ['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET'];
if (google.some(missing)) {
  console.log(`\n4/4 Google 登入\n在 https://console.cloud.google.com/auth/clients 建立「網頁應用程式」用戶端，重新導向 URI 填：\n${site}/api/auth/callback/google\n`);
  // 兩個一起設，不會留下只有一半的狀態
  const id = await ask('用戶端 ID（之後再設就按 Enter）：', v => !v || v.endsWith('.apps.googleusercontent.com'), '應該以 .apps.googleusercontent.com 結尾');
  if (id) put({ GOOGLE_CLIENT_ID: id, GOOGLE_CLIENT_SECRET: await ask('用戶端密鑰：', v => v.length > 10, '看起來不完整') });
}
console.log(`\n完成：${site}`);
