import 'server-only';
import { randomBytes } from 'node:crypto';
import type postgres from 'postgres';
import { brandOf } from './brand';
import type { Brand } from './color';
import { db } from './db';
import { planOf } from './plan';
import { applyRules, maskName } from './filter';
import { signupEntry } from './entry';
import { norm } from './parse';
import { activeWinners, canonical, hash, commitment, wonKey, validReplace, labelHash, listHash, runDraw, ticketHash, type DrawSpec, type Label, type PrizeResult, type Ticket } from './draw';
import { fetchRound, futureRound, QUICKNET, randomnessOf, roundTime, verifyBeacon, type Beacon } from './drand';
import { ApiError } from './http';
import { sweep } from './retention';
import { EMPTY_PAGE, LIMITS, SOCIAL, SOCIAL_DAYS, type Entry, type Page, type Prize, type Rules, type Source } from './types';
import type { CampaignInput } from './validate';

type Row = Record<string, any>;
export const code = (n: number) => { // 去掉易混淆字元；拒絕取樣避免偏差
  const A = 'abcdefghjkmnpqrstuvwxyz23456789';
  let s = '';
  while (s.length < n) for (const b of randomBytes(n)) if (b < 256 - (256 % A.length) && s.length < n) s += A[b % A.length];
  return s;
};

// 測試可替換亂數來源
export const beacon = { future: () => futureRound(), get: (r: number): Promise<Beacon> => fetchRound(r), cooldown: 3000 };

async function putEntries(tx: postgres.Sql, id: string, entries: Entry[]) {
  await tx`delete from entries where campaign_id = ${id}`;
  for (let i = 0; i < entries.length; i += 2000) {
    const rows = entries.slice(i, i + 2000).map((e, j) => ({ campaign_id: id, seq: i + j, source: e.source, ext_id: e.id, name: e.name, body: e.text, at: e.time, tags: tx.json(e.tags), batch: e.batch ?? '' }));
    await tx`insert into entries ${tx(rows as any)}`;
  }
}

// 保存期限從最早一批社群匯入算起；沒說時間就沿用原本的，不能因為重新存檔就往後延
const socialAt = (c: CampaignInput, old: Date | null) => (c.entries.some(e => SOCIAL.includes(e.source)) ? c.importedAt ?? old ?? new Date() : null);

// 活動頁設定的指紋：存檔時拿來確認別的分頁沒有改過。只看設定內容，同一個分頁改標題或換圖片不受影響
export const pageVer = (page: any, open: boolean, closesAt: Date | string | null, retentionDays: number) => hash(canonical({ page: { ...EMPTY_PAGE, ...page }, open, closesAt: closesAt ? new Date(closesAt).toISOString() : null, retentionDays }));
export const pageVerOf = (c: any) => pageVer(c.page, c.page_open, c.closes_at, c.retention_days);

export async function createCampaign(ws: string, c: CampaignInput) {
  const sql = db();
  const row = await sql.begin(async t => {
    const tx = t as unknown as postgres.Sql;
    // 鎖住工作區，同時送出很多次也不會超過上限
    const [w] = await tx`select plan from workspaces where id = ${ws} for update`;
    if ((await tx`select count(*)::int as n from campaigns where workspace_id = ${ws} and status = 'draft'`)[0].n >= planOf(w.plan).drafts) throw new ApiError(409, 'tooManyDrafts');
    const [r] = await tx`insert into campaigns ${tx({ slug: code(10), workspace_id: ws, title: c.title, organizer: c.organizer, prizes: tx.json(c.prizes), rules: tx.json(c.rules), partial: c.partial, social_at: socialAt(c, null) } as any)} returning *`;
    await putEntries(tx, r.id, c.entries);
    return r;
  });
  return { id: row.id as string, slug: row.slug as string, pageVer: pageVerOf(row) };
}

// 所有管理功能都經過這裡：不屬於這個工作區的活動一律當作不存在
export async function owned(id: string, ws: string, sql: postgres.Sql = db(), lock = false): Promise<Row> {
  if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id) || !ws) throw new ApiError(404, 'notFound');
  const [c] = lock ? await sql`select * from campaigns where id = ${id} and workspace_id = ${ws} for update` : await sql`select * from campaigns where id = ${id} and workspace_id = ${ws}`;
  if (!c) throw new ApiError(404, 'notFound');
  return c;
}

