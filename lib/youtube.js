// YouTube 留言讀取：解析影片網址、分頁抓取 commentThreads。
const ID = /^[A-Za-z0-9_-]{11}$/;

export function parseVideoId(input) {
  const s = String(input ?? '').trim();
  if (ID.test(s)) return s;
  let u;
  try { u = new URL(s.startsWith('http') ? s : 'https://' + s); } catch { return null; }
  const host = u.hostname.replace(/^(www|m|music)\./, '');
  let id = null;
  if (host === 'youtu.be') id = u.pathname.split('/')[1];
  else if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
    if (u.pathname === '/watch') id = u.searchParams.get('v');
    else {
      const m = u.pathname.match(/^\/(shorts|live|embed|v)\/([^/?#]+)/);
      if (m) id = m[2];
    }
  }
  return id && ID.test(id) ? id : null;
}

export const MAX_PAGES = 50; // 每頁 100 則，最多 5,000 則；每頁花 1 單位配額

// fetchImpl 可注入，方便測試
// deadlineMs 要小於 Vercel 函式時限（60 秒），時間不夠就停下並回傳已抓到的部分
export async function fetchComments(videoId, key, { fetchImpl = fetch, maxPages = MAX_PAGES, deadlineMs = 45000, now = Date.now } = {}) {
  const out = [], end = now() + deadlineMs;
  let pageToken = '', pages = 0, truncated = false;
  do {
    const q = new URLSearchParams({ part: 'snippet', videoId, maxResults: '100', textFormat: 'plainText', order: 'time', key });
    if (pageToken) q.set('pageToken', pageToken);
    const r = await fetchImpl('https://www.googleapis.com/youtube/v3/commentThreads?' + q, { signal: AbortSignal.timeout(8000) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) {
      const reason = j?.error?.errors?.[0]?.reason || '';
      const e = new Error(reason === 'commentsDisabled' ? '這支影片關閉了留言' : reason === 'videoNotFound' ? '找不到這支影片' : reason === 'quotaExceeded' ? 'YouTube API 今日配額已用完' : 'YouTube API 錯誤');
      e.status = reason === 'quotaExceeded' ? 429 : r.status === 404 ? 404 : r.status === 403 ? 403 : 502;
      throw e;
    }
    for (const it of j.items || []) {
      const s = it.snippet?.topLevelComment?.snippet || {};
      out.push({ id: s.authorChannelId?.value || '', name: s.authorDisplayName || '', text: [...String(s.textOriginal ?? s.textDisplay ?? '')].slice(0, 1000).join(''), time: s.publishedAt || '' });
    }
    pageToken = j.nextPageToken || '';
    pages++;
    if (pageToken && (pages >= maxPages || end - now() < 9000)) { truncated = true; break; }
  } while (pageToken);
  return { comments: out, truncated };
}
