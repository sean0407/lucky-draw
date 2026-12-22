// 不用 canvas.toBlob：它由瀏覽器自行排程，實測偶爾一直不回來，按了卻沒有反應。這裡改成立刻編碼
export function toBlob(c: HTMLCanvasElement, type: string, quality?: number): Blob {
  const raw = atob(c.toDataURL(type, quality).split(',')[1] ?? '');
  if (!raw) throw new Error('canvas');
  return new Blob([Uint8Array.from(raw, x => x.charCodeAt(0))], { type });
}
