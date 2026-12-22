import { hasDb } from '@/lib/db';
import { ApiError, handle, ipOf, json, limitKey, netOf, rateLimit, sameSite } from '@/lib/http';
import { fetchComments, parseVideoId, YtError } from '@/lib/youtube';

export const maxDuration = 60;
// 沒有資料庫時退回單一執行個體的記憶體限流
const hits = new Map<string, number[]>();
function memoryLimit(req: Request, now = Date.now()) {
  const ip = netOf(ipOf(req));
  const a = (hits.get(ip) ?? []).filter(t => now - t < 60000);
  a.push(now);
  if (hits.size > 5000) hits.clear();
  hits.set(ip, a);
  if (a.length > 5) throw new ApiError(429, 'rate');
}

export const GET = (req: Request) => handle(async () => {
  if (!sameSite(req)) throw new ApiError(403, 'origin');
  const key = process.env.YT_API_KEY;
  if (!key) throw new ApiError(503, 'ytOff');
  const id = parseVideoId(new URL(req.url).searchParams.get('v'));
  if (!id) throw new ApiError(400, 'ytUrl');
  // 一次最多用掉 50 單位配額，每天總共 10,000：單一來源每小時最多 20 次
  if (hasDb()) { await rateLimit(req, 'youtube', 5); await rateLimit(req, 'youtube-hour', 20, 3600);
    // 全站每天最多 180 次匯入，換很多網路也不能把大家的配額用光
    await limitKey('youtube-all', 'all', 180, 86400).catch(() => { throw new ApiError(429, 'quotaExceeded'); }); } else memoryLimit(req);
  try { return json({ videoId: id, ...(await fetchComments(id, key)) }, 200, { 'Cache-Control': 'public, s-maxage=300' }); }
  catch (e) { if (e instanceof YtError) throw new ApiError(e.status, e.code); throw new ApiError(502, 'upstream'); }
});
