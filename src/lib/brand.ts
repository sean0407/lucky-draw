import 'server-only';
import sharp from 'sharp';
import { isColor, NO_BRAND, type Brand } from './color';
import { db } from './db';
import { ApiError } from './http';
import { LIMITS } from './types';

const of = (r: any): Brand => (r ? { color: isColor(r.brand?.color) ? r.brand.color : null, logo: r.has ? r.logo_rev : 0 } : NO_BRAND);
export const brandOf = async (ws: string | null): Promise<Brand> => (ws ? of((await db()`select brand, logo_rev, logo is not null as has from workspaces where id = ${ws}`)[0]) : NO_BRAND);
export async function saveColor(ws: string, color: unknown): Promise<Brand> {
  if (color !== null && !isColor(color)) throw new ApiError(400, 'invalid');
  await db()`update workspaces set brand = brand || ${db().json({ color })} where id = ${ws}`;
  return brandOf(ws);
}
// 重新解碼後存成 PNG：保留透明背景，也去掉檔案裡的其他資訊
export async function saveLogo(ws: string, b: Buffer | null): Promise<Brand> {
  if (b) try {
    if (b.length > LIMITS.image) throw 0;
    const m = await sharp(b, { limitInputPixels: 40_000_000 }).metadata();
    if (!['jpeg', 'png', 'webp'].includes(m.format!)) throw 0;
    b = await sharp(b, { limitInputPixels: 40_000_000 }).rotate().resize(480, 240, { fit: 'inside', withoutEnlargement: true }).png({ compressionLevel: 9 }).toBuffer();
  } catch { throw new ApiError(400, 'image'); }
  await db()`update workspaces set logo = ${b}, logo_rev = logo_rev + 1 where id = ${ws}`;
  return brandOf(ws);
}
// 標誌本來就會公開顯示；用活動代碼取，不公開工作區代碼
export async function logoOf(slug: string): Promise<Buffer | null> {
  if (!/^[a-z0-9]{10}$/.test(slug)) return null;
  return (await db()`select w.logo from campaigns c join workspaces w on w.id = c.workspace_id where c.slug = ${slug}`)[0]?.logo ?? null;
}
export const ownLogo = async (ws: string): Promise<Buffer | null> => (await db()`select logo from workspaces where id = ${ws}`)[0]?.logo ?? null;
