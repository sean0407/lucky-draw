import { authed } from '@/lib/api';
import { setHandling } from '@/lib/campaigns';
import { body, json, limitKey } from '@/lib/http';
export const PUT = (req: Request, { params }: { params: Promise<{ id: string }> }) => authed(req, async ws => {
  const b = await body(req, 2000);
  await limitKey('winner', ws, 300);
  await setHandling((await params).id, ws, String(b?.prize ?? ''), String(b?.h ?? ''), String(b?.status ?? ''));
  return json({ ok: true });
});
