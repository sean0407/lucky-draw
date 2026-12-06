import { send } from '../lib/http.js';

// 前端需要的公開設定。不回傳任何金鑰。
export default function handler(req, res) {
  send(res, 200, {
    fbAppId: process.env.FB_APP_ID || '',
    graphVersion: process.env.GRAPH_VERSION || 'v23.0',
    youtube: Boolean(process.env.YT_API_KEY),
  });
}
