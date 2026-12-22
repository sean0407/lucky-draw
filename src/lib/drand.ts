// drand quicknet：公開、每 3 秒一輪、任何人都能驗證簽章的亂數。參數取自 /v2/beacons/quicknet/info。
import { bls12_381 } from '@noble/curves/bls12-381.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, hexToBytes } from '@noble/hashes/utils.js';

export const QUICKNET = {
  hash: '52db9ba70e0cc0f6eaf7803dd07447a1f5477735fd3f661792ba94600c84e971',
  key: '83cf0f2896adee7eb8b5f01fcad3912212c437e0073e911fb90022d3e760183c8c4b450b6a0a6c3ac6a5776a2d1064510d1fec758c921cc22b0e17e63aaf4bcb5ed66304de9cf809bd274ca73bab4af5a6e9c76a4bc09e76eae8991ef5ece45a',
  genesis: 1692803367,
  period: 3,
};
const DST = 'BLS_SIG_BLS12381G1_XMD:SHA-256_SSWU_RO_NUL_';
const HOSTS = ['https://api.drand.sh', 'https://api2.drand.sh', 'https://api3.drand.sh'];

export const roundTime = (r: number) => (QUICKNET.genesis + (r - 1) * QUICKNET.period) * 1000;
export const roundAt = (ms: number) => Math.floor((ms / 1000 - QUICKNET.genesis) / QUICKNET.period) + 1;
export const randomnessOf = (signature: string) => bytesToHex(sha256(hexToBytes(signature)));

export function verifyBeacon(round: number, signature: string): boolean {
  try {
    const m = new Uint8Array(8);
    new DataView(m.buffer).setBigUint64(0, BigInt(round));
    const s = bls12_381.shortSignatures;
    return s.verify(hexToBytes(signature), s.hash(sha256(m), DST), hexToBytes(QUICKNET.key));
  } catch { return false; }
}

export type Beacon = { round: number; signature: string };
type F = typeof fetch;
async function get(path: string, f: F): Promise<Beacon> {
  let last: unknown;
  for (const h of HOSTS) {
    try {
      const r = await f(`${h}/v2/beacons/quicknet/rounds/${path}`, { signal: AbortSignal.timeout(4000), cache: 'no-store' });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const j = await r.json();
      const b = { round: Number(j.round), signature: String(j.signature) };
      if (path !== 'latest' && b.round !== Number(path)) throw new Error('ROUND_MISMATCH');
      if (!verifyBeacon(b.round, b.signature)) throw new Error('BAD_SIGNATURE');
      return b;
    } catch (e) { last = e; }
  }
  throw new Error('BEACON_UNAVAILABLE', { cause: last });
}
export const fetchRound = (round: number, f: F = fetch) => get(String(round), f);

// 選一個還沒產生的輪次。同時看 drand 最新輪次與本機時鐘，時鐘慢了也不會選到已公開的輪次。
export async function futureRound(f: F = fetch, now = Date.now(), aheadMs = 15000): Promise<number> {
  const latest = await get('latest', f);
  return Math.max(latest.round, roundAt(now)) + Math.ceil(aheadMs / 1000 / QUICKNET.period);
}
