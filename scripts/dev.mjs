// 本機開發伺服器：public/ 靜態檔 + api/*.js 函式，行為對齊 Vercel。
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { join, extname, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const pub = join(root, 'public');
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png' };
const port = Number(process.env.PORT || 5173);

http.createServer(async (req, res) => {
  const path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  const api = path.match(/^\/api\/([a-z0-9-]+)$/);
  if (api) {
    try {
      const mod = await import(join(root, 'api', api[1] + '.js'));
      return await mod.default(req, res);
    } catch (e) {
      if (e.code === 'ERR_MODULE_NOT_FOUND') { res.statusCode = 404; return res.end('not found'); }
      console.error(e); res.statusCode = 500; return res.end('error');
    }
  }
  let file = normalize(join(pub, path.endsWith('/') ? path + 'index.html' : path));
  if (!file.startsWith(pub)) { res.statusCode = 403; return res.end(); }
  try {
    let body;
    try { body = await readFile(file); } catch { file += '.html'; body = await readFile(file); }
    res.setHeader('Content-Type', types[extname(file)] || 'application/octet-stream');
    res.end(body);
  } catch { res.statusCode = 404; res.end('not found'); }
}).listen(port, () => console.log(`http://localhost:${port}`));
