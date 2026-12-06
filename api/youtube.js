import { send, query, sameSiteOk } from '../lib/http.js';
import { parseVideoId, fetchComments } from '../lib/youtube.js';

export default async function handler(req, res) {
  if (req.method !== 'GET') return send(res, 405, { error: '只接受 GET' });
  if (!sameSiteOk(req)) return send(res, 403, { error: '不允許的來源' });
  const key = process.env.YT_API_KEY;
  if (!key) return send(res, 503, { error: '伺服器還沒設定 YouTube API 金鑰' });
  const id = parseVideoId(query(req).get('v'));
  if (!id) return send(res, 400, { error: '看不懂這個影片網址' });
  try {
    const { comments, truncated } = await fetchComments(id, key);
    send(res, 200, { videoId: id, comments, truncated });
  } catch (e) {
    send(res, e.status || 502, { error: e.status ? e.message : '讀取 YouTube 留言失敗' });
  }
}
