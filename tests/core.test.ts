import { describe, expect, it, vi } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ListPanel } from '@/components/Editor';
import { hasBlank, NO_PICK, readTerms, termsText } from '@/lib/terms';
import { Providers } from '@/components/ui';
import { dict, LOCALES } from '@/lib/i18n';
import { parseEntries, parseTime } from '@/lib/parse';
import { applyRules, maskName } from '@/lib/filter';
import { canonical, commitment, listHash, pick, runDraw, stream, type DrawSpec } from '@/lib/draw';
import { futureRound, randomnessOf, roundAt, roundTime, verifyBeacon } from '@/lib/drand';
import { dropOld, EMPTY, maxQty, withBatch } from '@/lib/draft';
import { CARD, layout, wrap } from '@/lib/card';
import { activeWinners, replacedIn, validReplace, waitingIn, wonKey } from '@/lib/draw';
import { onWipe, save, saveRecover, stamp, tidy, wipe } from '@/lib/localdata';
import { fetchComments, parseVideoId } from '@/lib/youtube';
import { cleanCampaign, cleanPrizes, cleanReason } from '@/lib/validate';
import { sameSite } from '@/lib/http';
import { DEFAULT_RULES, type Entry } from '@/lib/types';

const SIG = '83ad29e4c409f9470fc2ef02f90214df49e02b441a1a241a82d622d9f608ef98fd8b11a029f1bee9d9e83b45088abe72'; // quicknet 第 1000000 輪
const e = (name: string, o: Partial<Entry> = {}): Entry => ({ source: 'paste', id: '', name, text: '', time: null, tags: [], ...o });

describe('解析', () => {
  it('CSV 引號、換行、逗號與時間', () => {
    const r = parseEntries('名稱,留言,時間\n王小明,"我要抽, @Amy\n第二行",2026-12-01 下午 3:05\nAmy,"他說 ""好""",2026-12-01T10:00:00+0000');
    expect(r.map(x => x.name)).toEqual(['王小明', 'Amy']);
    expect(r[0].text).toBe('我要抽, @Amy\n第二行');
    expect(r[0].tags).toEqual(['amy']);
    expect(new Date(r[0].time!).getHours()).toBe(15);
    expect(r[1].text).toBe('他說 "好"');
    expect(r[1].time).toBe('2026-12-01T10:00:00.000Z');
  });
  it('純名單、冒號分隔、未加引號的逗號', () => {
    expect(parseEntries('小明\n小華：我要抽 a,b').map(x => [x.name, x.text])).toEqual([['小明', ''], ['小華', '我要抽 a,b']]);
    expect(parseEntries('name,comment,time\nA,x,y,2026-01-02')[0].text).toBe('x,y');
  });
  it('只有名稱欄、或名稱加 ID 欄的 CSV', () => {
    expect(parseEntries('name\nA\nB').map(x => x.name)).toEqual(['A', 'B']);
    expect(parseEntries('id,name\n7,A').map(x => [x.id, x.name])).toEqual([['7', 'A']]);
  });
  it('第一位參加者叫 user123 或 name_lee 時不會被當成標題', () => {
    expect(parseEntries('user123\nB').map(x => x.name)).toEqual(['user123', 'B']);
    expect(parseEntries('name_lee\nB').length).toBe(2);
  });
  it('壞掉的時間回 null', () => { expect(parseTime('昨天')).toBeNull(); expect(parseTime('')).toBeNull(); });
});

