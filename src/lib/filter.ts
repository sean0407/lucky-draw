import { norm } from './parse';
import type { Entry, Reason, Rules } from './types';

// 同平台同帳號算同一人；有平台 ID 就用 ID，否則用正規化後的名稱。貼上與 CSV 視為同一種來源。
export const personKey = (e: Pick<Entry, 'source' | 'id' | 'name'>) => {
  const s = e.source === 'csv' ? 'paste' : e.source;
  return e.id ? `${s}#${e.id}` : `${s}:${norm(e.name)}`;
};

// 同來源裡，沒有 ID 的名稱若只對得上一個有 ID 的帳號，就當成同一人；對得上多個時無法判斷，維持分開。
function keyer(entries: Entry[]) {
  const ids = new Map<string, Set<string>>();
  for (const e of entries) if (e.id) { const n = personKey({ ...e, id: '' }); ids.set(n, (ids.get(n) ?? new Set()).add(personKey(e))); }
  return (e: Entry) => { const k = personKey(e), s = e.id ? undefined : ids.get(k); return s?.size === 1 ? [...s][0] : k; };
}

export type Person = { key: string; name: string; text: string; weight: number };
export type Filtered = { ok: Entry[]; out: { entry: Entry; reason: Reason }[]; people: Person[]; counts: Partial<Record<Reason, number>> };

export function applyRules(entries: Entry[], r: Rules): Filtered {
  const hosts = new Set(r.hosts.map(norm)), block = new Set(r.block.map(norm));
  const kw = r.keywords.map(norm).filter(Boolean);
  const dl = r.deadline ? Date.parse(r.deadline) : null;
  const ok: Entry[] = [], out: Filtered['out'] = [], people = new Map<string, Person>(), counts: Filtered['counts'] = {};
  const keyOf = keyer(entries);
  for (const e of entries) {
    // 活動頁報名的人已拿到編號：不因為同名就被帳號規則排除，要排除必須明確移除；也不套用留言條件
    const n = norm(e.name), key = keyOf(e), form = e.source === 'form', bare = form || e.source === 'discord'; // Discord 只取帳號，不讀訊息內容，匯入時已選好期間
    let reason: Reason | null = null;
    if (!form && hosts.has(n)) reason = 'host';
    else if (!form && block.has(n)) reason = 'block';
    else if (!bare && kw.length && !kw.some(w => norm(e.text).includes(w))) reason = 'keyword';
    else if (!bare && r.minTags > 0 && e.tags.filter(t => !hosts.has(t)).length < r.minTags) reason = 'tags';
    else if (!bare && dl !== null && !e.time) reason = 'noTime';
    else if (!bare && dl !== null && Date.parse(e.time!) > dl) reason = 'late';
    else if (r.dedupe && people.has(key)) reason = 'dup';
    if (reason) { out.push({ entry: e, reason }); counts[reason] = (counts[reason] ?? 0) + 1; continue; }
    ok.push(e);
    const p = people.get(key);
    if (p) p.weight++; else people.set(key, { key, name: e.name, text: e.text, weight: 1 + (e.bonus ?? 0) }); // 邀請加碼只有活動頁報名才有
  }
  return { ok, out, people: [...people.values()], counts };
}

export function maskName(name: string): string {
  const c = [...name.trim()], at = c[0] === '@' ? 1 : 0, v = c.slice(at);
  const pre = at ? '@' : '';
  if (v.length <= 1) return pre + '*';
  if (v.length === 2) return pre + v[0] + '*';
  return pre + v[0] + '*'.repeat(Math.min(v.length - 2, 4)) + v[v.length - 1];
}
