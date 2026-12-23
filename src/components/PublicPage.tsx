'use client';
import { useCallback, useDeferredValue, useEffect, useMemo, useState, type CSSProperties } from 'react';
import { themeVars } from '@/lib/color';
import type { PublicCampaign, PublicDraw } from '@/lib/campaigns';
import { verifySteps, type Check } from '@/lib/verify';
import { labelHash, listHash, replacedIn, waitingIn, wonKey } from '@/lib/draw';
import { Print, Seal } from './kit';
import { usePoll, Waiting } from './Manager';
import { call, download, errText, Time, useApp } from './ui';

type PubRules = { keywords: string[]; deadline: string | null; minTags: number; dedupe: boolean; uniqueWinners: boolean; invite?: number; partial?: ('youtube' | 'discord')[] };
export function PublicPage({ slug }: { slug: string }) {
  const { t, locale } = useApp(), [c, setC] = useState<PublicCampaign | null>(null), [err, setErr] = useState('');
  const load = useCallback(async () => { try { setC(await call<PublicCampaign>(`/api/v/${slug}`)); setErr(''); } catch (e) { setErr(errText(t, e)); } }, [slug, t]);
  useEffect(() => { load(); }, [load]);
  const pending = c?.draws.find(d => !d.result), late = usePoll(pending ? pending.roundAt : null, load);
  // 每算完一次開獎就讓出畫面，重抽很多次也不會卡住。依陣列位置對應，不依序號
  const [checks, setChecks] = useState<Check[][]>([]);
  useEffect(() => {
    if (!c) return;
    const it = verifySteps(c), out: Check[][] = [];
    let k = setTimeout(function step() { const r = it.next(); if (r.done) return; out.push(r.value); setChecks([...out]); k = setTimeout(step); }, 50);
    return () => clearTimeout(k);
  }, [c]);
  // 還沒鎖定時每 10 秒看一次，讓提早打開的人自動看到倒數與指紋
  const draft = c?.status === 'draft';
  useEffect(() => { if (!draft) return; const k = setInterval(() => { if (!document.hidden) load(); }, 10000); return () => clearInterval(k); }, [draft, load]);
  // 開獎後每分鐘問一次有沒有補抽，有才重新載入
  const known = c?.status === 'locked' && !pending ? c.draws.length : 0;
  useEffect(() => {
    if (!known) return;
    const look = async () => { if (document.hidden) return; try { if ((await call<{ draws: number }>(`/api/v/${slug}?count`)).draws > known) load(); } catch {} };
    const k = setInterval(look, 60000); document.addEventListener('visibilitychange', look);
    return () => { clearInterval(k); document.removeEventListener('visibilitychange', look); };
  }, [known, slug, load]);
  if (!c) return <main className="page narrow plain"><div className="empty" role="status">{err ? <><p>{err}</p><button className="btn" onClick={load}>{t.retry}</button></> : t.loading}</div></main>;
  const gone = replacedIn(c.draws), wait = waitingIn(c.draws), done = c.draws.map((d, i) => ({ d, i })).filter(x => x.d.result).reverse(), rules = c.draws[0]?.spec.rules as PubRules | undefined, ex = Object.entries(c.excluded);
  return <main className="page narrow plain" style={themeVars(c.brand.color) as CSSProperties}>
    {c.brand.logo > 0 && <img className="brandmark" src={`/api/v/${c.slug}/logo?r=${c.brand.logo}`} alt={c.organizer} />}
    <div className="hero small"><h1>{c.title}</h1>{c.organizer && <p>{t.hostedBy(c.organizer)}</p>}</div>
    {c.status === 'draft' && <section className="card"><h2>{t.pubDraft}</h2><p>{t.pubDraftHint}</p>{c.signup && <div className="row"><a className="btn" href={`/${locale}/e/${c.slug}`}>{t.toEntry}</a></div>}</section>}
    {pending && <Waiting at={pending.roundAt} late={late} round={pending.round} commitment={pending.commitment} />}
    {done.map(({ d, i }) => <DrawCard key={i} gone={gone} wait={wait} checks={checks[i] ?? null} d={d} many={c.draws.length > 1} />)}
    {c.status === 'locked' && <>
      <Lookup c={c} />
      <Tamper c={c} />
      <section className="card"><dl className="facts">
        <div><dt>{t.people}</dt><dd>{c.people.toLocaleString(locale)}</dd></div>
        <div><dt>{t.lockedAt}</dt><dd><Time at={c.lockedAt} sec /></dd></div>
        <div><dt>{t.excluded}</dt><dd>{ex.length ? ex.map(([k, n]) => <span key={k}>{t.reasons[k]} {n.toLocaleString(locale)}</span>) : t.noneExcluded}</dd></div>
        {rules && <><div><dt>{t.dedupe}</dt><dd>{rules.dedupe ? t.ruleOn : t.ruleOff}</dd></div><div><dt>{t.unique}</dt><dd>{rules.uniqueWinners ? t.ruleOn : t.ruleOff}</dd></div>
          {rules.keywords.length > 0 && <div><dt>{t.ruleKw}</dt><dd>{rules.keywords.join(', ')}</dd></div>}{rules.deadline && <div><dt>{t.ruleDl}</dt><dd><Time at={rules.deadline} /></dd></div>}{rules.partial && <div><dt>{t.sourceState}</dt><dd>{rules.partial.map(x => <span key={x}>{t.partialPub(t.sources[x])}</span>)}</dd></div>}{Boolean(rules.invite) && <div><dt>{t.inviteRule}</dt><dd>{t.inviteMax(rules.invite!)}</dd></div>}{rules.minTags > 0 && <div><dt>{t.ruleTags}</dt><dd>{rules.minTags}</dd></div>}</>}
      </dl></section></>}
    <details className="fold"><summary>{t.how}</summary><ol className="how">{t.howBody.map(x => <li key={x}>{x}</li>)}</ol><p>{t.limit}</p></details>
    <div className="row"><a className="btn" href={`/${locale}/guide/fair-draw`}>{t.guideList[0][1]}</a>{done.length > 0 && <button className="btn" onClick={() => download(`${c.slug}.json`, JSON.stringify(c, null, 1), 'application/json')}>{t.dl}</button>}</div>
  </main>;
}

