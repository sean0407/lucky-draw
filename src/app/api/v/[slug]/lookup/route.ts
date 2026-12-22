import { route } from '@/lib/api';
import { lookup } from '@/lib/campaigns';
import { ApiError, body, json, rateLimit } from '@/lib/http';

export const POST = (req: Request, { params }: { params: Promise<{ slug: string }> }) => route(async () => {
  const b = await body(req, 2000), name = typeof b?.name === 'string' ? b.name.trim() : '';
  if (!name || name.length > 100) throw new ApiError(400, 'invalid');
  const { slug } = await params;
  // 開獎當下整個會場會一起查；編號有 8,500 億種組合，放寬也猜不到
  await rateLimit(req, `lookup-${slug.slice(0, 20)}`, 120);
  return json(await lookup(slug, name));
});
