import { authed } from '@/lib/api';
import { ownLogo, saveLogo } from '@/lib/brand';
import { ApiError, json, limitKey, raw } from '@/lib/http';
import { LIMITS } from '@/lib/types';
export const GET = (req: Request) => authed(req, async ws => {
  const b = await ownLogo(ws);
  if (!b) throw new ApiError(404, 'notFound');
  return new Response(new Uint8Array(b), { headers: { 'Content-Type': 'image/png', 'Cache-Control': 'private, no-store' } });
});
export const PUT = (req: Request) => authed(req, async ws => { await limitKey('image', ws, 20); return json(await saveLogo(ws, await raw(req, LIMITS.image))); });
export const DELETE = (req: Request) => authed(req, async ws => { await limitKey('image', ws, 20); return json(await saveLogo(ws, null)); });
