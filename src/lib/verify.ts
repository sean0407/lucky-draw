import { canonical, commitment, labelHash, listHash, runDraw, validReplace, type DrawSpec, type Label, type PrizeResult, type Ticket } from './draw';
import { QUICKNET, randomnessOf, roundTime, verifyBeacon } from './drand';

type D = { seq: number; round: number; spec: DrawSpec; commitment: string; signature: string | null; randomness: string | null; result: PrizeResult[] | null; labels: Record<string, Label> | null; createdAt: string };
export type Checkable = { slug: string; tickets: Ticket[]; draws: D[] };
export type Check = { id: 'commit' | 'list' | 'beacon' | 'order' | 'winners' | 'names' | 'history'; ok: boolean };
const safe = (f: () => boolean) => { try { return f(); } catch { return false; } };

function checksFor(c: Checkable, i: number): Check[] {
  const d = c.draws[i], s = d.spec, before = c.draws.slice(0, i), first = c.draws[0].spec;
  const past = [...new Set(before.flatMap(x => x.result?.flatMap(p => p.winners) ?? []))].sort();
  return [
    { id: 'commit', ok: safe(() => commitment(s) === d.commitment && s.v === 1 && s.draw === c.slug && s.round === d.round && s.chain === QUICKNET.hash) },
    { id: 'list', ok: safe(() => listHash(c.tickets) === s.list && c.tickets.length === s.people && new Set(c.tickets.map(t => t.h)).size === s.people) },
    { id: 'beacon', ok: safe(() => verifyBeacon(d.round, d.signature!) && randomnessOf(d.signature!) === d.randomness) },
    { id: 'order', ok: safe(() => Date.parse(d.createdAt) < roundTime(d.round)) },
    { id: 'winners', ok: safe(() => canonical(runDraw(s, c.tickets, randomnessOf(d.signature!))) === canonical(d.result)) },
    // 個資刪除後就沒有那個人的 label，畫面顯示「名稱已刪除」；還在的都必須對得上
    { id: 'names', ok: safe(() => { if (!d.labels) return true; const m = new Map(c.tickets.map(t => [t.h, t.m])); const won = new Set(d.result!.flatMap(p => p.winners)); return Object.entries(d.labels).every(([h, l]) => won.has(h) && labelHash(h, l) === m.get(h)); }) },
    { id: 'history', ok: safe(() => d.seq === i + 1 && s.seq === i + 1 && s.prev === (i ? c.draws[i - 1].commitment : '') && (!i || d.round > c.draws[i - 1].round)
      && canonical(past) === canonical(s.exclude) && (i === 0) === !s.reason && (s.replaces === undefined || (i > 0 && s.prizes.length === 1 && validReplace(before, s.prizes[0].name, s.prizes[0].qty, s.replaces, s.people - s.exclude.length))) && s.list === first.list && s.uniqueWinners === first.uniqueWinners && canonical(s.rules) === canonical(first.rules)
      && s.prizes.every(p => first.prizes.some(q => q.name === p.name))) },
  ];
}
// 依序驗算每一次開獎。前面任何一次驗不過，後面的歷史也不算通過；每次只算一遍
export function* verifySteps(c: Checkable): Generator<Check[]> {
  // 序號必須剛好是 1、2、3…，重複或跳號時整份都不通過
  let sound = c.draws.every((d, j) => d.seq === j + 1);
  for (let i = 0; i < c.draws.length; i++) {
    const own = checksFor(c, i), ok = own.every(x => x.ok);
    yield own.map(x => (x.id === 'history' ? { ...x, ok: x.ok && sound } : x));
    // 等待開獎中的那一筆還沒有結果，後面也不會再有紀錄
    sound &&= ok;
  }
}
export const verifyDraw = (c: Checkable, seq: number): Check[] => [...verifySteps(c)][c.draws.findIndex(d => d.seq === seq)];
