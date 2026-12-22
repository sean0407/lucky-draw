import { route } from '@/lib/api';
import { json, rateLimit } from '@/lib/http';
import { challenge } from '@/lib/proof';
export const GET = (req: Request, { params }: { params: Promise<{ slug: string }> }) => route(async () => {
  await rateLimit(req, 'challenge', 600);
  return json({ challenge: challenge((await params).slug) });
});