describe('篩選', () => {
  it('同平台重複只算一次，不同平台分開算，並附原因', () => {
    const r = applyRules([e('Amy'), e('ＡＭＹ '), e('Amy', { source: 'youtube', id: 'c1' }), e('Amy2', { source: 'youtube', id: 'c1' })], DEFAULT_RULES);
    expect(r.people.length).toBe(2);
    expect(r.out.map(o => o.reason)).toEqual(['dup', 'dup']);
    expect(r.counts).toEqual({ dup: 2 });
  });
  it('同來源裡有 ID 與沒 ID 的同名者算一人；同名但 ID 不只一個時分開', () => {
    expect(applyRules([e('Amy', { source: 'csv', id: '7' }), e('Amy')], DEFAULT_RULES).people.length).toBe(1);
    expect(applyRules([e('Amy'), e('Amy', { source: 'csv', id: '7' })], DEFAULT_RULES).people.length).toBe(1);
    expect(applyRules([e('Amy', { id: '7' }), e('Amy', { id: '8' }), e('Amy')], DEFAULT_RULES).people.length).toBe(3);
  });
  it('允許重複時累計機會數', () => expect(applyRules([e('A'), e('A'), e('B')], { ...DEFAULT_RULES, dedupe: false }).people.map(p => p.weight)).toEqual([2, 1]));
  it('主辦、黑名單、關鍵字、標註、截止時間', () => {
    const r = applyRules([e('主辦'), e('壞人'), e('A', { text: 'hi' }), e('B', { text: '+1' }), e('C', { text: '+1', tags: ['x', '主辦'] }), e('D', { text: '+1', tags: ['x', 'y'], time: '2026-01-03T00:00:00Z' }), e('E', { text: '+1', tags: ['x', 'y'], time: '2026-01-01T00:00:00Z' })],
      { ...DEFAULT_RULES, hosts: ['主辦'], block: ['壞人'], keywords: ['+1'], minTags: 2, deadline: '2026-01-02T00:00:00Z' });
    expect(r.out.map(o => o.reason)).toEqual(['host', 'block', 'keyword', 'tags', 'tags', 'late']);
    expect(r.ok.map(x => x.name)).toEqual(['E']);
  });
  it('遮罩', () => expect(['王', '王明', '王小明', '@amylin'].map(maskName)).toEqual(['*', '王*', '王*明', '@a****n']));
});

const tickets = Array.from({ length: 50 }, (_, i) => ({ h: i.toString(16).padStart(64, '0'), w: 1, m: 'm' + i }));
const spec = (o: Partial<DrawSpec> = {}): DrawSpec => ({ v: 1, draw: 'abc', seq: 1, list: listHash(tickets), people: 50, prizes: [{ name: '頭獎', qty: 1 }, { name: '貳獎', qty: 3 }], uniqueWinners: true, prev: '', exclude: [], reason: '', rules: {}, chain: 'x', round: 1000000, ...o });

describe('開獎演算法 v1', () => {
  const rnd = randomnessOf(SIG);
  it('固定測試資料：結果不能因改版而變動', () => {
    expect(rnd).toMatchInlineSnapshot(`"b22aad4794f7451896f7a371aa46106fd84d919f3f569acd5b2fddf1d1440af3"`);
    expect(commitment(spec())).toMatchInlineSnapshot(`"ae1873ea76b970fed0898df8e8ea46bdf5ef2a597ea071df226b1ae85c3daced"`);
    expect(runDraw(spec(), tickets, rnd).map(p => p.winners.map(w => parseInt(w, 16)))).toMatchInlineSnapshot(`
      [
        [
          21,
        ],
        [
          2,
          36,
          8,
        ],
      ]
    `);
  });
  it('與名單順序、JSON 鍵順序無關', () => {
    const s = spec(), flip = Object.fromEntries(Object.entries(s).reverse()) as DrawSpec;
    expect(canonical(flip)).toBe(canonical(s));
    expect(runDraw(flip, [...tickets].reverse(), rnd)).toEqual(runDraw(s, tickets, rnd));
  });
  it('名單、規格或亂數被改就驗不過', () => {
    expect(() => runDraw(spec(), tickets.slice(1), rnd)).toThrow('LIST_MISMATCH');
    expect(() => runDraw(spec(), tickets.map((t, i) => (i ? t : { ...t, w: 2 })), rnd)).toThrow('LIST_MISMATCH');
    expect(commitment(spec({ reason: 'x' }))).not.toBe(commitment(spec()));
    expect(runDraw(spec(), tickets, 'ff' + rnd.slice(2))).not.toEqual(runDraw(spec(), tickets, rnd));
  });
  it('不重複中獎、名單不足、排除既有得獎者', () => {
    const t = tickets.slice(0, 3);
    const all = pick(t, [{ name: 'a', qty: 2 }, { name: 'b', qty: 5 }], { uniqueWinners: true, exclude: [t[0].h] }, 's').map(p => p.winners);
    expect(all.flat().sort()).toEqual([t[1].h, t[2].h]);
    const again = pick(t, [{ name: 'a', qty: 3 }, { name: 'b', qty: 3 }], { uniqueWinners: false, exclude: [] }, 's');
    expect(again.map(p => new Set(p.winners).size)).toEqual([3, 3]);
  });
  it('機率與機會數成正比', () => {
    const t = [{ h: 'a', w: 1 }, { h: 'b', w: 3 }];
    let b = 0;
    for (let i = 0; i < 4000; i++) if (pick(t, [{ name: '', qty: 1 }], { uniqueWinners: true, exclude: [] }, 's' + i)[0].winners[0] === 'b') b++;
    expect(b / 4000).toBeGreaterThan(0.72); expect(b / 4000).toBeLessThan(0.78);
    const r = stream('x'), c = [0, 0, 0];
    for (let i = 0; i < 9000; i++) c[r(3)]++;
    for (const n of c) expect(Math.abs(n - 3000)).toBeLessThan(250);
  });
  it('2 萬人、500 名在 3 秒內', () => {
    const big = Array.from({ length: 20000 }, (_, i) => ({ h: i.toString(16).padStart(64, '0'), w: 1 })), t0 = Date.now();
    expect(pick(big, [{ name: '', qty: 500 }], { uniqueWinners: true, exclude: [] }, 's')[0].winners.length).toBe(500);
    expect(Date.now() - t0).toBeLessThan(3000);
  });
});

