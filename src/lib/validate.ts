import { DEFAULT_RULES, LIMITS as L, SOCIAL, SOCIAL_DAYS, type Page, type Entry, type Prize, type Rules, type Source } from './types';
import { tagsIn } from './parse';

export type CampaignInput = { title: string; organizer: string; prizes: Prize[]; rules: Rules; entries: Entry[]; partial: Source[]; importedAt: string | null };
export class InvalidInput extends Error {}

// 超過上限一律拒絕，不截斷：默默截斷會改變抽獎資格
const str = (v: unknown, max: number, code: string) => {
  if (typeof v !== 'string') return '';
  // 去掉控制字元與改變文字方向的字元；只有看不見字元的視為空白
  const s = v.replace(/[\0-\x08\x0b\x0c\x0e-\x1f\x7f\u202a-\u202e\u2066-\u2069]/g, '').toWellFormed().trim();
  if (!/[^\s\p{Cf}\p{Cc}\p{Mn}\u115f\u1160\u3164\uffa0]/u.test(s)) return '';
  if (s.length > max && [...s].length > max) throw new InvalidInput(code);
  return s;
};
const strs = (v: unknown) => {
  if (!Array.isArray(v)) return [];
  if (v.length > L.list) throw new InvalidInput('listLong');
  return v.map(x => str(x, L.name, 'nameLong')).filter(Boolean);
};
const date = (v: unknown) => (typeof v === 'string' && v && !isNaN(Date.parse(v)) ? new Date(v).toISOString() : null);
const SOURCES: Source[] = ['paste', 'csv', 'youtube', 'discord'];

export function cleanPrizes(v: unknown, fallback: (i: number) => string = i => `#${i + 1}`): Prize[] {
  if (!Array.isArray(v) || !v.length || v.length > L.prizes) throw new InvalidInput('prizes');
  const used = new Set<string>();
  const out = v.map((p, i) => {
    const qty = Number(p?.qty), base = str(p?.name, L.name, 'fieldLong') || fallback(i);
    if (!Number.isInteger(qty) || qty < 1) throw new InvalidInput('prizes');
    let name = base, n = 2;
    while (used.has(name)) { const tail = ` (${n++})`; name = base.slice(0, L.name - tail.length) + tail; }
    used.add(name);
    return { name, qty };
  });
  if (out.reduce((a, p) => a + p.qty, 0) > L.winners) throw new InvalidInput('tooManyWinners');
  return out;
}

export function cleanReason(v: unknown): string {
  const s = str(v, L.reason, 'fieldLong');
  if (!s) throw new InvalidInput('reason');
  // 重抽原因永久公開，擋掉明顯的 Email 與電話
  if (/\S+@\S+\.\S+/.test(s) || /(?:\d[\s().-]*){8,}/.test(s.normalize('NFKC'))) throw new InvalidInput('pii');
  return s;
}

export function cleanCampaign(v: any): CampaignInput {
  const title = str(v?.title, L.title, 'fieldLong');
  if (!title) throw new InvalidInput('title');
  if (!Array.isArray(v.entries)) throw new InvalidInput('invalid');
  if (v.entries.length > L.entries) throw new InvalidInput('tooManyEntries');
  const r = v.rules ?? {};
  // 放超過 30 天的社群名單不能再存回來
  const stale = Date.parse(date(v.importedAt) ?? '') < Date.now() - SOCIAL_DAYS * 86400000;
  const entries = v.entries.map((e: any): Entry => {
    const name = str(e?.name, L.name, 'nameLong'), text = str(e?.text, L.text, 'textLong');
    return { source: SOURCES.includes(e?.source) ? e.source : 'paste', id: str(e?.id, 100, 'nameLong'), name, text, time: date(e?.time), tags: tagsIn(name, text), batch: str(e?.batch, 200, 'nameLong') };
  }).filter((e: Entry) => e.name && !(stale && SOCIAL.includes(e.source)));
  const has = SOCIAL.filter(x => entries.some((e: Entry) => e.source === x));
  return {
    // 只有真的還有那個來源的名單，才算不完整；匯入時間不能是未來
    partial: has.filter(x => Array.isArray(v.partial) && v.partial.includes(x)), importedAt: has.length && date(v.importedAt) ? [date(v.importedAt)!, new Date().toISOString()].sort()[0] : null,
    title, organizer: str(v.organizer, L.title, 'fieldLong'), prizes: cleanPrizes(v.prizes), entries,
    rules: {
      dedupe: typeof r.dedupe === 'boolean' ? r.dedupe : DEFAULT_RULES.dedupe,
      uniqueWinners: typeof r.uniqueWinners === 'boolean' ? r.uniqueWinners : DEFAULT_RULES.uniqueWinners,
      hosts: strs(r.hosts), block: strs(r.block), keywords: strs(r.keywords), deadline: date(r.deadline),
      minTags: Math.min(20, Math.max(0, Math.floor(Number(r.minTags) || 0))),
    },
  };
}

