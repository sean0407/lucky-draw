'use client';
import QRCode from 'qrcode';
import { useEffect, useRef, useState } from 'react';
import type { Dates, OwnerCampaign } from '@/lib/campaigns';
import type { Signup } from '@/lib/signups';
import type { Page } from '@/lib/types';
import { photo } from './shrink';
import { call, download, errText, showCode, Time, toCsv, useApp, useCopy } from './ui';

// 每個連結固定一個代碼，改順序或刪掉前面的連結，點擊數也不會算錯
const linkId = () => [...crypto.getRandomValues(new Uint8Array(8))].map(x => 'abcdefghijkmnpqrstuvwxyz23456789'[x % 32]).join('');
const local = (iso: string | null) => { if (!iso) return ''; const d = new Date(iso); return new Date(+d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16); };
export function PageSettings({ c, onSaved, before, title, organizer, prizes }: { c: OwnerCampaign; onSaved: (x: { open: boolean; fields: Page['fields']; links: Page['links']; dates: Dates }) => void; before: () => Promise<unknown>; title: string; organizer: string; prizes: string[] }) {
  const { t, locale, toast } = useApp();
  const [p, setP] = useState<Page>(c.page), [closes, setCloses] = useState(local(c.closesAt)), [days, setDays] = useState(String(c.retentionDays)), [open, setOpen] = useState(c.open), [image, setImage] = useState(c.image), [ver, setVer] = useState(c.pageRev);
  const [busy, setBusy] = useState(false), [dirty, setDirty] = useState(false), [err, setErr] = useState(''), file = useRef<HTMLInputElement>(null);
  const rev = useRef(0), touch = () => { rev.current++; setDirty(true); };
  const edit = (x: Partial<Page>) => { setP(y => ({ ...y, ...x })); touch(); };
  const field = (i: number, x: Partial<Page['fields'][0]>) => edit({ fields: p.fields.map((y, j) => (j === i ? { ...y, ...x } : y)) });
  useEffect(() => { if (!dirty) return; const h = (e: BeforeUnloadEvent) => e.preventDefault(); addEventListener('beforeunload', h); return () => removeEventListener('beforeunload', h); }, [dirty]);
  const payload = (want: boolean) => ({ ...p, links: p.links.filter(l => l.label.trim() || l.url.trim()), open: want, closesAt: closes ? new Date(closes).toISOString() : null, retentionDays: +days });
  // 帶著上次看到的設定指紋存檔；沒收到回應的內容留著，下次一起送，自己存過的才不會被當成別的分頁改的
  const seen = useRef(c.pageVer), tried = useRef<object[]>([]);
  async function send(want: boolean) {
    const x = payload(want), old = tried.current; tried.current = [...old, x].slice(-4);
    const r = await call<{ rev: number; ver: string; dates: Dates }>(`/api/campaigns/${c.id}/page`, 'PUT', { ...x, seen: seen.current, tried: old }).catch(e => { if (!['network', 'server'].includes(e?.code)) tried.current = old; throw e; }); // 伺服器明確拒絕的一定沒存，不用留
    seen.current = r.ver; tried.current = []; return r;
  }
  // 站內換頁時還沒存的設定直接送出；送不出去就提醒
  const leave = useRef(() => {});
  leave.current = () => { if (dirty) send(open).catch(e => { if (e?.code !== 'notFound') toast(t.pageLost); }); };
  useEffect(() => () => leave.current(), []);
  async function save(want: boolean) {
    const at = rev.current;
    setBusy(true); setErr('');
    try {
      await before(); // 先把標題、主辦單位存好
      const r = await send(want);
      setVer(r.rev); setOpen(want); if (rev.current === at) setDirty(false); onSaved({ open: want, fields: p.fields.filter(f => f.label.trim()), links: p.links.filter(l => l.label.trim()), dates: r.dates }); toast(want === open ? t.savedState : want ? t.pageOpened : t.pageClosed);
    } catch (e) { setErr(errText(t, e)); } finally { setBusy(false); }
  }
  async function pick(f: File | undefined) {
    if (!f) return;
    setBusy(true); setErr('');
    try {
      const b = await photo(f).catch(() => null);
      if (!b) return setErr(t.errors.image);
      const r = await fetch(`/api/campaigns/${c.id}/image`, { method: 'PUT', body: b });
      if (!r.ok) return setErr(t.errors[(await r.json().catch(() => ({}))).error] ?? t.errors.server);
      setImage(true); setVer(v => v + 1);
    } catch { setErr(t.errors.network); } finally { setBusy(false); }
  }
  async function drop() { setBusy(true); try { await call(`/api/campaigns/${c.id}/image`, 'DELETE'); setImage(false); } catch (e) { setErr(errText(t, e)); } finally { setBusy(false); } }
  return <details className="fold rules" id="entry-page" open={open || undefined}><summary>{t.pageTitle}<small>{open ? t.pageIsOpen : t.pageHint}</small></summary>
    {open && <PageShare slug={c.slug} site={c.site} />}
    <div className="field"><label htmlFor="pi">{t.intro}</label><textarea id="pi" className="short" maxLength={1000} value={p.intro} placeholder={t.introPh} onChange={e => edit({ intro: e.target.value })} /></div>
    <div className="field"><span className="lab">{t.image}</span><div className="row">{image && <img className="thumb" src={`/api/campaigns/${c.id}/image?r=${ver}`} alt={t.imageAlt} />}<button type="button" className="btn" disabled={busy} onClick={() => file.current!.click()}>{image ? t.imageChange : t.imageAdd}</button>{image && <button type="button" className="btn quiet" disabled={busy} onClick={drop}>{t.remove}</button>}</div><input ref={file} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={e => { pick(e.target.files?.[0]); e.target.value = ''; }} /></div>
    <div className="two"><div className="field"><label htmlFor="pc">{t.closesAt}</label><input id="pc" type="datetime-local" value={closes} onChange={e => { setCloses(e.target.value); touch(); }} /></div>
      <div className="field"><label htmlFor="pr">{t.retention}</label><select id="pr" value={days} onChange={e => { setDays(e.target.value); touch(); }}>{[7, 14, 30, 60, 90].map(n => <option key={n} value={n}>{t.days(n)}</option>)}</select></div></div>
    <div className="field"><label htmlFor="pm">{t.contact}</label><input id="pm" type="email" maxLength={254} value={p.contact} onChange={e => edit({ contact: e.target.value })} aria-describedby="pm-hint" /><small id="pm-hint">{t.contactHint}</small></div>
    <div className="field"><span className="lab">{t.fields}</span><small>{t.fieldsHint}</small>
      <div className="prizes">{p.fields.map((f, i) => <div className="ask" key={i}><input type="text" maxLength={80} value={f.label} placeholder={t.fieldPh} aria-label={t.fieldName(i + 1)} onChange={e => field(i, { label: e.target.value })} /><label className="check"><input type="checkbox" checked={f.required} onChange={e => field(i, { required: e.target.checked })} /><span>{t.required}</span></label><button type="button" className="x" aria-label={`${t.remove} ${t.fieldName(i + 1)}`} onClick={() => edit({ fields: p.fields.filter((_, j) => j !== i) })}>×</button></div>)}</div>
      {p.fields.length < 5 && <button type="button" className="btn" onClick={() => edit({ fields: [...p.fields, { label: '', required: false }] })}>{t.addField}</button>}</div>
    <fieldset className="field grow-box"><legend>{t.growTitle}</legend>
      <label className="check"><input type="checkbox" checked={p.invite > 0} onChange={e => edit({ invite: e.target.checked ? 3 : 0 })} /><span>{t.inviteOn}<small>{t.inviteHint}</small></span></label>
      {p.invite > 0 && <><p className="warn note">{t.inviteWarn}</p><div className="field"><label htmlFor="pv">{t.inviteCap}</label><input id="pv" type="number" min={1} max={10} value={p.invite} onChange={e => edit({ invite: Math.max(1, Math.min(10, Math.floor(+e.target.value) || 1)) })} /></div></>}
      <span className="lab">{t.linksTitle}</span><small>{t.linksHint}</small>
      {p.links.map((l, i) => <div className="linkrow" key={l.id}><input type="text" maxLength={30} value={l.label} placeholder={t.linkLabelPh} aria-label={t.linkName(i + 1)} onChange={e => edit({ links: p.links.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)) })} /><input type="url" maxLength={500} value={l.url} placeholder="https://" aria-label={t.linkUrl(i + 1)} onChange={e => edit({ links: p.links.map((x, j) => (j === i ? { ...x, url: e.target.value } : x)) })} /><button type="button" className="x" aria-label={`${t.remove} ${t.linkName(i + 1)}`} onClick={() => edit({ links: p.links.filter((_, j) => j !== i) })}>×</button></div>)}
      {p.links.length < 4 && <button type="button" className="btn" onClick={() => edit({ links: [...p.links, { id: linkId(), label: '', url: '' }] })}>{t.addLink}</button>}
    </fieldset>
    <div className="field"><label htmlFor="pt">{t.termsTitle}</label><textarea id="pt" maxLength={5000} value={p.terms} onChange={e => edit({ terms: e.target.value })} aria-describedby="pt-hint" /><small id="pt-hint">{t.termsHint}</small>{!p.terms && <button type="button" className="btn" onClick={() => edit({ terms: t.termsTemplate(title || t.untitled, organizer || t.orgLabel, prizes, closes.replace('T', ' '), p.invite) })}>{t.termsFill}</button>}</div>
    <p className="warn" role="alert">{err}</p>
    <div className="row">{open ? <><button type="button" className="btn" disabled={busy || !dirty} onClick={() => save(true)}>{t.savePage}</button><button type="button" className="btn quiet" disabled={busy} onClick={() => save(false)}>{t.closePage}</button></> : <><button type="button" className="btn main" disabled={busy} onClick={() => save(true)}>{t.openPageGo}</button><button type="button" className="btn quiet" disabled={busy || !dirty} onClick={() => save(false)}>{t.savePage}</button></>}</div>
  </details>;
}

