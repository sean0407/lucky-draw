'use client';
import { useCallback, useEffect, useState } from 'react';
import type { Stat } from '@/lib/stats';
import { call, errText, useApp } from './ui';

// 成效：每天幾人看、幾人報名、從哪裡來、點了哪個連結
export function Stats({ id, links }: { id: string; links: { id: string; label: string }[] }) {
  const { t, locale } = useApp(), [rows, setRows] = useState<Stat[] | null>(null), [err, setErr] = useState(''), n = (x: number) => x.toLocaleString(locale);
  const load = useCallback(() => { setErr(''); call<Stat[]>(`/api/campaigns/${id}/stats`).then(setRows, e => setErr(errText(t, e))); }, [id, t]);
  const sum = (f: (r: Stat) => boolean) => (rows ?? []).filter(f).reduce((a, r) => a + r.n, 0);
  const views = sum(r => r.kind === 'view'), ups = sum(r => r.kind === 'signup'), rate = (a: number, b: number) => (b ? `${Math.min(100, Math.round((a / b) * 100))}%` : '-');
  const sources = [...new Set((rows ?? []).filter(r => r.kind !== 'click').map(r => r.key))].map(k => ({ k, v: sum(r => r.kind === 'view' && r.key === k), s: sum(r => r.kind === 'signup' && r.key === k) })).sort((a, b) => b.s - a.s || b.v - a.v);
  const days = [...new Set((rows ?? []).map(r => r.day))].slice(-30).map(day => ({ day, s: sum(r => r.kind === 'signup' && r.day === day) })), top = Math.max(1, ...days.map(d => d.s));
  return <details className="fold effect" onToggle={e => { if (e.currentTarget.open) load(); }}><summary>{t.statsTitle}</summary>
    {err ? <p className="warn" role="alert">{err}</p> : !rows ? <p>{t.loading}</p> : !views && !ups ? <p>{t.statsNone}</p> : <div className="stats">
      <dl className="nums"><div><dt>{t.statViews}</dt><dd>{n(views)}</dd></div><div><dt>{t.statSignups}</dt><dd>{n(ups)}</dd></div><div><dt>{t.statRate}</dt><dd>{rate(ups, views)}</dd></div></dl>
      {days.length > 1 && <figure><figcaption>{t.statDaily}</figcaption><div className="bars" role="img" aria-label={days.map(d => `${d.day}: ${d.s}`).join(', ')}>{days.map(d => <span key={d.day} title={`${d.day}: ${d.s}`}><i style={{ height: `${(d.s / top) * 100}%` }} /></span>)}</div><p className="ends"><span>{days[0].day.slice(5).replace('-', '/')}</span><span>{days.at(-1)!.day.slice(5).replace('-', '/')}</span></p></figure>}
      <table><thead><tr><th>{t.statSource}</th><th>{t.statViews}</th><th>{t.statSignups}</th></tr></thead><tbody>{sources.map(x => <tr key={x.k}><td>{t.sourceNames[x.k] ?? x.k}</td><td>{n(x.v)}</td><td>{n(x.s)}</td></tr>)}</tbody></table>
      {links.length > 0 && <table><thead><tr><th>{t.linksTitle}</th><th>{t.statClicks}</th></tr></thead><tbody>{links.map(l => <tr key={l.id}><td>{l.label}</td><td>{n(sum(r => r.kind === 'click' && r.key === l.id))}</td></tr>)}</tbody></table>}
      <p className="mute">{t.statsHint}</p></div>}
    <small>{t.sourceTip}</small>
  </details>;
}
