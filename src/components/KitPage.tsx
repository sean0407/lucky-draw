'use client';
import { useState } from 'react';
import { Art, Bar, Line, Print, Seal, Seg, Step, Sw } from './kit';
import { PLAYS } from './plays';
import { useApp } from './ui';

// 開發用：一頁看完共用元件的各種狀態
export function KitPage() {
  const { t } = useApp(), [on, setOn] = useState(true), [n, setN] = useState('2'), [bad, setBad] = useState('0'), [seg, setSeg] = useState<'a' | 'b'>('a'), [v, setV] = useState(t.titlePh);
  const long = t.metaDesc;
  return <main className="page"><h1>Kit</h1>
    <section className="card"><h2>Buttons</h2><div className="row"><button className="go">{t.draw}</button><button className="go" disabled>{t.draw}</button><button className="btn">{t.copy}</button><button className="btn" disabled>{t.copy}</button><button className="btn quiet">{t.clear}</button><button className="link">{t.retry}</button><button className="x" aria-label={t.remove}>×</button><a className="btn" href="#k">{t.home}</a></div></section>
    <section className="card"><h2>Controls</h2><div className="row"><Sw on={on} set={setOn} n={3}>{t.dedupe}</Sw><Sw on={!on} set={x => setOn(!x)}>{t.unique}</Sw><Step value={n} set={setN} label={t.qty} max={5} /><Step value={bad} set={setBad} label={`${t.qty} 0`} /><Seg value={seg} set={setSeg} label={t.modeLabel} items={[['a', t.modeDraw], ['b', t.modeOpen]]} /></div>
      <div className="chips">{[3, 7].map(x => <button key={x} aria-pressed={x === 7}>{t.inDays(x)}</button>)}</div>
      <div className="field"><label htmlFor="k">{t.email}</label><input id="k" type="email" aria-describedby="ke" defaultValue="amy@" aria-invalid /><small id="ke" className="warn">{t.errors.email ?? t.errors.server}</small></div><div className="field"><label htmlFor="k2">{t.yourName}</label><input id="k2" type="text" disabled defaultValue={long} /></div><label className="check"><input type="checkbox" defaultChecked /><span>{t.required}</span></label></section>
    <section className="card"><h2>Tickets</h2><ul className="pile"><li><button className="tk"><b>{t.artNames[0]}</b></button></li><li><span className="tk off"><b>{t.artNames[1]}</b><small>{t.reasons.dup}</small></span></li><li><span className="tk"><b>{long}</b></span></li></ul></section>
    <section className="tix"><div className="tix-in"><Line big id="kl" value={v} set={setV} label={t.titleLabel} /><button className="ghost">{t.addPrize}</button><div className="holes" role="img" aria-label={t.progress(2, 4)}>{[1, 1, 0, 0].map((x, i) => <i key={i} className={x ? 'ok' : ''} />)}</div><div className="plays">{PLAYS.map(p => <button key={p} aria-pressed={p === 'reel'}><Art play={p} names={t.artNames} />{t.plays[p]}</button>)}</div></div><Bar tear label={t.draw} go={() => {}}><b>{t.eligible(12)}</b><span>{t.slots(3)}</span></Bar></section>
    <section className="card"><h2>Status</h2>{([true, false, null] as const).map(x => <div key={String(x)} className={'verdict ' + (x ? 'good' : x === false ? 'bad' : '')}><Seal ok={x} /><div><b>{x ? t.verifyOk : x === false ? t.verifyBad : t.verifying}</b></div></div>)}<Print label={t.fList} now="a1b2c3d4" was="a1b2ffd4" /><div className="row"><span className="state">{t.status.draft}</span><span className="state on">{t.status.locked}</span></div><p className="warn">{t.errors.network}</p></section>
    <div className="empty"><p>{t.noCampaigns}</p></div>
  </main>;
}
