'use client';
import { useState } from 'react';
import type { Contact, Handling, OwnerCampaign } from '@/lib/campaigns';
import { wonKey } from '@/lib/draw';
import { call, errText, useApp, useCopy } from './ui';

type W = { prize: string; h: string; name: string; contact?: Contact };
const STATES = ['', 'contacted', 'replied', 'sent'] as const;
// 通知得獎者與兌獎進度。不替主辦方寄信：複製文字，或打開自己的信箱寄
export function Winners({ c, list, url, post }: { c: OwnerCampaign; list: W[]; url: string; post: string }) {
  const { t, toast } = useApp(), copy = useCopy(), [st, setSt] = useState<Record<string, Handling | ''>>(c.handling), [days, setDays] = useState('7'), [saving, setSaving] = useState('');
  if (!list.length) return null;
  async function mark(w: W, status: Handling | '') {
    const k = wonKey(w.prize, w.h), old = st[k] ?? '';
    setSt(x => ({ ...x, [k]: status })); setSaving(k); // 存好才能再改，前後兩次不會互相蓋掉
    try { await call(`/api/campaigns/${c.id}/winner`, 'PUT', { prize: w.prize, h: w.h, status }); } catch (e) { setSt(x => ({ ...x, [k]: old })); toast(errText(t, e)); } finally { setSaving(''); }
  }
  const text = (w: W) => t.noticeText(w.name, c.title, w.prize, Math.max(1, Math.min(60, Math.floor(+days) || 7)), c.organizer, url, c.page.contact);
  const done = list.filter(w => st[wonKey(w.prize, w.h)] === 'sent').length;
  return <section className="card notify"><h2>{t.notifyTitle}</h2><p>{t.notifyDone(done, list.length)}</p>
    <div className="field days"><label htmlFor="nd">{t.replyDays}</label><input id="nd" type="number" min={1} max={60} value={days} onChange={e => setDays(e.target.value)} /></div>
    <ul>{list.map(w => { const k = wonKey(w.prize, w.h); return <li key={k}><div className="grow"><b>{w.name}</b><span className="mute">{w.prize}</span></div><div className="row"><button type="button" className="btn" aria-label={`${t.noticeCopy} ${w.name}`} onClick={() => copy(text(w))}>{t.noticeCopy}</button>{w.contact && <a className="btn" aria-label={`${t.noticeMail} ${w.name}`} href={`mailto:${encodeURIComponent(w.contact.email)}?subject=${encodeURIComponent(t.noticeSubject(c.title))}&body=${encodeURIComponent(text(w))}`}>{t.noticeMail}</a>}<select aria-label={`${t.handlingLabel} ${w.name}`} value={st[k] ?? ''} disabled={saving !== ''} onChange={e => mark(w, e.target.value as Handling | '')}>{STATES.map(s => <option key={s} value={s}>{t.handling[s]}</option>)}</select></div></li>; })}</ul>
    <h3>{t.postTitle}</h3><p className="pre post">{post}</p><button type="button" className="btn" onClick={() => copy(post)}>{t.postCopy}</button>
    <details className="fold"><summary>{t.taxTitle}</summary><p>{t.taxBody}</p></details>
  </section>;
}
