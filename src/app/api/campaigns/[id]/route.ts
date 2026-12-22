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
  return json(await updateCampaign((await params).id, ws, cleanCampaign(b), Number(b.version), { id: String(b.saveId ?? '').slice(0, 40), retryOf: String(b.retryOf ?? '').slice(0, 40) }));
});
export const DELETE = (req: Request, { params }: P) => authed(req, async ws => { await limitKey('delete', ws, 60); return json({ state: await removeCampaign((await params).id, ws) }); });
