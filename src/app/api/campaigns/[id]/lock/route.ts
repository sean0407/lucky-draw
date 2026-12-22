import { authed } from '@/lib/api';
import { lockCampaign, ownerCampaign } from '@/lib/campaigns';
import { body, json, limitKey } from '@/lib/http';

export const POST = (req: Request, { params }: { params: Promise<{ id: string }> }) => authed(req, async ws => {
  const b = await body(req), { id } = await params;
  await limitKey('lock', ws, 20);
  await lockCampaign(id, ws, { version: Number(b?.version), people: Number(b?.people) });
  return json(await ownerCampaign(id, ws));
});
