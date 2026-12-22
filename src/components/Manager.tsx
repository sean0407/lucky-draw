'use client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Dates, OwnerCampaign } from '@/lib/campaigns';
import { draftFrom, dropOld, entriesOf, importMeta, prizesOf, rulesOf, type Draft } from '@/lib/draft';
import { onWipe, dropRecover, readRecover, saveRecover } from '@/lib/localdata';
import { activeWinners, replacedIn, waitingIn, wonKey } from '@/lib/draw';
import { signupEntry } from '@/lib/entry';
import type { Signup } from '@/lib/signups';
import { downloadCards } from './cardImage';
import { Editor, useDraftStats } from './Editor';
import { PageSettings, Signups } from './PageSettings';
import { PlayPicker, playNow, Stage, type Show } from './Stage';
import { Stats } from './Stats';
import { Winners } from './Winners';
import { winnersText } from './QuickDraw';
import { useRouter } from 'next/navigation';
import { call, CallError, Day, download, errText, showCode, toCsv, useApp, useCopy } from './ui';

export function Manager({ id }: { id: string }) {
  const { t } = useApp(), [c, setC] = useState<OwnerCampaign | null>(null), [err, setErr] = useState('');
  const load = useCallback(() => { setErr(''); call<OwnerCampaign>(`/api/campaigns/${id}`).then(setC, e => setErr(errText(t, e))); }, [id, t]);
  useEffect(load, [load]);
  if (err) return <main className="page"><div className="empty"><p role="alert">{err}</p><button className="btn" onClick={load}>{t.retry}</button></div></main>;
  if (!c) return <main className="page"><p className="empty" role="status">{t.loading}</p></main>;
  return c.status === 'draft' ? <DraftView c={c} onLocked={setC} /> : <LockedView c={c} set={setC} />;
}

function Share({ slug, site }: { slug: string; site: string | null }) {
  const { t, locale } = useApp(), copy = useCopy(), [origin, setOrigin] = useState('');
  useEffect(() => setOrigin(site ?? location.origin), [site]);
  const path = `/${locale}/v/${slug}`;
  return <section className="share"><div><h2>{t.shareTitle}</h2><p>{t.shareHint}</p><code>{origin + path}</code></div><div className="row"><button className="btn" onClick={() => copy(origin + path)}>{t.copyLink}</button><a className="btn" href={path} target="_blank" rel="noreferrer">{t.openPage}</a></div></section>;
}

type SaveState = 'saved' | 'saving' | 'fail' | 'stale';
// 自動儲存：一次只送一個請求，永遠送最新內容；帶版本號，別的分頁先存過就停下來
function useAutosave(c: OwnerCampaign, d: Draft) {
  const { t, toast } = useApp(), [state, setState] = useState<SaveState>('saved'), [msg, setMsg] = useState(''), [dates, setDates] = useState<Dates>(c);
  const cur = useRef({ d, dirty: false, version: c.version, people: 0, saveId: '', attempt: 0, gone: false, run: null as Promise<void> | null, timer: undefined as ReturnType<typeof setTimeout> | undefined, seen: d });
  const flush = useCallback((): Promise<void> => {
    const s = cur.current;
    clearTimeout(s.timer);
    // 沒有東西要存就不要開始：否則同步結束後 run 會留著，之後再也存不了
    if (!s.run && !s.dirty) return Promise.resolve();
    return (s.run ??= (async () => {
      try {
        while (s.dirty) {
          s.dirty = false;
          const x = s.d, saveId = (s.saveId ||= crypto.randomUUID()), attempt = ++s.attempt; // 收到成功的回應才換新代碼
          try {
            const r = await call<{ version: number; people: number; dates: Dates }>(`/api/campaigns/${c.id}`, 'PUT', { version: s.version, saveId, attempt, title: x.title.trim() || t.untitled, organizer: x.organizer, prizes: prizesOf(x, t.prizeFallback), rules: rulesOf(x), entries: entriesOf(x), ...importMeta(x) });
            s.version = r.version; s.saveId = ''; s.attempt = 0; s.people = r.people; setDates(r.dates);
          } catch (e) { s.dirty = true; setState(e instanceof CallError && e.code === 'stale' ? 'stale' : 'fail'); setMsg(errText(t, e)); throw e; }
        }
        setState('saved'); setMsg('');
      } finally { s.run = null; }
    })());
  }, [c.id, t]);
  useEffect(() => {
    const s = cur.current;
    if (s.seen === d) return;
    s.seen = s.d = d; s.dirty = true;
    setState(x => (x === 'stale' ? x : 'saving'));
    clearTimeout(s.timer);
    s.timer = setTimeout(() => flush().catch(() => {}), 900);
  }, [d, flush]);
  // 站內換頁時立刻送出還沒存的內容；關閉分頁則提醒
  // 存不成就留一份在這台裝置，回到這個抽獎時可以復原
  useEffect(() => () => { const s = cur.current; if (s.dirty || s.run) flush().catch(e => { if (!s.gone && !['notFound', 'auth'].includes(e?.code)) toast(saveRecover(c.id, s.d) ? t.leaveFail : t.leaveLost); }); }, [flush, c.id, t, toast]);
  useEffect(() => {
    if (state === 'saved') return;
    const h = (e: BeforeUnloadEvent) => e.preventDefault();
    addEventListener('beforeunload', h);
    return () => removeEventListener('beforeunload', h);
  }, [state]);
  const settleAll = useCallback(async () => { cur.current.dirty = true; await flush(); return { version: cur.current.version, people: cur.current.people, d: cur.current.d }; }, [flush]);
  // 活動刪除後，還沒送完的存檔不能再把名單留在這台裝置
  const stop = useCallback(() => { const s = cur.current; s.gone = true; s.dirty = false; clearTimeout(s.timer); }, []);
  // 在別的分頁登出或刪除帳號，這一頁也要停下來，不能再把名單存回這台裝置
  useEffect(() => onWipe(() => { stop(); location.reload(); }), [stop]);
  return { state, msg, flush, settleAll, stop, dates, setDates };
}

