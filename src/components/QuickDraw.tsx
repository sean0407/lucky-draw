'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';
import { dropOld, EMPTY, entriesOf, importMeta, prizesOf, rulesOf, type Draft } from '@/lib/draft';
import { onWipe, KEYS, save, stamp, recent } from '@/lib/localdata';
import { applyRules } from '@/lib/filter';
import { pick } from '@/lib/draw';
import { cleanPrizes, InvalidInput } from '@/lib/validate';
import { downloadCards } from './cardImage';
import { ListPanel, Prizes, SlotsNote, useDraftStats } from './Editor';
import { Bar, goTo, Line, Seg } from './kit';
import { PlayPicker, playNow, Stage, type Show } from './Stage';
import { call, download, errText, toCsv, useApp, useCopy, useStored } from './ui';

type Hist = { at: number; title: string; people: number; prizes: { name: string; winners: string[] }[] };
// 登入前先把當時的名單另存一份，用一次性代碼對應；回來時代碼相符、而且使用者確認帳號後才上傳
const PENDING = KEYS.pending;
type Pending = { id: string; at: number; d: Draft };
const readPending = (): Pending | null => { try { return JSON.parse(localStorage.getItem(PENDING) ?? 'null'); } catch { return null; } };
const dropPending = () => { try { localStorage.removeItem(PENDING); } catch {} };
export const winnersText = (title: string, prizes: { name: string; winners: string[] }[]) => `${title}\n` + prizes.map(p => `${p.name}: ${p.winners.join(', ') || '-'}`).join('\n');

