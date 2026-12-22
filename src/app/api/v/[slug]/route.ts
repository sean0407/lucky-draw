import { route } from '@/lib/api';
import { drawCount, publicCampaign } from '@/lib/campaigns';
import { ApiError, json, rateLimit } from '@/lib/http';

export const GET = (req: Request, { params }: { params: Promise<{ slug: string }> }) => route(async () => {
  // 活動現場可能很多人共用同一個 IP，上限放寬，主要靠 CDN 短暫快取擋流量
  await rateLimit(req, 'view', 600);
  if (new URL(req.url).searchParams.has('count')) return json({ draws: await drawCount((await params).slug) });
  const c = await publicCampaign((await params).slug);
  if (!c) throw new ApiError(404, 'notFound');
  const settled = c.status === 'locked' && c.draws.every(d => d.result);
  return json(c, 200, { 'Cache-Control': `public, max-age=0, s-maxage=${settled ? 10 : 2}` });
});
