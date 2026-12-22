import 'server-only';
import { campaignsEnabled } from './db';
import { ApiError, handle, sameSite } from './http';
import { getWorkspace } from './session';
import { InvalidInput } from './validate';

export const route = (fn: () => Promise<Response>) => handle(async () => {
  if (!campaignsEnabled()) throw new ApiError(503, 'disabled');
  try { return await fn(); } catch (e) { if (e instanceof InvalidInput) throw new ApiError(400, e.message); throw e; }
});
// 需要登入的 API：只拿得到自己的工作區代碼
export const authed = (req: Request, fn: (ws: string) => Promise<Response>) => route(async () => {
  if (req.method !== 'GET' && !sameSite(req)) throw new ApiError(403, 'origin');
  const ws = await getWorkspace();
  if (!ws) throw new ApiError(401, 'login');
  return fn(ws);
});
