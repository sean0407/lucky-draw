import { readFileSync } from 'node:fs';
import { expect, type Page } from '@playwright/test';
// 用本機信件檔裡的登入連結登入，不會真的寄信
export async function mailLink(email: string): Promise<string> {
  for (let i = 0; i < 40; i++) {
    try { const m = readFileSync('.data/mail.jsonl', 'utf8').trim().split('\n').map(x => JSON.parse(x)).filter(x => x.to === email).at(-1); if (m) return m.text.match(/http\S+/)[0]; } catch {}
    await new Promise(r => setTimeout(r, 100));
  }
  throw new Error('沒收到登入信 ' + email);
}
export const newEmail = () => `t${Date.now()}${Math.floor(Math.random() * 1e6)}@example.test`;
// 每個測試用不同來源，不會互相吃掉限流額度
export const fakeIp = (page: Page) => page.setExtraHTTPHeaders({ 'x-real-ip': `10.${[0, 0, 0].map(() => Math.floor(Math.random() * 255)).join('.')}` });
// 從登入頁開始，登入後停在原本要去的頁面
export async function finishLogin(page: Page, email = newEmail()) {
  await fakeIp(page);
  const en = page.url().includes('/en/');
  await page.locator('#email').fill(email); await page.locator('.login form .go').click();
  await expect(page.getByText(en ? 'We sent a sign-in link' : '登入連結已寄到')).toBeVisible();
  await page.goto(await mailLink(email)); await expect(page.locator('.login b')).toHaveText(email); expect(page.url()).not.toContain('token');
  await page.locator('.login .go').click(); await page.waitForURL(u => !u.pathname.includes('login'));
  return email;
}
