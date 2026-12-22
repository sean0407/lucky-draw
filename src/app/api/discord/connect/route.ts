import { authed } from '@/lib/api';
import { appUrl } from '@/lib/auth';
import { COOKIE, startConnect } from '@/lib/discord';
import { body, json, limitKey } from '@/lib/http';

export const POST = (req: Request) => authed(req, async ws => {
  const b = await body(req, 1000);
  await limitKey('discord-connect', ws, 10);
  const { url, cookie } = startConnect(ws, b?.next);
  return json({ url }, 200, { 'Set-Cookie': `${COOKIE}=${cookie}; Path=/api/discord; Max-Age=600; HttpOnly; SameSite=Lax${appUrl().startsWith('https:') ? '; Secure' : ''}` });
});
