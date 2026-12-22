import 'server-only';
import { headers } from 'next/headers';
import { cache } from 'react';
import { auth } from './auth';
import { campaignsEnabled } from './db';
import { logErr } from './log';
import { workspaceOf } from './workspace';

export const getUser = cache(async (): Promise<{ id: string; email: string } | null> => {
  if (!campaignsEnabled()) return null;
  const s = await auth().api.getSession({ headers: await headers() });
  return s ? { id: s.user.id, email: s.user.email } : null;
});
export const getWorkspace = cache(async () => { const u = await getUser(); return u ? workspaceOf(u.id) : null; });
// 頁首用：登入服務出問題時當作沒登入，不影響不用登入的功能
export const headerUser = async () => getUser().catch(e => { logErr('session', e); return null; });
