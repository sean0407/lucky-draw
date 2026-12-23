'use client';
import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import type { Entry, Reason } from '@/lib/types';
import { applyRules } from '@/lib/filter';
import { withBatch, entriesOf, rulesOf, type Batch, type Draft } from '@/lib/draft';
import { norm, parseEntries, splitList, tagsIn } from '@/lib/parse';
import type { YtComment } from '@/lib/youtube';
import { DiscordImport } from './Discord';
import { Line, goTo, Step, Sw, useNarrow } from './kit';
import { call, errText, useApp } from './ui';

export function useDraftStats(d: Draft, extra?: Entry[]) {
  const x = useDeferredValue(d), { raw, batches } = x;
  const entries = useMemo(() => [...entriesOf({ raw, batches }), ...(extra ?? [])], [raw, batches, extra]);
  const key = JSON.stringify(rulesOf(x));
  const filtered = useMemo(() => applyRules(entries, JSON.parse(key)), [entries, key]);
  return { entries, filtered, slots: d.prizes.reduce((a, p) => a + (/^\d+$/.test(p.qty) ? +p.qty : 0), 0) };
}

const SAMPLE_ZH = '名稱,留言\n王小明,我要抽！\nAmy Lin,+1 好想要\n陳美玲,我要抽\n抽獎小幫手官方,感謝大家參加\n林志強,好讚\n王小明,再留一次\n張家豪,我要抽！\nIris Huang,+1\n黃怡君,我要抽\nKevin Wu,我要抽\n吳佩珊,我要抽\n吳宗翰,+1\n鄭雅文,我要抽\n蔡宜庭,好想要\n許文彬,我要抽';
const SAMPLE_EN = 'name,comment\nAmy Lin,Count me in!\nBen Carter,+1\nChloe Martin,I need this\nLucky Draw Official,Thanks everyone\nDiego Ramos,+1\nAmy Lin,One more try\nEmma Fischer,Count me in\nFinn Walsh,+1\nGrace Okafor,Yes please\nHugo Silva,+1\nIsla Brown,Count me in\nJun Tanaka,+1\nKira Novak,Love it';
let seq = 0;
const bid = () => `${Date.now()}-${++seq}`;

type SetDraft = (f: (d: Draft) => Draft) => void;
type Stats = ReturnType<typeof useDraftStats>;

// 名額比人多時先講，不要抽完才發現從缺
export function SlotsNote({ slots, people }: { slots: number; people: number }) { const { t } = useApp(); return <span>{slots > people ? t.slotsOver(slots) : t.slots(slots)}</span>; }
// 獎項與名額。最多加到可以抽的人數
export function Prizes({ d, set, people }: { d: Draft; set: SetDraft; people: number }) {
  const { t } = useApp(), sum = d.prizes.reduce((a, p) => a + (/^\d+$/.test(p.qty) ? +p.qty : 0), 0);
  const prize = (i: number, p: Partial<Draft['prizes'][0]>) => set(x => ({ ...x, prizes: x.prizes.map((y, j) => (j === i ? { ...y, ...p } : y)) }));
  return <><div className="prizes" role="group" aria-label={t.prizes}>{d.prizes.map((p, i) => <div className="prize" key={i}>
    <Line big id={`p${i}`} max={100} value={p.name} ph={i ? t.prizeFallback(i + 1) : t.prizePh} label={t.prizeName(i + 1)} set={name => prize(i, { name })} />
    <Step id={`q${i}`} value={p.qty} set={qty => prize(i, { qty })} label={`${t.prizeName(i + 1)}, ${t.qty}`} max={people ? Math.max(1, d.uniqueWinners ? people - sum + (+p.qty || 0) : people) : 500} />
    {d.prizes.length > 1 && <button type="button" className="x" aria-label={`${t.remove} ${p.name || t.prizeFallback(i + 1)}`} onClick={() => set(x => ({ ...x, prizes: x.prizes.filter((_, j) => j !== i) }))}>×</button>}
  </div>)}</div>
  <div className="row">{d.prizes.length < 30 && <button type="button" className="ghost" onClick={() => set(x => ({ ...x, prizes: [...x.prizes, { name: '', qty: '1' }] }))}>{t.addPrize}</button>}</div></>;
}

