import { route } from '@/lib/api';
import { body, json, limitKey, rateLimit } from '@/lib/http';
import { cleanSource, hit } from '@/lib/stats';
// 只加次數，不記錄是誰
export const POST = (req: Request, { params }: { params: Promise<{ slug: string }> }) => route(async () => {
  const b = await body(req, 500), { slug } = await params;
  await rateLimit(req, 'hit', 300); await limitKey('hit-all', slug, 3000);
  await hit(slug, b?.kind === 'click' ? 'click' : 'view', b?.kind === 'click' ? String(b?.key ?? '') : cleanSource(b?.key));
  return json({ ok: true });
});
