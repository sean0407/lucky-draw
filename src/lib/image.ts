import 'server-only';
import { crc32 } from 'node:zlib';

// 縮圖在瀏覽器做。這裡逐段檢查格式與尺寸，只留下顯示影像需要的部分：
// 拍攝位置、註解、檔尾夾帶的內容都會去掉。格式不對一律丟出錯誤
const bad = () => new Error('image');
export function cleanJpeg(b: Buffer, max: number): Buffer {
  if (b.length < 4 || b.readUInt16BE(0) !== 0xffd8) throw bad();
  const out = [b.subarray(0, 2)]; let i = 2, size = false, scan = false;
  for (;;) {
    if (i + 2 > b.length || b[i] !== 0xff) throw bad();
    const m = b[i + 1];
    if (m === 0xff) { i++; continue; } // 填充
    if (m === 0xd9) { if (!size || !scan) throw bad(); return Buffer.concat([...out, b.subarray(i, i + 2)]); }
    if (m === 0 || m === 1 || (m >= 0xd0 && m <= 0xd8) || i + 4 > b.length) throw bad();
    const n = b.readUInt16BE(i + 2), end = i + 2 + n;
    if (n < 2 || end > b.length) throw bad();
    if (m >= 0xc0 && m <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(m)) { // 影像尺寸
      if (size || n < 11 || ![1, 3].includes(b[i + 9])) throw bad();
      const h = b.readUInt16BE(i + 5), w = b.readUInt16BE(i + 7);
      if (!w || !h || w > max || h > max) throw bad();
      size = true;
    }
    if (m === 0xda && (n !== 6 + 2 * b[i + 4] || b[i + 4] < 1 || b[i + 4] > 4)) throw bad();
    // JFIF 與 Adobe 區段影響顏色判讀：只留固定長度的欄位，縮圖與夾帶內容去掉。其他 APP 與註解整段丟掉
    if (m === 0xe0) { if (n >= 16 && b.toString('latin1', i + 4, i + 9) === 'JFIF\0') out.push(Buffer.from([0xff, 0xe0, 0, 16]), b.subarray(i + 4, i + 16), Buffer.from([0, 0])); }
    else if (m === 0xee) { if (n === 14 && b.toString('latin1', i + 4, i + 9) === 'Adobe') out.push(b.subarray(i, end)); }
    else if (!((m >= 0xe1 && m <= 0xef) || m === 0xfe)) out.push(b.subarray(i, end));
    i = end;
    if (m === 0xda) { // 影像資料：一直到下一個真正的標記
      if (!size) throw bad();
      scan = true; const s = i;
      while (i + 1 < b.length && !(b[i] === 0xff && b[i + 1] !== 0 && !(b[i + 1] >= 0xd0 && b[i + 1] <= 0xd7))) i++;
      if (i === s) throw bad();
      out.push(b.subarray(s, i));
    }
  }
}
export function cleanPng(b: Buffer, maxW: number, maxH: number): Buffer {
  if (b.length < 8 || b.toString('latin1', 0, 8) !== '\x89PNG\r\n\x1a\n') throw bad();
  const out = [b.subarray(0, 8)]; let i = 8, data = false;
  for (let first = true; ; first = false) {
    if (i + 12 > b.length) throw bad();
    const n = b.readUInt32BE(i), type = b.toString('latin1', i + 4, i + 8), end = i + 12 + n;
    if (end > b.length || crc32(b.subarray(i + 4, end - 4)) !== b.readUInt32BE(end - 4) || first !== (type === 'IHDR')) throw bad();
    if (first) { const w = b.readUInt32BE(i + 8), h = b.readUInt32BE(i + 12); if (n !== 13 || !w || !h || w > maxW || h > maxH) throw bad(); }
    if (type === 'IDAT' && n) data = true;
    if (['IHDR', 'PLTE', 'tRNS', 'IDAT', 'IEND'].includes(type)) out.push(b.subarray(i, end));
    if (type === 'IEND') { if (!data || n) throw bad(); return Buffer.concat(out); }
    i = end;
  }
}
