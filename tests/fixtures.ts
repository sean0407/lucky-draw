import { cleanCampaign } from '@/lib/validate';
export const lockedInput = () => cleanCampaign({
  title: '測試活動', organizer: '測試品牌', prizes: [{ name: '頭獎', qty: 1 }, { name: '貳獎', qty: 2 }],
  rules: { hosts: ['主辦帳號'] },
  entries: [...Array.from({ length: 12 }, (_, i) => ({ name: `參加者${i}`, text: '祕密留言', id: i > 9 ? `uid-${i}` : '' })), { name: '參加者0' }, { name: '主辦帳號' }],
});

import { createHash } from 'node:crypto';
import { BITS } from '@/lib/pow';
import { challenge } from '@/lib/proof';
// 測試用的解題：和瀏覽器同一種題目，改用 Node 內建雜湊，比較快
export const prove = (slug: string, now?: number) => { const c = challenge(slug, now); for (let i = 0; ; i++) if (createHash('sha256').update(`${c}:${i}`).digest().readUInt32BE(0) >>> (32 - BITS) === 0) return { challenge: c, nonce: String(i) }; };
