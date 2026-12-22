// 本機開發：啟動 .data/pg 的 Postgres、套用 migration，再啟動 Next.js。
// 加 --worker 改在 Cloudflare 的執行環境（workerd）跑正式建置，E2E 測試用，要先 npm run build:worker。資料庫另外放。
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import postgres from 'postgres';
import { startPg } from './pg.mjs';
import { migrate } from './migrate.mjs';

const worker = process.argv.includes('--worker');
const pg = worker ? startPg('.data/pg-e2e', 54330) : startPg('.data/pg', 54329);
// 測試資料庫（只在這台電腦的 .data/pg-e2e）每次重建，一定是最新結構、也不撞限流
if (worker) { const sql = postgres(pg.url, { max: 1, onnotice: () => {} }); await sql`drop schema public cascade`; await sql`create schema public`; await sql.end(); }
await migrate(pg.url);
// 本機專用的登入密鑰與信件檔，都在 .data（不進 git）
const secret = '.data/auth-secret', port = process.env.PORT || '5173';
if (!existsSync(secret)) writeFileSync(secret, randomBytes(32).toString('hex'), { mode: 0o600 });
// 收信的假信箱：只寫進檔案，不會真的寄出
const mail = createServer((q, s) => { const a = []; q.on('data', x => a.push(x)); q.on('end', () => { appendFileSync('.data/mail.jsonl', JSON.stringify(JSON.parse(Buffer.concat(a).toString())) + '\n'); s.end('ok'); }); }).listen(+port + 2, 'localhost');
// E2E 用的假 Discord，只在本機
const mock = worker ? (await import('../e2e/discord-mock.mjs')).serve(5175) : null;
const vars = { DATABASE_URL: pg.url, CAMPAIGNS_ENABLED: '1', APP_URL: `http://localhost:${port}`, BETTER_AUTH_SECRET: readFileSync(secret, 'utf8'), MAIL_SINK: `http://localhost:${+port + 2}`, ...(mock && { DEPLOYED: '', TEST_IP: '1', CRON_SECRET: 'e2e-cron-secret-e2e', DISCORD_MOCK: 'http://localhost:5175', DISCORD_CLIENT_ID: 'app', DISCORD_CLIENT_SECRET: 'mock', DISCORD_BOT_TOKEN: 'mock', YT_API_KEY: 'mock' }) };
if (worker) { mkdirSync('.data', { recursive: true }); writeFileSync('.data/worker.env', Object.entries(vars).map(([k, v]) => `${k}=${JSON.stringify(v)}`).join('\n'), { mode: 0o600 }); }
const child = worker
  ? spawn('node_modules/.bin/wrangler', ['dev', '--ip', '127.0.0.1', '--port', port, '--env-file', '.data/worker.env', '--test-scheduled', '--show-interactive-dev-session=false', '--persist-to', '.data/worker'], { stdio: 'inherit', env: { ...process.env, WRANGLER_SEND_METRICS: 'false' } })
  : spawn('node_modules/.bin/next', ['dev', '-H', 'localhost', '-p', port], { stdio: 'inherit', env: { ...process.env, ...vars } });
const bye = () => child.kill('SIGTERM');
process.on('SIGINT', bye); process.on('SIGTERM', bye);
child.on('exit', c => { mock?.close(); mail.close(); pg.stop(); process.exit(c ?? 0); });
