import { authed } from '@/lib/api';
import { createCampaign } from '@/lib/campaigns';
import { ApiError, body, json, limitKey } from '@/lib/http';
import { getUser } from '@/lib/session';
import { cleanCampaign } from '@/lib/validate';

export const POST = (req: Request) => authed(req, async ws => {
  const b = await body(req), input = cleanCampaign(b);
  // 畫面上顯示的帳號必須就是目前登入的帳號：別的分頁可能剛換過帳號
  if (b.as !== (await getUser())!.email) throw new ApiError(409, 'account');
  await limitKey('create', ws, 60, 3600);
  return json(await createCampaign(ws, input), 201);
});
