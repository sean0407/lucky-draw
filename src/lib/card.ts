// 得獎圖片的排版：純計算，不碰畫布，才能測試
export type Block = { name: string; winners: string[] };
export type Line = { kind: 'prize' | 'name'; text: string; size: number; h: number };
export type Measure = (text: string, size: number) => number;
export const CARD = { w: 1080, h: 1350, pad: 84, top: 330, body: 730 };

export function wrap(text: string, size: number, width: number, m: Measure): string[] {
  const out: string[] = []; let line = '';
  // 英文以單字斷行；單字比一行長、或中文，才逐字斷
  for (const word of text.split(/(?<=\s)|(?=[\u3000-\u9fff\uac00-\ud7af\uff00-\uffef])/)) {
    if (m(line + word, size) <= width) { line += word; continue; }
    if (line.trim()) out.push(line.trimEnd()); line = '';
    for (const ch of word) { if (line && m(line + ch, size) > width) { out.push(line); line = ''; } line += ch; }
  }
  if (line.trim()) out.push(line.trimEnd());
  return out;
}

// 盡量用大字放在一張；放不下就縮小，最小字還放不下才分成多張。獎項名稱不會單獨落在頁尾
export function layout(prizes: Block[], m: Measure): Line[][] {
  const width = CARD.w - CARD.pad * 2, full = prizes.filter(p => p.winners.length);
  const make = (size: number) => full.map(p => ({ head: wrap(p.name, size * 0.62, width, m).map((text): Line => ({ kind: 'prize', text, size: size * 0.62, h: size * 0.95 })), names: p.winners.map(w => wrap(w, size, width, m).map((text): Line => ({ kind: 'name', text, size, h: size * 1.32 }))) }));
  const sum = (l: Line[]) => l.reduce((a, x) => a + x.h, 0);
  for (const size of [84, 64, 48, 36]) { const one = make(size).flatMap(b => [...b.head, ...b.names.flat()]); if (sum(one) <= CARD.body) return [one]; }
  const pages: Line[][] = [[]];
  for (const b of make(36)) b.names.forEach((name, i) => {
    const page = pages[pages.length - 1], add = i ? name : [...b.head, ...name];
    if (sum(page) + sum(add) <= CARD.body || !page.length) page.push(...add); else pages.push([...b.head, ...name]);
  });
  return pages;
}
