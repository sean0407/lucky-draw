import { authed } from '@/lib/api';
import { body, json, limitKey } from '@/lib/http';
import { savePage } from '@/lib/signups';
import { cleanPage } from '@/lib/validate';
export const PUT = (req: Request, { params }: { params: Promise<{ id: string }> }) => authed(req, async ws => {
  const p = cleanPage(await body(req, 60_000));
  await limitKey('page', ws, 60);
  return json(await savePage((await params).id, ws, p));
});
