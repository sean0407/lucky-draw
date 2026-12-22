import 'server-only';
import { createHash } from 'node:crypto';
import { datesOf, type Dates, code, owned, pageVer, pageVerOf } from './campaigns';
import { canonical } from './draw';
import { sweep } from './retention';
import { brandOf } from './brand';
import type { Brand } from './color';
import { db } from './db';
import { disposable } from './disposable';
import { count } from './stats';
import { ApiError } from './http';
import { cleanJpeg } from './image';
import { EMPTY_PAGE, LIMITS, type Page, type Prize } from './types';
import type { PageInput, SignupInput } from './validate';

export type EntryPage = { slug: string; title: string; organizer: string; prizes: Prize[]; page: Page; rev: number; closesAt: string | null; retentionDays: number; image: boolean; brand: Brand; state: 'open' | 'closed' };
const isSlug = (s: string) => /^[a-z0-9]{10}$/.test(s);

// 公開頁：從沒開放過報名的活動當作不存在
export async function entryPage(slug: string): Promise<EntryPage | null> {
  if (!isSlug(slug)) return null;
  await sweep({ slug });
  const [c] = await db()`select id, workspace_id, slug, title, organizer, prizes, page, page_open, page_rev, closes_at, retention_days, image is not null as image, status, purged_at, closes_at > now() as intime,
    exists (select 1 from signups s where s.campaign_id = campaigns.id) as used from campaigns where slug = ${slug}`;
  if (!c || c.purged_at || (!c.page_open && !c.used)) return null;
  return { slug, title: c.title, organizer: c.organizer, prizes: c.prizes, brand: await brandOf(c.workspace_id), page: { ...EMPTY_PAGE, ...c.page }, rev: c.page_rev, closesAt: c.closes_at?.toISOString() ?? null, retentionDays: c.retention_days, image: c.image, state: c.page_open && c.intime && c.status === 'draft' ? 'open' : 'closed' };
}
export async function entryImage(slug: string): Promise<Buffer | null> {
  return (await entryPage(slug))?.image ? (await db()`select image from campaigns where slug = ${slug}`)[0]?.image ?? null : null;
}

export async function signUp(slug: string, s: SignupInput, via = 'direct'): Promise<{ code: string; share: string }> {
  if (!isSlug(slug)) throw new ApiError(404, 'notFound');
  if (disposable(s.email)) throw new ApiError(400, 'disposable');
  return db().begin(async tx => {
    // 鎖住這個活動：和「鎖定名單」互斥，也讓最後幾個名額一個一個來
    if (!(await tx`select 1 from campaigns where slug = ${slug} for update`).length) throw new ApiError(404, 'notFound');
    // 等鎖的時候可能已經過了截止時間，拿到鎖之後才看時鐘
    const [c] = await tx`select id, title, organizer, prizes, page, page_open, page_rev, retention_days, closes_at, status, closes_at > clock_timestamp() as intime from campaigns where slug = ${slug}`;
    // 上次其實報名成功，只是回應沒送到：信箱和這台裝置的隨機代碼都相同才回傳編號，只知道信箱的人拿不到。
    // 放在其他檢查之前，剛好截止或頁面改版也拿得回來
    const retry = s.retry ? createHash('sha256').update(s.retry).digest('hex') : null;
    if (retry) { const [x] = await tx`select code, share from signups where campaign_id = ${c.id} and email_key = ${s.emailKey} and retry_hash = ${retry}`; if (x) return { code: x.code, share: x.share }; }
    if (!c.page_open || !c.intime || c.status !== 'draft') throw new ApiError(409, 'closed');
    if (c.page_rev !== s.rev) throw new ApiError(409, 'pageChanged');
    const fields = (c.page as Page).fields;
    if (fields.some((f, i) => f.required && !s.answers[i])) throw new ApiError(400, 'required');
    if ((await tx`select 1 from signups where campaign_id = ${c.id} and email_key = ${s.emailKey}`).length) throw new ApiError(409, 'already');
    const [{ n }] = await tx`select (select count(*) from signups where campaign_id = ${c.id})::int + (select count(*) from entries where campaign_id = ${c.id})::int as n`;
    if (n >= LIMITS.entries) throw new ApiError(409, 'full');
    await tx`insert into page_versions ${tx({ campaign_id: c.id, rev: c.page_rev, content: tx.json({ title: c.title, organizer: c.organizer, prizes: c.prizes, page: c.page, closesAt: c.closes_at.toISOString(), retentionDays: c.retention_days }) } as any)} on conflict do nothing`;
    const no = code(8), share = code(8);
    // 邀請人必須是同一個活動裡的報名者；邀請功能沒開或代碼不對就當作沒有邀請人
    const ref = s.ref && (c.page as Page).invite > 0 && (await tx`select 1 from signups where campaign_id = ${c.id} and share = ${s.ref}`).length ? s.ref : null;
    const r = await tx`insert into signups ${tx({ campaign_id: c.id, code: no, share, ref, name: s.name, email: s.email, email_key: s.emailKey, answers: tx.json(fields.map((_, i) => s.answers[i] ?? '')), page_rev: c.page_rev, retry_hash: retry } as any)} on conflict (campaign_id, email_key) do nothing returning 1`;
    if (!r.length) throw new ApiError(409, 'already');
    await count(tx as any, c.id, 'signup', via);
    return { code: no, share };
  }) as Promise<{ code: string; share: string }>;
}

