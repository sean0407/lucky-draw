'use client';
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { NO_BRAND, themeVars, type Brand } from '@/lib/color';
import { KEYS } from '@/lib/localdata';
import { Confetti, isPlay, PLAYS, Reel, Scratch, Slot, Wheel, type Play } from './plays';
import { Art } from './kit';
import { useApp, useStored } from './ui';

export type Show = { title: string; note: ReactNode; prizes: { name: string; qty: number; winners: string[] }[]; pool: string[]; play: Play; brand?: Brand; logo?: string };
function usePlay() { const [p, set] = useStored<Play>(KEYS.play, 'reel'); return [isPlay(p) ? p : 'reel', set] as const; }
// 開獎當下讀最新的選擇：選單可能在別的元件裡
export const playNow = (): Play => { try { const p = JSON.parse(localStorage.getItem(KEYS.play) ?? 'null'); return isPlay(p) ? p : 'reel'; } catch { return 'reel'; } };
export function PlayPicker({ names }: { names: string[] }) {
  const { t } = useApp(), [value, set] = usePlay();
  return <div className="plays" role="group" aria-label={t.playTitle}>{PLAYS.map(p => <button type="button" key={p} aria-pressed={value === p} onClick={() => set(p)}><Art play={p} names={names} />{t.plays[p]}</button>)}</div>;
}

// 全螢幕開獎舞台：可直接投影。動畫只負責呈現，結果在進場前就已算好。
export function Stage({ show, actions, onClose: after }: { show: Show; actions: ReactNode; onClose: () => void }) {
  const { t } = useApp(), dlg = useRef<HTMLDialogElement>(null), end = useRef<HTMLDivElement>(null), brand = show.brand ?? NO_BRAND;
  const flat = show.prizes.flatMap((p, i) => p.winners.map(w => ({ prize: i, w })));
  const [n, setN] = useState(0), [calm, setCalm] = useState<boolean | null>(null), done = n >= flat.length;
  useEffect(() => { const d = dlg.current!; if (!d.open) d.showModal(); return () => d.close(); }, []);
  useEffect(() => { const c = matchMedia('(prefers-reduced-motion: reduce)').matches; setCalm(c); if (c) setN(flat.length); }, []);
  useEffect(() => { if (n && !done) end.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }, [n, done]);
  // 真正的全螢幕，投影時不會看到瀏覽器的網址列。iPhone 不支援，就不顯示按鈕
  const box = useRef<HTMLDivElement>(null), [can, setCan] = useState(false), [full, setFull] = useState(false);
  useEffect(() => { setCan(Boolean(document.fullscreenEnabled)); const f = () => setFull(Boolean(document.fullscreenElement)); document.addEventListener('fullscreenchange', f); return () => { document.removeEventListener('fullscreenchange', f); if (document.fullscreenElement) document.exitFullscreen().catch(() => {}); }; }, []);
  const toggle = () => { (document.fullscreenElement ? document.exitFullscreen() : box.current!.requestFullscreen()).catch(() => setCan(false)); };
  // 先關閉視窗再移除，焦點才會回到原本按的按鈕
  const onClose = () => { dlg.current?.close(); after(); };
  let k = 0;
  const cur = flat[Math.min(n, flat.length - 1)], View = { reel: Reel, wheel: Wheel, slot: Slot, scratch: Scratch }[show.play];
  return <dialog ref={dlg} className="stage" style={themeVars(brand.color) as CSSProperties} aria-labelledby="stage-title" onCancel={e => { e.preventDefault(); if (done) onClose(); else setN(flat.length); }}>
    <div className="stage-bg" ref={box}>{done && calm === false && flat.length > 0 && <Confetti />}<div className="stage-in">
      <header><div className="who">{show.logo && <img src={show.logo} alt="" />}<h2 id="stage-title">{show.title}</h2></div><div className="row">{can && <button className="ghost" onClick={toggle}>{full ? t.fullOff : t.fullOn}</button>}{done ? <button className="ghost" onClick={onClose}>{t.close}</button> : <button className="ghost" onClick={() => setN(flat.length)}>{t.skip}</button>}</div></header>
      {!done && calm === false && <div className="reelbox"><p>{show.prizes[cur.prize].name}</p><View key={n} pool={show.pool} winner={cur.w} ms={flat.length > 12 ? 700 : flat.length > 4 ? 1500 : 2600} onDone={() => setN(x => (x === n ? x + 1 : x))} /></div>}
      <div className="board" role="status" aria-live="polite">{show.prizes.map((p, i) => {
        const shown = p.winners.filter(() => k++ < n);
        if (!done && !shown.length) return null;
        return <section key={i}><h3>{p.name}</h3><ul className={p.winners.length === 1 && show.prizes.length < 4 ? 'solo' : ''}>{shown.map((w, j) => <li key={j}>{w}</li>)}</ul>{done && p.winners.length < p.qty && <p>{t.short(p.qty - p.winners.length)}</p>}</section>;
      })}<div ref={end} /></div>
      {done && <footer><div className="row">{actions}</div><p>{show.note}</p></footer>}
    </div></div>
  </dialog>;
}
