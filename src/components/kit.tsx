'use client';
import { useLinkStatus } from 'next/link';
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import type { Play } from './plays';
import { useApp, useMounted } from './ui';

// 共用的操作元件：開關、加減、票根、指紋、動畫小預覽。每個畫面都用這一份
const media = (q: string) => ({ sub: (f: () => void) => { const m = matchMedia(q); m.addEventListener('change', f); return () => m.removeEventListener('change', f); }, get: () => matchMedia(q).matches });
const NARROW = media('(max-width: 860px)');
export const useNarrow = () => useSyncExternalStore(NARROW.sub, NARROW.get, () => false);
export const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
// 帶到要填的欄位：捲到畫面中間並聚焦
export function goTo(id: string) {
  const e = document.getElementById(id); if (!e) return;
  for (let p = e.closest('details'); p; p = p.parentElement?.closest('details') ?? null) p.open = true;
  e.scrollIntoView({ block: 'center', behavior: calm() ? 'auto' : 'smooth' }); e.focus({ preventScroll: true });
}

export function Sw({ on, set, n, id, children }: { on: boolean; set: (v: boolean) => void; n?: number; id?: string; children: ReactNode }) {
  const { locale } = useApp();
  return <button type="button" className="sw" id={id} aria-pressed={on} onClick={() => set(!on)}><i aria-hidden="true" /><span>{children}{n ? <em> −{n.toLocaleString(locale)}</em> : null}</span></button>;
}

// 數字可以直接打，也可以按加減。空白或 0 會標出來，不會默默改掉
export function Step({ value, set, max = 500, label, id }: { value: string; set: (v: string) => void; max?: number; label: string; id?: string }) {
  const { t } = useApp(), ok = /^[1-9]\d*$/.test(value), n = ok ? +value : 0;
  return <div className="step" role="group" aria-label={label}><button type="button" aria-label={`${t.less} ${label}`} disabled={n <= 1} onClick={() => set(String(n - 1))}>−</button>
    <input id={id} type="number" inputMode="numeric" min={1} max={500} value={value} aria-label={label} aria-invalid={!ok} onChange={e => set(e.target.value)} />
    <button type="button" aria-label={`${t.plus} ${label}`} disabled={n >= max} onClick={() => set(String(n + 1))}>+</button></div>;
}

const Arrow = () => <svg viewBox="0 0 34 20" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M2 10h28M22 2l8 8-8 8" /></svg>;
// 票根：按一下，或往右拖就撕開。tear 是要不要播撕開的動畫；用鍵盤按時直接執行，不等動畫
export function Bar({ children, label, go, disabled, tear, name }: { children: ReactNode; label: string; go: () => void; disabled?: boolean; tear?: boolean; name?: string }) {
  const box = useRef<HTMLDivElement>(null), [gone, setGone] = useState(false), from = useRef<{ x: number; at: number; drag: boolean } | null>(null), timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const rest = () => { from.current = null; if (box.current) box.current.style.transform = ''; };
  function run(byKey: boolean) {
    if (gone || disabled) return;
    if (!tear || byKey || calm()) return go();
    setGone(true); timer.current = setTimeout(() => { setGone(false); go(); }, 240);
  }
  return <div ref={box} className={'bar' + (gone ? ' gone' : '')}
    onPointerDown={e => { if (tear && !disabled && e.isPrimary && e.button === 0) from.current = { x: e.clientX, at: e.timeStamp, drag: false }; }}
    onPointerMove={e => {
      const f = from.current; if (!f) return; if (!e.buttons) return rest();
      const d = e.clientX - f.x;
      // 開始拖才接管指標：接管後瀏覽器不會再送出點擊，拖到一半放開就不會誤觸
      if (!f.drag && d > 8) { f.drag = true; try { e.currentTarget.setPointerCapture(e.pointerId); } catch {} }
      if (f.drag && !calm()) box.current!.style.transform = `translateX(${Math.max(0, d) * 0.4}px) rotate(${Math.max(0, Math.min(d / 40, 4))}deg)`;
    }}
    onPointerUp={e => { const f = from.current; if (!f?.drag) return rest(); const d = e.clientX - f.x; rest(); if (d > 70 || (d > 24 && d / (e.timeStamp - f.at) > 0.5)) run(false); }}
    onPointerCancel={rest}>
    <p>{children}</p><button type="button" className="go" disabled={disabled} aria-label={name} onClick={e => run(e.detail === 0)}>{label}{tear && <Arrow />}</button></div>;
}

// 直接在畫面上改的一行文字，太長會自己換行，不會被截掉
export const Line = ({ id, value, set, label, ph = label, big, max = 80 }: { max?: number; id: string; value: string; set: (v: string) => void; label: string; ph?: string; big?: boolean }) =>
  <textarea id={id} readOnly={!useMounted()} className={'ed line' + (big ? ' big' : '')} rows={1} maxLength={max} value={value} placeholder={ph} aria-label={label} onKeyDown={e => { if (e.key === 'Enter') e.preventDefault(); }} onChange={e => set(e.target.value.replace(/\s*\n\s*/g, ' '))} />;

// 換頁還沒完成時，在連結旁邊轉圈
export const Busy = () => { const { pending } = useLinkStatus(); return <i className={'busy' + (pending ? ' on' : '')} aria-hidden="true" />; };

export const Seg = <T extends string>({ value, set, items, label }: { value: T; set: (v: T) => void; items: readonly (readonly [T, string])[]; label: string }) =>
  <div className="seg" role="group" aria-label={label}>{items.map(([k, s]) => <button type="button" key={k} aria-pressed={value === k} onClick={() => set(k)}>{s}</button>)}</div>;

// 開獎動畫的小預覽，用真的名單
export function Art({ play, names }: { play: Play; names: string[] }) {
  const { t } = useApp(), a = names.length ? names.slice(0, 6) : t.artNames, roll = (f: (s: string) => string, k?: number) => <div className="mini" key={k}><div>{Array.from({ length: 7 }, (_, i) => <span key={i}>{f(a[(i % 6) % a.length])}</span>)}</div></div>;
  return <span className="art" aria-hidden="true">{play === 'reel' ? roll(x => x) : play === 'wheel' ? <span className="mwheel" /> : play === 'slot' ? <span className="mslot">{[0, 1, 2].map(k => roll(x => [...x][k] ?? [...x][0], k))}</span> : <span className="mcard"><span>{a[0]}</span></span>}</span>;
}

// 指紋：和原本不同的字標紅
export const Print = ({ now, was = now, label }: { now: string; was?: string; label: string }) => <div className="fp" role="img" aria-label={`${label} ${now}`}>{[...now].map((c, i) => <span key={i} className={c === was[i] ? '' : 'x'}>{c}</span>)}</div>;
export const Seal = ({ ok }: { ok: boolean | null }) => <svg viewBox="0 0 48 48" fill="none" stroke="currentColor" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="24" cy="24" r="20" />{ok === null ? <path d="M24 13v11l7 5" /> : ok ? <path d="m14 25 7 7 13-15" /> : <path d="m16 16 16 16M32 16 16 32" />}</svg>;
