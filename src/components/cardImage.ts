import QRCode from 'qrcode';
import { toBlob } from './canvas';
import { isColor, theme } from '@/lib/color';
import { CARD, layout, wrap, type Block } from '@/lib/card';

const FONT = 'system-ui, -apple-system, "PingFang TC", "Noto Sans TC", "Microsoft JhengHei", sans-serif';
export type CardInput = { title: string; heading: string; prizes: Block[]; url?: string; urlNote?: string; file: string; color?: string | null };
// 1080×1350，適合直接貼到 IG、FB、Threads
export async function downloadCards({ title, heading, prizes, url, urlNote, file, color }: CardInput): Promise<number> {
  const c = document.createElement('canvas'), x = c.getContext('2d')!; c.width = CARD.w; c.height = CARD.h;
  const font = (s: number, w = 800) => { x.font = `${w} ${s}px ${FONT}`; }, m = (t: string, s: number) => { font(s); return x.measureText(t).width; };
  const bg = isColor(color) ? theme(color) : { stage: '#c9152f', deep: '#7d0719' };
  const pages = layout(prizes, m), qr = url ? document.createElement('canvas') : null;
  if (qr) await QRCode.toCanvas(qr, url!, { width: 150, margin: 1 });
  for (let i = 0; i < pages.length; i++) {
    const g = x.createRadialGradient(540, 420, 60, 540, 520, 1050); g.addColorStop(0, bg.stage); g.addColorStop(1, bg.deep); x.fillStyle = g; x.fillRect(0, 0, c.width, c.height);
    x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillStyle = '#ffd36b'; font(44); x.fillText(heading, 540, 110);
    x.fillStyle = '#fff'; const lines = wrap(title, 54, CARD.w - CARD.pad * 2, m), head = lines.slice(0, 2); if (lines.length > 2) head[1] = head[1].slice(0, -2) + '…'; font(54); head.forEach((t, j) => x.fillText(t, 540, 190 + j * 66));
    let y = CARD.top + (CARD.body - pages[i].reduce((a, l) => a + l.h, 0)) / 2;
    for (const l of pages[i]) { x.fillStyle = l.kind === 'prize' ? '#ffd36b' : '#fff'; font(l.size, l.kind === 'prize' ? 700 : 900); x.fillText(l.text, 540, y + l.h / 2); y += l.h; }
    if (qr) { x.drawImage(qr, CARD.pad, 1130); x.textAlign = 'left'; x.fillStyle = '#fff'; font(30, 600); wrap(urlNote!, 30, 640, m).slice(0, 2).forEach((t, j) => x.fillText(t, 260, 1175 + j * 42)); font(24, 400); wrap(url!.replace(/^https?:\/\//, ''), 24, 640, m).slice(0, 2).forEach((t, j) => x.fillText(t, 260, 1255 + j * 30)); }
    if (pages.length > 1) { x.textAlign = 'right'; x.fillStyle = '#fff'; font(28, 600); x.fillText(`${i + 1}/${pages.length}`, CARD.w - CARD.pad, 1290); }
    const blob = toBlob(c, 'image/png');
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = pages.length > 1 ? `${file}-${i + 1}.png` : `${file}.png`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 10000);
    if (i < pages.length - 1) await new Promise(r => setTimeout(r, 300)); // 連續下載太快會被瀏覽器擋
  }
  return pages.length;
}