describe('drand', () => {
  it('真實簽章通過；換輪次、改簽章都不通過', () => {
    expect(verifyBeacon(1000000, SIG)).toBe(true);
    expect(verifyBeacon(1000001, SIG)).toBe(false);
    expect(verifyBeacon(1000000, SIG.slice(0, -1) + '3')).toBe(false);
    expect(verifyBeacon(1000000, 'zz')).toBe(false);
  });
  it('輪次與時間互換；本機時鐘慢了也只選未來輪次', async () => {
    expect(roundAt(roundTime(5000))).toBe(5000);
    const f = (async () => Response.json({ round: 1000000, signature: SIG })) as typeof fetch;
    expect(await futureRound(f, roundTime(10))).toBe(1000005);
    expect(await futureRound(f, roundTime(2000000))).toBe(2000005);
  });
  it('來源回傳假簽章時拒絕', async () => {
    const f = (async () => Response.json({ round: 1000001, signature: SIG })) as typeof fetch;
    await expect(futureRound(f)).rejects.toThrow('BEACON_UNAVAILABLE');
  });
});

describe('輸入檢查', () => {
  it('獎項重名加編號、名額範圍', () => {
    expect(cleanPrizes([{ name: 'A', qty: 1 }, { name: 'A', qty: 1 }, { name: '', qty: 2 }]).map(p => p.name)).toEqual(['A', 'A (2)', '#3']);
    for (const bad of [[], [{ qty: 0 }], [{ qty: 1.5 }], [{ qty: 501 }], null]) expect(() => cleanPrizes(bad)).toThrow();
  });
  it('來源不可冒充報名表，標註由伺服器重算', () => {
    const c = cleanCampaign({ title: 'T', prizes: [{ qty: 1 }], entries: [{ name: 'A', source: 'form', text: '@b', tags: ['x', 'y'] }, { name: ' ' }] });
    expect(c.entries).toEqual([{ source: 'paste', id: '', name: 'A', text: '@b', time: null, tags: ['b'], batch: '' }]);
  });
});

