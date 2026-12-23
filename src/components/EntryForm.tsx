'use client';
import Link from 'next/link';
import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';
import { themeVars } from '@/lib/color';
import { solve } from '@/lib/pow';
import type { EntryPage } from '@/lib/signups';
import { call, CallError, errText, showCode, Time, useApp, useCopy, useStored } from './ui';

// 從哪裡來：網址的 s 或 utm_source 優先，其次看是哪個網站連過來的
const HOSTS: [RegExp, string][] = [[/(^|\.)(facebook\.com|fb\.com|fb\.me)$/, 'facebook'], [/(^|\.)instagram\.com$/, 'instagram'], [/(^|\.)threads\.(net|com)$/, 'threads'], [/(^|\.)line\.me$/, 'line'], [/(^|\.)(youtube\.com|youtu\.be)$/, 'youtube'], [/(^|\.)google\./, 'google']];
function cameFrom(): string {
  const q = new URLSearchParams(location.search), s = q.get('s') ?? q.get('utm_source');
  if (s) return s;
  try { const h = new URL(document.referrer).hostname; return HOSTS.find(([r]) => r.test(h))?.[1] ?? (h === location.hostname ? 'direct' : 'web'); } catch { return 'direct'; }
}
const hit = (slug: string, kind: 'view' | 'click', key: string) => { fetch(`/api/e/${slug}/hit`, { method: 'POST', keepalive: true, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ kind, key }) }).catch(() => {}); };
// 開始填寫時先在背景算好題目，按下送出就不用等
function useProof(slug: string) {
  const cur = useRef<{ at: number; p: Promise<{ challenge: string; nonce: string }> } | null>(null);
  const start = useCallback(() => {
    if (cur.current && Date.now() - cur.current.at < 50 * 60000) return cur.current.p;
    const p = call<{ challenge: string }>(`/api/e/${slug}/challenge`).then(async ({ challenge }) => ({ challenge, nonce: await solve(challenge) }));
    p.catch(() => { cur.current = null; }); cur.current = { at: Date.now(), p }; return p;
  }, [slug]);
  const take = useCallback(async () => { const p = start(); try { return await p; } finally { cur.current = null; } }, [start]);
  return { start, take };
}

// 這次報名的隨機代碼：收到編號前都用同一組，重新整理也留著，重送才拿得回原本的編號
function useRetry(slug: string) {
  const key = 'ld-try-' + slug, mem = useRef('');
  const get = () => { try { mem.current ||= localStorage.getItem(key) ?? ''; } catch {} if (!mem.current) { mem.current = [...crypto.getRandomValues(new Uint8Array(18))].map(x => x.toString(16).padStart(2, '0')).join(''); try { localStorage.setItem(key, mem.current); } catch {} } return mem.current; };
  return { get, clear: () => { mem.current = ''; try { localStorage.removeItem(key); } catch {} } };
}