function DraftView({ c, onLocked }: { c: OwnerCampaign; onLocked: (c: OwnerCampaign) => void }) {
  const { t, toast } = useApp(), [d, setD] = useState<Draft>(() => draftFrom(c, t.saved)), [forms, reload] = useSignups(c.id), [pg, setPg] = useState({ open: c.open, fields: c.page.fields, links: c.page.links });
  const extra = useMemo(() => forms.map(signupEntry), [forms]), stats = useDraftStats(d, extra), people = stats.filtered.people.length, listed = useDraftStats(d).filtered.people.length;
  // 報名會持續進來，頁面開著時每 20 秒更新
  useEffect(() => { reload().catch(() => {}); const k = setInterval(() => { if (!document.hidden) reload().catch(() => {}); }, 20000); return () => clearInterval(k); }, [reload]);
  const { state, msg, flush, settleAll, stop, dates, setDates } = useAutosave(c, d), [busy, setBusy] = useState(false), dlg = useRef<HTMLDialogElement>(null);
  // 從沒人報名變成有人報名（或相反）時，保存期限的算法不同，要重新取得日期
  const used = forms.length > 0, was = useRef(false);
  useEffect(() => { if (was.current === used) return; was.current = used; call<OwnerCampaign>(`/api/campaigns/${c.id}`).then(({ deleteAt, socialUntil }) => setDates({ deleteAt, socialUntil }), () => { was.current = !used; }); }, [forms, used, c.id, setDates]);
  const [old, setOld] = useState<Draft | null>(null);
  useEffect(() => { const x = readRecover(c.id); setOld(x && dropOld(x)); }, [c.id]);
  const forget = () => { dropRecover(c.id); setOld(null); };
  async function lock() {
    setBusy(true);
    try {
      const { d: savedDraft, ...saved } = await settleAll();
      // 確認之後內容又變了（例如匯入剛好完成）：要重新確認
      if (savedDraft !== d) throw new CallError('changed');
      // 伺服器算出的匯入名單人數必須等於畫面上的人數
      if (saved.people !== listed) throw new CallError('stale');
      const r = await call<OwnerCampaign>(`/api/campaigns/${c.id}/lock`, 'POST', saved);
      dlg.current?.close(); onLocked(r);
    } catch (e) { dlg.current?.close(); toast(errText(t, e)); setBusy(false); }
  }
  return <main className="page">
    <div className="hero small"><h1>{d.title.trim() || t.untitled}</h1><p role="status">{state === 'saving' ? t.saving : state === 'saved' ? t.savedState : <span className="warn">{msg} {state === 'stale' ? <button className="link" onClick={() => location.reload()}>{t.reload}</button> : <button className="link" onClick={() => flush().catch(() => {})}>{t.retry}</button>}</span>}</p></div>
    {old && <section className="card"><h2>{t.recoverTitle}</h2><p>{t.recoverBody}</p><div className="row"><button className="btn" onClick={() => { setD(old); forget(); }}>{t.recoverGo}</button><button className="btn quiet" onClick={forget}>{t.recoverDrop}</button></div></section>}
    <Share slug={c.slug} site={c.site} />
    <Editor d={d} set={setD} stats={stats} named before={settleAll} taken={forms.length} after={<>
      <PageSettings c={c} onSaved={({ dates, ...x }) => { setPg(x); setDates(dates); }} before={settleAll} title={d.title.trim()} organizer={d.organizer.trim()} prizes={prizesOf(d, t.prizeFallback).map(p => t.prizeLine(p.name, p.qty))} />
      {(pg.open || forms.length > 0) && <Signups id={c.id} list={forms} fields={pg.fields.map(f => f.label)} reload={reload} />}{(pg.open || forms.length > 0) && <Stats id={c.id} links={pg.links} />}<Remove c={c} gone={stop} dates={dates} /></>} />
    <div className="bar"><div className="bar-in"><p>{people ? <><b>{t.eligible(people)}</b><span>{t.slots(stats.slots)}</span></> : <span>{t.emptyBar}</span>}</p><button className="go" disabled={!people || busy || state === 'stale'} onClick={() => { reload().catch(() => {}); dlg.current!.showModal(); }}>{t.lock}</button></div></div>
    <dialog ref={dlg} className="modal" aria-labelledby="lock-h" onCancel={e => { if (busy) e.preventDefault(); }}><h2 id="lock-h">{t.lockTitle}</h2><p>{t.lockBody(people, stats.slots)}</p>{forms.length > 0 && <p>{t.lockSignups}</p>}{d.batches.some(b => b.partial) && <p className="warn">{t.lockPartial}</p>}<div className="row"><button className="btn" autoFocus onClick={() => dlg.current!.close()} disabled={busy}>{t.cancel}</button><button className="go" onClick={lock} disabled={busy}>{busy ? t.saving : t.lockYes}</button></div></dialog>
  </main>;
}

