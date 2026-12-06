// 只用 Node 原生 res 方法，Vercel 與本機開發伺服器都能跑。
export function send(res, status, body, cache = 'no-store') {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', cache);
  res.end(JSON.stringify(body));
}

export function query(req) {
  return new URL(req.url, 'http://x').searchParams;
}

// 擋掉其他網站直接呼叫（瀏覽器會帶 Origin 或 Referer）
export function sameSiteOk(req, allowed = process.env.ALLOWED_ORIGINS || '') {
  const host = req.headers['x-forwarded-host'] || req.headers.host || '';
  const src = req.headers.origin || req.headers.referer || '';
  if (!src) return false;
  let o;
  try { o = new URL(src); } catch { return false; }
  if (o.host === host) return true;
  return allowed.split(',').map(s => s.trim()).filter(Boolean).includes(o.origin);
}