export function EntryForm({ p }: { p: EntryPage }) {
  const { t, locale } = useApp(), copy = useCopy();
  // 報名編號留在這台裝置，重新整理後還看得到
  const proof = useProof(p.slug), retry = useRetry(p.slug), via = useRef('direct');
  const [{ code, rev, share }, setCode, ready] = useStored<{ code: string; rev: number; share?: string }>(`ld-entry-${p.slug}`, { code: '', rev: 0 });
  const [busy, setBusy] = useState(false), [err, setErr] = useState(''), [stale, setStale] = useState(false), [closed, setClosed] = useState(p.state === 'closed');
  useEffect(() => { via.current = cameFrom(); const k = 'ld-seen-' + p.slug; try { if (sessionStorage.getItem(k)) return; sessionStorage.setItem(k, '1'); } catch {} if (p.state === 'open') hit(p.slug, 'view', via.current); }, [p.slug, p.state]);
  useEffect(() => { // 停在頁面上時剛好截止
    if (!p.closesAt || closed) return;
    const left = Date.parse(p.closesAt) - Date.now();
    if (left <= 0) return setClosed(true);
    if (left < 2 ** 31) { const k = setTimeout(() => setClosed(true), left); return () => clearTimeout(k); }
  }, [p.closesAt, closed]);
  async function go(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setErr('');
    const f = new FormData(e.currentTarget as HTMLFormElement), v = (k: string) => String(f.get(k) ?? '');
    try { const pf = await proof.take(); setCode({ rev: p.rev, ...(await call<{ code: string; share: string }>(`/api/e/${p.slug}`, 'POST', { ...pf, retry: retry.get(), via: via.current, ref: new URLSearchParams(location.search).get('r'), name: v('name'), email: v('email'), answers: p.page.fields.map((_, i) => v(`a${i}`)), consent: f.has('consent'), website: v('website'), rev: p.rev })) }); retry.clear(); scrollTo(0, 0); }
    catch (e) { setErr(errText(t, e)); if (e instanceof CallError) { if (e.code === 'closed') setClosed(true); if (e.code === 'pageChanged') setStale(true); } }
    finally { setBusy(false); }
  }
  const result = <Link className="btn" href={`/${locale}/v/${p.slug}`}>{t.toResult}</Link>;
  return <main className="page entry plain" style={themeVars(p.brand.color) as CSSProperties}>
    {ready && code ? <section className="ticket" role="status"><h2>{t.signedUp}</h2><p className="code">{showCode(code)}</p><p>{t.codeHint}</p><div className="row"><button className="btn" onClick={() => copy(showCode(code))}>{t.copyCode}</button>{result}{!closed && <button className="btn" onClick={() => setCode({ code: '', rev: 0 })}>{t.nextEntry}</button>}</div>{rev !== p.rev && !closed && <p>{t.pageUpdated}</p>}</section>
      : closed && <section className="card"><h2>{t.closedTitle}</h2><p>{t.closedHint}</p><div className="row">{result}</div></section>}
    {ready && code && !closed && p.page.invite > 0 && share && <Invite url={`/${locale}/e/${p.slug}?r=${share}&s=invite`} max={p.page.invite} title={p.title} />}
    {ready && code && p.page.links.length > 0 && <section className="golinks"><h2>{t.visitTitle(p.organizer)}</h2><div>{p.page.links.map(l => <a key={l.id} className="btn" href={l.url} target="_blank" rel="noopener noreferrer" onClick={() => hit(p.slug, 'click', l.id)}>{l.label}</a>)}</div></section>}
    <div className="pg"><div className="cover">{p.brand.logo > 0 && <img className="brandmark" src={`/api/v/${p.slug}/logo?r=${p.brand.logo}`} alt={p.organizer} />}<h1>{p.title}</h1><p>{t.hostedBy(p.organizer)}</p></div>
    {p.image && <img src={`/api/e/${p.slug}/image?r=${p.rev}`} alt="" />}
    <div className="pg-in">{p.page.intro && <p className="pre">{p.page.intro}</p>}
    <dl className="facts"><div><dt>{t.prizes}</dt><dd>{p.prizes.map(x => <span key={x.name}>{t.prizeLine(x.name, x.qty)}</span>)}</dd></div>{p.closesAt && <div><dt>{t.closesAt}</dt><dd><Time at={p.closesAt} /></dd></div>}{p.page.invite > 0 && <div><dt>{t.inviteRule}</dt><dd>{t.inviteMax(p.page.invite)}</dd></div>}</dl>
    {!closed && !(ready && code) && <form onSubmit={go} onFocus={() => { proof.start().catch(() => {}); }} className="signup"><h2>{t.signupTitle}</h2>
      <div className="field"><label htmlFor="n">{t.yourName}</label><input id="n" name="name" type="text" autoComplete="name" required maxLength={60} aria-describedby="n-hint" /><small id="n-hint">{t.yourNameHint}</small></div>
      <div className="field"><label htmlFor="m">{t.email}</label><input id="m" name="email" type="email" autoComplete="email" required maxLength={254} aria-describedby="m-hint" /><small id="m-hint">{t.yourEmailHint}</small></div>
      {p.page.fields.map((x, i) => <div className="field" key={i}><label htmlFor={`a${i}`}>{x.label}{!x.required && <span className="mute"> {t.optional}</span>}</label><input id={`a${i}`} name={`a${i}`} type="text" required={x.required} maxLength={300} /></div>)}
      <div className="trap" aria-hidden="true"><label>Website<input type="text" tabIndex={-1} name="website" autoComplete="off" /></label></div>
      <Terms p={p} />
      <label className="check"><input type="checkbox" name="consent" required /><span>{t.consent}</span></label>
      <p className="warn" role="alert">{err} {stale && <button type="button" className="link" onClick={() => location.reload()}>{t.reload}</button>}</p>
      <button className="go" disabled={busy || !ready}>{busy ? t.sending : t.signupGo}</button>
    </form>}
    {(closed || (ready && code)) && <Terms p={p} />}</div></div>
  </main>;
}
function Terms({ p }: { p: EntryPage }) {
  const { t } = useApp();
  return <section className="terms"><h2>{t.termsTitle}</h2><p className="pre">{p.page.terms}</p><h2>{t.dataTitle}</h2><p>{t.dataBody(p.organizer, [t.yourName, t.email, ...p.page.fields.map(f => f.label)], p.retentionDays, p.page.contact)}{p.page.invite > 0 && ' ' + t.inviteData}</p></section>;
}
function Invite({ url, max, title }: { url: string; max: number; title: string }) {
  const { t } = useApp(), copy = useCopy(), [full, setFull] = useState(''), [can, setCan] = useState(false);
  useEffect(() => { setFull(location.origin + url); setCan(typeof navigator.share === 'function'); }, [url]);
  return <section className="card invite"><h2>{t.inviteTitle}</h2><p>{t.inviteBody(max)}</p><code>{full}</code><div className="row"><button className="btn" onClick={() => copy(full)}>{t.copyLink}</button>{can && <button className="btn" onClick={() => navigator.share({ title, url: full }).catch(() => {})}>{t.inviteSend}</button>}</div></section>;
}
