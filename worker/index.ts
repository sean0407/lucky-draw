// Cloudflare 的進入點。整個程式放在一個 Durable Object 裡執行：
// 1. 開獎要驗證 BLS 簽章，超過一般 Worker 免費方案每次 10 毫秒的運算時間。
// 2. 資料庫連線可以在同一個物件的不同請求之間共用，一般 Worker 不行。
// 3. 可以指定放在亞洲，靠近新加坡的資料庫。
import { DurableObject } from 'cloudflare:workers';
// @ts-ignore 建置後才會產生
import app from '../.open-next/worker.js';

type Env = { APP: DurableObjectNamespace; CRON_SECRET?: string; TEST_IP?: string; DEPLOYED?: string };
export class App extends DurableObject<Env> {
  fetch(req: Request): Promise<Response> { return app.fetch(req, this.env, this.ctx); }
}
// 只用一個物件：免費額度剛好夠一個物件整天在線
const stub = (env: Env) => env.APP.get(env.APP.idFromName('main'), { locationHint: 'apac-se' as DurableObjectLocationHint });

export default {
  fetch(req, env) {
    // 訪客自己送的來源位址一律不採用，只用 Cloudflare 給的
    const h = new Headers(req.headers), ip = req.headers.get('cf-connecting-ip');
    if (env.DEPLOYED || env.TEST_IP !== '1') { // 正式環境就算誤設 TEST_IP 也不採用
      h.delete('x-real-ip'); if (ip) h.set('x-real-ip', ip); }
    for (const k of ['x-forwarded-for', 'x-forwarded-host']) h.delete(k);
    return stub(env).fetch(new Request(req, { headers: h, redirect: 'manual' }));
  },
  async scheduled(_, env) {
    const r = await stub(env).fetch('https://internal/api/cron', { headers: { authorization: `Bearer ${env.CRON_SECRET ?? ''}` } });
    if (!r.ok) throw new Error(`cron ${r.status} ${await r.text()}`);
  },
} satisfies ExportedHandler<Env>;