describe('超過上限要拒絕，不能默默截斷', () => {
  const c = (o: object) => () => cleanCampaign({ title: 'T', prizes: [{ qty: 1 }], entries: [{ name: 'A' }], ...o });
  it('黑名單、名稱、留言、標題、名單筆數', () => {
    expect(c({ rules: { block: Array(201).fill('x') } })).toThrow('listLong');
    expect(c({ entries: [{ name: 'x'.repeat(101) }] })).toThrow('nameLong');
    expect(c({ entries: [{ name: 'A', text: 'x'.repeat(10001) }] })).toThrow('textLong');
    expect(c({ title: 'x'.repeat(81) })).toThrow('fieldLong');
    expect(c({ entries: Array(20001).fill({ name: 'A' }) })).toThrow('tooManyEntries');
    expect(c({ entries: [{ name: 'A', text: 'x'.repeat(5000) + '+1' }] })().entries[0].text.endsWith('+1')).toBe(true);
  });
  it('孤立代理字元換掉，不會讓資料庫出錯', () => expect(c({ title: 'a\ud800' })().title.isWellFormed()).toBe(true));
  it('重抽原因擋 Email 與電話', () => {
    for (const x of ['', ' ', 'a@b.co', '王小明 0912-345-678', '電話 ０９１２３４５６７８']) expect(() => cleanReason(x)).toThrow();
    expect(cleanReason('3 天內未回覆')).toBe('3 天內未回覆');
  });
});

describe('來源檢查', () => {
  const r = (h: Record<string, string>) => sameSite(new Request('http://a.test/api', { headers: { host: 'a.test', ...h } }), '');
  it('同源通過，其他拒絕', () => {
    expect(r({ 'sec-fetch-site': 'same-origin' })).toBe(true);
    expect(r({ origin: 'http://a.test' })).toBe(true);
    for (const h of [{}, { origin: 'null' }, { origin: 'https://a.test.evil.com' }, { 'sec-fetch-site': 'cross-site' }, { 'sec-fetch-site': 'same-site', origin: 'https://b.test' }]) expect(r(h as any)).toBe(false);
  });
});

describe('YouTube', () => {
  const V = 'dQw4w9WgXcQ';
  const page = (n: number, next?: string) => ({ ok: true, status: 200, json: async () => ({ items: [{ snippet: { topLevelComment: { snippet: { authorDisplayName: 'u' + n, authorChannelId: { value: 'c' + n }, textOriginal: 't', publishedAt: '2026-12-01T00:00:00Z' } } } }], nextPageToken: next }) });
  const fail = (reason: string) => async () => ({ ok: false, status: 403, json: async () => ({ error: { errors: [{ reason }] } }) });
  it('網址', () => {
    for (const u of [V, `https://www.youtube.com/watch?v=${V}&t=10`, `https://youtu.be/${V}?si=x`, `youtube.com/shorts/${V}`, `https://m.youtube.com/live/${V}`]) expect(parseVideoId(u)).toBe(V);
    for (const u of ['', 'abc', `https://evil.com/watch?v=${V}`, null]) expect(parseVideoId(u)).toBeNull();
  });
  it('分頁、頁數上限、時間上限', async () => {
    let n = 0;
    expect(await fetchComments(V, 'K', { fetchImpl: async () => (++n === 1 ? page(1, 'P') : page(2)) })).toMatchObject({ truncated: false, comments: [{ name: 'u1' }, { name: 'u2' }] });
    expect((await fetchComments(V, 'K', { fetchImpl: async () => page(1, 'P'), maxPages: 3 }))).toMatchObject({ truncated: true });
    let t = 0;
    expect((await fetchComments(V, 'K', { fetchImpl: async () => { t += 20000; return page(1, 'P'); }, now: () => t })).truncated).toBe(true);
  });
  it('錯誤代碼', async () => {
    await expect(fetchComments(V, 'K', { fetchImpl: fail('commentsDisabled') })).rejects.toMatchObject({ code: 'commentsDisabled', status: 403 });
    await expect(fetchComments(V, 'K', { fetchImpl: fail('quotaExceeded') })).rejects.toMatchObject({ code: 'quotaExceeded', status: 429 });
    await expect(fetchComments(V, 'K', { fetchImpl: fail('keyInvalid') })).rejects.toMatchObject({ code: 'ytOff', status: 503 });
    let n = 0; // 抓到一半失敗時整個失敗，不會把部分名單當成完整
    await expect(fetchComments(V, 'K', { fetchImpl: async () => (++n === 1 ? page(1, 'P') : { ok: false, status: 500, json: async () => ({}) }) })).rejects.toMatchObject({ code: 'upstream' });
  });
  it('瀏覽器裡的社群名單超過 30 天就丟掉，其他來源保留', () => {
    const now = Date.parse('2026-12-31T00:00:00Z'), b = (source: any, at?: string) => ({ id: source + at, label: '', source, entries: [], at });
    const d = dropOld({ ...EMPTY, batches: [b('youtube', '2026-12-10T00:00:00Z'), b('youtube', '2026-11-01T00:00:00Z'), b('youtube'), b('csv')] }, now);
    expect(d.batches.map(x => x.id)).toEqual(['youtube2026-12-10T00:00:00Z', 'csvundefined']);
  });
});

