import { authed } from '@/lib/api';
import { ApiError, json, limitKey, raw } from '@/lib/http';
import { ownerImage, saveImage } from '@/lib/signups';
import { LIMITS } from '@/lib/types';
type P = { params: Promise<{ id: string }> };
export const GET = (req: Request, { params }: P) => authed(req, async ws => {
  const b = await ownerImage((await params).id, ws);
  if (!b) throw new ApiError(404, 'notFound');
  return new Response(new Uint8Array(b), { headers: { 'Content-Type': 'image/jpeg', 'Cache-Control': 'private, no-store' } });
});
export const PUT = (req: Request, { params }: P) => authed(req, async ws => {
  await limitKey('image', ws, 20);
  await saveImage((await params).id, ws, await raw(req, LIMITS.image));
  return json({ ok: true });
});
export const DELETE = (req: Request, { params }: P) => authed(req, async ws => { await saveImage((await params).id, ws, null); return json({ ok: true }); });
