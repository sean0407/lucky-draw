import { authed } from '@/lib/api';
import { body, json, limitKey } from '@/lib/http';
import { removeSignups } from '@/lib/retention';
import { listSignups } from '@/lib/signups';
type P = { params: Promise<{ id: string }> };
export const GET = (req: Request, { params }: P) => authed(req, async ws => json(await listSignups((await params).id, ws, new URL(req.url).searchParams.get('seen'))));
export const DELETE = (req: Request, { params }: P) => authed(req, async ws => {
  const b = await body(req, 100_000), ids = Array.isArray(b?.ids) ? b.ids.map(String) : [];
  await limitKey('unsign', ws, 120);
  await removeSignups((await params).id, ws, ids);
  return json({ ok: true });
});
