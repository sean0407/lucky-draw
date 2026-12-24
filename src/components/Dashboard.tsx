'use client';
import Link from 'next/link';
import { useRef, useState } from 'react';
import { wipe } from '@/lib/localdata';
import type { CampaignRow } from '@/lib/campaigns';
import { EMPTY, prizesOf, rulesOf } from '@/lib/draft';
import { useRouter } from 'next/navigation';
import { BrandSettings } from './BrandSettings';
import type { Brand } from '@/lib/color';
import { Busy } from './kit';
import { call, Day, errText, useApp } from './ui';

export function Dashboard({ email, rows, brand }: { email: string; rows: CampaignRow[]; brand: Brand }) {
  const { t, locale, toast } = useApp(), router = useRouter(), [busy, setBusy] = useState(false);
  async function create() {
    setBusy(true);
    try { const { id } = await call<{ id: string }>('/api/campaigns', 'POST', { title: t.untitled, organizer: '', prizes: prizesOf(EMPTY, t.prizeFallback), rules: rulesOf(EMPTY), entries: [], as: email }); router.push(`/${locale}/campaigns/${id}`); }
    catch (e) { toast(errText(t, e)); setBusy(false); }
  }
  async function out() { try { await call('/api/auth/sign-out', 'POST', {}); wipe(); location.assign(`/${locale}`); } catch (e) { toast(errText(t, e)); } }
  const dlg = useRef<HTMLDialogElement>(null), [typed, setTyped] = useState(''), [err, setErr] = useState('');
  async function erase(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setErr('');
    try { await call('/api/account', 'DELETE', { email: typed }); wipe(); location.assign(`/${locale}`); } catch (e) { setErr(errText(t, e)); setBusy(false); }
  }
  return <main className="page narrow">
    <div className="hero small split"><h1>{t.mine}</h1><button className="go" onClick={create} disabled={busy}>{t.newCampaign}</button></div>
    {rows.length ? <ul className="camps">{rows.map(r => <li key={r.id}><Link href={`/${locale}/campaigns/${r.id}`}><b>{r.title}<Busy /></b><span className="mute">{r.status === 'locked' ? t.joined(r.people) : t.entryCount(r.people)} · <Day at={r.createdAt} /></span></Link><span className={'state' + (r.open || (r.status === 'locked' && !r.purged) ? ' on' : '')}>{r.purged ? t.purgedShort : r.open ? t.status.open : t.status[r.status]}</span></li>)}</ul>
      : <div className="empty"><p>{t.noCampaigns}</p></div>}
    <BrandSettings initial={brand} />
    <section className="account"><p>{t.signedInAs} <b>{email}</b></p><button className="btn" onClick={out}>{t.logout}</button> <button className="btn quiet" onClick={() => { setTyped(''); setErr(''); dlg.current!.showModal(); }}>{t.accountDelete}</button></section>
    <dialog ref={dlg} className="modal" aria-labelledby="acc-h" onCancel={e => { if (busy) e.preventDefault(); }}><h2 id="acc-h">{t.accountDeleteTitle}</h2><p>{t.accountDeleteBody}</p><form onSubmit={erase}><div className="field"><label htmlFor="acc-e">{t.accountDeleteType(email)}</label><input id="acc-e" type="email" autoComplete="off" required value={typed} onChange={e => setTyped(e.target.value)} /></div><p className="warn" role="alert">{err}</p><div className="row"><button type="button" className="btn" autoFocus disabled={busy} onClick={() => dlg.current!.close()}>{t.cancel}</button><button className="go" disabled={busy || typed.trim().toLowerCase() !== email}>{busy ? t.deleting : t.accountDelete}</button></div></form></dialog>
  </main>;
}
