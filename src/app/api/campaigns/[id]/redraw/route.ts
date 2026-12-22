import { authed } from '@/lib/api';
import { ownerCampaign, redraw } from '@/lib/campaigns';
import { body, json, limitKey } from '@/lib/http';
import { cleanPrizes, cleanReason } from '@/lib/validate';

export const POST = (req: Request, { params }: { params: Promise<{ id: string }> }) => authed(req, async ws => {
  const b = await body(req, 60_000), replaces: string[] = Array.isArray(b?.replaces) ? b.replaces.map(String) : [], [p] = cleanPrizes([{ name: b?.prize, qty: replaces.length || b?.qty }]), { id } = await params;
  const reason = cleanReason(b?.reason);
  await limitKey('redraw', ws, 20);
  await redraw(id, ws, p.name, p.qty, reason, replaces);
  return json(await ownerCampaign(id, ws));
});
