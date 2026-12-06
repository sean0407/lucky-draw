import { send, query, sameSiteOk } from '../lib/http.js';
import { parseVideoId, fetchComments } from '../lib/youtube.js';

// 同一個執行個體內的簡單限流（每個 IP 每分鐘 5 次）。這只是第一道防線，正式環境另外在 Vercel Firewall 設速率限制。
const hits = new Map();
export function limited(ip, now = Date.now(), max = 5) {
  const arr = (hits.get(ip) || []).filter(t => now - t < 60000);
  arr.push(now); hits.set(ip, arr);
  if (hits.size > 5000) hits.clear();
  return arr.length > max;
}

export default async function handler(req, res) {
  if (req.method !== 'GET') return send(res, 405, { error: '只接受 GET' });
  if (!sameSiteOk(req)) return send(res, 403, { error: '不允許的來源' });
  const ip = String(req.headers['x-forwarded-for'] || req.socket?.remoteAddress || '').split(',')[0].trim();
  if (limited(ip)) return send(res, 429, { error: '查詢太頻繁，請一分鐘後再試' });
  const key = process.env.YT_API_KEY;
  if (!key) return send(res, 503, { error: '伺服器還沒設定 YouTube API 金鑰' });
  const id = parseVideoId(query(req).get('v'));
  if (!id) return send(res, 400, { error: '看不懂這個影片網址' });
  try {
    const { comments, truncated } = await fetchComments(id, key);
    send(res, 200, { videoId: id, comments, truncated }, 'public, s-maxage=300');
  } catch (e) {
    send(res, e.status || 502, { error: e.status ? e.message : '讀取 YouTube 留言失敗' });
  }
}