// seen：畫面載入或上次存好時的設定指紋。tried：這個分頁送過但沒收到回應的內容，其中一次可能已經存成功
export async function savePage(id: string, ws: string, p: PageInput, from?: { seen: string; tried: PageInput[] }): Promise<{ rev: number; ver: string; dates: Dates }> {
  return db().begin(async t => {
    const tx = t as any, c = await owned(id, ws, tx, true);
    if (c.status !== 'draft') throw new ApiError(409, 'locked');
    // 別的分頁改過就停下來，不能用舊畫面把已經關閉的報名又打開
    if (from) { const now = pageVerOf(c); if (now !== from.seen && !from.tried.some(x => pageVer(x.page, x.open, x.closesAt ?? c.closes_at, x.retentionDays) === now)) throw new ApiError(409, 'stale'); }
    if (p.open && !c.organizer) throw new ApiError(400, 'organizer');
    // 截止後仍可修改說明；只是不能把截止時間改成另一個已經過去的時間
    if (p.open && Date.parse(p.closesAt!) <= Date.now() && !(c.page_open && +c.closes_at === Date.parse(p.closesAt!))) throw new ApiError(400, 'closes');
    const [{ first }] = await tx`select min(created_at) as first from signups where campaign_id = ${id}`, used = Boolean(first);
    // 保存期限從截止時間算：有人報名後不能清掉截止時間，也不能一直往後延
    const closesAt = p.closesAt ?? (used ? c.closes_at.toISOString() : null);
    if (closesAt && +new Date(closesAt) !== +(c.closes_at ?? 0) && Date.parse(closesAt) > +(first ?? Date.now()) + 366 * 86400000) throw new ApiError(400, 'closesFar');
    // 截止時間填成過去，會讓報名資料馬上到期被刪掉
    if (used && closesAt && +new Date(closesAt) !== +c.closes_at && Date.parse(closesAt) <= Date.now()) throw new ApiError(400, 'closes');
    // 已有人報名後，不能改欄位（答案會對不上）、不能延長保存期限（和參加者同意的不同）
    if (used && canonical(c.page.fields) !== canonical(p.page.fields)) throw new ApiError(409, 'fieldsUsed');
    if ((used || c.removed > 0) && (c.page.invite ?? 0) !== p.page.invite) throw new ApiError(409, 'inviteUsed'); // 參加規則不能中途改
    if (used && p.retentionDays > c.retention_days) throw new ApiError(409, 'retentionUsed');
    const [r] = await tx`update campaigns set page = ${tx.json(p.page)}, page_open = ${p.open}, closes_at = ${closesAt}, retention_days = ${p.retentionDays}, page_rev = page_rev + 1, updated_at = now() where id = ${id} returning *`;
    return { rev: r.page_rev, ver: pageVerOf(r), dates: datesOf(r, used) };
  }) as Promise<{ rev: number; ver: string; dates: Dates }>;
}

export async function saveImage(id: string, ws: string, b: Buffer | null) {
  if ((await owned(id, ws)).status !== 'draft') throw new ApiError(409, 'locked');
  if (b && b.length > LIMITS.image) throw new ApiError(400, 'image');
  if (b) try { b = cleanJpeg(b, 1600); } catch { throw new ApiError(400, 'image'); }
  if (!(await db()`update campaigns set image = ${b}, page_rev = page_rev + 1 where id = ${id} and workspace_id = ${ws} and status = 'draft' returning 1`).length) throw new ApiError(409, 'locked');
}

export async function ownerImage(id: string, ws: string): Promise<Buffer | null> { return (await owned(id, ws)).image; }

export type Signup = { id: string; code: string; name: string; email: string; answers: string[]; at: string; invited: number };
export async function listSignups(id: string, ws: string, seen?: string | null): Promise<Signup[] | null> {
  await sweep({ id }); await owned(id, ws);
  // 畫面定時更新時先比對，沒有變就不重送整份名單
  if (seen) { const [x] = await db()`select count(*)::int as n, (select id from signups where campaign_id = ${id} order by created_at desc, id desc limit 1) as last from signups where campaign_id = ${id}`; if (seen === `${x.n}-${x.last ?? ''}`) return null; }
  return (await db()`select id, code, name, email, answers, created_at, (select count(*) from signups x where x.campaign_id = ${id} and x.ref = s.share)::int as invited from signups s where campaign_id = ${id} order by created_at, id`).map(r => ({ id: r.id, code: r.code, name: r.name, email: r.email, answers: r.answers, at: r.created_at.toISOString(), invited: r.invited }));
}
