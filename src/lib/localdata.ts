import { dropOld, type Draft } from './draft';
import { SOCIAL_DAYS } from './types';

// 存在這台裝置的資料。所有鍵都以 ld- 開頭，清除時才不會漏
export const KEYS = { draft: 'ld-draft-v2', hist: 'ld-hist-v2', pending: 'ld-pending', recover: 'ld-recover-', play: 'ld-play' };
const DAY = 86400000;
type Box = Pick<Storage, 'getItem' | 'setItem' | 'removeItem' | 'key' | 'length'>;
const keys = (s: Box) => Array.from({ length: s.length }, (_, i) => s.key(i)!).filter(k => k?.startsWith('ld-'));
const read = (s: Box, k: string) => { try { return JSON.parse(s.getItem(k) ?? 'null'); } catch { return null; } };

// 每次登出都會換一個標記。畫面記住讀資料時的標記，存之前再比對：不同就表示中間登出過，手上的是舊資料，不能存回去
export const OUT = 'ld-out';
export const stamp = (s?: Pick<Storage, 'getItem'>) => { try { return (s ?? localStorage).getItem(OUT) ?? ''; } catch { return ''; } };
// 別的分頁剛登出時，瀏覽器要過幾毫秒才同步標記，這時寫進去的要收回：半秒後自己再比對一次，畫面已經離開也有效
// 只收回幾秒內自己寫的，登出後新存的名單就算內容一樣也不會被刪
const mine = new Map<string, { value: string; mark: string; at: number }>();
function retract() {
  for (const [k, w] of mine) {
    const fresh = Date.now() - w.at < 5000;
    if (stamp() !== w.mark) { try { if (fresh && localStorage.getItem(k) === w.value) localStorage.removeItem(k); } catch {} mine.delete(k); }
    else if (!fresh) mine.delete(k);
  }
}
export function save(key: string, value: string, mark: string): boolean {
  try { if (stamp() !== mark) return false; localStorage.setItem(key, value); mine.set(key, { value, mark, at: Date.now() }); setTimeout(retract, 500); return true; } catch { return false; }
}
export const saveRecover = (id: string, d: Draft, mark: string) => save(KEYS.recover + id, JSON.stringify({ at: Date.now(), d }), mark);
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
export const ENTRY = 'ld-entry-';
export function wipe(s: Box = localStorage) { try { for (const k of keys(s)) if (!k.startsWith(ENTRY)) s.removeItem(k); s.setItem(OUT, crypto.randomUUID()); } catch {} }
// mark 是讀資料時的標記。比對標記而不是看到通知就動作：遲到的通知送到登出後才開的頁面時，不能再重新載入一次、把剛打的字清掉
// 按「上一頁」回到登出前的畫面時，瀏覽器會整頁還原而收不到通知，所以也比對一次
export function onWipe(f: () => void, mark = stamp()) {
  const check = () => {
    if (stamp() === mark) return;
    retract(); f();
  };
  const h = (e: StorageEvent) => { if (e.key === OUT || e.key === null) check(); }, back = (e: PageTransitionEvent) => { if (e.persisted) check(); };
  addEventListener('storage', h); addEventListener('pageshow', back); check();
  return () => { removeEventListener('storage', h); removeEventListener('pageshow', back); };
}
