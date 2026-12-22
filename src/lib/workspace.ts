import 'server-only';
import { db } from './db';
export async function workspaceOf(userId: string): Promise<string> {
  const sql = db();
  await sql`insert into workspaces (owner_id) values (${userId}) on conflict (owner_id) do nothing`;
  return (await sql`select id from workspaces where owner_id = ${userId}`)[0].id;
}
