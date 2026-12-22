// Cloudflare 的進入點。整個程式放在一個 Durable Object 裡執行：
// 1. 開獎要驗證 BLS 簽章，超過一般 Worker 免費方案每次 10 毫秒的運算時間。
// 2. 資料庫連線可以在同一個物件的不同請求之間共用，一般 Worker 不行。
// 3. 可以指定放在亞洲，靠近新加坡的資料庫。
import { DurableObject } from 'cloudflare:workers';
// @ts-ignore 建置後才會產生
import app from '../.open-next/worker.js';

import { trusted } from './headers';

type Env = { APP: DurableObjectNamespace; CRON_SECRET?: string; TEST_IP?: string; DEPLOYED?: string };
export class App extends DurableObject<Env> {
  async fetch(req: Request): Promise<Response> {
    try { return await app.fetch(req, this.env, this.ctx); }
    catch (e) { console.error('worker', (e as Error)?.name); return Response.json({ error: 'server' }, { status: 500 }); } // 錯誤內容可能帶個資，只記種類
  }
}
// 只用一個物件：免費額度剛好夠一個物件整天在線
const stub = (env: Env) => env.APP.get(env.APP.idFromName('main'), { locationHint: 'apac-se' as DurableObjectLocationHint });

export default {
  fetch(req, env) {
    return stub(env).fetch(new Request(req, { headers: trusted(req, env), redirect: 'manual' }));
  },
  async scheduled(_, env) {
    const r = await stub(env).fetch('https://internal/api/cron', { headers: { authorization: `Bearer ${env.CRON_SECRET ?? ''}` } });
    if (!r.ok) throw new Error(`cron ${r.status} ${await r.text()}`);
  },
} satisfies ExportedHandler<Env>;
