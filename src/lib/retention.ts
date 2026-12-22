import 'server-only';
import type postgres from 'postgres';
import { owned, settle } from './campaigns';
import { logErr } from './log';
import { db } from './db';
import { ApiError } from './http';
import { SOCIAL, SOCIAL_DAYS } from './types';

// 規則（文件與隱私權頁要一致）：
// - 已開獎：鎖定後 retention_days 天，刪除全部個資，只留下無法還原的代碼與開獎紀錄，仍可驗算
// - 沒開獎：有人報名的，截止後 retention_days 天整個刪除；沒人報名的，最後修改或報名截止（取較晚的）後 90 天整個刪除
// - YouTube、Discord 取得的資料：最早一批匯入後 29 天，不論有沒有開獎
const dueAll = (sql: postgres.Sql, at: Date) => sql`case when c.status = 'locked' then c.purged_at is null and c.locked_at + make_interval(days => c.retention_days) <= ${at}
  when exists (select 1 from signups s where s.campaign_id = c.id) then coalesce(c.closes_at, c.updated_at) + make_interval(days => c.retention_days) <= ${at}
  else greatest(c.updated_at, c.closes_at) + interval '90 days' <= ${at} end`;
const dueSocial = (sql: postgres.Sql, at: Date) => sql`c.social_at + make_interval(days => ${SOCIAL_DAYS}) <= ${at}`;

// 清空這些人的個資；h 與 weight 留著才能驗算
async function forget(tx: postgres.Sql, id: string, which: ReturnType<postgres.Sql>) {
  const gone = await tx`update participants set name = null, lookup = null, salt = null, person_key = null, code = null, label = null, label_nonce = null where campaign_id = ${id} and ${which} returning h`;
  if (!gone.length) return;
  const hs = new Set(gone.map(x => x.h as string));
  await tx`delete from winner_status where campaign_id = ${id} and h in ${tx([...hs])}`;
  for (const d of await tx`select id, labels from draws where campaign_id = ${id} and labels is not null for update`) {
    const keep = Object.entries(d.labels).filter(([h]) => !hs.has(h));
    if (keep.length < Object.keys(d.labels).length) await tx`update draws set labels = ${keep.length ? tx.json(Object.fromEntries(keep) as any) : null} where id = ${d.id}`;
  }
}
export async function purge(tx: postgres.Sql, id: string) {
  await tx`delete from signups where campaign_id = ${id}`; await tx`delete from entries where campaign_id = ${id}`; await tx`delete from page_versions where campaign_id = ${id}`; await tx`delete from winner_status where campaign_id = ${id}`;
  await forget(tx, id, tx`true`);
  await tx`update campaigns set purged_at = clock_timestamp(), page = '{}', page_open = false, image = null, social_at = null, save_id = null, rules = rules || '{"hosts":[],"block":[]}' where id = ${id}`;
}
async function purgeSocial(tx: postgres.Sql, id: string) {
  await tx`delete from entries where campaign_id = ${id} and source in ${tx(SOCIAL)}`;
  await forget(tx, id, tx`split_part(split_part(person_key, '#', 1), ':', 1) in ${tx(SOCIAL)}`);
  // 還沒開獎的：不完整的名單已經不在了，標示也要拿掉；已開獎的規則不能動
  await tx`update campaigns set social_at = null, save_id = null, version = version + 1, partial = case when status = 'draft' then '{}' else partial end where id = ${id}`;
}

