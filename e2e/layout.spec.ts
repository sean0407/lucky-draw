import { expect, test, type Page } from '@playwright/test';
import { fakeIp, fillPage, mailLink, newEmail, saved, source } from './login';
// 塞長資料，檢查：不橫向捲動、文字沒有被擠成直排、彈窗能捲到最下面的按鈕。截圖存到 test-results/shots 逐張看。
const LONG = 'Verylongunbrokenaccountname_1234567890_abcdefghij';
const long = Array.from({ length: 60 }, (_, i) => `${i % 3 ? '超長名字的參加者先生小姐' : LONG}${i}：${'這是一段很長的留言，'.repeat(12)}`).join('\n');
async function check(page: Page, name: string) {
  await page.waitForFunction(() => document.readyState === 'complete' && document.styleSheets.length > 0); // 樣式載入前量到的尺寸不準
  await page.waitForTimeout(400); // 等淡入和換頁動畫結束，截圖才看得清楚
  const r = await page.evaluate(() => {
    const vis = (e: Element) => (e as HTMLElement).checkVisibility({ visibilityProperty: true });
    const root = document.querySelector('dialog[open]') ?? document.documentElement;
    const over = root.scrollWidth > root.clientWidth || document.documentElement.scrollWidth > innerWidth;
    const squeezed = [...root.querySelectorAll('p,b,h1,h2,h3,label,button,a,summary,small,dt,dd,li,span')].filter(e => { if (!vis(e) || [...e.children].length) return false; const s = (e.textContent ?? '').trim(), b = e.getBoundingClientRect(); return s.length > 3 && b.width > 0 && b.width < 40 && b.height > 60; }).map(e => e.textContent);
    const small = [...root.querySelectorAll('button,.btn,input:not([hidden]),select')].filter(e => vis(e) && e.getBoundingClientRect().height < 24).map(e => e.outerHTML.slice(0, 80));
    const clipped = [...root.querySelectorAll('button,.btn')].filter(e => vis(e) && e.scrollWidth > e.clientWidth + 1).map(e => e.textContent);
    // 靠右排列的按鈕會從左邊超出去，頁面不會出現橫向捲軸，要另外量
    const box = root.getBoundingClientRect(), outside = [...root.querySelectorAll('button,.btn,input:not([hidden]),select')].filter(e => { const b = e.getBoundingClientRect(); return vis(e) && !e.closest('[aria-hidden=true]') && b.width > 1 && (b.left < Math.max(0, box.left) + 4 || b.right > Math.min(innerWidth, box.right) - 4); }).map(e => e.textContent || e.id);
    // 底部票根：文字不能被按鈕擠成很多行
    const bar = root.querySelector('.bar p b'); if (bar && bar.getBoundingClientRect().height > 80) squeezed.push(bar.textContent);
    // 有內容的文字欄位至少要看得到幾個字
    for (const e of root.querySelectorAll<HTMLInputElement>('input[type=text],input[type=url]')) if (vis(e) && !e.closest('[aria-hidden=true]') && e.value && e.getBoundingClientRect().width < 130) squeezed.push('欄位 ' + e.value.slice(0, 12));
    return { over, squeezed, small, clipped, outside };
  });
  await page.screenshot({ path: `test-results/shots/${name}.png`, fullPage: !(await page.locator('dialog[open]').count()) });
  expect.soft(r, name).toEqual({ over: false, squeezed: [], small: [], clipped: [], outside: [] });
}
for (const lang of ['zh-TW', 'en']) for (const [w, h] of [[320, 568], [375, 812], [1280, 800]]) test(`版面 ${lang} ${w}`, async ({ page, browser }) => {
  const en = lang === 'en', id = `${lang}-${w}`;
  await fakeIp(page); await page.setViewportSize({ width: w, height: h });
  await page.goto(`/${lang}`); await page.locator('.social > summary').click(); await check(page, `${id}-1-home`);
  if (en) { await page.locator('#raw').fill('Alexandra Montgomery-Smith\n' + Array.from({ length: 30 }, (_, i) => `Benjamin ${i}`).join('\n')); } else await page.locator('#raw').fill(Array.from({ length: 30 }, (_, i) => `歐陽小明${i}`).join('\n'));
  for (const [i, k] of ['wheel', 'slot', 'scratch'].entries()) { await page.locator('.plays button').nth(i + 1).click(); await page.locator('.bar .go').click(); await page.waitForTimeout(700); await check(page, `${id}-30-${k}`); await page.keyboard.press('Escape'); await page.locator('.stage footer').waitFor(); if (!i) { await page.waitForTimeout(500); await check(page, `${id}-31-confetti`); } await page.locator('.stage header button').last().click(); }
  await page.locator('.plays button').first().click();
  await page.locator('#raw').fill(long);
  for (let i = 0; i < 4; i++) { await page.getByRole('button', { name: en ? 'Add a prize' : '增加獎項' }).click(); await page.locator(`#p${i}`).fill('非常長的獎項名稱 Premium Wireless Noise Cancelling Headphones ' + (i === 1 ? LONG + LONG.slice(0, 5) : i)); }
  await page.locator('#q1').fill('20'); if (w > 860) await page.locator('.tix').evaluate(e => e.scrollIntoView()); if (w > 860) await expect(page.locator('.bar .go')).toBeInViewport({ ratio: 1 }); // 獎項再多，開獎按鈕都看得到
  await page.locator('details.rules summary').click(); await page.locator('#minTags').fill('1'); await page.locator('#minTags').fill('0');
  await page.locator('details.fold > summary').first().click(); await check(page, `${id}-2-filled`); await page.getByRole('button', { name: en ? 'Make tickets' : '變成票' }).click(); await page.waitForTimeout(700); await check(page, `${id}-34-pile`);
  await page.locator('.bar .go').click(); await page.waitForTimeout(500); await check(page, `${id}-3-reel`);
  await page.keyboard.press('Escape'); await page.waitForTimeout(500); await check(page, `${id}-4-result`);
  const last = page.locator('.stage footer .btn').last(); await last.scrollIntoViewIfNeeded(); await expect(last).toBeInViewport();
  await page.locator('.stage header button').last().click();
  await check(page, `${id}-35-last`); await source(page, 1); await check(page, `${id}-36-open`); await source(page, 0); await page.getByRole('button', { name: en ? 'Create a public draw' : '建立公開抽獎' }).click();
  const email = newEmail().replace('@', '.a.very.long.email.address.for.layout@');
  await page.locator('#email').fill(email); await check(page, `${id}-11-login`); await page.locator('.login form .go').click(); await page.locator('.login [role=status]').waitFor(); await check(page, `${id}-12-sent`);
  await page.goto(await mailLink(email)); await page.locator('.login b').waitFor(); await check(page, `${id}-13-verify`); await page.locator('.login .go').click(); await page.locator('.modal[open]').waitFor(); await check(page, `${id}-15-upload`); await page.locator('.modal .go').click(); await page.locator('.share').waitFor(); await page.locator('#p4').fill('第五個獎'); await page.locator('#title').fill('超長活動名稱週年慶感謝祭 ' + LONG.slice(0, 40)); await page.locator('#org').fill(LONG + LONG.slice(0, 20)); await check(page, `${id}-5-draft`);
  await page.locator('.social > summary').click(); await page.locator('.dc summary').click(); await page.locator('.dc > .btn').click(); await page.locator('.dc .batches').waitFor(); await page.locator('#dl').fill('https://discord.com/channels/100/110/111'); await page.locator('#dl ~ .btn').click(); await page.locator('.dc fieldset').waitFor(); await check(page, `${id}-23-discord`);
  await page.locator('.dc [type=radio]').last().check(); await page.locator('.dc .main').click(); await check(page, `${id}-24-discord-range`); await page.locator('.dc summary').click();
  // 報名頁
  await saved(page); await source(page, 0); await check(page, `${id}-37-page-empty`); await fillPage(page, 90); await page.locator('#pi').fill('這是活動介紹，'.repeat(20) + LONG); await page.locator('#pm').fill('a.very.long.contact.address.for.layout@brand-example.test');
  const add = (x: string) => page.locator('#entry-page').getByRole('button', { name: x, exact: true }).click();
  for (let i = 0; i < 5; i++) { await add(en ? 'Add a question' : '增加問題'); await page.locator('.ask input[type=text]').nth(i).fill(i ? `很長的問題名稱請填寫你的出貨地區 ${i}` : LONG); }
  await page.locator('.grow-box .sw').click(); for (let i = 0; i < 4; i++) { await add(en ? 'Add a link' : '增加連結'); await page.locator('.linkrow input').nth(i * 2).fill('很長的連結名稱官方網站 ' + i); await page.locator('.linkrow input').nth(i * 2 + 1).fill('https://example.com/a/very/long/path/' + LONG); }
  await page.locator('#entry-page .fold summary').click(); await check(page, `${id}-38-page-filled`);
  for (let i = 1; i < 4; i++) { await page.locator('.tabs button').nth(i).click(); await check(page, `${id}-39-stage-${i}`); } await page.locator('.tabs button').first().click();
  await page.locator('.bar .go').click(); await page.locator('.qr').waitFor();
  const entry = (await page.locator('.qr code').textContent())!, g = await browser.newPage(); await fakeIp(g); await g.setViewportSize({ width: w, height: h });
  await g.goto(entry); await check(g, `${id}-16-entry`); await g.locator('#n').fill(LONG); await g.locator('#m').fill('b' + email); await g.locator('.signup .check input').check(); await g.locator('.signup .go').click(); await g.locator('.ticket').waitFor(); await check(g, `${id}-17-ticket`);
  await page.locator('.signups > summary').click(); await page.locator('.signups .btn').first().click(); await page.locator('.entries', { hasText: 'b' + email }).waitFor(); await check(page, `${id}-18-page-settings`);
  await page.locator('.effect > summary').click(); await page.locator('.stats table').first().waitFor(); await check(page, `${id}-32-stats`);
  await page.locator('.signups .entries .btn').first().click(); await check(page, `${id}-19-remove`); await page.locator('.modal[open] .btn').first().click();
  await page.locator('.tix').getByRole('button', { name: en ? 'Lock list and draw' : '鎖定名單並開獎' }).click(); await check(page, `${id}-6-confirm`);
  await page.locator('.modal[open] .go').click(); await page.locator('.waiting').waitFor(); await check(page, `${id}-7-waiting`);
  await page.locator('.stage').waitFor({ timeout: 45000 }); await page.keyboard.press('Escape'); await page.locator('.stage footer').waitFor(); await page.locator('.stage header button').last().click(); if (w === 1280) { const d: any[] = []; page.on('download', x => d.push(x)); await page.locator('.card .btn', { hasText: en ? 'Download winner image' : '下載得獎圖片' }).click(); await expect.poll(() => d.length).toBeGreaterThan(1); for (const [i, x] of d.entries()) await x.saveAs(`test-results/shots/${id}-card-${i + 1}.png`); } await page.locator('.winners .link').last().click(); await page.locator('#rn').fill(LONG + LONG); await check(page, `${id}-8-locked`); await page.locator('.account .btn.quiet').click(); await check(page, `${id}-21-delete`); await page.keyboard.press('Escape');
  // 換人後的目前得獎名單
  await page.locator('.winners .link').nth(1).click(); await page.locator('#rn').fill(''); await page.locator('form .btn').last().click(); await page.locator('.waiting').waitFor(); await page.locator('.stage').waitFor({ timeout: 45000 }); await page.keyboard.press('Escape'); await page.locator('.stage footer').waitFor(); await page.locator('.stage header button').last().click(); await page.locator('.card.final').waitFor(); await check(page, `${id}-24-final`);
  await page.goto((await page.locator('.share a').getAttribute('href'))!); await page.locator('.verdict.good').nth(1).waitFor(); await page.locator('details.fold summary').first().click(); await check(page, `${id}-9-public`);
  await g.goto(entry); await g.evaluate(() => localStorage.clear()); await g.reload(); await check(g, `${id}-20-closed`); await g.close();
  await page.goto(`/${lang}/campaigns`); await page.locator('.camps').waitFor(); await check(page, `${id}-14-dashboard`); await page.locator('.brand summary').click(); await page.locator('#bc').fill('#ffe94a'); await page.locator('.brand .btn').first().click(); await page.locator('.brand .btn.quiet').waitFor(); await check(page, `${id}-33-brand`); await page.locator('.account .btn').last().click(); await check(page, `${id}-22-account`);
  for (const x of ['privacy', 'guide/fair-draw', 'guide/social-comments', 'guide/giveaway-rules', 'guide/live-draw', 'kit', 'nope']) { await page.goto(`/${lang}/${x}`); await check(page, `${id}-10-${x.replace('/', '-')}`); }
});
