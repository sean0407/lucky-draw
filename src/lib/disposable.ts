import 'server-only';
// 拋棄式信箱清單，來源 github.com/disposable-email-domains/disposable-email-domains（CC0），2026-12-23 取得
import list from './disposable.json';
const all = new Set((list as string).split(' '));
// 子網域也算：a.mailinator.com 和 mailinator.com 一樣
export function disposable(email: string): boolean {
  const p = email.slice(email.lastIndexOf('@') + 1).toLowerCase().split('.');
  return p.some((_, i) => all.has(p.slice(i).join('.')));
}
