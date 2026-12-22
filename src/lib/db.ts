import 'server-only';
import postgres from 'postgres';

const g = globalThis as unknown as { __sql?: postgres.Sql };
export const hasDb = () => Boolean(process.env.DATABASE_URL);
export const campaignsEnabled = () => hasDb() && process.env.CAMPAIGNS_ENABLED === '1';
export function db(): postgres.Sql {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL missing');
  // prepare: false 才能走 Supabase 的 transaction pooler
  return (g.__sql ??= postgres(process.env.DATABASE_URL, { max: 5, idle_timeout: 20, prepare: false, onnotice: () => {} }));
}