describe('這台裝置上的資料', () => {
  const box = (o: Record<string, unknown>) => { const m = new Map(Object.entries(o).map(([k, v]) => [k, JSON.stringify(v)])); return { m, get length() { return m.size; }, key: (i: number) => [...m.keys()][i] ?? null, getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) }; };
  it('過期的會真的從儲存空間刪掉；登出時全部清掉，不碰別的網站資料', () => {
    const now = Date.now(), D = 86400000, yt = { id: '1', label: '', source: 'youtube', entries: [{ name: '過期觀眾' }], at: new Date(now - 40 * D).toISOString() };
    const s = box({ 'ld-recover-a': { at: now - 8 * D, d: EMPTY }, 'ld-recover-b': { at: now, d: { ...EMPTY, batches: [yt] } }, 'ld-pending': { at: now - 2 * 3600000 }, 'ld-draft-v2': { ...EMPTY, batches: [yt] }, 'ld-hist-v2': [{ at: now - 40 * D, title: '舊' }, { at: now, title: '新' }], 'ld-entry-abc': 'K7', other: 1 });
    tidy(s, now); expect([...s.m.keys()].sort()).toEqual(['ld-draft-v2', 'ld-entry-abc', 'ld-hist-v2', 'ld-recover-b', 'other']); expect([...s.m.values()].join()).not.toMatch(/過期觀眾|舊/); expect(s.m.get('ld-hist-v2')).toContain('新');
    wipe(s); expect([...s.m.keys()].sort()).toEqual(['ld-entry-abc', 'ld-out', 'other']); expect(s.m.get('ld-out')).toMatch(/^[\w-]{36}$/); // 標記只是亂碼，沒有名單
  });
  it('登出後，手上還有舊資料的分頁不能再存；遲到的通知不會刪掉登出後新存的，也不會讓新頁面再載入一次', () => {
    const s = box({}), hear: Record<string, (e: any) => void> = {}, late = () => hear.storage({ key: 'ld-out', newValue: 'x' });
    vi.stubGlobal('localStorage', s); vi.stubGlobal('addEventListener', (k: string, f: any) => { hear[k] = f; }); vi.stubGlobal('removeEventListener', () => {});
    try {
      const old = stamp(), reload = vi.fn(); onWipe(reload, old);
      expect(save('ld-draft-v2', '舊名單', old)).toBe(true); wipe();
      expect(save('ld-hist-v2', '舊得獎者', old)).toBe(false); expect(saveRecover('a', EMPTY, old)).toBe(false); // 通知還沒到也擋得住
      s.setItem('ld-draft-v2', '舊名單'); s.setItem('ld-hist-v2', '登出後新存的'); late(); // 模擬標記還沒同步時寫進去的
      expect(s.getItem('ld-draft-v2')).toBeNull(); expect(s.getItem('ld-hist-v2')).toBe('登出後新存的'); expect(reload).toHaveBeenCalledTimes(1);
      const fresh = vi.fn(); onWipe(fresh); late(); hear.pageshow({ persisted: true }); expect(fresh).not.toHaveBeenCalled();
      const missed = vi.fn(); onWipe(missed, old); expect(missed).toHaveBeenCalledTimes(1); // 登記之前就登出過
      // 沒有人在聽通知（畫面已離開）也會自己收回；放很久才醒來的分頁，不刪登出後重新貼的同一份名單
      vi.useFakeTimers(); const m = stamp(); save('ld-recover-b', '舊備份', m); s.setItem('ld-out', 'next'); vi.advanceTimersByTime(600); expect(s.getItem('ld-recover-b')).toBeNull();
      hear.storage = () => {}; const n = stamp(), again = vi.fn(); onWipe(again, n); save('ld-draft-v2', '甲乙', n); vi.setSystemTime(Date.now() + 60000); s.setItem('ld-out', 'later'); s.setItem('ld-draft-v2', '甲乙');
      hear.pageshow({ persisted: true }); expect(again).toHaveBeenCalledTimes(1); expect(s.getItem('ld-draft-v2')).toBe('甲乙');
    } finally { vi.useRealTimers(); vi.unstubAllGlobals(); }
  });
});