// 只收 https 網址，擋掉 javascript: 這類連結
const link = (v: unknown) => { const s = str(v, 500, 'links'); if (!s) return ''; try { const u = new URL(s); if (u.protocol !== 'https:' || u.username) throw 0; return u.href; } catch { throw new InvalidInput('links'); } };
export type PageInput = { page: Page; open: boolean; closesAt: string | null; retentionDays: number };
export function cleanPage(v: any): PageInput {
  const f = Array.isArray(v?.fields) ? v.fields : [];
  if (f.length > L.fields) throw new InvalidInput('fieldLong');
  const page: Page = {
    intro: str(v?.intro, L.intro, 'fieldLong'), terms: str(v?.terms, L.terms, 'fieldLong'), contact: str(v?.contact, 254, 'fieldLong'),
    invite: Number(v?.invite ?? 0),
    links: (Array.isArray(v?.links) ? v.links : []).map((x: any) => ({ id: /^[a-z0-9]{8}$/.test(x?.id) ? x.id : '', label: str(x?.label, 30, 'fieldLong'), url: link(x?.url) })).filter((x: any) => x.label || x.url),
    fields: f.map((x: any) => ({ label: str(x?.label, L.title, 'fieldLong'), required: x?.required === true })).filter((x: any) => x.label),
  };
  if (!Number.isInteger(page.invite) || page.invite < 0 || page.invite > L.invite) throw new InvalidInput('invalid');
  if (page.links.length > L.links || new Set(page.links.map(x => x.id)).size < page.links.length || page.links.some(x => !x.id || !x.label || !x.url)) throw new InvalidInput('links');
  const retentionDays = Number(v?.retentionDays), closesAt = date(v?.closesAt), open = v?.open === true;
  if (!Number.isInteger(retentionDays) || retentionDays < 1 || retentionDays > 90) throw new InvalidInput('retention');
  if (page.contact && !isEmail(page.contact)) throw new InvalidInput('contact');
  if (open) {
    if (!page.terms) throw new InvalidInput('terms');
    if (!page.contact) throw new InvalidInput('contact');
    if (!closesAt) throw new InvalidInput('closes');
  }
  return { page, open, closesAt, retentionDays };
}

export type SignupInput = { name: string; email: string; emailKey: string; answers: string[]; rev: number; ref: string | null; retry?: string | null };
// 全形字、國際化網域、結尾的點都統一成同一種寫法。不是網域就丟出錯誤
export const mailHost = (email: string) => new URL('http://' + email.slice(email.lastIndexOf('@') + 1).normalize('NFKC')).hostname.replace(/\.+$/, '');
export function isEmail(x: string): boolean { if (!/^[^\s@]+@[^\s@/?#\\:%[\]]+\.[^\s@/?#\\:%[\]]+$/.test(x)) return false; try { return Boolean(mailHost(x)); } catch { return false; } }
// 同一個信箱的常見變形（大小寫、+標籤、Gmail 的點）視為同一人
export function emailKey(email: string): string {
  const user = email.slice(0, email.lastIndexOf('@')).normalize('NFKC').toLowerCase(), host = mailHost(email);
  const u = user.split('+')[0] || user;
  return ['gmail.com', 'googlemail.com'].includes(host) ? `${u.replace(/\./g, '')}@gmail.com` : `${u}@${host}`;
}
export function cleanSignup(v: any): SignupInput {
  const name = str(v?.name, 60, 'nameLong'), email = str(v?.email, 254, 'email');
  if (!name) throw new InvalidInput('name');
  if (!isEmail(email)) throw new InvalidInput('email');
  if (v?.consent !== true) throw new InvalidInput('consent');
  const answers = (Array.isArray(v?.answers) ? v.answers : []).slice(0, L.fields).map((x: unknown) => str(x, L.answer, 'fieldLong'));
  return { name, email, emailKey: emailKey(email), answers, rev: Number(v?.rev), ref: typeof v?.ref === 'string' && /^[a-z0-9]{8}$/.test(v.ref) ? v.ref : null, retry: typeof v?.retry === 'string' && /^[0-9a-f-]{36}$/.test(v.retry) ? v.retry : null };
}