// 名單：貼上後變成一張張票。按票可以排除或放回，被排除的當場變灰並標原因
export function ListPanel({ d, set, stats, before, taken = 0 }: { d: Draft; set: SetDraft; stats: Stats; before?: () => Promise<unknown>; taken?: number }) {
  const { t, locale, toast, youtube, accounts } = useApp();
  const panel = useRef<HTMLElement>(null), file = useRef<HTMLInputElement>(null), raw = useRef<HTMLTextAreaElement>(null), [yt, setYt] = useState(''), [busy, setBusy] = useState(false), [ytErr, setYtErr] = useState(''), [one, setOne] = useState('');
  // 一開始就有名單時直接顯示票；正在打字時不會突然換掉輸入框
  const [typing, setTyping] = useState(false), pasted = useRef(false), all = useRef<HTMLDetailsElement>(null);
  const patch = (p: Partial<Draft>) => set(x => ({ ...x, ...p }));
  const now = useRef(d); now.current = d;
  const addBatch = (b: Batch, replace = false) => { const ok = withBatch(now.current, b, replace, taken); if (ok) set(x => withBatch(x, b, replace, taken) ?? x); toast(ok ? t.imported(b.entries.length) : t.errors.tooManyEntries); };
  async function onFile(f: File | undefined) {
    if (!f) return;
    const buf = await f.arrayBuffer();
    let s = new TextDecoder('utf-8').decode(buf);
    if (s.includes('\uFFFD')) try { s = new TextDecoder('big5').decode(buf); } catch {}
    const entries = parseEntries(s, 'csv');
    if (!entries.length) return toast(t.fileEmpty);
    addBatch({ id: bid(), label: f.name, source: 'csv', entries });
  }
  async function onYt() {
    if (busy || !yt.trim()) return;
    setBusy(true); setYtErr('');
    try {
      const r = await call<{ videoId: string; comments: YtComment[]; truncated: boolean }>('/api/youtube?v=' + encodeURIComponent(yt.trim()));
      if (!r.comments.length) return setYtErr(t.ytEmpty);
      addBatch({ id: bid(), label: 'YouTube ' + r.videoId, at: new Date().toISOString(), source: 'youtube', partial: r.truncated, entries: r.comments.filter(c => c.name).map(c => ({ source: 'youtube', id: c.id, name: c.name, text: c.text, time: c.time || null, tags: tagsIn(c.name, c.text) })) }, true);
      setYt('');
    } catch (e) { setYtErr(errText(t, e)); } finally { setBusy(false); }
  }
  // 加一個人：接在貼上的名單後面；名單是表格格式、接不上時另外存成一份
  function addOne(e: React.FormEvent) {
    e.preventDefault(); const v = one.trim(); if (!v) return;
    const next = (d.raw.trim() ? d.raw.replace(/\s+$/, '') + '\n' : '') + v, had = parseEntries(d.raw).length, got = parseEntries(next), solo = parseEntries(v);
    if (got.length === had + 1 && got[had].name === solo[0]?.name) { if (withBatch({ ...d, raw: next }, { id: '', label: '', source: 'paste', entries: [] }, false, taken)) patch({ raw: next }); else return toast(t.errors.tooManyEntries); }
    else if (solo.length) addBatch({ id: bid(), label: v, source: 'paste', entries: solo });
    setOne('');
  }
  const { filtered: f } = stats, has = d.raw.trim() !== '' || d.batches.length > 0, open = typing || !has, n = f.counts;
  const text = (k: 'hosts' | 'block' | 'keywords', label: string, ph: string, hint?: string) => <div className="field"><label htmlFor={k}>{label}</label><input id={k} type="text" value={d[k]} placeholder={ph} onChange={e => patch({ [k]: e.target.value })} />{hint && <small>{hint}</small>}</div>;
  const clear = () => { const old = { raw: d.raw, batches: d.batches }; patch({ raw: '', batches: [] }); setTyping(false); toast(t.cleared, { label: t.undo, run: () => patch(old) }); };

  return <section className="stack" aria-label={t.list} ref={panel}>
    {open && <><textarea id="raw" ref={raw} value={d.raw} placeholder={t.listPh} aria-label={t.listLabel} spellCheck={false}
      onPaste={() => { pasted.current = !d.raw.trim(); }}
      onChange={e => { const v = e.target.value, cut = pasted.current && parseEntries(v).length > 1; pasted.current = false; setTyping(!cut); patch({ raw: v }); if (cut) setTimeout(() => panel.current?.querySelector<HTMLElement>('[data-tk]')?.focus({ preventScroll: true })); }} /></>}
    <div className="row">
      {open && has && <button className="btn main" type="button" onClick={() => setTyping(false)}>{t.cut}</button>}
      {!open && <button className="btn" type="button" onClick={() => { setTyping(true); setTimeout(() => raw.current?.focus()); }}>{d.raw.trim() ? t.editList : t.pasteMore}</button>}
      <button className="btn" type="button" onClick={() => file.current!.click()}>{t.file}</button>
      <input ref={file} type="file" accept=".csv,.txt,.tsv,text/plain,text/csv" hidden onChange={e => { onFile(e.target.files?.[0]); e.target.value = ''; }} />
      {!has && <button className="btn" type="button" onClick={() => { setTyping(false); patch({ raw: locale === 'en' ? SAMPLE_EN : SAMPLE_ZH, hosts: locale === 'en' ? 'Lucky Draw Official' : '抽獎小幫手官方' }); }}>{t.sample}</button>}
      {has && <button className="btn quiet" type="button" onClick={clear}>{t.clear}</button>}
    </div>
    {has && <>
      <div className="row"><Sw on={d.dedupe} set={dedupe => patch({ dedupe })} n={n.dup}>{t.dedupe}</Sw>{(d.prizes.length > 1 || !d.uniqueWinners) && <Sw on={d.uniqueWinners} set={uniqueWinners => patch({ uniqueWinners })}>{t.unique}</Sw>}</div>
      {!open && <Pile stats={stats} d={d} set={set} more={() => { all.current!.open = true; goTo('all-q'); }} />}
      {!open && <form className="join" onSubmit={addOne}><input type="text" maxLength={100} value={one} onChange={e => setOne(e.target.value)} placeholder={t.addOnePh} aria-label={t.addOne} autoComplete="off" enterKeyHint="done" /><button className="btn" disabled={!one.trim()}>{t.addOneGo}</button></form>}
    </>}
    {d.batches.length > 0 && <ul className="batches">{d.batches.map(b => <li key={b.id}><span className="grow"><b>{b.label}</b> <span className="mute">{t.sources[b.source]}, {b.entries.length.toLocaleString(locale)}</span>{b.partial && <small className="warn">{t.truncated}</small>}</span><button className="btn quiet" type="button" aria-label={`${t.remove} ${b.label}`} onClick={() => set(x => ({ ...x, batches: x.batches.filter(y => y.id !== b.id) }))}>{t.remove}</button></li>)}</ul>}
    <div>
      {has && <details className="fold" ref={all}><summary>{t.preview}</summary><EntryList stats={stats} /></details>}
      {has && <details className="fold rules"><summary>{t.rules}</summary>
        {text('keywords', t.keywords, t.keywordsPh)}{text('hosts', t.hosts, t.hostsPh)}{text('block', t.block, t.hostsPh)}
        <div className="two"><div className="field"><label htmlFor="deadline">{t.deadline}</label><input id="deadline" type="datetime-local" value={d.deadline} onChange={e => patch({ deadline: e.target.value })} /></div>
        <div className="field"><label htmlFor="minTags">{t.minTags}</label><input id="minTags" type="number" min={0} max={20} value={d.minTags} placeholder="0" onChange={e => patch({ minTags: e.target.value })} aria-describedby="tag-warn" /></div></div>{+d.minTags > 0 && <small id="tag-warn" className="warn">{t.minTagsWarn}</small>}
      </details>}
      <details className="fold social"><summary>{t.social}</summary>
        {youtube && <form className="field" onSubmit={e => { e.preventDefault(); onYt(); }}><label htmlFor="yt">{t.ytLabel}</label><div className="join"><input id="yt" type="text" inputMode="url" value={yt} placeholder={t.ytPh} onChange={e => { setYt(e.target.value); setYtErr(''); }} aria-describedby="yt-hint yt-err" /><button className="btn" disabled={busy || !yt.trim()}>{busy ? t.ytBusy : t.ytGo}</button></div><small id="yt-hint">{t.ytHint}</small><small id="yt-err" className="warn" role="alert">{ytErr}</small></form>}
        {before && <DiscordImport before={before} add={b => addBatch({ ...b, id: bid() }, true)} />}
        {/* 官方審核通過前不放不能用的社群登入，改告訴使用者現在就能用的做法 */}
        <b>{t.socialTitle}</b><ol className="how">{(accounts ? t.socialWays : t.socialWays.slice(1)).map(x => <li key={x}>{x}</li>)}</ol>
      </details>
    </div>
  </section>;
}