export type CampaignRow = { id: string; title: string; status: 'draft' | 'locked'; people: number; createdAt: string; purged: boolean; open: boolean };
export async function listCampaigns(ws: string): Promise<CampaignRow[]> {
  const rows = await db()`select id, title, status, created_at, purged_at, status = 'draft' and page_open and coalesce(closes_at > now(), false) as open, case when status = 'locked' then (select count(*) from participants p where p.campaign_id = c.id) else (select count(*) from entries e where e.campaign_id = c.id) + (select count(*) from signups s where s.campaign_id = c.id) end::int as people
    from campaigns c where workspace_id = ${ws} order by created_at desc limit 200`;
  return rows.map(r => ({ id: r.id, title: r.title, status: r.status, people: r.people, createdAt: new Date(r.created_at).toISOString(), purged: Boolean(r.purged_at), open: r.open }));
}

const toEntry = (r: Row): Entry => ({ source: r.source, id: r.ext_id, name: r.name, text: r.body, time: r.at ? new Date(r.at).toISOString() : null, tags: r.tags, batch: r.batch });
const loadEntries = async (sql: postgres.Sql, id: string) => (await sql`select * from entries where campaign_id = ${id} order by seq`).map(toEntry);

// version 是編輯者看到的版本；別的分頁先存過就拒絕，避免互相覆蓋
export async function updateCampaign(id: string, ws: string, c: CampaignInput, version: number, save = { id: '', attempt: 0 }): Promise<{ version: number; people: number; dates: Dates }> {
  return db().begin(async t => {
    const tx = t as unknown as postgres.Sql;
    const cur = await owned(id, ws, tx, true);
    if (cur.status !== 'draft') throw new ApiError(409, 'locked');
    // 之前送的其實存成功了，只是回應沒送到：同一個代碼、次數比較大就接著存，不當成別人改過。
    // 連續幾次都沒收到回應也能接上；晚到的舊請求次數比較小，不會蓋掉新的
    const [last, tried] = (cur.save_id ?? '').split('.'), resend = cur.version > version && save.id !== '' && last === save.id && save.attempt > Number(tried);
    if (cur.version !== version && !resend) throw new ApiError(409, 'stale');
    const [{ n }] = await tx`select count(*)::int as n from signups where campaign_id = ${id}`;
    if (n + c.entries.length > LIMITS.entries) throw new ApiError(400, 'tooManyEntries');
    if (cur.page_open && !c.organizer) throw new ApiError(400, 'organizer');
    if (n && c.organizer !== cur.organizer) throw new ApiError(409, 'organizerUsed'); // 參加者同意把資料交給誰，不能事後換
    // 報名頁上看得到的內容有變，就換新版本，參加者同意的才會是他看到的那一版
    const seen = cur.title === c.title && cur.organizer === c.organizer && canonical(cur.prizes) === canonical(c.prizes);
    const [row] = await tx`update campaigns set ${tx({ page_rev: cur.page_rev + (seen ? 0 : 1), title: c.title, organizer: c.organizer, prizes: tx.json(c.prizes), rules: tx.json(c.rules), partial: c.partial, social_at: socialAt(c, cur.social_at), updated_at: new Date(), version: cur.version + 1, save_id: save.id ? `${save.id}.${save.attempt}` : null } as any)} where id = ${id} returning *`;
    await putEntries(tx, id, c.entries);
    return { version: cur.version + 1, people: applyRules(c.entries, c.rules).people.length, dates: datesOf(row, n > 0) };
  }) as Promise<{ version: number; people: number; dates: Dates }>;
}

// 公開的規則不列出被排除的帳號，只給數量
const publicRules = (r: Rules, invite: number) => ({ ...(invite && { invite }), dedupe: r.dedupe, uniqueWinners: r.uniqueWinners, keywords: r.keywords, deadline: r.deadline, minTags: r.minTags, hosts: r.hosts.length, block: r.block.length });

