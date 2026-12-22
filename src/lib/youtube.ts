// YouTube 留言讀取：解析影片網址、分頁抓取 commentThreads。
const ID = /^[A-Za-z0-9_-]{11}$/;

export function parseVideoId(input: unknown): string | null {
  const s = String(input ?? '').trim();
  if (ID.test(s)) return s;
  let u: URL;
  try { u = new URL(/^https?:/.test(s) ? s : 'https://' + s); } catch { return null; }
  const host = u.hostname.replace(/^(www|m|music)\./, '');
  let id: string | null = null;
  if (host === 'youtu.be') id = u.pathname.split('/')[1];
  else if (host === 'youtube.com' || host === 'youtube-nocookie.com')
    id = u.pathname === '/watch' ? u.searchParams.get('v') : u.pathname.match(/^\/(?:shorts|live|embed|v)\/([^/?#]+)/)?.[1] ?? null;
  return id && ID.test(id) ? id : null;
}

export type YtCode = 'commentsDisabled' | 'videoNotFound' | 'quotaExceeded' | 'ytOff' | 'upstream';
export class YtError extends Error { constructor(public code: YtCode, public status: number) { super(code); } }
export type YtComment = { id: string; name: string; text: string; time: string };

export const MAX_PAGES = 50; // 每頁 100 則，最多 5,000 則；每頁花 1 單位配額

// deadlineMs 要小於 Vercel 函式時限（60 秒），時間不夠就停下並回傳已抓到的部分
export async function fetchComments(videoId: string, key: string, { fetchImpl = fetch as (u: string, i?: RequestInit) => Promise<Pick<Response, 'ok' | 'status' | 'json'>>, maxPages = MAX_PAGES, deadlineMs = 45000, now = Date.now } = {}) {
  const comments: YtComment[] = [], end = now() + deadlineMs;
  let pageToken = '', pages = 0, truncated = false;
  do {
    const q = new URLSearchParams({ part: 'snippet', videoId, maxResults: '100', textFormat: 'plainText', order: 'time', key });
    if (pageToken) q.set('pageToken', pageToken);
    const r = await fetchImpl('https://www.googleapis.com/youtube/v3/commentThreads?' + q, { signal: AbortSignal.timeout(8000) });
    const j: any = await r.json().catch(() => null);
    if (r.ok && !Array.isArray(j?.items)) throw new YtError('upstream', 502); // 回應壞掉時整個失敗，不能當成讀完了
    if (!r.ok) {
      const why = j?.error?.errors?.[0]?.reason;
      if (why === 'commentsDisabled') throw new YtError(why, 403);
      if (why === 'videoNotFound' || r.status === 404) throw new YtError('videoNotFound', 404);
      if (['quotaExceeded', 'dailyLimitExceeded', 'rateLimitExceeded'].includes(why)) throw new YtError('quotaExceeded', 429);
      if (['keyInvalid', 'accessNotConfigured', 'ipRefererBlocked', 'forbidden'].includes(why)) { console.error('youtube key', why); throw new YtError('ytOff', 503); }
      throw new YtError('upstream', 502);
    }
    for (const it of j.items || []) {
      const s = it.snippet?.topLevelComment?.snippet || {};
      comments.push({ id: s.authorChannelId?.value || '', name: s.authorDisplayName || s.authorChannelId?.value || '', text: String(s.textOriginal ?? s.textDisplay ?? ''), time: s.publishedAt || '' });
    }
    pageToken = j.nextPageToken || '';
    pages++;
    if (pageToken && (pages >= maxPages || end - now() < 9000)) { truncated = true; break; }
  } while (pageToken);
  return { comments, truncated };
}
