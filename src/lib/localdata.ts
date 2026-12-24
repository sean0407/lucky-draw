import { dropOld, type Draft } from './draft';
import { SOCIAL_DAYS } from './types';

// 存在這台裝置的資料。所有鍵都以 ld- 開頭，清除時才不會漏
export const KEYS = { draft: 'ld-draft-v2', hist: 'ld-hist-v2', pending: 'ld-pending', recover: 'ld-recover-', play: 'ld-play' };
const DAY = 86400000;
type Box = Pick<Storage, 'getItem' | 'setItem' | 'removeItem' | 'key' | 'length'>;
const keys = (s: Box) => Array.from({ length: s.length }, (_, i) => s.key(i)!).filter(k => k?.startsWith('ld-'));
const read = (s: Box, k: string) => { try { return JSON.parse(s.getItem(k) ?? 'null'); } catch { return null; } };

// 收到登出通知後，這個分頁在重新載入前都不能再存：撕票動畫還沒播完、正在打的字，都會把名單寫回剛清空的裝置
let left = false;
export const closed = () => left;

export type Recover = { at: number; d: Draft };
export function saveRecover(id: string, d: Draft, s: Box = localStorage): boolean { if (left) return false; try { s.setItem(KEYS.recover + id, JSON.stringify({ at: Date.now(), d })); return true; } catch { return false; } }
export function readRecover(id: string, s: Box = localStorage): Draft | null { return read(s, KEYS.recover + id)?.d ?? null; }
export function dropRecover(id: string, s: Box = localStorage) { try { s.removeItem(KEYS.recover + id); } catch {} }

// 每次開啟網站時清掉過期的：沒存成功的備份 7 天、登入途中的名單 1 小時、社群名單與中獎紀錄照保存期限。結果寫回去，不只是不顯示
export function tidy(s: Box = localStorage, now = Date.now()) {
  try {
    for (const k of keys(s)) {
      const v = read(s, k);
      if (k.startsWith(KEYS.recover)) { if (!v?.d || !(now - v.at < 7 * DAY)) s.removeItem(k); else s.setItem(k, JSON.stringify({ ...v, d: dropOld(v.d, now) })); }
      else if (k === KEYS.pending) { if (!v || !(now - v.at < 3600000)) s.removeItem(k); }
      else if (k === KEYS.draft && v?.batches) s.setItem(k, JSON.stringify(dropOld(v, now)));
      else if (k === KEYS.hist && Array.isArray(v)) s.setItem(k, JSON.stringify(recent(v, now)));
    }
  } catch {}
}
export const recent = <T extends { at: number }>(h: T[], now = Date.now()) => h.filter(x => now - x.at < SOCIAL_DAYS * DAY);
// 登出或刪除帳號：主辦方的名單全部清掉，並通知其他分頁。報名編號是參加者自己的查詢憑證，和主辦帳號無關，要留著
export const ENTRY = 'ld-entry-', OUT = 'ld-out';
const clear = (s: Box) => { for (const k of keys(s)) if (!k.startsWith(ENTRY) && k !== OUT) s.removeItem(k); };
export function wipe(s: Box = localStorage) { try { clear(s); s.setItem(OUT, crypto.randomUUID()); } catch {} }
// 按「上一頁」回到登出前的畫面時，瀏覽器會整頁還原而收不到通知，所以再比對一次標記
export function onWipe(f: () => void) {
  const now = () => { try { return localStorage.getItem(OUT); } catch { return null; } }, seen = now();
  const h = (e: StorageEvent) => { if (e.key !== OUT || !e.newValue) return; left = true; try { clear(localStorage); } catch {} f(); }, back = (e: PageTransitionEvent) => { if (e.persisted && now() !== seen) { left = true; f(); } };
  addEventListener('storage', h); addEventListener('pageshow', back);
  return () => { removeEventListener('storage', h); removeEventListener('pageshow', back); };
}