async function insertDraw(tx: postgres.Sql, id: string, spec: DrawSpec) {
  // 輪次必須仍在未來，確保鎖定時沒人知道亂數
  if (roundTime(spec.round) <= Date.now() + 2000) throw new ApiError(503, 'beacon');
  await tx`insert into draws ${tx({ campaign_id: id, seq: spec.seq, round: spec.round, spec: tx.json(spec as any), commitment: commitment(spec) } as any)}`;
}
async function nextRound() {
  try { return await beacon.future(); } catch { throw new ApiError(503, 'beacon'); }
}

// 只鎖定主辦方在確認視窗看到的那一版、那個人數
export async function lockCampaign(id: string, ws: string, seen: { version: number; people: number }) {
  await sweep({ id });
  await owned(id, ws);
  const round = await nextRound();
  await db().begin(async t => {
    const tx = t as unknown as postgres.Sql;
    const c = await owned(id, ws, tx, true);
    if (c.status !== 'draft') throw new ApiError(409, 'locked');
    if (c.version !== seen.version) throw new ApiError(409, 'stale');
    const rules = c.rules as Rules, prizes = c.prizes as Prize[];
    const entries = await loadEntries(tx, id);
    const forms = await tx`select id, code, name, created_at, (select count(*) from signups x where x.campaign_id = ${id} and x.ref = s.share)::int as invited from signups s where campaign_id = ${id} order by created_at, id`, invite = forms.length ? ((c.page as Page).invite ?? 0) : 0;
    const codes = new Map(forms.map(s => [`form#${s.id}`, s.code as string]));
    // 確認視窗打開後才進來的報名也算數，所以只比對匯入名單的人數
    if (applyRules(entries, rules).people.length !== seen.people) throw new ApiError(409, 'stale');
    const f = applyRules([...entries, ...forms.map(s => signupEntry({ id: s.id, name: s.name, at: s.created_at.toISOString(), bonus: Math.min(s.invited, invite) }))], rules);
    if (!f.people.length) throw new ApiError(400, 'noPeople');
    if (!prizes.length) throw new ApiError(400, 'noPrizes');
    const rows = f.people.map(p => {
      const salt = randomBytes(16).toString('hex'), h = ticketHash(salt, p.key), label = maskName(p.name), nonce = randomBytes(16).toString('hex');
      return { campaign_id: id, h, weight: p.weight, salt, person_key: p.key, name: p.name, lookup: codes.has(p.key) ? null : norm(p.name), code: codes.get(p.key) ?? null, label, label_nonce: nonce, label_hash: labelHash(h, { label, nonce }) };
    });
    for (let i = 0; i < rows.length; i += 2000) await tx`insert into participants ${tx(rows.slice(i, i + 2000) as any)}`;
    const tickets: Ticket[] = rows.map(r => ({ h: r.h, w: r.weight, m: r.label_hash }));
    await tx`update campaigns set status = 'locked', locked_at = now(), excluded = ${tx.json({ ...f.counts, ...(c.removed && { removed: c.removed }) })} where id = ${id}`;
    await insertDraw(tx, id, { v: 1, draw: c.slug, seq: 1, list: listHash(tickets), people: rows.length, prizes, uniqueWinners: rules.uniqueWinners, prev: '', exclude: [], reason: '', rules: { ...publicRules(rules, invite), ...(c.partial.length && { partial: c.partial }) }, chain: QUICKNET.hash, round });
  });
}

