import { parseEntries, splitList } from './parse';
import { DEFAULT_RULES, LIMITS, SOCIAL, SOCIAL_DAYS, type Entry, type Prize, type Rules, type Source } from './types';

export type Batch = { id: string; label: string; source: Source; entries: Entry[]; partial?: boolean; at?: string };
export type Draft = {
  title: string; organizer: string; raw: string; batches: Batch[]; prizes: { name: string; qty: string }[];
  dedupe: boolean; uniqueWinners: boolean; hosts: string; block: string; keywords: string; deadline: string; minTags: string;
};
export const EMPTY: Draft = { title: '', organizer: '', raw: '', batches: [], prizes: [{ name: '', qty: '1' }], dedupe: true, uniqueWinners: true, hosts: '', block: '', keywords: '', deadline: '', minTags: '' };

export const rulesOf = (d: Draft): Rules => ({
  dedupe: d.dedupe, uniqueWinners: d.uniqueWinners, hosts: splitList(d.hosts), block: splitList(d.block), keywords: splitList(d.keywords),
  deadline: d.deadline && !isNaN(Date.parse(d.deadline)) ? new Date(d.deadline).toISOString() : null, minTags: Math.max(0, Math.min(20, Math.floor(+d.minTags || 0))),
});
export const prizesOf = (d: Draft, fallback: (i: number) => string): Prize[] => d.prizes.map((p, i) => ({ name: p.name.trim() || fallback(i + 1), qty: /^\d+$/.test(p.qty) ? +p.qty : 0 }));
// 這個獎項的名額最多能加到多少：不超過系統上限，也不超過可以抽的人數（0 表示還不知道人數）
export function maxQty(d: Pick<Draft, 'prizes' | 'uniqueWinners'>, i: number, people: number): number {
  const others = d.prizes.reduce((a, p, j) => a + (j !== i && /^\d+$/.test(p.qty) ? +p.qty : 0), 0), room = LIMITS.winners - others;
  return Math.max(1, people ? Math.min(room, d.uniqueWinners ? people - others : people) : room);
}
export const entriesOf = (d: Pick<Draft, 'raw' | 'batches'>): Entry[] => [...d.batches.flatMap(b => b.entries.map(e => ({ ...e, batch: b.label }))), ...parseEntries(d.raw)];

// 存檔時一起送出：哪些來源不完整、最早的社群匯入時間
// 同一來源同一名稱再匯入一次是更新，不是再加一份。加進去會超過上限時回傳 null，不然之後每次存檔都會失敗
// taken 是活動頁已經報名的人數，伺服器會一起算
export function withBatch(d: Draft, b: Batch, replace = false, taken = 0): Draft | null {
  const x = { ...d, batches: [...d.batches.filter(y => !replace || y.source !== b.source || y.label !== b.label), b] };
  return entriesOf(x).length + taken > LIMITS.entries ? null : x;
}
export const importMeta = (d: Pick<Draft, 'batches'>) => ({ partial: [...new Set(d.batches.filter(b => b.partial).map(b => b.source))], importedAt: d.batches.filter(b => SOCIAL.includes(b.source) && b.at).map(b => b.at!).sort()[0] ?? null });
// 留在瀏覽器裡的社群名單也最多保存 30 天
export function dropOld(d: Draft, now = Date.now()): Draft {
  const batches = d.batches.filter(b => !SOCIAL.includes(b.source) || (b.at && now - Date.parse(b.at) < SOCIAL_DAYS * 86400000));
  return batches.length === d.batches.length ? d : { ...d, batches };
}
const local = (iso: string | null) => { if (!iso) return ''; const t = new Date(iso); return new Date(+t - t.getTimezoneOffset() * 60000).toISOString().slice(0, 16); };
export function draftFrom(c: { title: string; organizer: string; prizes: Prize[]; rules: Rules; entries: Entry[]; partial: Source[]; importedAt: string | null }, label: string): Draft {
  const r = { ...DEFAULT_RULES, ...c.rules }, by = new Map<string, Entry[]>();
  for (const e of c.entries) { const k = `${e.source}\n${e.batch ?? ''}`, a = by.get(k); if (a) a.push(e); else by.set(k, [e]); }
  return {
    title: c.title, organizer: c.organizer, raw: '', batches: [...by].map(([k, entries]) => ({ k, entries, source: entries[0].source })).map(({ k, source, entries }) => ({ id: k, label: entries[0].batch || label, source, entries, ...(c.partial.includes(source) && { partial: true }), ...(SOCIAL.includes(source) && { at: c.importedAt ?? undefined }) })),
    prizes: c.prizes.map(p => ({ name: p.name, qty: String(p.qty) })), dedupe: r.dedupe, uniqueWinners: r.uniqueWinners,
    hosts: r.hosts.join(', '), block: r.block.join(', '), keywords: r.keywords.join(', '), deadline: local(r.deadline), minTags: r.minTags ? String(r.minTags) : '',
  };
}
