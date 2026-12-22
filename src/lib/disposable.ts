import 'server-only';
// 拋棄式信箱清單，來源 github.com/disposable-email-domains/disposable-email-domains（CC0），2026-12-23 取得
import list from './disposable.json';
const all = new Set((list as string).split(' '));
// 子網域也算：a.mailinator.com 和 mailinator.com 一樣
export function disposable(email: string): boolean {
  // 全形字、國際化網域、結尾的點都先統一，才不會換個寫法就過
  let host = email.slice(email.lastIndexOf('@') + 1).normalize('NFKC').toLowerCase();
  try { host = new URL(`http://${host}`).hostname; } catch { return true; }
  const p = host.replace(/\.+$/, '').split('.');
  return p.some((_, i) => all.has(p.slice(i).join('.')));
}