export function useCountdown(to: number | null) {
  const [s, set] = useState<number | null>(null);
  useEffect(() => { if (to === null) return set(null); const f = () => set(Math.max(0, Math.ceil((to - Date.now()) / 1000))); f(); const k = setInterval(f, 500); return () => clearInterval(k); }, [to]);
  return s;
}
export function Waiting({ at, late, round, commitment }: { at: number; late: boolean; round: number; commitment: string }) {
  const { t } = useApp(), s = useCountdown(at);
  return <section className="waiting" role="status"><h2>{t.waiting}</h2><p className="big">{s ? t.waitSec(s) : t.waitNow}</p>{late && <p>{t.beaconRetry}</p>}<p className="proof">{t.keepProof}<br />{t.fRound} {round}<br />{t.fCommit} {commitment}</p></section>;
}
// 等到輪次時間後重新讀取，直到結果出現
export function usePoll(at: number | null, load: () => Promise<unknown>) {
  const [late, setLate] = useState(false), ref = useRef(load);
  ref.current = load;
  useEffect(() => {
    if (at === null) return;
    let stop = false, k: ReturnType<typeof setTimeout>;
    const tick = async () => { await ref.current().catch(() => {}); if (stop) return; if (Date.now() > at + 15000) setLate(true); k = setTimeout(tick, 3000); };
    k = setTimeout(tick, Math.max(0, at - Date.now()) + 800);
    return () => { stop = true; clearTimeout(k); setLate(false); };
  }, [at]);
  return late;
}

function useSignups(id: string) {
  const [forms, setForms] = useState<Signup[]>([]), seen = useRef('');
  const reload = useCallback(async () => {
    const x = await call<Signup[] | null>(`/api/campaigns/${id}/signups?seen=${seen.current}`);
    if (x) { seen.current = `${x.length}-${x.at(-1)?.id ?? ''}`; setForms(x); }
  }, [id]);
  return [forms, reload] as const;
}

