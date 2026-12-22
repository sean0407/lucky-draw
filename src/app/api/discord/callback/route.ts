import { appUrl } from '@/lib/auth';
import { route } from '@/lib/api';
import { COOKIE, finishConnect, readState } from '@/lib/discord';
import { limitKey } from '@/lib/http';
import { logErr } from '@/lib/log';
import { getWorkspace } from '@/lib/session';

// Discord 授權後回到這裡；結果用網址參數告訴畫面
export const GET = (req: Request) => route(async () => {
  const q = new URL(req.url).searchParams, ws = await getWorkspace(), jar = (req.headers.get('cookie') ?? '').match(new RegExp(`(?:^|;\\s*)${COOKIE}=([^;]+)`))?.[1];
  const s = readState(jar, q.get('state'), ws), code = q.get('code'), guild = q.get('guild_id');
  let state = 'fail';
  if (s.ok && ws) {
    await limitKey('discord-connect', ws, 10);
    if (q.get('error')) state = 'cancel';
    else if (code && guild) state = await finishConnect(ws, code, guild).catch(e => { logErr('discord connect', e); return 'fail'; });
  }
  const to = new URL(s.next || '/', appUrl()); to.searchParams.set('discord', state);
  return new Response(null, { status: 303, headers: { Location: to.href, 'Cache-Control': 'no-store', 'Set-Cookie': `${COOKIE}=; Path=/api/discord; Max-Age=0; HttpOnly; SameSite=Lax` } });
});