// 重抽：新的輪次、必填原因，之前所有得獎者一律排除，舊紀錄保留
export async function redraw(id: string, ws: string, prizeName: string, qty: number, reason: string, replaces: string[] = []) {
  await owned(id, ws);
  const round = await nextRound();
  await db().begin(async t => {
    const tx = t as unknown as postgres.Sql;
    const c = await owned(id, ws, tx, true);
    if (c.status !== 'locked') throw new ApiError(409, 'notLocked');
    if (c.purged_at) throw new ApiError(409, 'purged');
    const past = await tx`select * from draws where campaign_id = ${id} order by seq`;
    if (past.some(d => !d.settled_at)) throw new ApiError(409, 'pending');
    if (past.length >= 50) throw new ApiError(409, 'tooMany');
    const first = past[0].spec as DrawSpec;
    if (!first.prizes.some(p => p.name === prizeName)) throw new ApiError(400, 'invalid');
    const exclude = [...new Set(past.flatMap(d => (d.result as PrizeResult[]).flatMap(p => p.winners)))].sort();
    if (exclude.length >= first.people) throw new ApiError(400, 'noPeople');
    const left = first.people - exclude.length;
    if (replaces.length > left) throw new ApiError(400, 'replaceFew');
    // 別的分頁可能已經換過同一個人
    if (replaces.length && !validReplace(past as any, prizeName, qty, replaces, left)) throw new ApiError(409, 'replaceStale');
    await insertDraw(tx, id, { ...first, seq: past.length + 1, prizes: [{ name: prizeName, qty }], ...(replaces.length && { replaces: [...replaces].sort() }), prev: past[past.length - 1].commitment, exclude, reason, round });
  });
}

// 同一輪只連一次 drand；失敗後 3 秒內不重試，避免大量訪客同時打外部服務
const inflight = new Map<number, Promise<Beacon | null>>();
function sharedBeacon(round: number) {
  let p = inflight.get(round);
  if (!p) {
    p = beacon.get(round).catch(() => null);
    inflight.set(round, p);
    p.then(b => setTimeout(() => inflight.delete(round), b ? 0 : beacon.cooldown));
  }
  return p;
}

// 亂數公布後結算。任何人打開驗證頁都會觸發，主辦方無法藏住不想要的結果；重複執行結果相同。
export async function settle(campaignId: string): Promise<'done' | 'waiting' | 'beacon'> {
  const sql = db();
  const [d] = await sql`select * from draws where campaign_id = ${campaignId} and settled_at is null order by seq limit 1`;
  if (!d) return 'done';
  const round = Number(d.round);
  if (Date.now() < roundTime(round)) return 'waiting';
  const b = await sharedBeacon(round);
  if (!b) return 'beacon';
  if (b.round !== round || !verifyBeacon(round, b.signature)) return 'beacon';
  await sql.begin(async t => {
    const tx = t as unknown as postgres.Sql;
    await tx`select 1 from campaigns where id = ${campaignId} for update`; // 和刪除個資互斥，避免把剛刪掉的名稱寫回來
    const [cur] = await tx`select * from draws where id = ${d.id} for update`;
    if (cur.settled_at) return;
    const people = await tx`select h, weight, label, label_nonce, label_hash from participants where campaign_id = ${campaignId}`;
    const byH = new Map(people.map(p => [p.h as string, p]));
    const randomness = randomnessOf(b.signature);
    const result = runDraw(cur.spec as DrawSpec, people.map(p => ({ h: p.h, w: p.weight, m: p.label_hash })), randomness);
    const won = result.flatMap(p => p.winners);
    // 名稱若已過期清空，就不公布名稱
    const named = won.filter(h => byH.get(h)!.label), labels = named.length ? Object.fromEntries(named.map(h => [h, { label: byH.get(h)!.label, nonce: byH.get(h)!.label_nonce }])) : null;
    await tx`update draws set signature = ${b.signature}, randomness = ${randomness}, result = ${tx.json(result as any)}, labels = ${labels && tx.json(labels as any)}, settled_at = now() where id = ${d.id}`;
  });
  return 'done';
}

export type PublicDraw = { seq: number; round: number; roundAt: number; spec: DrawSpec; commitment: string; signature: string | null; randomness: string | null; result: PrizeResult[] | null; labels: Record<string, Label> | null; createdAt: string };
export type PublicCampaign = { slug: string; signup: boolean; title: string; organizer: string; status: 'draft' | 'locked'; lockedAt: string | null; excluded: Record<string, number>; people: number; brand: Brand; tickets: Ticket[]; draws: PublicDraw[] };

const pubDraw = (d: Row): PublicDraw => ({ seq: d.seq, round: Number(d.round), roundAt: roundTime(Number(d.round)), spec: d.spec, commitment: d.commitment, signature: d.signature, randomness: d.randomness, result: d.result, labels: d.labels, createdAt: new Date(d.created_at).toISOString() });

