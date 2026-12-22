import type { Entry, Source } from './types';

export const norm = (s: string) => s.normalize('NFKC').replace(/\s+/g, ' ').trim().toLowerCase();
export const splitList = (s: string) => s.split(/[,，、;；\n]/).map(x => x.trim()).filter(Boolean);

// 逐字元 CSV：引號內的分隔符與換行不切開
export function csvRows(text: string, d: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], cur = '', q = false;
  const endRow = () => { row.push(cur.trim()); cur = ''; if (row.some(Boolean)) rows.push(row); row = []; };
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') { cur += '"'; i++; } else if (c === '"') q = false; else cur += c;
    } else if (c === '"' && !cur.trim()) { q = true; cur = ''; }
    else if (c === d) { row.push(cur.trim()); cur = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; endRow(); }
    else cur += c;
  }
  endRow();
  return rows;
}

export function parseTime(raw: string | undefined): string | null {
  const s = (raw ?? '').trim();
  if (!s) return null;
  const iso = (t: Date) => (isNaN(+t) ? null : t.toISOString());
  if (/^\d{10}$|^\d{13}$/.test(s)) return iso(new Date(s.length === 10 ? +s * 1000 : +s));
  if (/^\d{4}-\d{2}-\d{2}T.*(Z|[+-]\d{2}:?\d{2})$/.test(s)) return iso(new Date(s.replace(/([+-]\d{2})(\d{2})$/, '$1:$2')));
  const m = s.match(/(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[T ]*(上午|下午|AM|PM|am|pm)?\s*(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(AM|PM|am|pm)?)?/);
  if (!m) return null;
  let h = +(m[5] || 0);
  const ap = (m[4] || m[8] || '').toLowerCase();
  if ((ap === '下午' || ap === 'pm') && h < 12) h += 12;
  if ((ap === '上午' || ap === 'am') && h === 12) h = 0;
  return iso(new Date(+m[1], +m[2] - 1, +m[3], h, +(m[6] || 0), +(m[7] || 0)));
}

const NAME = ['名稱', '姓名', 'name', 'user', 'username', '帳號', '作者', 'author', '暱稱'];
const TEXT = ['留言', '內容', 'comment', 'text', 'message', '回覆', '訊息'];
const TIME = ['時間', '日期', 'time', 'date', 'timestamp', 'created'];
const IDS = ['id', '帳號id', 'uid', 'userid', 'user id', 'channelid'];
const isHead = (h: string, keys: string[]) => h.length <= 16 && keys.some(k => h === k || h.startsWith(k) || h.endsWith(k));

export function tagsIn(name: string, text: string): string[] {
  const self = norm(name), seen = new Set<string>();
  for (const t of text.matchAll(/(^|[^A-Za-z0-9._%+-])@([^\s@,，、]+(?:\s[A-Z][a-z]+)?)/g)) {
    const k = norm(t[2]);
    if (k && k !== self) seen.add(k);
  }
  return [...seen];
}

export function parseEntries(input: string, source: Source = 'paste'): Entry[] {
  const text = input.replace(/^\uFEFF/, '').trim();
  if (!text) return [];
  const first = text.split(/\r?\n/)[0];
  const d = first.includes('\t') ? '\t' : ',';
  const head = (csvRows(first, d)[0] ?? []).map(h => h.toLowerCase());
  const ii = head.findIndex(h => IDS.includes(h));
  const find = (keys: string[]) => head.findIndex((h, i) => i !== ii && isHead(h, keys));
  const ni = find(NAME), ci = find(TEXT), ti = find(TIME);
  const out: Entry[] = [];
  const add = (name: string, body: string, time: string | null, id: string) => {
    name = name.trim();
    if (name) out.push({ source, id, name, text: body, time, tags: tagsIn(name, body) });
  };
  const tabular = ni >= 0 && (head.length === 1 ? NAME.includes(head[0]) : ci >= 0 || ti >= 0 || ii >= 0);
  if (tabular) {
    for (let c of csvRows(text, d).slice(1)) {
      // 留言含沒加引號的逗號：多出來的欄位併回留言
      if (ci >= 0 && c.length > head.length) {
        const extra = c.length - head.length;
        c = [...c.slice(0, ci), c.slice(ci, ci + extra + 1).join(d === ',' ? ',' : ' '), ...c.slice(ci + extra + 1)];
      }
      add(c[ni] || '', ci >= 0 ? c[ci] || '' : '', ti >= 0 ? parseTime(c[ti]) : null, ii >= 0 ? c[ii] || '' : '');
    }
  } else {
    for (const l of text.split(/\r?\n/)) {
      const m = l.trim().match(/^(.+?)\s*(?:\t|：|:|,|，)\s*(.*)$/);
      if (m) add(m[1], m[2], null, ''); else add(l, '', null, '');
    }
  }
  return out;
}
