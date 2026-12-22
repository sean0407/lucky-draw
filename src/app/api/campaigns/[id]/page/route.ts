import { authed } from '@/lib/api';
import { body, json, limitKey } from '@/lib/http';
import { savePage } from '@/lib/signups';
import { cleanPage } from '@/lib/validate';
export const PUT = (req: Request, { params }: { params: Promise<{ id: string }> }) => authed(req, async ws => {
  const b = await body(req, 200_000), p = cleanPage(b);
  const tried = (Array.isArray(b.tried) ? b.tried.slice(-4) : []).flatMap((x: unknown) => { try { return [cleanPage(x)]; } catch { return []; } }); // 格式不對的不可能存成功過
  await limitKey('page', ws, 60);
  return json(await savePage((await params).id, ws, p, { seen: String(b.seen ?? ''), tried }));
});
