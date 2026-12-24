'use client';
import QRCode from 'qrcode';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { Dates, OwnerCampaign } from '@/lib/campaigns';
import type { Signup } from '@/lib/signups';
import { dict } from '@/lib/i18n';
import { DAYS, hasBlank, NO_PICK, readTerms, termsText, type Pick } from '@/lib/terms';
import type { Page } from '@/lib/types';
import { isEmail } from '@/lib/validate';
import { Step, Sw } from './kit';
import { photo } from './shrink';
import { call, download, errText, showCode, Time, toCsv, useApp, useCopy } from './ui';

// 每個連結固定一個代碼，改順序或刪掉前面的連結，點擊數也不會算錯
const linkId = () => [...crypto.getRandomValues(new Uint8Array(8))].map(x => 'abcdefghijkmnpqrstuvwxyz23456789'[x % 32]).join('');
const local = (d: Date) => new Date(+d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
const inDays = (n: number) => { const d = new Date(); d.setDate(d.getDate() + n); d.setHours(23, 59, 0, 0); return local(d); };
const goodLink = (l: Page['links'][0]) => { try { return Boolean(l.label.trim()) && new URL(l.url).protocol === 'https:'; } catch { return false; } };

const typed = (l: Page['links'][0]) => Boolean(l.label.trim() || l.url.trim());
const halfMail = (p: Page) => p.contact.trim() !== '' && !isEmail(p.contact.trim());
type Form = { p: Page; closes: string; days: string; pick: Pick | null };
// 報名頁的設定。還沒開放時自動儲存；開放後參加者正在看，所以改完要按「更新報名頁」才生效
export function usePage(c: OwnerCampaign, before: () => Promise<unknown>, onDates: (d: Dates) => void) {
  const { t, locale, toast } = useApp();
  const [f, setF] = useState<Form>(() => ({ p: c.page, closes: c.closesAt ? local(new Date(c.closesAt)) : '', days: String(c.retentionDays), pick: c.page.terms ? readTerms(c.page.terms, c.page.invite)?.pick ?? null : NO_PICK }));
  const [open, setOpen] = useState(c.open), [live, setLive] = useState({ fields: c.page.fields, links: c.page.links }), [busy, setBusy] = useState(false), [dirty, setDirty] = useState(false), [err, setErr] = useState<{ code: string; text: string } | null>(null);
  const [img, setImg] = useState({ has: c.image, ver: c.pageRev }); // 換分頁預覽再回來，仍要是最新的圖
  const [s] = useState(() => ({ f, kept: c.page, open: c.open, seen: c.pageVer, tried: [] as object[], rev: 0, stale: false, dirty: false, run: Promise.resolve() as Promise<unknown>, timer: undefined as ReturnType<typeof setTimeout> | undefined, lang: readTerms(c.page.terms, c.page.invite)?.locale ?? locale }));
  // quiet 是自動儲存：打到一半的信箱和連結先不送，伺服器上保留原本存好的，其他內容照存
  const payload = (want: boolean, quiet: boolean) => { const { p, closes, days } = s.f; return { ...p, contact: quiet && halfMail(p) ? s.kept.contact : p.contact, links: p.links.filter(typed).flatMap(l => (!quiet || goodLink(l) ? [l] : s.kept.links.filter(k => k.id === l.id))), open: want, closesAt: closes ? new Date(closes).toISOString() : null, retentionDays: +days }; };
  // 帶著上次看到的設定指紋存檔；沒收到回應的內容留著，下次一起送，自己存過的才不會被當成別的分頁改的
  async function send(want: boolean, quiet: boolean) {
    const x = payload(want, quiet), old = s.tried; s.tried = [...old, x].slice(-4);
    const r = await call<{ rev: number; ver: string; dates: Dates }>(`/api/campaigns/${c.id}/page`, 'PUT', { ...x, seen: s.seen, tried: old }).catch(e => { if (!['network', 'server'].includes(e?.code)) s.tried = old; throw e; }); // 伺服器明確拒絕的一定沒存，不用留
    s.seen = r.ver; s.tried = []; s.kept = x; return { ...r, x };
  }
  const mark = (v: boolean) => { s.dirty = v; setDirty(v); };
  // 一次只送一個請求，後面的排隊
  const save = (want: boolean, quiet = false): Promise<unknown> => (s.run = s.run.then(async () => {
    clearTimeout(s.timer);
    if (quiet && (!s.dirty || s.open)) return;
    const at = s.rev, was = s.open;
    setErr(null); if (!quiet) setBusy(true);
    try {
      if (!quiet) await before(); // 先把標題、主辦單位存好
      const r = await send(want, quiet);
      s.open = want; setOpen(want); setLive({ fields: r.x.fields.filter(y => y.label.trim()), links: r.x.links }); onDates(r.dates);
      if (s.rev === at) mark(false); else if (!want) later();
      if (!quiet) toast(want === was ? t.savedState : want ? t.pageOpened : t.pageClosed);
    } catch (e: any) { if (e?.code === 'stale') s.stale = true; setErr({ code: e?.code ?? 'server', text: errText(t, e) }); }
    finally { setBusy(false); }
  }));
  const later = () => { clearTimeout(s.timer); if (!s.stale) s.timer = setTimeout(() => save(false, true), 900); };
  const edit = (x: Partial<Form>) => {
    const y = { ...s.f, ...x };
    // 辦法跟著選項與邀請設定重寫；自己寫的文字不動
    if (y.pick) y.p = { ...y.p, terms: y.pick === NO_PICK ? '' : termsText(y.pick, y.p.invite, s.lang) };
    s.f = y; s.rev++; setF(y); mark(true); if (!s.open) later();
  };
  const page = (x: Partial<Page>) => edit({ p: { ...s.f.p, ...x } });
  // 自己寫辦法：文字留著，不再跟著選項變
  const own = (terms: string) => edit({ pick: null, p: { ...s.f.p, terms } });
  const held = !open && (halfMail(f.p) || f.p.links.some(l => typed(l) && !goodLink(l)));
  useEffect(() => { if (!dirty && !held) return; const h = (e: BeforeUnloadEvent) => e.preventDefault(); addEventListener('beforeunload', h); return () => removeEventListener('beforeunload', h); }, [dirty, held]);
  // 站內換頁時，還沒開放的直接存；已開放的不能自己上線，提醒並讓人當場更新
  const leave = useRef(() => {});
  leave.current = () => { clearTimeout(s.timer); s.run.then(() => { if (!s.dirty) return held && !s.stale ? toast(t.heldBack) : undefined; const fail = (e: any) => { if (!['notFound', 'login'].includes(e?.code)) toast(t.pageLost); }; if (s.stale) return toast(t.pageLost); if (s.open) return todo.some(x => x[1] !== 'pc') ? toast(t.pageLost) : toast(t.pageUnsent, { label: t.savePage, run: () => { send(true, false).then(() => toast(t.savedState), fail); } }); return send(false, true).catch(fail); }); };
  const stop = useCallback(() => { clearTimeout(s.timer); s.stale = true; s.dirty = false; }, [s]);
  useEffect(() => () => leave.current(), []);
  // 開放前還缺什麼，依畫面由上到下
  const todo: [string, string][] = [];
  if (!f.closes || Date.parse(f.closes) <= Date.now()) todo.push([t.closesAt, 'pc']);
  const link = f.p.links.findIndex(l => typed(l) && !goodLink(l)); if (link >= 0) todo.push([t.linkUrl(link + 1), `lu${link}`]);
  if (f.pick) for (const [k, id] of [['age', 'ta'], ['region', 'tr'], ['tax', 'tx']] as const) { if (!f.pick[k]) todo.push([t.termsLabel[k], id]); }
  else if (!f.p.terms.trim() || hasBlank(f.p.terms)) todo.push([t.termsTitle, 'pt']);
  if (!isEmail(f.p.contact.trim())) todo.push([t.contact, 'pm']);
  return { f, edit, page, open, live, busy, dirty, err, save, todo, stop, own, held, img, setImg, lang: s.lang };
}
export type PageState = ReturnType<typeof usePage>;

// 直接在參加者會看到的樣子上改
export function PageEditor({ c, g, prizes }: { c: OwnerCampaign; g: PageState; prizes: string[] }) {
  const { t, toast } = useApp(), { f, page, edit } = g, p = f.p;
  const field = (i: number, x: Partial<Page['fields'][0]>) => page({ fields: p.fields.map((y, j) => (j === i ? { ...y, ...x } : y)) });
  const linkAt = (i: number, x: Partial<Page['links'][0]>) => page({ links: p.links.map((y, j) => (j === i ? { ...y, ...x } : y)) });
  const pick = (k: keyof Pick, id: string, items: string[]) => <select id={id} className={f.pick![k] ? '' : 'need'} aria-label={t.termsLabel[k]} value={f.pick![k]} onChange={e => edit({ pick: { ...f.pick!, [k]: e.target.value } })}>{k !== 'days' && <option value="">{t.choose}</option>}{items.map(x => <option key={x}>{x}</option>)}</select>;
  const o = dict(g.lang).termsPick, [a, b, d, e] = t.termsSay;
  return <>
    <CoverImage id={c.id} g={g} />
    <div className="pg-in" id="entry-page">
      <textarea id="pi" className="ed short" maxLength={1000} value={p.intro} placeholder={t.introPh} aria-label={t.intro} onChange={x => page({ intro: x.target.value })} />
      <dl className="facts"><div><dt>{t.prizes}</dt><dd>{prizes.map((x, i) => <span key={i}>{x}</span>)}</dd></div></dl>
      <div><label className="lab" htmlFor="pc">{t.closesAt}</label><div className="chips">{[3, 7, 14].map(n => <button type="button" key={n} aria-pressed={f.closes === inDays(n)} onClick={() => edit({ closes: inDays(n) })}>{t.inDays(n)}</button>)}<input id="pc" type="datetime-local" value={f.closes} onChange={x => edit({ closes: x.target.value })} /></div></div>
      <div className="stack"><span className="lab">{t.signupTitle}</span><div className="two">{[t.yourName, t.email].map(x => <div className="fake" key={x}>{x}</div>)}</div>
        {p.fields.map((x, i) => <div className="ask" key={i}><input type="text" maxLength={80} value={x.label} placeholder={t.fieldPh} aria-label={t.fieldName(i + 1)} onChange={y => field(i, { label: y.target.value })} /><label className="check"><input type="checkbox" checked={x.required} onChange={y => field(i, { required: y.target.checked })} /><span>{t.required}</span></label><button type="button" className="x" aria-label={`${t.remove} ${t.fieldName(i + 1)}`} onClick={() => page({ fields: p.fields.filter((_, j) => j !== i) })}>×</button></div>)}
        {p.fields.length < 5 && <div className="row"><button type="button" className="btn" onClick={() => page({ fields: [...p.fields, { label: '', required: false }] })}>{t.addField}</button></div>}{p.fields.length > 0 && <small>{t.fieldsHint}</small>}</div>
      <div className="stack grow-box"><div className="row"><Sw on={p.invite > 0} set={v => page({ invite: v ? 3 : 0 })}>{t.inviteOn}</Sw>{p.invite > 0 && <Step value={String(p.invite)} max={10} label={t.inviteCap} id="pv" set={v => page({ invite: Math.max(1, Math.min(10, Math.floor(+v) || 1)) })} />}</div>{p.invite > 0 && <small className="warn">{t.inviteWarn}</small>}
        {p.links.length > 0 && <span className="lab">{t.linksTitle}</span>}
        {p.links.map((l, i) => <div className="linkrow" key={l.id}><input type="text" maxLength={30} value={l.label} placeholder={t.linkLabelPh} aria-label={t.linkName(i + 1)} onChange={x => linkAt(i, { label: x.target.value })} /><input id={`lu${i}`} type="url" maxLength={500} value={l.url} placeholder="https://" aria-label={t.linkUrl(i + 1)} onChange={x => linkAt(i, { url: x.target.value })} /><button type="button" className="x" aria-label={`${t.remove} ${t.linkName(i + 1)}`} onClick={() => page({ links: p.links.filter((_, j) => j !== i) })}>×</button></div>)}
        {p.links.length < 4 && <div className="row"><button type="button" className="btn" onClick={() => page({ links: [...p.links, { id: linkId(), label: '', url: '' }] })}>{t.addLink}</button></div>}</div>
      <div><span className="lab">{t.termsTitle}</span>
        {f.pick ? <><p className="fill">{a}{pick('age', 'ta', o.age)}{b}{pick('region', 'tr', o.region)}{d}{pick('tax', 'tx', o.tax)}{e}{pick('days', 'td', DAYS)}{t.termsSay[4]}</p>
          <details className="fold"><summary>{t.termsAll}</summary><p className="pre">{termsText(f.pick, p.invite, g.lang)}</p><div className="row"><button type="button" className="btn" onClick={() => g.own(termsText(f.pick!, p.invite, g.lang))}>{t.termsOwn}</button></div></details></>
          : <><textarea id="pt" maxLength={5000} value={p.terms} aria-label={t.termsTitle} onChange={x => page({ terms: x.target.value })} /><div className="row"><button type="button" className="btn quiet" onClick={() => { const old = p.terms; edit({ pick: { ...NO_PICK } }); toast(t.termsSwapped, { label: t.undo, run: () => g.own(old) }); }}>{t.termsBack}</button></div></>}
        <small>{t.termsHint}</small></div>
      <p className="fill"><span className="lab">{t.dataTitle}</span>{t.dataSay[0]}<select id="pr" aria-label={t.retention} value={f.days} onChange={x => edit({ days: x.target.value })}>{[...new Set([7, 14, 30, 60, 90, +f.days])].sort((x, y) => x - y).map(n => <option key={n} value={n}>{t.days(n)}</option>)}</select>{t.dataSay[1]}<input id="pm" type="email" maxLength={254} value={p.contact} placeholder={t.contact} aria-label={t.contact} onChange={x => page({ contact: x.target.value })} /></p>
    </div></>;
}

function CoverImage({ id, g }: { id: string; g: PageState }) {
  const { t } = useApp(), { has: image, ver } = g.img, [busy, setBusy] = useState(false), [err, setErr] = useState(''), file = useRef<HTMLInputElement>(null);
  async function pick(f: File | undefined) {
    if (!f) return;
    setBusy(true); setErr('');
    try {
      const b = await photo(f).catch(() => null);
      if (!b) return setErr(t.errors.image);
      const r = await fetch(`/api/campaigns/${id}/image`, { method: 'PUT', body: b });
      if (!r.ok) return setErr(t.errors[(await r.json().catch(() => ({}))).error] ?? t.errors.server);
      g.setImg(v => ({ has: true, ver: v.ver + 1 }));
    } catch { setErr(t.errors.network); } finally { setBusy(false); }
  }
  async function drop() { setBusy(true); setErr(''); try { await call(`/api/campaigns/${id}/image`, 'DELETE'); g.setImg(v => ({ has: false, ver: v.ver + 1 })); } catch (e) { setErr(errText(t, e)); } finally { setBusy(false); } }
  return <div><button type="button" className="pic" disabled={busy} aria-label={image ? t.imageChange : undefined} onClick={() => file.current!.click()}>{image ? <img src={`/api/campaigns/${id}/image?r=${ver}`} alt={t.imageAlt} /> : `+ ${t.imageAdd}`}</button>
    <input ref={file} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={e => { pick(e.target.files?.[0]); e.target.value = ''; }} />{image && <div className="row"><button type="button" className="btn quiet" disabled={busy} onClick={() => file.current!.click()}>{t.imageChange}</button><button type="button" className="btn quiet" disabled={busy} onClick={drop}>{t.remove}</button></div>}{err && <p className="warn" role="alert">{err}</p>}</div>;
}

export const useEntryUrl = (slug: string, site: string | null) => { const { locale } = useApp(), [o, setO] = useState(site ?? ''); useEffect(() => setO(site ?? location.origin), [site]); return `${o}/${locale}/e/${slug}`; };
export function PageShare({ slug, url }: { slug: string; url: string }) {
  const { t } = useApp(), copy = useCopy(), [svg, setSvg] = useState('');
  useEffect(() => { QRCode.toString(url + '?s=qr', { type: 'svg', margin: 2, errorCorrectionLevel: 'M' }).then(setSvg); }, [url]);
  async function png() { const a = document.createElement('a'); a.href = await QRCode.toDataURL(url + '?s=qr', { width: 1200, margin: 2 }); a.download = `qr-${slug}.png`; a.click(); }
  return <section className="card qr"><img src={svg ? 'data:image/svg+xml;utf8,' + encodeURIComponent(svg) : undefined} alt={t.qrAlt} /><div><b>{t.pageLink}</b><code>{url}</code></div><div className="row"><button type="button" className="btn" onClick={() => copy(url)}>{t.copyLink}</button><button type="button" className="btn" onClick={png}>{t.qrGet}</button><a className="btn" href={url} target="_blank" rel="noreferrer">{t.openEntry}</a></div></section>;
}

export function Signups({ id, list, fields, reload, locked }: { id: string; list: Signup[]; fields: string[]; reload: () => Promise<void>; locked?: boolean }) {
  const { t, locale, toast } = useApp(), [q, setQ] = useState(''), [ask, setAsk] = useState<Signup[] | null>(null), [busy, setBusy] = useState(false), dlg = useRef<HTMLDialogElement>(null);
  const s = q.trim().toLowerCase().replace(/^(.{4})-(.{4})$/, '$1$2'), hit = s ? list.filter(x => [x.name, x.email, x.code].some(v => v.toLowerCase().includes(s))) : list;
  useEffect(() => { if (ask) dlg.current!.showModal(); }, [ask]);
  const close = () => { dlg.current?.close(); setAsk(null); };
  async function remove() { setBusy(true); try { await call(`/api/campaigns/${id}/signups`, 'DELETE', { ids: ask!.map(x => x.id) }); await reload(); } catch (e) { toast(errText(t, e)); } finally { setBusy(false); close(); } }
  return <details className="fold signups"><summary>{t.signupCount(list.length)}</summary>
    <div className="row"><button type="button" className="btn" onClick={() => reload()}>{t.refresh}</button><button type="button" className="btn" disabled={!list.length} onClick={() => download('signups.csv', toCsv([[t.code, t.yourName, t.email, t.invitedCol, ...fields, t.time], ...list.map(x => [showCode(x.code), x.name, x.email, String(x.invited), ...fields.map((_, i) => x.answers[i] ?? ''), new Date(x.at).toLocaleString(locale)])]), 'text/csv')}>{t.csv}</button></div>
    <input type="search" value={q} onChange={e => setQ(e.target.value)} placeholder={t.signupSearch} aria-label={t.signupSearch} />
    {s && hit.length > 1 && <button type="button" className="btn quiet" onClick={() => setAsk(hit.slice(0, 1000))}>{t.removeHits(Math.min(1000, hit.length))}</button>}
    <ul className="entries" tabIndex={0} aria-label={t.signupCount(list.length)}>{hit.slice(0, 200).map(x => <li key={x.id}><span className="grow"><b>{x.name}</b><span className="mute">{x.email}</span><span className="mute">{showCode(x.code)}, <Time at={x.at} />{x.invited > 0 && <>, {t.invitedN(x.invited)}</>}</span></span><button type="button" className="btn quiet" aria-label={`${t.remove} ${x.name}`} onClick={() => setAsk([x])}>{t.remove}</button></li>)}{!hit.length && <li className="mute">{t.none}</li>}{hit.length > 200 && <li className="mute">{t.more(hit.length - 200)}</li>}</ul>
    <dialog ref={dlg} className="modal" aria-labelledby="rm-h" onCancel={e => { if (busy) e.preventDefault(); }} onClose={() => setAsk(null)}><h2 id="rm-h">{ask && ask.length > 1 ? t.removeMany(ask.length) : t.removeTitle(ask?.[0].name ?? '')}</h2><p>{ask && ask.length > 1 ? (locked ? t.eraseMany(q.trim()) : t.removeManyBody(q.trim(), ask.length)) : locked ? t.eraseBody : t.removeBody}</p><div className="row"><button type="button" className="btn" autoFocus disabled={busy} onClick={close}>{t.cancel}</button><button type="button" className="go" disabled={busy} onClick={remove}>{busy ? t.deleting : t.remove}</button></div></dialog>
  </details>;
}
