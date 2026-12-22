'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { dropOld, EMPTY, entriesOf, importMeta, prizesOf, rulesOf, type Draft } from '@/lib/draft';
import { onWipe, KEYS, recent } from '@/lib/localdata';
import { applyRules } from '@/lib/filter';
import { pick } from '@/lib/draw';
import { cleanPrizes, InvalidInput } from '@/lib/validate';
import { downloadCards } from './cardImage';
import { Editor, useDraftStats } from './Editor';
import { playNow, Stage, type Show } from './Stage';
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
  const [d, setD, ready] = useStored<Draft>(KEYS.draft, EMPTY), [hist, setHist] = useStored<Hist[]>(KEYS.hist, []);
  const [show, setShow] = useState<Show | null>(null), [creating, setCreating] = useState(false);
  const stats = useDraftStats(d), people = stats.filtered.people.length;

  function draw() {
    const people = applyRules(entriesOf(d), rulesOf(d)).people;
    if (!people.length) return toast(t.errors.noPeople);
    let prizes;
    try { prizes = cleanPrizes(prizesOf(d, t.prizeFallback)); } catch (e) { return toast(t.errors[e instanceof InvalidInput ? e.message : 'server']); }
    const seed = Array.from(crypto.getRandomValues(new Uint8Array(32)), b => b.toString(16).padStart(2, '0')).join('');
    const res = pick(people.map((p, i) => ({ h: String(i), w: p.weight })), prizes, { uniqueWinners: d.uniqueWinners, exclude: [] }, seed).map(p => ({ ...p, winners: p.winners.map(i => people[+i].name) }));
    const title = d.title.trim() || t.untitled;
    setHist(h => [{ at: Date.now(), title, people: people.length, prizes: res.map(({ name, winners }) => ({ name, winners })) }, ...h].slice(0, 20));
    setShow({ title: d.title.trim() || t.results, prizes: res, pool: people.map(p => p.name), note: t.quickNote, play: playNow() });
  }
  const [ask, setAsk] = useState<Draft | null>(null), dlg = useRef<HTMLDialogElement>(null);
  function start() {
    if (user) return create(d);
    const p: Pending = { id: crypto.randomUUID(), at: Date.now(), d };
    // 存不下就留在原頁，不能讓名單在登入途中不見
    try { localStorage.setItem(PENDING, JSON.stringify(p)); if (readPending()?.id !== p.id) throw 0; } catch { dropPending(); return toast(t.pendingFail); }
    location.assign(`/${locale}/login?next=${encodeURIComponent(`/${locale}?create=${p.id}`)}`);
  }
  async function create(x: Draft) {
    if (creating) return;
    setCreating(true);
    try {
      const { id } = await call<{ id: string }>('/api/campaigns', 'POST', { title: x.title.trim() || t.untitled, organizer: x.organizer, prizes: prizesOf(x, t.prizeFallback), rules: rulesOf(x), entries: entriesOf(x), ...importMeta(x), as: user });
      dropPending(); setD(EMPTY); router.push(`/${locale}/campaigns/${id}`);
    } catch (e) { toast(errText(t, e)); setCreating(false); }
  }
  // 在別的分頁登出或刪除帳號：這一頁還留著的名單與紀錄也要清掉，不能再存回這台裝置
  useEffect(() => onWipe(() => location.reload()), []);
  useEffect(() => { if (ready) { setD(x => dropOld(x)); setHist(h => recent(h)); } }, [ready]);
  useEffect(() => {
    const p = readPending(), want = new URLSearchParams(location.search).get('create');
    if (p && Date.now() - p.at > 3600000) return dropPending(); // 沒登入完成的名單一小時後清掉
    if (campaigns && user && p && want === p.id) { setAsk(p.d); history.replaceState(null, '', location.pathname); }
  }, []);
  useEffect(() => { if (ask) dlg.current!.showModal(); }, [ask]);
  return <main className="page">
    <div className="hero"><h1>{t.heroTitle}</h1><p>{t.heroLead}</p></div>
    <div className={ready ? '' : 'cloak'}>
      <Editor d={d} set={setD} stats={stats} />
      {campaigns && <aside className="trust"><div><h2>{t.makePublicTitle}</h2><p>{t.makePublicHint}</p></div><button className="btn" onClick={start} disabled={creating}>{t.makePublic}</button></aside>}
      {hist.length > 0 && <details className="fold"><summary>{t.history}</summary><ul className="hist">{hist.map(h => <li key={h.at}><b>{h.title}</b> <span className="mute">{new Date(h.at).toLocaleString(locale)}, {t.eligible(h.people)}</span>{h.prizes.map((p, i) => <div key={i}>{p.name}: {p.winners.join(', ') || '-'}</div>)}</li>)}</ul><button className="btn quiet" onClick={() => setHist([])}>{t.historyClear}</button></details>}
    </div>
    <section className="why-us"><h2>{t.whyTitle}</h2><div>{t.why.map(([h, b]) => <div key={h}><h3>{h}</h3><p>{b}</p></div>)}</div><h2>{t.faqTitle}</h2>{t.faq.map(([q, a]) => <details className="fold" key={q}><summary>{q}</summary><p>{a}</p></details>)}</section>
    <div className="bar"><div className="bar-in"><p>{people ? <><b>{t.eligible(people)}</b><span>{t.slots(stats.slots)}</span></> : <span>{t.emptyBar}</span>}</p><button className="go" onClick={draw} disabled={!people}>{t.draw}</button></div></div>
    <dialog ref={dlg} className="modal" aria-labelledby="up-h" onCancel={e => { if (creating) e.preventDefault(); else dropPending(); }} onClose={() => setAsk(null)}>{ask && <><h2 id="up-h">{t.uploadTitle}</h2><p>{t.uploadBody(ask.title.trim() || t.untitled, entriesOf(ask).length, user)}</p><div className="row"><button className="btn" disabled={creating} onClick={() => { dropPending(); dlg.current!.close(); }}>{t.cancel}</button><button className="go" disabled={creating} onClick={() => create(ask)}>{t.uploadGo}</button></div></>}</dialog>
    {show && <Stage show={show} onClose={() => setShow(null)} actions={<>
      <button className="btn" onClick={() => copy(winnersText(show.title, show.prizes))}>{t.copy}</button>
      <button className="btn" onClick={() => download('winners.csv', toCsv([[t.forPrize, t.winner], ...show.prizes.flatMap(p => p.winners.map(w => [p.name, w]))]), 'text/csv')}>{t.csv}</button>
      <button className="btn" onClick={() => downloadCards({ title: show.title, heading: t.results, prizes: show.prizes, file: 'winners' }).catch(() => toast(t.cardFail))}>{t.card}</button>
      <button className="btn" onClick={() => { setShow(null); setTimeout(draw); }}>{t.again}</button></>} />}
  </main>;
}
