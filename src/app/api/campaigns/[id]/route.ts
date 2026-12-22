import { authed } from '@/lib/api';
import { ownerCampaign, updateCampaign } from '@/lib/campaigns';
import { removeCampaign } from '@/lib/retention';
import { body, json, limitKey } from '@/lib/http';
import { cleanCampaign } from '@/lib/validate';

type P = { params: Promise<{ id: string }> };
export const GET = (req: Request, { params }: P) => authed(req, async ws => json(await ownerCampaign((await params).id, ws)));
export const PUT = (req: Request, { params }: P) => authed(req, async ws => {
  const b = await body(req);
  await limitKey('save', ws, 120);
  return json(await updateCampaign((await params).id, ws, cleanCampaign(b), Number(b.version), { id: /^[0-9a-f-]{36}$/.test(String(b.saveId)) ? String(b.saveId) : '', attempt: Math.trunc(Number(b.attempt)) || 0 }));
});
export const DELETE = (req: Request, { params }: P) => authed(req, async ws => { await limitKey('delete', ws, 60); return json({ state: await removeCampaign((await params).id, ws) }); });