function PageShare({ slug, site }: { slug: string; site: string | null }) {
  const { t, locale } = useApp(), copy = useCopy(), url = `${site ?? location.origin}/${locale}/e/${slug}`, [svg, setSvg] = useState('');
  useEffect(() => { QRCode.toString(url + '?s=qr', { type: 'svg', margin: 2, errorCorrectionLevel: 'M' }).then(setSvg); }, [url]);
  async function png() { const a = document.createElement('a'); a.href = await QRCode.toDataURL(url + '?s=qr', { width: 1200, margin: 2 }); a.download = `qr-${slug}.png`; a.click(); }
  return <div className="qr"><img src={svg ? 'data:image/svg+xml;utf8,' + encodeURIComponent(svg) : undefined} alt={t.qrAlt} /><div><b>{t.pageLink}</b><code>{url}</code><div className="row"><button type="button" className="btn" onClick={() => copy(url)}>{t.copyLink}</button><button type="button" className="btn" onClick={png}>{t.qrGet}</button><a className="btn" href={url} target="_blank" rel="noreferrer">{t.openEntry}</a></div><small>{t.sourceTip}</small></div></div>;
}

export function Signups({ id, list, fields, reload, locked }: { id: string; list: Signup[]; fields: string[]; reload: () => Promise<void>; locked?: boolean }) {
  const { t, locale, toast } = useApp(), [q, setQ] = useState(''), [ask, setAsk] = useState<Signup[] | null>(null), [busy, setBusy] = useState(false), dlg = useRef<HTMLDialogElement>(null);
  const s = q.trim().toLowerCase().replace(/^(.{4})-(.{4})$/, '$1$2'), hit = s ? list.filter(x => [x.name, x.email, x.code].some(v => v.toLowerCase().includes(s))) : list;
  useEffect(() => { if (ask) dlg.current!.showModal(); }, [ask]);
  const close = () => { dlg.current?.close(); setAsk(null); };
  async function remove() { setBusy(true); try { await call(`/api/campaigns/${id}/signups`, 'DELETE', { ids: ask!.map(x => x.id) }); await reload(); } catch (e) { toast(errText(t, e)); } finally { setBusy(false); close(); } }
  return <details className="fold"><summary>{t.signupCount(list.length)}</summary>
    <div className="row"><button type="button" className="btn" onClick={() => reload()}>{t.refresh}</button><button type="button" className="btn" disabled={!list.length} onClick={() => download('signups.csv', toCsv([[t.code, t.yourName, t.email, t.invitedCol, ...fields, t.time], ...list.map(x => [showCode(x.code), x.name, x.email, String(x.invited), ...fields.map((_, i) => x.answers[i] ?? ''), new Date(x.at).toLocaleString(locale)])]), 'text/csv')}>{t.csv}</button></div>
    <input type="search" value={q} onChange={e => setQ(e.target.value)} placeholder={t.signupSearch} aria-label={t.signupSearch} />
    {s && hit.length > 1 && <button type="button" className="btn quiet" onClick={() => setAsk(hit.slice(0, 1000))}>{t.removeHits(Math.min(1000, hit.length))}</button>}
    <ul className="entries" tabIndex={0} aria-label={t.signupCount(list.length)}>{hit.slice(0, 200).map(x => <li key={x.id}><span className="grow"><b>{x.name}</b><span className="mute">{x.email}</span><span className="mute">{showCode(x.code)}, <Time at={x.at} />{x.invited > 0 && <>, {t.invitedN(x.invited)}</>}</span></span><button type="button" className="btn quiet" aria-label={`${t.remove} ${x.name}`} onClick={() => setAsk([x])}>{t.remove}</button></li>)}{!hit.length && <li className="mute">{t.none}</li>}{hit.length > 200 && <li className="mute">{t.more(hit.length - 200)}</li>}</ul>
    <dialog ref={dlg} className="modal" aria-labelledby="rm-h" onCancel={e => { if (busy) e.preventDefault(); }} onClose={() => setAsk(null)}><h2 id="rm-h">{ask && ask.length > 1 ? t.removeMany(ask.length) : t.removeTitle(ask?.[0].name ?? '')}</h2><p>{ask && ask.length > 1 ? (locked ? t.eraseMany(q.trim()) : t.removeManyBody(q.trim(), ask.length)) : locked ? t.eraseBody : t.removeBody}</p><div className="row"><button type="button" className="btn" autoFocus disabled={busy} onClick={close}>{t.cancel}</button><button type="button" className="go" disabled={busy} onClick={remove}>{busy ? t.deleting : t.remove}</button></div></dialog>
  </details>;
}
