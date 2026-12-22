'use client';
import { useDeferredValue, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Entry } from '@/lib/types';
import { applyRules } from '@/lib/filter';
import { withBatch, entriesOf, rulesOf, type Batch, type Draft } from '@/lib/draft';
import { parseEntries, tagsIn } from '@/lib/parse';
import type { YtComment } from '@/lib/youtube';
import { PlayPicker } from './Stage';
import { DiscordImport } from './Discord';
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

export function Editor({ d, set, stats, named, after, before, taken = 0 }: { d: Draft; set: (f: (d: Draft) => Draft) => void; stats: ReturnType<typeof useDraftStats>; named?: boolean; after?: ReactNode; before?: () => Promise<unknown>; taken?: number }) {
  const { t, locale, toast, youtube, accounts } = useApp();
  const file = useRef<HTMLInputElement>(null), [yt, setYt] = useState(''), [busy, setBusy] = useState(false), [ytErr, setYtErr] = useState('');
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
  const prize = (i: number, p: Partial<Draft['prizes'][0]>) => set(x => ({ ...x, prizes: x.prizes.map((y, j) => (j === i ? { ...y, ...p } : y)) }));
  const text = (k: 'hosts' | 'block' | 'keywords', label: string, ph: string, hint?: string) => <div className="field"><label htmlFor={k}>{label}</label><input id={k} type="text" value={d[k]} placeholder={ph} onChange={e => patch({ [k]: e.target.value })} />{hint && <small>{hint}</small>}</div>;

  return <div className="editor">
    <section aria-labelledby="h-list">
      {named && <div className="two">
        <div className="field"><label htmlFor="title">{t.titleLabel}</label><input id="title" type="text" maxLength={80} value={d.title} placeholder={t.titlePh} onChange={e => patch({ title: e.target.value })} aria-describedby="title-hint" /><small id="title-hint">{t.publicField}</small></div>
        <div className="field"><label htmlFor="org">{t.orgLabel}</label><input id="org" type="text" maxLength={80} value={d.organizer} onChange={e => patch({ organizer: e.target.value })} /></div>
      </div>}
      <h2 id="h-list">{t.list}</h2>
      <div className="field"><label htmlFor="raw">{t.listLabel}</label><textarea id="raw" value={d.raw} placeholder={t.listPh} spellCheck={false} onChange={e => patch({ raw: e.target.value })} aria-describedby="raw-hint" /><small id="raw-hint">{t.listHint}</small></div>
      <div className="row">
        <button className="btn" type="button" onClick={() => file.current!.click()}>{t.file}</button>
        <input ref={file} type="file" accept=".csv,.txt,.tsv,text/plain,text/csv" hidden onChange={e => { onFile(e.target.files?.[0]); e.target.value = ''; }} />
        {!stats.entries.length && <button className="btn" type="button" onClick={() => patch({ raw: locale === 'en' ? SAMPLE_EN : SAMPLE_ZH, hosts: locale === 'en' ? 'Lucky Draw Official' : '抽獎小幫手官方' })}>{t.sample}</button>}
        {(d.raw || d.batches.length > 0) && <button className="btn quiet" type="button" onClick={() => { const old = { raw: d.raw, batches: d.batches }; patch({ raw: '', batches: [] }); toast(t.cleared, { label: t.undo, run: () => patch(old) }); }}>{t.clear}</button>}
      </div>
      {d.batches.length > 0 && <ul className="batches">{d.batches.map(b => <li key={b.id}><span className="grow"><b>{b.label}</b> <span className="mute">{t.sources[b.source]}, {b.entries.length.toLocaleString(locale)}</span>{b.partial && <small className="warn">{t.truncated}</small>}</span><button className="btn quiet" type="button" aria-label={`${t.remove} ${b.label}`} onClick={() => set(x => ({ ...x, batches: x.batches.filter(y => y.id !== b.id) }))}>{t.remove}</button></li>)}</ul>}
      {youtube && <form className="field" onSubmit={e => { e.preventDefault(); onYt(); }}><label htmlFor="yt">{t.ytLabel}</label><div className="join"><input id="yt" type="text" inputMode="url" value={yt} placeholder={t.ytPh} onChange={e => { setYt(e.target.value); setYtErr(''); }} aria-describedby="yt-hint yt-err" /><button className="btn" disabled={busy || !yt.trim()}>{busy ? t.ytBusy : t.ytGo}</button></div><small id="yt-hint">{t.ytHint}</small><small id="yt-err" className="warn" role="alert">{ytErr}</small></form>}
      {/* 官方審核通過前不放不能用的社群登入，改告訴使用者現在就能用的做法 */}
      <details className="fold"><summary>{t.socialTitle}</summary><p>{t.socialWhy}</p><ol className="how">{(before ? t.socialWaysNamed : accounts ? t.socialWays : t.socialWays.slice(1)).map(x => <li key={x}>{x}</li>)}</ol></details>
      {before && <DiscordImport before={before} add={b => addBatch({ ...b, id: bid() }, true)} />}
      {stats.entries.length > 0 && <details className="fold"><summary>{t.preview}</summary><EntryList stats={stats} /></details>}
    </section>
    <div className="side">
      <section aria-labelledby="h-prizes">
        <h2 id="h-prizes">{t.prizes}</h2>
        <div className="prizes">{d.prizes.map((p, i) => <div className="prize" key={i}>
          <input type="text" maxLength={100} value={p.name} placeholder={i ? t.prizeFallback(i + 1) : t.prizePh} aria-label={t.prizeName(i + 1)} onChange={e => prize(i, { name: e.target.value })} />
          <label className="qty"><span>{t.qty}</span><input type="number" inputMode="numeric" min={1} max={500} value={p.qty} aria-label={`${t.prizeName(i + 1)}, ${t.qty}`} aria-invalid={!/^[1-9]\d*$/.test(p.qty)} onChange={e => prize(i, { qty: e.target.value })} /></label>
          {d.prizes.length > 1 && <button type="button" className="x" aria-label={`${t.remove} ${p.name || t.prizeFallback(i + 1)}`} onClick={() => set(x => ({ ...x, prizes: x.prizes.filter((_, j) => j !== i) }))}>×</button>}
        </div>)}</div>
        {d.prizes.length < 30 && <button type="button" className="btn" onClick={() => set(x => ({ ...x, prizes: [...x.prizes, { name: '', qty: '1' }] }))}>{t.addPrize}</button>}
        <PlayPicker />
      </section>
      <details className="fold rules"><summary>{t.rules}<small>{t.rulesHint}</small></summary>
        <label className="check"><input type="checkbox" checked={d.dedupe} onChange={e => patch({ dedupe: e.target.checked })} /><span>{t.dedupe}<small>{t.dedupeHint}</small></span></label>
        <label className="check"><input type="checkbox" checked={d.uniqueWinners} onChange={e => patch({ uniqueWinners: e.target.checked })} /><span>{t.unique}<small>{t.uniqueHint}</small></span></label>
        {text('hosts', t.hosts, t.hostsPh)}{text('block', t.block, t.hostsPh)}{text('keywords', t.keywords, t.keywordsPh, t.keywordsHint)}
        <div className="field"><label htmlFor="deadline">{t.deadline}</label><input id="deadline" type="datetime-local" value={d.deadline} onChange={e => patch({ deadline: e.target.value })} /><small>{t.deadlineHint}</small></div>
        <div className="field"><label htmlFor="minTags">{t.minTags}</label><input id="minTags" type="number" min={0} max={20} value={d.minTags} placeholder="0" onChange={e => patch({ minTags: e.target.value })} aria-describedby="tag-warn" />{+d.minTags > 0 && <small id="tag-warn" className="warn">{t.minTagsWarn}</small>}</div>
      </details>
      {after}
    </div>
  </div>;
}