function Pile({ stats, d, set, more }: { stats: Stats; d: Draft; set: SetDraft; more: () => void }) {
  const { t, toast } = useApp(), cap = useNarrow() ? 14 : 40, [at, setAt] = useState(0), box = useRef<HTMLUListElement>(null);
  const why = useMemo(() => new Map(stats.filtered.out.map(x => [x.entry, x.reason])), [stats.filtered]), list = stats.entries.slice(0, cap), rest = stats.entries.length - list.length;
  const without = (s: string, name: string) => splitList(s).filter(x => norm(x) !== norm(name)).join(', ');
  function flip(e: Entry, r: Reason | undefined) {
    if (r === 'host') return set(x => ({ ...x, hosts: without(x.hosts, e.name) }));
    if (r === 'block') return set(x => ({ ...x, block: without(x.block, e.name) }));
    if (r === 'dup') { set(x => ({ ...x, dedupe: false })); return toast(t.dupBack, { label: t.undo, run: () => set(x => ({ ...x, dedupe: true })) }); }
    // 不符合條件的票：帶去看是哪個條件
    if (r) return goTo(r === 'keyword' ? 'keywords' : r === 'tags' ? 'minTags' : 'deadline');
    set(x => ({ ...x, block: [...splitList(x.block), e.name].join(', ') }));
  }
  // 整堆票只佔一次 Tab，用方向鍵在票之間移動
  const key = (e: React.KeyboardEvent) => {
    const to = { ArrowRight: at + 1, ArrowDown: at + 1, ArrowLeft: at - 1, ArrowUp: at - 1, Home: 0, End: list.length - 1 }[e.key];
    if (to === undefined || to < 0 || to >= list.length) return;
    e.preventDefault(); setAt(to); box.current!.querySelectorAll<HTMLElement>('[data-tk]')[to]?.focus();
  };
  // 名稱裡有分隔符號的人沒辦法寫進排除欄位；活動頁報名的人要從報名名單移除
  const fixed = (e: Entry, r: Reason | undefined) => e.source === 'form' || (!r && splitList(e.name).length !== 1);
  return <ul className="pile" ref={box} aria-label={t.list} onKeyDown={key}>{list.map((e, i) => { const r = why.get(e), c = 'tk in' + (r ? ' off' : ''), p = { className: c, style: { animationDelay: `${Math.min(i, 20) * 22}ms` }, 'data-tk': '', tabIndex: i === Math.min(at, list.length - 1) ? 0 : -1, onFocus: () => setAt(i) };
    const face = <><b>{e.name}</b>{r && <small>{t.reasons[r]}</small>}</>;
    return <li key={i}>{fixed(e, r) ? <span {...p}>{face}</span> : <button type="button" {...p} aria-pressed={!r} onClick={() => flip(e, r)}>{face}</button>}</li>; })}
    {rest > 0 && <li><button type="button" className="tk" onClick={more}><b>{t.moreTk(rest)}</b></button></li>}</ul>;
}