// 每次活動的獎項、條件和活動頁常常一樣：帶著設定開一個新的，不帶名單
function Again({ c }: { c: OwnerCampaign }) {
  const { t, locale, toast, user } = useApp(), router = useRouter(), [busy, setBusy] = useState(false);
  async function go() {
    setBusy(true);
    try {
      const { id, pageVer } = await call<{ id: string; pageVer: string }>('/api/campaigns', 'POST', { title: c.title, organizer: c.organizer, prizes: c.prizes, rules: { ...c.rules, block: [], deadline: null }, entries: [], as: user });
      if (!c.purged) await call(`/api/campaigns/${id}/page`, 'PUT', { ...c.page, open: false, closesAt: null, retentionDays: c.retentionDays, seen: pageVer }).catch(() => toast(t.againPartial));
      router.push(`/${locale}/campaigns/${id}`);
    } catch (e) { toast(errText(t, e)); setBusy(false); }
  }
  return <section className="account"><p>{c.purged ? t.againHintGone : t.againHint}</p><button type="button" className="btn" disabled={busy} onClick={go}>{t.againGo}</button></section>;
}
function Remove({ c, gone, dates = c }: { c: OwnerCampaign; gone?: () => void; dates?: Dates }) {
  const { t, locale, toast } = useApp(), router = useRouter(), dlg = useRef<HTMLDialogElement>(null), [busy, setBusy] = useState(false), draft = c.status === 'draft';
  async function go() {
    setBusy(true);
    try { await call(`/api/campaigns/${c.id}`, 'DELETE'); gone?.(); dropRecover(c.id); if (draft) router.push(`/${locale}/campaigns`); else location.reload(); }
    catch (e) { toast(errText(t, e)); setBusy(false); dlg.current?.close(); }
  }
  return <section className="account">{dates.socialUntil && <p>{t.socialOn} <Day at={dates.socialUntil} />{t.deleteOnEnd}</p>}{dates.deleteAt && <p>{draft ? t.draftOn : t.deleteOn} <Day at={dates.deleteAt} />{t.deleteOnEnd}</p>}<button type="button" className="btn quiet" onClick={() => dlg.current!.showModal()}>{draft ? t.deleteDraft : t.deleteData}</button>
    <dialog ref={dlg} className="modal" aria-labelledby="del-h" onCancel={e => { if (busy) e.preventDefault(); }}><h2 id="del-h">{draft ? t.deleteDraftTitle : t.deleteDataTitle}</h2><p>{draft ? t.deleteDraftBody : t.deleteDataBody}</p><div className="row"><button type="button" className="btn" autoFocus disabled={busy} onClick={() => dlg.current!.close()}>{t.cancel}</button><button type="button" className="go" disabled={busy} onClick={go}>{busy ? t.deleting : draft ? t.deleteDraft : t.deleteData}</button></div></dialog></section>;
}