describe('得獎圖片排版', () => {
  const m = (t: string, s: number) => [...t].reduce((a, c) => a + (c.charCodeAt(0) > 255 ? s : s * 0.55), 0), width = CARD.w - CARD.pad * 2;
  const names = (n: number) => Array.from({ length: n }, (_, i) => `得獎者${i}`), all = (p: ReturnType<typeof layout>) => p.flat().filter(l => l.kind === 'name').map(l => l.text);
  it('一位用大字；一百位分成多張，不漏人、不超出範圍、每張都有獎項名稱', () => {
    const one = layout([{ name: '頭獎', winners: ['王小明'] }], m); expect(one.length).toBe(1); expect(one[0].find(l => l.kind === 'name')!.size).toBe(84);
    const p = layout([{ name: '頭獎', winners: ['甲'] }, { name: '參加獎', winners: names(100) }, { name: '從缺', winners: [] }], m);
    expect(p.length).toBeGreaterThan(1); expect(all(p)).toEqual(['甲', ...names(100)]); expect(p.flat().some(l => l.text === '從缺')).toBe(false);
    for (const page of p) { expect(page.reduce((a, l) => a + l.h, 0)).toBeLessThanOrEqual(CARD.body); expect(page[0].kind).toBe('prize'); expect(page.at(-1)!.kind).toBe('name'); }
  });
  it('很長的英文帳號會斷行，不會超出圖片', () => { const l = wrap('a'.repeat(200), 48, width, m); expect(l.join('')).toBe('a'.repeat(200)); expect(l.every(x => m(x, 48) <= width)).toBe(true); });
});

it('遞補：同一人中兩個獎時，只換掉指定的那個獎', () => {
  const d = (seq: number, prizes: string[], w: string[], replaces?: string[]) => ({ seq, spec: { prizes: prizes.map(name => ({ name, qty: 1 })), replaces }, result: prizes.map((name, i) => ({ name, qty: 1, winners: [w[i]] })) });
  const draws = [d(1, ['A', 'B'], ['x', 'x']), d(2, ['A'], ['y'], ['x'])];
  expect(activeWinners(draws, 'A')).toEqual(['y']); expect(activeWinners(draws, 'B')).toEqual(['x']); expect(replacedIn(draws).get(wonKey('A', 'x'))).toBe(2);
  expect(validReplace(draws, 'A', 1, ['x'], 9)).toBe(false); expect(validReplace(draws, 'A', 1, ['y'], 9)).toBe(true);
  // T10 審查：剩下的人不夠補時不能只取消資格；還沒開出遞補者之前，原得獎者仍有效
  expect(validReplace(draws, 'A', 1, ['y'], 0)).toBe(false);
  const wait = [...draws, { ...d(3, ['A'], ['z'], ['y']), result: null }]; expect(activeWinners(wait, 'A')).toEqual(['y']); expect(replacedIn(wait).has(wonKey('A', 'y'))).toBe(false); expect([...waitingIn(wait)]).toEqual([wonKey('A', 'y')]);
});

