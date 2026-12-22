// 工作量證明：送出前手機要先算一小段題目。真人幾乎沒感覺，大量灌水的程式成本變高。瀏覽器與伺服器共用
import { sha256 } from '@noble/hashes/sha2.js';
import { utf8ToBytes } from '@noble/hashes/utils.js';
export const BITS = 15;
export const solved = (challenge: string, nonce: string, bits = BITS) => { const h = sha256(utf8ToBytes(`${challenge}:${nonce}`)); return (((h[0] << 16) | (h[1] << 8) | h[2]) >>> (24 - bits)) === 0; };
// 每算一小段就讓出畫面，打字不會卡
export async function solve(challenge: string, stop = () => false): Promise<string> {
  for (let i = 0; ; ) {
    const end = performance.now() + 12;
    while (performance.now() < end) for (let j = 0; j < 50; j++) if (solved(challenge, String(++i))) return String(i);
    if (stop()) throw new Error('stopped');
    await new Promise(r => setTimeout(r));
  }
}
