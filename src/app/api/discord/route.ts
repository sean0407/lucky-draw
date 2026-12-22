import { authed } from '@/lib/api';
import { disconnect, discordOn, listGuilds, look, posters, reactors } from '@/lib/discord';
import { ApiError, body, json, limitKey } from '@/lib/http';

export const maxDuration = 60;
export const GET = (req: Request) => authed(req, async ws => json({ on: discordOn(), guilds: discordOn() ? await listGuilds(ws) : [] }));
export const POST = (req: Request) => authed(req, async ws => {
  const b = await body(req, 3000);
  await limitKey('discord', ws, 60);
  if (b?.step === 'look') return json(await look(ws, b.link));
  if (b?.step === 'reactors') return json(await reactors(ws, b.link, b.emoji, b.cursor));
  if (b?.step === 'posters') return json(await posters(ws, b.link, b.from, b.to, b.cursor));
  throw new ApiError(400, 'invalid');
});
export const DELETE = (req: Request) => authed(req, async ws => {
  const b = await body(req, 1000);
  await disconnect(ws, b?.id);
  return json({ guilds: await listGuilds(ws) });
});
