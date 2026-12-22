// 品牌色套用到畫面時，自動調整深淺，文字一定看得清楚（WCAG 對比 4.5 以上）
export type Brand = { color: string | null; logo: number }; // logo：版本號，0 代表沒有
export const NO_BRAND: Brand = { color: null, logo: 0 };
export const isColor = (s: unknown): s is string => typeof s === 'string' && /^#[0-9a-f]{6}$/i.test(s);
const rgb = (c: string) => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16));
const hex = (v: number[]) => '#' + v.map(x => Math.round(x).toString(16).padStart(2, '0')).join('');
const lum = (c: string) => { const [r, g, b] = rgb(c).map(x => { const v = x / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
export const contrast = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
const mix = (c: string, to: string, k: number) => { const a = rgb(c), b = rgb(to); return hex(a.map((x, i) => x + (b[i] - x) * k)); };
function until(c: string, to: string, against: string, min: number) { for (let k = 0; k <= 1; k += 0.04) { const x = mix(c, to, k); if (contrast(x, against) >= min) return x; } return to; }
export function theme(color: string) {
  const stage = until(color, '#000000', '#ffffff', 5.5);
  return { fill: until(color, '#000000', '#ffffff', 4.6), textLight: until(color, '#000000', '#ffffff', 4.6), textDark: until(color, '#ffffff', '#1e191b', 4.6), stage, deep: mix(stage, '#000000', 0.42) };
}
export const themeVars = (color: string | null): Record<string, string> | undefined => { if (!isColor(color)) return undefined; const t = theme(color); return { '--red': t.fill, '--redtext': `light-dark(${t.textLight},${t.textDark})`, '--stage': t.stage, '--deep': t.deep }; };