// 清除到期資料。排程每天跑全部；讀取單一抽獎前也會先跑那一個，排程沒跑到也不會顯示過期資料
export async function sweep(only: { id?: string; slug?: string } = {}, at = new Date()): Promise<{ deleted: number; purged: number; social: number; failed: number; left: number }> {
  const sql = db(), n = { deleted: 0, purged: 0, social: 0, failed: 0, left: 0 }, start = Date.now();
  const target = only.id ? sql`and c.id = ${/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(only.id) ? only.id : null}` : only.slug ? sql`and c.slug = ${only.slug}` : sql``;
  for (const { id } of await sql`select c.id from campaigns c where (${dueAll(sql, at)} or ${dueSocial(sql, at)}) ${target} order by c.updated_at`) {
    // 函式時限 60 秒：做不完的下次繼續，並回報失敗讓人看得到
    if (Date.now() - start > 40000) { n.left++; continue; }
    try {
      await settle(id); // 還在等開獎的先結算，得獎名稱才來得及公開
      await sql.begin(async t => {
        const tx = t as unknown as postgres.Sql;
        await tx`select 1 from campaigns where id = ${id} for update`;
        // 拿到鎖之後再判斷一次，主辦方可能剛好存檔
        const [c] = await tx`select c.status, ${dueAll(tx, at)} as whole, ${dueSocial(tx, at)} as social from campaigns c where c.id = ${id}`;
        if (!c) return;
        if (c.whole && c.status === 'draft') { await tx`delete from campaigns where id = ${id}`; n.deleted++; }
        else if (c.whole) { await purge(tx, id); n.purged++; }
        else if (c.social) { await purgeSocial(tx, id); n.social++; }
      });
    } catch (e: any) { n.failed++; logErr('sweep ' + id, e); }
  }
  // 該刪的沒刪成功時，不能繼續把過期的個資拿出來用
  if ((only.id || only.slug) && n.failed) throw new ApiError(503, 'server');
  if (!only.id && !only.slug) {
    await sql`delete from auth_sessions where "expiresAt" < ${at}`; await sql`delete from auth_verifications where "expiresAt" < ${at}`;
    await sql`delete from rate_limits where slot < ${Math.floor(+at / 1000) - 86400}`;
  }
  return n;
}

// 主辦方手動刪除：沒開獎的整個刪掉；開過獎的刪掉個資，公開的開獎紀錄保留
export async function removeCampaign(id: string, ws: string): Promise<'deleted' | 'purged'> {
  return db().begin(async t => {
    const tx = t as unknown as postgres.Sql, c = await owned(id, ws, tx, true);
    if (c.status === 'draft') { await tx`delete from campaigns where id = ${id}`; return 'deleted'; }
    if ((await tx`select 1 from draws where campaign_id = ${id} and settled_at is null`).length) throw new ApiError(409, 'pending');
    if (!c.purged_at) await purge(tx, id);
    return 'purged';
  }) as Promise<'deleted' | 'purged'>;
}

// 參加者要求刪除自己的資料：開獎前是移除報名（公開移除數），開獎後只清掉這個人的個資
export async function removeSignups(id: string, ws: string, ids: string[]) {
  if (!ids.length || ids.length > 1000 || !ids.every(x => /^[0-9a-f-]{36}$/.test(x))) throw new ApiError(404, 'notFound');
  await db().begin(async t => {
    const tx = t as unknown as postgres.Sql, c = await owned(id, ws, tx, true);
    if ((await tx`select 1 from draws where campaign_id = ${id} and settled_at is null`).length) throw new ApiError(409, 'pending');
    const gone = await tx`delete from signups where campaign_id = ${id} and id in ${tx(ids)} returning id`;
    if (!gone.length) throw new ApiError(404, 'notFound');
    if (c.status === 'draft') await tx`update campaigns set removed = removed + ${gone.length} where id = ${id}`;
    else await forget(tx, id, tx`person_key in ${tx(gone.map(x => 'form#' + x.id))}`);
  });
}

// 刪除帳號：草稿全刪，開過獎的清掉個資後變成無主
// 回傳原本連結的 Discord 伺服器，讓機器人離開
export async function removeAccount(userId: string, email: string): Promise<string[]> {
  return db().begin(async t => {
    const tx = t as unknown as postgres.Sql;
    // 先鎖工作區再鎖活動；拿到鎖之後才查有沒有等待中的開獎，看到的才是最新狀態
    const [w] = await tx`select id from workspaces where owner_id = ${userId} for update`;
    const mine = w ? await tx`select id, status, purged_at from campaigns where workspace_id = ${w.id} order by id for update` : [];
    if (mine.length && (await tx`select 1 from draws where campaign_id in ${tx(mine.map(c => c.id))} and settled_at is null`).length) throw new ApiError(409, 'pending');
    for (const c of mine) {
      if (c.status === 'draft') { await tx`delete from campaigns where id = ${c.id}`; continue; }
      if (!c.purged_at) await purge(tx, c.id);
      await tx`update campaigns set workspace_id = null where id = ${c.id}`;
    }
    const guilds = w ? await tx`delete from discord_guilds where workspace_id = ${w.id} returning guild_id` : [];
    await tx`delete from workspaces where owner_id = ${userId}`;
    await tx`delete from auth_verifications where value like ${'%' + JSON.stringify(email).replace(/[%_\\]/g, '\\$&') + '%'}`;
    await tx`delete from auth_users where id = ${userId}`;
    return guilds.map(g => g.guild_id as string);
  }) as Promise<string[]>;
}
