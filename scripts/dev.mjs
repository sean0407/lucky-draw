// 本機開發伺服器：public/ 靜態檔 + api/*.js 函式，行為對齊 Vercel（含 vercel.json 的標頭）。
import http from 'node:http';
import { readFile, realpath } from 'node:fs/promises';
import { join, extname, resolve, relative, isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const pub = resolve(root, 'public');
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png' };
const port = Number(process.env.PORT || 5173);
const headers = JSON.parse(await readFile(join(root, 'vercel.json'), 'utf8')).headers?.flatMap(h => h.headers) || [];

// 只允許 public/ 底下的檔案
export function safePath(urlPath) {
  const file = resolve(pub, '.' + urlPath);
  const rel = relative(pub, file);
  return rel.startsWith('..') || isAbsolute(rel) ? null : file;
}

async function handle(req, res) {
  for (const h of headers) res.setHeader(h.key, h.value);
  let path;
  try { path = decodeURIComponent(new URL(req.url, 'http://x').pathname); } catch { res.statusCode = 400; return res.end('bad request'); }
  const api = path.match(/^\/api\/([a-z0-9-]+)$/);
  if (api) {
    let mod;
    try { mod = await import(join(root, 'api', api[1] + '.js')); } catch { res.statusCode = 404; return res.end('not found'); }
    return mod.default(req, res);
  }
  const base = safePath(path.endsWith('/') ? path + 'index.html' : path);
  if (!base) { res.statusCode = 403; return res.end(); }
  for (const file of [base, base + '.html']) {
    try {
      const real = await realpath(file); // 符號連結指到 public/ 外面就不讀
      if (!safePath('/' + relative(await realpath(pub), real))) continue;
      const body = await readFile(real);
      res.setHeader('Content-Type', types[extname(file)] || 'application/octet-stream');
      return res.end(body);
    } catch {}
  }
  res.statusCode = 404; res.end('not found');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  http.createServer((req, res) => handle(req, res).catch(e => { console.error(e); if (!res.headersSent) res.statusCode = 500; res.end('error'); }))
    .listen(port, '127.0.0.1', () => console.log(`http://localhost:${port}`));
}
