import { authed } from '@/lib/api';
import { leave } from '@/lib/discord';
import { ApiError, body, json, limitKey } from '@/lib/http';
import { removeAccount } from '@/lib/retention';
import { getUser } from '@/lib/session';

export const DELETE = (req: Request) => authed(req, async ws => {
  const b = await body(req, 1000), u = (await getUser())!;
  await limitKey('account', ws, 5);
  // 必須輸入目前登入的 Email 才刪
  if (String(b?.email ?? '').trim().toLowerCase() !== u.email) throw new ApiError(400, 'account');
  // 帳號確定刪掉後，機器人才離開；反過來做，刪除失敗時連結就白白不見了
  await leave(await removeAccount(u.id, u.email));
  return json({ ok: true });
});