// 親手改一個名字，看名單指紋變成什麼：用這次開獎真正的名單重新計算
function Tamper({ c }: { c: PublicCampaign }) {
  const { t } = useApp(), first = c.draws[0], h = first?.result?.flatMap(p => p.winners).find(x => first.labels?.[x]), label = h ? first.labels![h] : null;
  const [name, setName] = useState(label?.label ?? ''), late = useDeferredValue(name), was = first?.spec.list ?? '';
  useEffect(() => setName(label?.label ?? ''), [label?.label]);
  const now = useMemo(() => (h && label ? listHash(late === label.label ? c.tickets : c.tickets.map(x => (x.h === h ? { ...x, m: labelHash(h, { ...label, label: late }) } : x))) : ''), [c.tickets, h, label, late]);
  if (!h || !label || !was) return null;
  const same = now === was;
  return <section className="card tamper"><h2>{t.tryTamper}</h2><div className="field"><label htmlFor="tp">{t.tamperLabel}</label><input id="tp" type="text" maxLength={40} autoComplete="off" value={name} onChange={e => setName(e.target.value)} /></div><Print label={t.fList} now={now.slice(0, 24)} was={was.slice(0, 24)} /><p className={'answer' + (same ? '' : ' warn')} role="status">{same ? t.tamperSame : t.tamperDiff}</p></section>;
}

function DrawCard({ checks, d, many, gone, wait }: { gone: Map<string, number>; wait: Set<string>; checks: Check[] | null; d: PublicDraw; many: boolean }) {
  const { t } = useApp();
  const ok = checks?.every(x => x.ok);
  return <section className="card draw">
    <h2>{many ? t.nth(d.seq) : t.results}</h2>{d.spec.reason && <p className="mute">{t.reasonShown}: {d.spec.reason}</p>}
    <dl className="winners">{d.result!.map((p, i) => <div key={i}><dt>{p.name}</dt><dd>{p.winners.map(h => { const by = gone.get(wonKey(p.name, h)), w = d.labels?.[h]?.label ?? t.nameGone; return <span key={h} className={by ? 'out' : ''}><span className={'tk' + (by ? ' off' : '')}><b>{by ? <s>{w}</s> : w}</b></span>{by && <small>{t.replacedBy(by)}</small>}{wait.has(wonKey(p.name, h)) && <small>{t.replacing}</small>}</span>; })}{p.winners.length < p.qty && <span className="mute">{t.short(p.qty - p.winners.length)}</span>}</dd></div>)}</dl>
    <div className={'verdict ' + (checks ? (ok ? 'good' : 'bad') : '')} role="status"><Seal ok={checks ? Boolean(ok) : null} /><div><b>{!checks ? t.verifying : ok ? t.verifyOk : t.verifyBad}</b>{checks && <p>{ok ? t.verifyOkHint : t.verifyBadHint}{ok && d.result!.some(p => p.winners.some(h => !d.labels?.[h])) && ' ' + t.goneHint}</p>}</div></div>
    <details className="fold"><summary>{t.details}</summary>
      {checks && <ul className="checks">{checks.map(x => <li key={x.id} className={x.ok ? 'good' : 'bad'}>{t.checks[x.id]}<b>{x.ok ? t.ruleOn : t.ruleOff}</b></li>)}</ul>}
      <dl className="facts tech"><div><dt>{t.fRound}</dt><dd><a href={`https://api.drand.sh/v2/beacons/quicknet/rounds/${d.round}`} target="_blank" rel="noreferrer">{d.round}</a></dd></div><div><dt>{t.fTime}</dt><dd><Time at={d.roundAt} sec /></dd></div><div><dt>{t.fList}</dt><dd>{d.spec.list}</dd></div><div><dt>{t.fCommit}</dt><dd>{d.commitment}</dd></div><div><dt>{t.fRandom}</dt><dd>{d.randomness}</dd></div></dl>
    </details>
  </section>;
}

function Lookup({ c }: { c: PublicCampaign }) {
  const { t } = useApp(), [name, setName] = useState(''), [busy, setBusy] = useState(false), [msg, setMsg] = useState('');
  async function go(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setMsg('');
    try { const r = await call<{ state: 'in' | 'many' | 'out' | 'code' | 'expired'; won: boolean }>(`/api/v/${c.slug}/lookup`, 'POST', { name }); setMsg(r.state === 'expired' ? t.lookupGone : r.state === 'code' ? t.lookupCode : r.state === 'out' ? t.lookupOut : r.state === 'many' ? t.lookupMany : r.won ? t.lookupWon : t.lookupIn); }
    catch (e) { setMsg(errText(t, e)); } finally { setBusy(false); }
  }
  return <section className="card"><form className="field" onSubmit={go}><h2><label htmlFor="who">{t.lookupTitle}</label></h2><div className="join"><input id="who" type="text" required maxLength={100} value={name} placeholder={t.lookupPh} onChange={e => { setName(e.target.value); setMsg(''); }} /><button className="btn" disabled={busy || !name.trim()}>{t.lookupGo}</button></div><p className="answer" role="status">{msg}</p></form></section>;
}