// 公開資料用白名單組出來，不直接回傳資料列
export async function publicCampaign(slug: string): Promise<PublicCampaign | null> {
  if (!/^[a-z0-9]{10}$/.test(slug)) return null;
  const sql = db();
  await sweep({ slug });
  const [c] = await sql`select id, workspace_id, slug, title, organizer, status, locked_at, excluded, page_open and closes_at > now() as signup from campaigns where slug = ${slug}`;
  if (!c) return null;
  if (c.status === 'locked') await settle(c.id);
  const tickets = c.status === 'locked' ? await sql`select h, weight, label_hash from participants where campaign_id = ${c.id} order by h` : [];
  const draws = await sql`select * from draws where campaign_id = ${c.id} order by seq`;
  return { slug: c.slug, signup: c.status === 'draft' && Boolean(c.signup), title: c.title, organizer: c.organizer, status: c.status, lockedAt: c.locked_at ? new Date(c.locked_at).toISOString() : null, excluded: c.excluded, people: tickets.length, brand: await brandOf(c.workspace_id), tickets: tickets.map(t => ({ h: t.h, w: t.weight, m: t.label_hash })), draws: draws.map(pubDraw) };
}

// 公開頁開著時用來確認有沒有新的開獎，不必每次重新下載整份名單
export const drawCount = async (slug: string): Promise<number> => (/^[a-z0-9]{10}$/.test(slug) ? (await db()`select count(*)::int as n from draws d join campaigns c on c.id = d.campaign_id where c.slug = ${slug}`)[0].n : 0);

export async function lookup(slug: string, name: string) {
  const sql = db();
  if (!/^[a-z0-9]{10}$/.test(slug)) throw new ApiError(404, 'notFound');
  await sweep({ slug });
  const [c] = await sql`select id, status from campaigns where slug = ${slug}`;
  if (!c || c.status !== 'locked') throw new ApiError(404, 'notFound');
  // 有人的資料已經刪除時，查不到不能說「不在名單」
  const [{ gone, forms }] = await sql`select count(*) filter (where person_key is null)::int as gone, count(code)::int as forms from participants where campaign_id = ${c.id}`;
  const none = { state: gone ? ('expired' as const) : forms ? ('code' as const) : ('out' as const), won: false };
  const n = norm(name);
  const no = n.replace(/[\s-]/g, '');
  // 活動頁報名的人只能用編號查，別人知道姓名也查不到
  let rows: Row[] = /^[a-z0-9]{8}$/.test(no) ? await sql`select h from participants where campaign_id = ${c.id} and code = ${no}` : [];
  if (!rows.length) rows = await sql`select h from participants where campaign_id = ${c.id} and lookup in ${sql([n, '@' + n, n.replace(/^@/, '')])}`;
  // 多人同名時無法確認是哪一位，不能告訴對方「你中獎了」
  if (rows.length !== 1) return rows.length ? { state: 'many' as const, won: false } : none;
  await settle(c.id);
  // 被換掉的人已經不是得獎者
  const draws = await sql`select seq, spec, result from draws where campaign_id = ${c.id} order by seq` as any, h = rows[0].h;
  return { state: 'in' as const, won: Boolean(draws[0]?.spec.prizes.some((p: Prize) => activeWinners(draws, p.name).includes(h))) };
}

