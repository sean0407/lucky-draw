// 可驗算的開獎演算法 v1。伺服器與瀏覽器共用同一份；改動行為時必須加新版本，不能改 v1。
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils.js';
import type { Prize } from './types';

export const hash = (s: string) => bytesToHex(sha256(utf8ToBytes(s)));
export type Ticket = { h: string; w: number; m: string }; // h：加鹽雜湊；w：抽獎機會數；m：遮罩名稱的承諾
export type Label = { label: string; nonce: string };
export type DrawSpec = {
  v: 1;
  draw: string;      // 公開網址代碼
  seq: number;       // 第幾次開獎，1 起
  list: string;      // 名單指紋
  people: number;
  prizes: Prize[];
  uniqueWinners: boolean;
  prev: string;      // 前一次開獎的規格指紋；第一次為空字串
  exclude: string[]; // 重抽時排除的既有得獎者
  replaces?: string[]; // 這次重抽要換掉哪些得獎者（同一個獎項）；沒有指定時不寫
  reason: string;    // 重抽原因；第一次為空字串
  rules: unknown;
  chain: string;     // drand 鏈
  round: number;     // drand 輪次
};
export type PrizeResult = { name: string; qty: number; winners: string[] };

export const ticketHash = (salt: string, key: string) => hash(`lucky-draw/v1/ticket:${salt}:${key}`);
export const labelHash = (h: string, l: Label) => hash(`lucky-draw/v1/label:${h}:${l.nonce}:${l.label}`);
const sorted = <T extends { h: string }>(t: T[]): T[] => [...t].sort((a, b) => (a.h < b.h ? -1 : a.h > b.h ? 1 : 0));
export const listHash = (t: Ticket[]) => hash('lucky-draw/v1/list:' + sorted(t).map(x => `${x.h}:${x.w}:${x.m}`).join('\n'));

// 鍵排序後的 JSON，不受資料庫 jsonb 重排影響
export function canonical(v: unknown): string {
  if (Array.isArray(v)) return '[' + v.map(canonical).join(',') + ']';
  if (v && typeof v === 'object')
    return '{' + Object.entries(v).filter(([, x]) => x !== undefined).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([k, x]) => JSON.stringify(k) + ':' + canonical(x)).join(',') + '}';
  return JSON.stringify(v);
}
export const commitment = (s: DrawSpec) => hash('lucky-draw/v1/spec:' + canonical(s));

// SHA-256 計數器亂數流，拒絕取樣避免偏差
export function stream(seed: string) {
  let block = new Uint8Array(0), pos = 0, n = 0;
  const u32 = () => {
    if (pos >= block.length) { block = Uint8Array.from(sha256(utf8ToBytes(`${seed}:${n++}`))); pos = 0; }
    const v = new DataView(block.buffer, block.byteOffset + pos, 4).getUint32(0); pos += 4;
    return v;
  };
  return (max: number) => {
    const lim = Math.floor(0x100000000 / max) * max;
    let v; do v = u32(); while (v >= lim);
    return v % max;
  };
}

export function pick(tickets: Pick<Ticket, 'h' | 'w'>[], prizes: Prize[], opts: { uniqueWinners: boolean; exclude: string[] }, seed: string): PrizeResult[] {
  const rnd = stream(seed), ex = new Set(opts.exclude);
  const all = sorted(tickets).filter(t => !ex.has(t.h));
  let pool = all.slice();
  return prizes.map(p => {
    if (!opts.uniqueWinners) pool = all.slice();
    let total = pool.reduce((a, t) => a + t.w, 0);
    const winners: string[] = [];
    while (winners.length < p.qty && pool.length) {
      let r = rnd(total), i = 0;
      while (r >= pool[i].w) r -= pool[i++].w;
      const [t] = pool.splice(i, 1);
      total -= t.w;
      winners.push(t.h);
    }
    return { name: p.name, qty: p.qty, winners };
  });
}

// 目前有效的得獎者：重抽換掉的人標出是第幾次開獎換的。獎項名稱也算進去，同一人可能中兩個獎
type Won = { seq: number; spec: Pick<DrawSpec, 'prizes' | 'replaces'>; result: PrizeResult[] | null };
export const wonKey = (prize: string, h: string) => `${prize}\n${h}`;
export const replacedIn = (draws: Won[]) => new Map(draws.filter(d => d.result).flatMap(d => (d.spec.replaces ?? []).map(h => [wonKey(d.spec.prizes[0].name, h), d.seq] as const)));
// 已經送出換人、還在等亂數：這時還沒有人遞補，不能說已經換掉
export const waitingIn = (draws: Won[]) => new Set(draws.filter(d => !d.result).flatMap(d => (d.spec.replaces ?? []).map(h => wonKey(d.spec.prizes[0].name, h))));
export const activeWinners = (draws: Won[], prize: string): string[] => { const gone = replacedIn(draws); return draws.flatMap(d => (d.result ?? []).filter(p => p.name === prize).flatMap(p => p.winners)).filter(h => !gone.has(wonKey(prize, h))); };
// 要換掉的人必須是這個獎項目前的得獎者、不重複，換幾個就抽幾個，而且剩下的人（left）夠補，不能只取消資格
export const validReplace = (draws: Won[], prize: string, qty: number, r: string[], left: number) => { const now = new Set(activeWinners(draws, prize)); return r.length === qty && qty <= left && new Set(r).size === qty && r.every(h => now.has(h)); };

export const seedOf = (commit: string, randomness: string) => hash(`lucky-draw/v1/seed:${commit}:${randomness}`);

export function runDraw(spec: DrawSpec, tickets: Ticket[], randomness: string): PrizeResult[] {
  if (listHash(tickets) !== spec.list) throw new Error('LIST_MISMATCH');
  return pick(tickets, spec.prizes, spec, seedOf(commitment(spec), randomness));
}
