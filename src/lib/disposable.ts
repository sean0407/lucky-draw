import 'server-only';
import { mailHost } from './validate';
// 拋棄式信箱清單，來源 github.com/disposable-email-domains/disposable-email-domains（CC0），2026-12-23 取得
import list from './disposable.json';
const all = new Set((list as string).split(' '));
// 子網域也算：a.mailinator.com 和 mailinator.com 一樣
export function disposable(email: string): boolean {
  let host: string; try { host = mailHost(email); } catch { return true; }
  const p = host.split('.');
  return p.some((_, i) => all.has(p.slice(i).join('.')));
}