function EntryList({ stats: { filtered: f } }: { stats: ReturnType<typeof useDraftStats> }) {
  const { t } = useApp(), [tab, setTab] = useState<'ok' | 'out'>('ok'), [q, setQ] = useState('');
  const all = tab === 'ok' ? f.ok.map(entry => ({ entry, reason: null })) : f.out, s = q.trim().toLowerCase();
  const hit = s ? all.filter(x => (x.entry.name + '\n' + x.entry.text).toLowerCase().includes(s)) : all;
  return <div>
    <div className="seg"><button type="button" aria-pressed={tab === 'ok'} onClick={() => setTab('ok')}>{t.okTab(f.ok.length)}</button><button type="button" aria-pressed={tab === 'out'} onClick={() => setTab('out')}>{t.outTab(f.out.length)}</button></div>
    <input id="all-q" type="search" value={q} onChange={e => setQ(e.target.value)} placeholder={t.search} aria-label={t.search} />
    <ul className="entries" tabIndex={0} aria-label={t.preview}>{hit.slice(0, 200).map((x, i) => <li key={i}><span className="grow"><b>{x.entry.name}</b>{x.entry.text && <span className="mute">{x.entry.text}</span>}</span>{x.reason && <span className="why">{t.reasons[x.reason]}</span>}</li>)}{!hit.length && <li className="mute">{t.none}</li>}{hit.length > 200 && <li className="mute">{t.more(hit.length - 200)}</li>}</ul>
  </div>;
}