const DAY = 86400000;
// 預計刪除的日期，算法要和 retention.ts 的 dueAll、dueSocial 一致
export type Dates = { deleteAt: string | null; socialUntil: string | null };
export const datesOf = (c: any, used: boolean): Dates => {
  const deleteAt = c.purged_at ? null : new Date(c.locked_at ? +c.locked_at + c.retention_days * DAY : used ? +(c.closes_at ?? c.updated_at) + c.retention_days * DAY : Math.max(+c.updated_at, +(c.closes_at ?? 0)) + 90 * DAY).toISOString(), social = c.social_at ? new Date(+c.social_at + SOCIAL_DAYS * DAY).toISOString() : null;
  // 整個抽獎更早刪除時，社群資料也在那天一起刪，不再顯示較晚的日期
  return { deleteAt, socialUntil: social && deleteAt && social >= deleteAt ? null : social };
};
export type OwnerCampaign = { id: string; slug: string; title: string; organizer: string; prizes: Prize[]; rules: Rules; partial: Source[]; importedAt: string | null; status: 'draft' | 'locked'; entries: Entry[]; excluded: Record<string, number>; version: number; people: number; page: Page; open: boolean; pageRev: number; pageVer: string; closesAt: string | null; retentionDays: number; image: boolean; site: string | null; purged: boolean; deleteAt: string | null; socialUntil: string | null; brand: Brand; handling: Record<string, Handling>; draws: (PublicDraw & { names: Record<string, string>; contacts: Record<string, Contact> })[] };
// 兌獎進度只有主辦方看得到，不影響開獎結果
export type Handling = 'contacted' | 'replied' | 'sent';
export async function setHandling(id: string, ws: string, prize: string, h: string, status: string) {
  // 鎖住活動再確認資格：和刪除個資、重抽互斥，不會把剛刪掉的紀錄寫回來
  await db().begin(async t => {
    const tx = t as unknown as postgres.Sql, c = await owned(id, ws, tx, true);
    if (c.purged_at) throw new ApiError(409, 'purged');
    if (!['', 'contacted', 'replied', 'sent'].includes(status) || !activeWinners((await tx`select seq, spec, result from draws where campaign_id = ${id} order by seq`) as any, prize).includes(h)) throw new ApiError(409, 'replaceStale');
    if (!(await tx`select 1 from participants where campaign_id = ${id} and h = ${h} and name is not null`).length) throw new ApiError(409, 'purged');
    if (!status) await tx`delete from winner_status where campaign_id = ${id} and prize = ${prize} and h = ${h}`;
    else await tx`insert into winner_status ${tx({ campaign_id: id, prize, h, status })} on conflict (campaign_id, prize, h) do update set status = excluded.status, updated_at = now()`;
  });
}
export type Contact = { code: string; email: string; answers: string[] };
export async function ownerCampaign(id: string, ws: string): Promise<OwnerCampaign> {
  const sql = db();
  await sweep({ id });
  const c = await owned(id, ws);
  if (c.status === 'locked') await settle(id);
  const draws = (await sql`select * from draws where campaign_id = ${id} order by seq`).map(pubDraw);
  const won = [...new Set(draws.flatMap(d => d.result?.flatMap(p => p.winners) ?? []))];
  const names = won.length ? Object.fromEntries((await sql`select h, name from participants where campaign_id = ${id} and h in ${sql(won)}`).map(r => [r.h, r.name ?? ''])) : {};
  const contacts = won.length ? Object.fromEntries((await sql`select p.h, s.code, s.email, s.answers from participants p join signups s on p.person_key = 'form#' || s.id where p.campaign_id = ${id} and s.campaign_id = ${id} and p.h in ${sql(won)}`).map(r => [r.h, { code: r.code, email: r.email, answers: r.answers }])) : {};
  const [{ n }] = await sql`select count(*)::int as n from participants where campaign_id = ${id}`;
  const used = c.status === 'draft' && (await sql`select 1 from signups where campaign_id = ${id} limit 1`).length > 0;
  const handling = Object.fromEntries((await sql`select prize, h, status from winner_status where campaign_id = ${id}`).filter(r => activeWinners(draws as any, r.prize).includes(r.h)).map(r => [wonKey(r.prize, r.h), r.status as Handling]));
  return { brand: await brandOf(ws), handling, page: { ...EMPTY_PAGE, ...c.page }, open: c.page_open, pageRev: c.page_rev, pageVer: pageVerOf(c), closesAt: c.closes_at?.toISOString() ?? null, retentionDays: c.retention_days, image: Boolean(c.image), site: process.env.APP_URL?.replace(/\/$/, '') || null, purged: Boolean(c.purged_at), ...datesOf(c, used), id, slug: c.slug, title: c.title, organizer: c.organizer, prizes: c.prizes, rules: c.rules, partial: c.partial, importedAt: c.social_at?.toISOString() ?? null, status: c.status, entries: c.status === 'draft' ? await loadEntries(sql, id) : [], excluded: c.excluded, version: c.version, people: n, draws: draws.map(d => ({ ...d, names, contacts })) };
}