function LockedView({ c, set }: { c: OwnerCampaign; set: (c: OwnerCampaign) => void }) {
  const { t, locale, toast } = useApp(), copy = useCopy();
  const pending = c.draws.find(d => !d.result), last = c.draws[c.draws.length - 1];
  const [show, setShow] = useState<Show | null>(null), [busy, setBusy] = useState(false), [f, setF] = useState({ prize: '', qty: '1', reason: '', note: '', out: [] as string[] }), form = useRef<HTMLDetailsElement>(null);
  const gone = useMemo(() => replacedIn(c.draws), [c]), wait = useMemo(() => waitingIn(c.draws), [c]), nameOf = (h: string) => { for (const d of c.draws) if (d.names[h] || d.labels?.[h]) return d.names[h] || d.labels![h].label; return t.nameGone; };
  const prizes = c.draws[0].spec.prizes;
  const [forms, reload] = useSignups(c.id);
  useEffect(() => { reload().catch(() => {}); }, [reload]);
  const play = useCallback((o: OwnerCampaign) => {
    const d = o.draws[o.draws.length - 1], names = Object.values(d.names).filter(Boolean);
    setShow({ title: o.title, prizes: d.result!.map(p => ({ ...p, winners: p.winners.map(h => d.names[h] || d.labels?.[h]?.label || t.nameGone) })), pool: names, note: '', play: playNow(), brand: o.brand, logo: o.brand.logo ? `/api/brand/logo?r=${o.brand.logo}` : undefined });
  }, [t]);
  const late = usePoll(pending ? pending.roundAt : null, async () => { const r = await call<OwnerCampaign>(`/api/campaigns/${c.id}`); set(r); if (!r.draws.some(d => !d.result)) play(r); });
  const list = (d: OwnerCampaign['draws'][0]) => (d.result ?? []).map(p => ({ name: p.name, qty: p.qty, winners: p.winners.map(h => d.names[h] || d.labels?.[h]?.label || t.nameGone), hs: p.winners, by: p.winners.map(h => gone.get(wonKey(p.name, h))) }));
  // 複製、CSV、圖片都用目前有效的完整名單：扣掉換掉的人，加上每次遞補的人
  const final = prizes.map(p => { const hs = activeWinners(c.draws, p.name); return { name: p.name, hs, winners: hs.map(nameOf) }; }), find = <T,>(f: (d: OwnerCampaign['draws'][0]) => T | undefined) => c.draws.map(f).find(x => x !== undefined);
  // 圖片會公開張貼，所以用公開頁的遮罩名稱，不用本名
  const [origin, setOrigin] = useState(''); useEffect(() => setOrigin(c.site ?? location.origin), [c.site]);
  const url = `${origin}/${locale}/v/${c.slug}`, masked = (h: string) => find(d => d.labels?.[h]?.label) ?? t.nameGone;
  const card = () => { downloadCards({ color: c.brand.color, title: c.title, heading: t.results, prizes: final.map(p => ({ name: p.name, winners: p.hs.map(masked) })), url, urlNote: t.cardNote, file: `winners-${c.slug}` }).catch(() => toast(t.cardFail)); };
  const prize = f.prize || prizes[0].name, now = activeWinners(c.draws, prize);
  const swap = (p: string, h: string) => { setF(x => ({ ...x, prize: p, out: [h] })); form.current!.open = true; form.current!.scrollIntoView({ block: 'start' }); form.current!.querySelector('select')?.focus({ preventScroll: true }); };
  async function redraw(e: React.FormEvent) {
    e.preventDefault(); setBusy(true);
    try { set(await call<OwnerCampaign>(`/api/campaigns/${c.id}/redraw`, 'POST', { prize, qty: +f.qty, replaces: f.out, reason: [f.reason || t.reasons2[0], f.note.trim()].filter(Boolean).join(': ') })); setF({ prize: '', qty: '1', reason: '', note: '', out: [] }); }
    catch (e) { toast(errText(t, e)); } finally { setBusy(false); }
  }
  const exports = <><button className="btn" onClick={() => copy(winnersText(c.title, final))}>{t.copy}</button><button className="btn" onClick={() => download('winners.csv', toCsv([[t.forPrize, t.winner, t.email, t.code, ...c.page.fields.map(f => f.label)], ...final.flatMap(p => p.winners.map((w, j) => { const x = find(d => d.contacts[p.hs[j]]); return [p.name, w, x?.email ?? '', x ? showCode(x.code) : '', ...c.page.fields.map((_, i) => x?.answers[i] ?? '')]; }))]), 'text/csv')}>{t.csv}</button><button className="btn" onClick={card}>{t.card}</button></>;
  return <main className="page narrow">
    <div className="hero small"><h1>{c.title}</h1><p>{t.eligible(c.people)}</p></div>
    {pending && <Waiting at={pending.roundAt} late={late} round={pending.round} commitment={pending.commitment} />}
    {!pending && c.draws.length > 1 && <section className="card final"><h2>{t.finalTitle}</h2><dl className="winners">{final.map(p => <div key={p.name}><dt>{p.name}</dt><dd>{p.winners.map((w, j) => <span key={p.hs[j]}>{w}</span>)}{!p.hs.length && <span className="mute">-</span>}</dd></div>)}</dl><div className="row">{exports}</div></section>}
    {c.draws.filter(d => d.result).reverse().map(d => <section className="card" key={d.seq}>
      <h2>{c.draws.length > 1 ? t.nth(d.seq) : t.results}</h2>{d.spec.reason && <p className="mute">{t.reasonShown}: {d.spec.reason}</p>}
      <dl className="winners">{list(d).map((p, i) => <div key={i}><dt>{p.name}</dt><dd>{p.winners.map((w, j) => <span key={j} className={p.by[j] ? 'out' : ''}>{p.by[j] ? <s>{w}</s> : w}{p.by[j] && <small>{t.replacedBy(p.by[j]!)}</small>}{wait.has(wonKey(p.name, p.hs[j])) && <small>{t.replacing}</small>}{d.contacts[p.hs[j]] && <small>{d.contacts[p.hs[j]].email}<br />{showCode(d.contacts[p.hs[j]].code)}</small>}{!p.by[j] && !pending && !c.purged && <button type="button" className="link" aria-label={`${t.swap} ${w}`} onClick={() => swap(p.name, p.hs[j])}>{t.swap}</button>}</span>)}{p.winners.length < p.qty && <span className="mute">{t.short(p.qty - p.winners.length)}</span>}</dd></div>)}</dl>
      <div className="row">{d === last && <button className="btn" onClick={() => play(c)}>{t.play}</button>}{c.draws.length === 1 && exports}</div>{d === last && <PlayPicker />}
    </section>)}
    {!pending && !c.purged && <Winners key={c.draws.length} c={c} url={url} post={t.postText(c.title, final.map(p => `${p.name}：${p.hs.map(masked).join('、') || '-'}`), url, c.organizer)} list={final.flatMap(p => p.hs.map((h, j) => ({ prize: p.name, h, name: p.winners[j], contact: find(d => d.contacts[h]) }))).filter(w => find(d => d.names[w.h] || undefined))} />}
    <Share slug={c.slug} site={c.site} />
    {c.purged && <section className="card"><h2>{t.purgedTitle}</h2><p>{t.purgedBody}</p></section>}
    {!c.purged && !pending && forms.length > 0 && <Signups id={c.id} list={forms} fields={c.page.fields.map(f => f.label)} reload={async () => { set(await call<OwnerCampaign>(`/api/campaigns/${c.id}`)); await reload(); }} locked />}
    {!pending && (c.page.contact || forms.length > 0) && <Stats id={c.id} links={c.page.links} />}
    {!pending && !c.purged && <details className="fold" ref={form}><summary>{t.redrawTitle}</summary><form onSubmit={redraw}><p>{t.redrawHint}</p>
      <div className="field"><label htmlFor="rp">{t.forPrize}</label><select id="rp" value={prize} onChange={e => setF({ ...f, prize: e.target.value, out: [] })}>{prizes.map(p => <option key={p.name}>{p.name}</option>)}</select></div>
      {now.length > 0 && <fieldset className="swap"><legend>{t.swapWho}</legend>{now.map((h, i) => <label className="check" key={h}><input type="checkbox" checked={f.out.includes(h)} onChange={e => setF({ ...f, out: e.target.checked ? [...f.out, h] : f.out.filter(x => x !== h) })} /><span>{nameOf(h)}{nameOf(h) === t.nameGone && ` (${i + 1})`}</span></label>)}</fieldset>}
      {!f.out.length && <div className="field"><label htmlFor="rq">{t.extraQty}</label><input id="rq" type="number" min={1} max={500} required value={f.qty} onChange={e => setF({ ...f, qty: e.target.value })} aria-describedby="rq-hint" /><small id="rq-hint">{t.extraHint}</small></div>}
      <div className="field"><label htmlFor="rr">{t.reason}</label><select id="rr" value={f.reason || t.reasons2[0]} onChange={e => setF({ ...f, reason: e.target.value })}>{t.reasons2.map(r => <option key={r}>{r}</option>)}</select></div>
      <div className="field"><label htmlFor="rn">{t.reasonNote}</label><input id="rn" type="text" maxLength={150} value={f.note} onChange={e => setF({ ...f, note: e.target.value })} aria-describedby="rn-hint" /><small id="rn-hint">{t.reasonHint}</small></div>
      <button className="btn" disabled={busy}>{f.out.length ? t.swapGo(f.out.length) : t.redrawGo}</button></form></details>}
    {!pending && <Again c={c} />}{!pending && !c.purged && <Remove c={c} />}
    {show && <Stage show={show} onClose={() => setShow(null)} actions={<><button className="btn" onClick={() => copy(winnersText(c.title, final))}>{t.copy}</button><button className="btn" onClick={card}>{t.card}</button></>} />}
  </main>;
}
