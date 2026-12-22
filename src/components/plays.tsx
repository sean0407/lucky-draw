'use client';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useApp } from './ui';

// 四種開獎演出。得獎者在進場前就已經決定，這裡只負責演到 winner 為止，然後呼叫 onDone
export const PLAYS = ['reel', 'wheel', 'slot', 'scratch'] as const;
export type Play = (typeof PLAYS)[number];
export const isPlay = (s: unknown): s is Play => PLAYS.includes(s as Play);
type P = { pool: string[]; winner: string; ms: number; onDone: () => void };
const some = (pool: string[]) => pool[Math.floor(Math.random() * pool.length)] ?? '';
const EASE = 'cubic-bezier(.12,.72,.16,1)', PAUSE = 450;

// 動畫結束後停一下再換下一位；中途離開就取消
function useRun(start: () => Animation[] | null, onDone: () => void) {
  useEffect(() => {
    let a: Animation[] = [], k: ReturnType<typeof setTimeout> | undefined, off = false;
    const raf = requestAnimationFrame(() => { a = start() ?? []; Promise.all(a.map(x => x.finished)).then(() => { if (!off) k = setTimeout(onDone, PAUSE); }).catch(() => {}); });
    return () => { off = true; cancelAnimationFrame(raf); clearTimeout(k); a.forEach(x => x.cancel()); };
  }, []);
}
const roll = (e: HTMLElement, ms: number) => e.animate([{ transform: 'translateY(0)' }, { transform: `translateY(-${e.offsetHeight - (e.firstElementChild as HTMLElement).offsetHeight}px)` }], { duration: ms, easing: EASE, fill: 'forwards' });

export function Reel({ pool, winner, ms, onDone }: P) {
  const [names] = useState(() => [...Array.from({ length: 26 }, () => some(pool)), winner]), ref = useRef<HTMLDivElement>(null);
  useRun(() => [roll(ref.current!, ms)], onDone);
  return <div className="window" aria-hidden="true"><div className="strip" ref={ref}>{names.map((s, i) => <div key={i}>{s}</div>)}</div></div>;
}

// 拉霸：一個字一格，由左到右依序停下。名字太長時一格放不下，改用名條
const letters = (s: string) => [...new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(s)].map(x => x.segment);
export function Slot(p: P) { const w = letters(p.winner.trim()); return w.length > 8 || !w.length ? <Reel {...p} /> : <SlotIn {...p} chars={w} />; }
function SlotIn({ pool, chars, ms, onDone }: P & { chars: string[] }) {
  const [cols] = useState(() => { const all = Array.from({ length: 60 }, () => letters(some(pool))).flat().filter(x => x.trim()); return chars.map((c, i) => [...Array.from({ length: 14 + i * 4 }, () => all[Math.floor(Math.random() * all.length)] ?? c), c]); });
  const ref = useRef<HTMLDivElement>(null);
  useRun(() => [...ref.current!.querySelectorAll<HTMLElement>('.strip')].map((e, i) => roll(e, ms * (0.55 + (0.45 * (i + 1)) / chars.length))), onDone);
  return <div className="slots" ref={ref} aria-hidden="true">{cols.map((c, i) => <div className="window" key={i}><div className="strip">{c.map((s, j) => <div key={j}>{s}</div>)}</div></div>)}</div>;
}

// 轉盤最多放 12 格，多的人不會出現在盤面上，畫面要說清楚
const SLICES = 12, FILL = ['#fff', 'var(--gold)', '#ffe9b8'];
const at = (deg: number, r: number) => { const a = ((deg - 90) * Math.PI) / 180; return `${(200 + r * Math.cos(a)).toFixed(2)} ${(200 + r * Math.sin(a)).toFixed(2)}`; };
export function Wheel({ pool, winner, ms, onDone }: P) {
  const { t } = useApp(), ref = useRef<SVGGElement>(null);
  const [{ names, k }] = useState(() => {
    const others = [...new Set(pool)].filter(x => x !== winner);
    for (let i = others.length - 1; i > 0 && others.length - i < SLICES; i--) { const j = Math.floor(Math.random() * (i + 1)); [others[i], others[j]] = [others[j], others[i]]; }
    const names = others.slice(-(SLICES - 1)), k = Math.floor(Math.random() * (names.length + 1)); names.splice(k, 0, winner);
    return { names, k };
  });
  const n = names.length, w = 360 / n;
  // 指針在正上方：把得獎那一格轉到上面，並在格子內隨機偏一點，看起來自然
  const [turn] = useState(() => 360 * 6 - (k + 0.5) * w + (Math.random() - 0.5) * w * 0.7);
  useRun(() => [ref.current!.animate([{ transform: 'rotate(0deg)' }, { transform: `rotate(${turn}deg)` }], { duration: ms * 1.5, easing: EASE, fill: 'forwards' })], onDone);
  return <div className="wheel" aria-hidden="true"><svg viewBox="0 0 400 414"><g transform="translate(0 14)"><circle cx="200" cy="200" r="199" fill="var(--gold)" />
    <g ref={ref} style={{ transformOrigin: '200px 200px' }}>{names.map((s, i) => <g key={i}>{n === 1 ? <circle cx="200" cy="200" r="190" fill="#fff" /> : <path d={`M200 200 L${at(i * w, 190)} A190 190 0 ${w > 180 ? 1 : 0} 1 ${at((i + 1) * w, 190)} Z`} fill={FILL[i === n - 1 && n % 3 === 1 ? 1 : i % 3]} />}
      <text transform={`rotate(${(i + 0.5) * w - 90} 200 200)`} x="380" y="200" textAnchor="end" dominantBaseline="central" fontSize={n > 8 ? 17 : 21}>{letters(s).length > 8 ? letters(s).slice(0, 7).join('') + '…' : s}</text></g>)}</g>
    <circle cx="200" cy="200" r="26" fill="var(--stage)" stroke="var(--gold)" strokeWidth="6" /></g><path d="M182 0h36l-18 40z" fill="#fff" stroke="var(--deep)" strokeWidth="3" /></svg>{new Set(pool).size > SLICES && <p className="tip">{t.wheelSome}</p>}</div>;
}