export function QuickDraw({ campaigns }: { campaigns: boolean }) {
  const { t, locale, toast, user } = useApp(), router = useRouter(), copy = useCopy();
  // 在別的分頁登出或刪除帳號：這一頁還留著的名單與紀錄也要清掉。要放在讀資料之前，才不會漏掉中間的通知
  const mark = useRef(''); useEffect(() => { mark.current = stamp(); return onWipe(() => location.reload(), mark.current); }, []);
  const [d, setD, ready] = useStored<Draft>(KEYS.draft, EMPTY), [hist, setHist] = useStored<Hist[]>(KEYS.hist, []);
  const [show, setShow] = useState<Show | null>(null), [last, setLast] = useState<Show | null>(null), [mode, setMode] = useState<'draw' | 'open'>('draw'), [creating, setCreating] = useState(false);
  const stats = useDraftStats(d), people = stats.filtered.people.length, names = useMemo(() => stats.filtered.people.slice(0, 6).map(p => p.name), [stats.filtered]);

  function draw() {
    const people = applyRules(entriesOf(d), rulesOf(d)).people;
    if (!people.length) return toast(t.errors.noPeople);
    let prizes;
    try { prizes = cleanPrizes(prizesOf(d, t.prizeFallback)); } catch (e) { const bad = d.prizes.findIndex(p => !/^[1-9]\d*$/.test(p.qty)); if (bad >= 0) goTo(`q${bad}`); return toast(t.errors[e instanceof InvalidInput ? e.message : 'server']); }
    const seed = Array.from(crypto.getRandomValues(new Uint8Array(32)), b => b.toString(16).padStart(2, '0')).join('');
    const res = pick(people.map((p, i) => ({ h: String(i), w: p.weight })), prizes, { uniqueWinners: d.uniqueWinners, exclude: [] }, seed).map(p => ({ ...p, winners: p.winners.map(i => people[+i].name) }));
    const title = d.title.trim() || t.untitled;
    setHist(h => [{ at: Date.now(), title, people: people.length, prizes: res.map(({ name, winners }) => ({ name, winners })) }, ...h].slice(0, 20));
    const x: Show = { title: d.title.trim() || t.results, prizes: res, pool: people.map(p => p.name), note: t.quickNote, play: playNow() };
    setShow(x); setLast(x);
  }
  const [ask, setAsk] = useState<Draft | null>(null), dlg = useRef<HTMLDialogElement>(null);
  // 開放報名時不帶貼上的名單和排除的人，免得試抽用的名字混進正式活動，或傳到別人的帳號
  function start() {
    const x = mode === 'open' || !entriesOf(d).length ? { ...EMPTY, title: d.title, organizer: d.organizer, prizes: d.prizes, uniqueWinners: d.uniqueWinners } : d;
    if (user) return create(x);
    const p: Pending = { id: crypto.randomUUID(), at: Date.now(), d: x };
    // 存不下就留在原頁，不能讓名單在登入途中不見
    if (!save(PENDING, JSON.stringify(p), mark.current) || readPending()?.id !== p.id) { dropPending(); return toast(t.pendingFail); }
    location.assign(`/${locale}/login?next=${encodeURIComponent(`/${locale}?create=${p.id}`)}`);
  }
  async function create(x: Draft) {
    if (creating) return;
    setCreating(true);
    try {
      const { id } = await call<{ id: string }>('/api/campaigns', 'POST', { title: x.title.trim() || t.untitled, organizer: x.organizer, prizes: prizesOf(x, t.prizeFallback), rules: rulesOf(x), entries: entriesOf(x), ...importMeta(x), as: user });
      dropPending(); setD(y => (entriesOf(x).length ? EMPTY : { ...y, title: '', organizer: '', prizes: EMPTY.prizes })); router.push(`/${locale}/campaigns/${id}`);
    } catch (e) { toast(errText(t, e)); setCreating(false); }
  }
  useEffect(() => { if (ready) { setD(x => dropOld(x)); setHist(h => recent(h)); } }, [ready]);
  useEffect(() => {
    const p = readPending(), want = new URLSearchParams(location.search).get('create');
    if (p && Date.now() - p.at > 3600000) return dropPending(); // 沒登入完成的名單一小時後清掉
    if (campaigns && user && p && want === p.id) { history.replaceState(null, '', location.pathname); if (entriesOf(p.d).length) setAsk(p.d); else { setMode('open'); create(p.d); } } // 沒有名單就沒有東西會傳錯帳號，不用再確認一次
  }, []);
  useEffect(() => { if (ask) dlg.current!.showModal(); }, [ask]);
  const open = mode === 'open', won = last ? last.prizes.flatMap(p => p.winners) : [];
  return <main className="page">
    <div className="hero split"><h1>{t.heroTitle}</h1>{campaigns && <Seg label={t.modeLabel} value={mode} set={setMode} items={[['draw', t.modeDraw], ['open', t.modeOpen]]} />}</div>
    {last && !show && <section className="last" aria-label={t.results}><b>{t.lastWon}</b><ul className="pile">{won.slice(0, 5).map((w, i) => <li key={i}><span className="tk"><b>{w}</b></span></li>)}{won.length > 5 && <li><span className="tk"><b>{t.moreTk(won.length - 5)}</b></span></li>}</ul><button className="btn" onClick={() => setShow(last)}>{t.play}</button></section>}
    <div className={'duo' + (ready ? '' : ' cloak')}>
      {open ? <div className="pg"><div className="cover"><Line big id="title" value={d.title} label={t.titleLabel} set={v => setD(x => ({ ...x, title: v }))} /><Line id="org" value={d.organizer} label={t.orgLabel} set={v => setD(x => ({ ...x, organizer: v }))} /></div>
        <div className="pg-in">{[t.yourName, t.email].map(x => <div key={x}><span className="lab">{x}</span><div className="fake" /></div>)}<div className="chips">{t.openPerks.map(x => <span className="state" key={x}>{x}</span>)}</div></div></div>
        : <div><ListPanel d={d} set={setD} stats={stats} />
          {hist.length > 0 && <details className="fold"><summary>{t.history}</summary><ul className="hist">{hist.map(h => <li key={h.at}><b>{h.title}</b> <span className="mute">{new Date(h.at).toLocaleString(locale, { dateStyle: 'medium', timeStyle: 'short' })}, {t.eligible(h.people)}</span>{h.prizes.map((p, i) => <div key={i}>{p.name}: {p.winners.join(', ') || '-'}</div>)}</li>)}</ul><button className="btn quiet" onClick={() => setHist([])}>{t.historyClear}</button></details>}</div>}
      <section className="tix" aria-label={t.ticket}><div className="tix-in"><Prizes d={d} set={setD} people={open ? 0 : people} />{!open && <PlayPicker names={names} />}
        {campaigns && !open && <button className="ghost" onClick={start} disabled={creating}>{creating ? t.creating : t.makePublic}<small>{user ? t.makePublicHint : t.keepList}</small></button>}</div>
        {open ? <Bar label={creating ? t.creating : t.makePage} disabled={creating} go={start}><b>{t.pageHint}</b>{!user && <span>{t.keepPage}</span>}</Bar>
          : <Bar tear label={t.draw} disabled={!people} go={draw}>{people ? <><b>{t.eligible(people)}</b><SlotsNote slots={stats.slots} people={people} /></> : <b>{t.emptyBar}</b>}</Bar>}</section>
    </div>
    <nav className="band" aria-label={t.guides}><p>{t.homeNote}</p><h2>{t.guides}</h2><div className="guides">{t.guideList.map(([slug, h]) => <Link key={slug} href={`/${locale}/guide/${slug}`}>{h}</Link>)}</div></nav>
    <dialog ref={dlg} className="modal" aria-labelledby="up-h" onCancel={e => { if (creating) e.preventDefault(); else dropPending(); }} onClose={() => setAsk(null)}>{ask && <><h2 id="up-h">{t.uploadTitle}</h2><p>{t.uploadBody(ask.title.trim() || t.untitled, entriesOf(ask).length, user)}</p><div className="row"><button className="btn" disabled={creating} onClick={() => { dropPending(); dlg.current!.close(); }}>{t.cancel}</button><button className="go" disabled={creating} onClick={() => create(ask)}>{t.uploadGo}</button></div></>}</dialog>
    {show && <Stage show={show} onClose={() => setShow(null)} actions={<>
      <button className="btn" onClick={() => copy(winnersText(show.title, show.prizes))}>{t.copy}</button>
      <button className="btn" onClick={() => download('winners.csv', toCsv([[t.forPrize, t.winner], ...show.prizes.flatMap(p => p.winners.map(w => [p.name, w]))]), 'text/csv')}>{t.csv}</button>
      <button className="btn" onClick={() => downloadCards({ title: show.title, heading: t.results, prizes: show.prizes, file: 'winners' }).catch(() => toast(t.cardFail))}>{t.card}</button>
      <button className="btn" onClick={() => { setShow(null); setTimeout(draw); }}>{t.again}</button></>} />}
  </main>;
}