it('匯入：同名更新、不同名並存；加進去會超過上限就不加', () => {
  const b = (label: string, n: number) => ({ id: label, label, source: 'discord' as const, entries: Array.from({ length: n }, (_, i): Entry => ({ source: 'discord', id: label + i, name: 'n' + i, text: '', time: null, tags: [] })) });
  const d = withBatch(withBatch(EMPTY, b('甲', 15000))!, b('乙', 5000))!; expect(d.batches.length).toBe(2);
  expect(withBatch(d, b('丙', 1))).toBeNull(); expect(withBatch(d, b('甲', 15001), true)).toBeNull(); expect(withBatch(d, b('甲', 3), true)!.batches.map(x => x.entries.length)).toEqual([5000, 3]);
  // T10 審查：活動頁已報名的人伺服器會一起算
  expect(withBatch(EMPTY, b('甲', 19800), false, 500)).toBeNull(); expect(withBatch(EMPTY, b('甲', 19500), false, 500)).not.toBeNull();
});

describe('語言與平台', () => {
  const texts = (v: unknown): string[] => (typeof v === 'string' ? [v] : typeof v === 'function' ? [v.toString()] : v && typeof v === 'object' ? Object.values(v).flatMap(texts) : []);
  it('AC13：英文版沒有漏翻的中文，中英文的欄位完全一致', () => {
    const { switchLang: _, ...en } = dict('en') as any; expect(texts(en).filter(x => /[\u3400-\u9fff]/.test(x))).toEqual([]);
    const shape = (v: any): any => (Array.isArray(v) ? v.map(shape) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map(k => [k, shape(v[k])])) : typeof v); expect(shape(dict('en'))).toEqual(shape(dict('zh-TW')));
  });
  it('ACM4：程式裡沒有舊版 Graph API 或 Facebook SDK', () => {
    const files = (d: string): string[] => readdirSync(d, { withFileTypes: true }).flatMap(f => (f.isDirectory() ? files(`${d}/${f.name}`) : [`${d}/${f.name}`]));
    expect([...files('src'), ...files('scripts'), 'next.config.ts', 'wrangler.jsonc', '.env.example', 'package.json'].filter(f => /graph\.(facebook|threads|instagram)|connect\.facebook|FB_APP_ID|FB\.init/i.test(readFileSync(f, 'utf8')))).toEqual([]);
  });
});

it('沒有設定 YouTube 金鑰時，不顯示不能用的匯入欄位', () => {
  const html = (youtube: boolean) => renderToStaticMarkup(h(Providers, { locale: 'zh-TW', user: '', accounts: true, youtube, children: h(ListPanel, { d: EMPTY, set: () => {}, stats: { entries: [], filtered: { people: [], out: [], counts: {} }, slots: 1 } as any }) }));
  expect(html(true)).toContain('YouTube 影片網址'); expect(html(false)).not.toContain('YouTube 影片網址'); expect(html(false)).toContain('匯入 CSV');
});

describe('活動辦法用選的', () => {
  it('選項和文字可以互相還原，沒選完看得出有空白', () => {
    for (const l of LOCALES) {
      const o = dict(l).termsPick, pick = { age: o.age[1], region: o.region[0], tax: o.tax[1], days: '14' }, s = termsText(pick, 3, l);
      expect(readTerms(s, 3)).toEqual({ pick, locale: l }); expect(hasBlank(s)).toBe(false); expect(hasBlank(termsText(NO_PICK, 0, l))).toBe(true); expect(readTerms(s + ' 自己加的', 3)).toBeNull();
    }
    expect(hasBlank('參加資格：（請填寫，例如年齡）')).toBe(true); // 以前的範本留下的空白也擋得到
  });
});

it('名額按鈕不會加到存不進去的數字：全部獎項合計最多 500，也不超過人數', () => {
  const d = (...q: string[]) => ({ prizes: q.map(qty => ({ name: '', qty })), uniqueWinners: true });
  expect(maxQty(d('500'), 0, 2000)).toBe(500); expect(maxQty(d('300', '1'), 1, 2000)).toBe(200); expect(maxQty(d('300', '1'), 1, 0)).toBe(200);
  expect(maxQty(d('2', '1'), 1, 5)).toBe(3); expect(maxQty({ ...d('2', '1'), uniqueWinners: false }, 1, 5)).toBe(5); expect(maxQty(d('9', '1'), 1, 5)).toBe(1);
});