// 刮刮樂：刮開六成就整片掀開；也可以直接按按鈕（鍵盤也能用）
export function Scratch({ winner, onDone }: P) {
  const { t } = useApp(), ref = useRef<HTMLCanvasElement>(null), [open, setOpen] = useState(false), last = useRef<[number, number] | null>(null), cells = useRef(new Set<number>());
  useLayoutEffect(() => { // 遮罩要在畫面出現前就蓋好，不能先露出名字
    const c = ref.current!, x = c.getContext('2d')!, r = c.getBoundingClientRect(), k = Math.min(2, devicePixelRatio || 1);
    c.width = r.width * k; c.height = r.height * k; x.scale(k, k);
    const g = x.createLinearGradient(0, 0, r.width, r.height); g.addColorStop(0, '#d9d9de'); g.addColorStop(0.5, '#a9a9b2'); g.addColorStop(1, '#cfcfd6'); x.fillStyle = g; x.fillRect(0, 0, r.width, r.height);
    x.fillStyle = '#4a4a52'; x.font = '700 22px system-ui, "PingFang TC", sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(t.scratchHere, r.width / 2, r.height / 2);
    x.globalCompositeOperation = 'destination-out'; x.lineWidth = 46; x.lineCap = 'round';
  }, [t]);
  useEffect(() => { if (!open) return; const k = setTimeout(onDone, 1300); return () => clearTimeout(k); }, [open]);
  const move = (e: React.PointerEvent) => {
    if (open || (e.pointerType === 'mouse' && !e.buttons)) { last.current = null; return; }
    const c = ref.current!, r = c.getBoundingClientRect(), p: [number, number] = [e.clientX - r.left, e.clientY - r.top], x = c.getContext('2d')!, q = last.current ?? p;
    x.beginPath(); x.moveTo(...q); x.lineTo(p[0] + 0.1, p[1]); x.stroke(); last.current = p;
    for (let i = 0; i <= 8; i++) { const cx = q[0] + ((p[0] - q[0]) * i) / 8, cy = q[1] + ((p[1] - q[1]) * i) / 8; for (const d of [-16, 0, 16]) { const a = Math.floor((cx / r.width) * 12), b = Math.floor(((cy + d) / r.height) * 5); if (a >= 0 && a < 12 && b >= 0 && b < 5) cells.current.add(a + b * 12); } }
    if (cells.current.size > 36) setOpen(true);
  };
  return <div className="scratch"><div className="window tall"><div className="under">{open ? winner : <span aria-hidden="true">{winner}</span>}</div><canvas ref={ref} className={open ? 'off' : ''} aria-hidden="true" onPointerDown={e => { try { e.currentTarget.setPointerCapture(e.pointerId); } catch {} move(e); }} onPointerMove={move} onPointerUp={() => { last.current = null; }} /></div><button type="button" className="ghost" aria-disabled={open} onClick={() => setOpen(true)}>{t.scratchOpen}</button></div>;
}

export function Confetti() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current!, x = c.getContext('2d')!, w = (c.width = innerWidth), h = (c.height = innerHeight), small = w < 600, C = ['#ffc53d', '#ffffff', '#ff8c9c', '#7ad7f0', '#9be39b'];
    const bits = Array.from({ length: small ? 70 : 150 }, (_, i) => ({ x: i % 2 ? w + 10 : -10, y: h * 0.75, vx: (i % 2 ? -1 : 1) * (0.25 + Math.random() * 0.75) * Math.min(w, 1300) * 0.95, vy: -(0.55 + Math.random() * 0.65) * h * 1.25, s: 6 + Math.random() * 7, a: Math.random() * 6, r: (Math.random() - 0.5) * 12, c: C[i % C.length] }));
    let raf = 0, t0 = 0, prev = 0;
    const step = (now: number) => {
      t0 ||= prev = now; const dt = Math.min(0.04, (now - prev) / 1000), age = (now - t0) / 1000; prev = now; x.clearRect(0, 0, w, h);
      for (const b of bits) { b.vy += h * 1.15 * dt; b.vx *= 1 - 1.4 * dt; if (b.vy > h * 0.32) b.vy = h * 0.32; b.x += b.vx * dt; b.y += b.vy * dt; b.a += b.r * dt; x.save(); x.globalAlpha = Math.max(0, Math.min(1, 4 - age)); x.translate(b.x, b.y); x.rotate(b.a); x.scale(1, Math.cos(b.a * 1.7)); x.fillStyle = b.c; x.fillRect(-b.s / 2, -b.s / 3, b.s, b.s * 0.66); x.restore(); }
      if (age < 4) raf = requestAnimationFrame(step); else x.clearRect(0, 0, w, h);
    };
    raf = requestAnimationFrame(step); return () => cancelAnimationFrame(raf);
  }, []);
  return <canvas ref={ref} className="confetti" aria-hidden="true" />;
}