function EntryList({ stats: { filtered: f } }: { stats: ReturnType<typeof useDraftStats> }) {
  const { t } = useApp(), [tab, setTab] = useState<'ok' | 'out'>('ok'), [q, setQ] = useState('');
  const all = tab === 'ok' ? f.ok.map(entry => ({ entry, reason: null })) : f.out, s = q.trim().toLowerCase();
  const hit = s ? all.filter(x => (x.entry.name + '\n' + x.entry.text).toLowerCase().includes(s)) : all;
  return <div>
    <div className="seg"><button type="button" aria-pressed={tab === 'ok'} onClick={() => setTab('ok')}>{t.okTab(f.ok.length)}</button><button type="button" aria-pressed={tab === 'out'} onClick={() => setTab('out')}>{t.outTab(f.out.length)}</button></div>
    <input type="search" value={q} onChange={e => setQ(e.target.value)} placeholder={t.search} aria-label={t.search} />
    <ul className="entries" tabIndex={0} aria-label={t.preview}>{hit.slice(0, 200).map((x, i) => <li key={i}><span className="grow"><b>{x.entry.name}</b>{x.entry.text && <span className="mute">{x.entry.text}</span>}</span>{x.reason && <span className="why">{t.reasons[x.reason]}</span>}</li>)}{!hit.length && <li className="mute">{t.none}</li>}{hit.length > 200 && <li className="mute">{t.more(hit.length - 200)}</li>}</ul>
  </div>;
}
