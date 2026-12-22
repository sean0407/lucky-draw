import { toBlob } from './canvas';
async function draw(f: File, w: number, h: number, fill?: string) {
  const b = await createImageBitmap(f), k = Math.min(1, w / b.width, h / b.height), c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(b.width * k)); c.height = Math.max(1, Math.round(b.height * k));
  const x = c.getContext('2d')!; if (fill) { x.fillStyle = fill; x.fillRect(0, 0, c.width, c.height); } x.drawImage(b, 0, 0, c.width, c.height); return c;
}
// 縮到最長邊 1600 再上傳，相片裡的拍攝位置等資訊也會一併去掉
export async function photo(f: File): Promise<Blob> {
  const c = await draw(f, 1600, 1600, '#fff');
  for (const q of [0.86, 0.7, 0.5]) { const o = toBlob(c, 'image/jpeg', q); if (o.size < 590_000) return o; }
  throw new Error('image');
}
// 標誌存成 PNG，保留透明背景
export const logo = async (f: File): Promise<Blob> => toBlob(await draw(f, 480, 240), 'image/png');
