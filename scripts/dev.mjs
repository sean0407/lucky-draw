// 本機開發：啟動 .data/pg 的 Postgres、套用 migration，再啟動 Next.js。
// 加 --prod 改跑正式建置（要先 npm run build），E2E 測試用，資料庫另外放。
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import postgres from 'postgres';
import { startPg } from './pg.mjs';
import { migrate } from './migrate.mjs';

const prod = process.argv.includes('--prod');
const pg = prod ? startPg('.data/pg-e2e', 54330) : startPg('.data/pg', 54329);
// 測試資料庫（只在這台電腦的 .data/pg-e2e）每次重建，一定是最新結構、也不撞限流
if (prod) { const sql = postgres(pg.url, { max: 1, onnotice: () => {} }); await sql`drop schema public cascade`; await sql`create schema public`; await sql.end(); }
await migrate(pg.url);
// 本機專用的登入密鑰與信件檔，都在 .data（不進 git）
const secret = '.data/auth-secret', port = process.env.PORT || '5173';
if (!existsSync(secret)) writeFileSync(secret, randomBytes(32).toString('hex'), { mode: 0o600 });
// E2E 用的假 Discord，只在本機
const mock = prod ? (await import('../e2e/discord-mock.mjs')).serve(5175) : null;
const child = spawn('node_modules/.bin/next', [prod ? 'start' : 'dev', '-H', 'localhost', '-p', port], {
  stdio: 'inherit', env: { ...process.env, DATABASE_URL: pg.url, CAMPAIGNS_ENABLED: '1', APP_URL: `http://localhost:${port}`, BETTER_AUTH_SECRET: readFileSync(secret, 'utf8'), MAIL_FILE: '.data/mail.jsonl', ...(mock && { DISCORD_MOCK: 'http://localhost:5175', DISCORD_CLIENT_ID: 'app', DISCORD_CLIENT_SECRET: 'mock', DISCORD_BOT_TOKEN: 'mock', YT_API_KEY: 'mock' }) },
});
const bye = () => child.kill('SIGTERM');
process.on('SIGINT', bye); process.on('SIGTERM', bye);
child.on('exit', c => { mock?.close(); pg.stop(); process.exit(c ?? 0); });
