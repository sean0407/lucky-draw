// 依檔名順序套用 db/*.sql（不含 .down.sql），每個檔案一個交易，只跑一次。
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import postgres from 'postgres';

export async function migrate(url) {
  const sql = postgres(url, { max: 1, onnotice: () => {} });
  try {
    await sql`create table if not exists schema_migrations (name text primary key, at timestamptz not null default now())`;
    await sql`alter table schema_migrations enable row level security`;
    await sql`alter table schema_migrations add column if not exists hash text`;
    const dir = new URL('../db/', import.meta.url);
    for (const f of readdirSync(dir).filter(f => /^\d+_.*\.sql$/.test(f) && !f.endsWith('.down.sql')).sort()) {
      await sql.begin(async tx => {
        await tx`select pg_advisory_xact_lock(7340117)`;
        const text = readFileSync(new URL(f, dir), 'utf8'), hash = createHash('sha256').update(text).digest('hex');
        const [done] = await tx`select hash from schema_migrations where name = ${f}`;
        // 套用過的檔案又被改過：默默跳過會讓程式和資料庫對不上
        if (done && done.hash !== hash) throw new Error(`${f} 套用後又被修改。正式資料庫請新增一個檔案，不要改舊的；本機開發資料庫請把 .data/pg 移到廢紙簍再重跑。`);
        if (done) return;
        await tx.unsafe(text);
        await tx`insert into schema_migrations (name, hash) values (${f}, ${hash})`;
        console.log('已套用', f);
      });
    }
  } finally { await sql.end(); }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (!process.env.DATABASE_URL) { console.error('缺少 DATABASE_URL'); process.exit(1); }
  await migrate(process.env.DATABASE_URL);
}
