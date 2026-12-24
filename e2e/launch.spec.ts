import { expect, test, type Page } from '@playwright/test';
import sharp from 'sharp';
import { fakeIp, fillPage, finishLogin, saved } from './login';

const watch = (page: Page) => { const bad: string[] = []; page.on('pageerror', e => bad.push(e.message)); page.on('console', m => { if (m.type() === 'error') bad.push(m.text()); }); return bad; };

test('四種開獎動畫都會演到得獎者，結果和名單一致', async ({ page }) => {
  const bad = watch(page); await page.goto('/zh-TW'); await page.getByLabel('貼上名單').fill('王小明\n陳大文\nAlexandra Montgomery\n林美麗');
  for (const [name, sel] of [['名條', '.reelbox > .window'], ['轉盤', '.wheel svg'], ['拉霸', '.reelbox .window'], ['刮刮樂', '.scratch canvas']]) {
    await page.getByRole('button', { name, exact: true }).click(); await expect(page.getByRole('button', { name, exact: true })).toHaveAttribute('aria-pressed', 'true');
    await page.getByRole('button', { name: '撕票開獎' }).click(); await expect(page.locator(sel).first()).toBeVisible();
    if (name === '刮刮樂') { // 用滑鼠真的刮開
      const b = (await page.locator('.scratch canvas').boundingBox())!;
      await page.mouse.move(b.x + 5, b.y + 20); await page.mouse.down();
      for (let y = 20; y < b.height; y += 28) { await page.mouse.move(b.x + 5, b.y + y, { steps: 3 }); await page.mouse.move(b.x + b.width - 5, b.y + y, { steps: 14 }); }
      await page.mouse.up();
    }
    await expect(page.getByRole('button', { name: '再抽一次' })).toBeVisible({ timeout: 12000 });
    expect(['王小明', '陳大文', 'Alexandra Montgomery', '林美麗']).toContain(await page.locator('.board li').textContent());
    await page.getByRole('button', { name: '關閉' }).click();
  }
  // 選擇會記住；不用滑鼠也能刮開
  await page.reload(); await expect(page.getByRole('button', { name: '刮刮樂' })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: '撕票開獎' }).click(); await page.getByRole('button', { name: '直接刮開' }).press('Enter'); await expect(page.getByRole('button', { name: '再抽一次' })).toBeVisible({ timeout: 8000 });
  expect(bad).toEqual([]);
});

test('減少動態效果：直接顯示結果，沒有動畫和彩帶', async ({ browser }) => {
  const page = await browser.newPage({ reducedMotion: 'reduce', locale: 'zh-TW' }); await page.goto('/zh-TW'); await page.getByLabel('貼上名單').fill('甲\n乙');
  await page.getByRole('button', { name: '撕票開獎' }).click(); await expect(page.getByRole('button', { name: '再抽一次' })).toBeVisible({ timeout: 1500 }); await expect(page.locator('.confetti')).toHaveCount(0); await page.close();
});

test('品牌、邀請加碼、來源統計、通知得獎者', async ({ page, browser }) => {
  const bad = watch(page);
  await page.goto('/zh-TW/login'); await finishLogin(page);
  await page.getByText('品牌外觀').click(); await page.getByLabel('品牌顏色').fill('#0a7d5a'); await page.getByRole('button', { name: '套用顏色' }).click(); await expect(page.getByRole('button', { name: '恢復預設' })).toBeVisible();
  await page.locator('.brand input[type=file]').setInputFiles({ name: 'logo.png', mimeType: 'image/png', buffer: await sharp({ create: { width: 400, height: 120, channels: 4, background: '#0a7d5a' } }).png().toBuffer() }); await expect(page.getByAltText('目前的標誌')).toBeVisible();
  await page.getByRole('button', { name: '新增抽獎' }).click(); await page.getByLabel('活動名稱').fill('秋季回饋'); await page.getByLabel('主辦單位', { exact: true }).fill('綠意選物'); await page.locator('#p0').fill('購物金'); await fillPage(page); await saved(page);
  await page.getByRole('button', { name: '邀請朋友多一次機會' }).click(); await expect(page.getByText('Facebook 規定，在粉絲專頁')).toBeVisible(); await page.locator('#pv').fill('2');
  await page.getByRole('button', { name: '增加連結' }).click(); await page.getByRole('textbox', { name: '連結 1 名稱', exact: true }).fill('逛逛官網'); await page.getByRole('textbox', { name: '連結 1 網址', exact: true }).fill('https://example.com/shop');
  await page.getByText('看完整辦法').click(); await expect(page.locator('#entry-page .pre')).toContainText('每人最多 2 次'); await page.locator('.bar .go').click(); await page.locator('.qr').waitFor();
  const entry = (await page.locator('.qr code').textContent())!;
  const join = async (url: string, i: number, lost = false) => {
    const ctx = await browser.newContext({ locale: 'zh-TW', timezoneId: 'Asia/Taipei' }), g = await ctx.newPage(), b = watch(g); await fakeIp(g); await g.goto(url); await expect(g.locator('.brandmark')).toBeVisible();
    await g.getByLabel('姓名').fill('報名者' + i); await g.getByLabel('Email').fill(`join${i}@mail.test`); await g.locator('.signup .check input').check(); if (lost) { await g.route(/\/api\/e\/[a-z0-9]{10}$/, async r => { expect((await r.fetch()).status()).toBe(201); await r.abort(); }, { times: 1 }); await g.locator('.signup .go').click(); await expect(g.locator('.signup [role=alert]')).not.toHaveText(''); b.length = 0; } // 報名成功但沒收到回應，再送一次要拿到編號
    await g.locator('.signup .go').click(); await g.locator('.ticket').waitFor(); return { ctx, g, b };
  };
  const a = await join(entry + '?s=line', 1), share = (await a.g.locator('.invite code').textContent())!; expect(share).toContain('?r=');
  await a.ctx.route('https://example.com/**', r => r.fulfill({ body: 'ok' })); const hit = a.g.waitForResponse(r => r.url().endsWith('/hit')); await a.g.getByRole('link', { name: '逛逛官網' }).click(); expect((await hit).status()).toBe(200);
  const b = await join(share, 2, true); expect([...a.b, ...b.b]).toEqual([]); await b.ctx.close();
  await page.getByText(/^報名名單 \d+ 人/).click(); await page.getByRole('button', { name: '更新名單' }).click(); await expect(page.getByText('邀請了 1 人')).toBeVisible();
  await page.getByText('活動成效').click(); await expect(page.locator('.stats')).toContainText('LINE'); await expect(page.locator('.stats')).toContainText('朋友邀請'); await expect(page.locator('.stats table').last()).toContainText('逛逛官網1'); await expect(page.locator('.nums dd')).toHaveText(['2', '2', '100%']);
  // 開獎，通知得獎者，記錄進度
  await page.getByRole('button', { name: '鎖定名單並開獎' }).click(); await page.getByRole('button', { name: '鎖定並開獎', exact: true }).click(); await page.locator('.stage').waitFor({ timeout: 45000 }); expect(await page.locator('.stage').evaluate(e => getComputedStyle(e).getPropertyValue('--stage'))).toMatch(/^#0\w{5}$/); await expect(page.locator('.stage .who img')).toBeVisible();
  await page.keyboard.press('Escape'); await page.locator('.stage footer').waitFor(); await page.getByRole('button', { name: '關閉' }).click();
  const box = page.locator('.notify'), mail = (await box.getByRole('link', { name: /寫信/ }).getAttribute('href'))!; expect(mail).toMatch(/^mailto:join[12]%40mail\.test\?/); expect(decodeURIComponent(mail)).toContain('秋季回饋');
  await expect(box.locator('.post')).not.toContainText('報名者'); await expect(box.locator('.post')).toContainText('/v/');
  const put = page.waitForResponse(r => r.url().endsWith('/winner')); await box.getByLabel(/兌獎進度/).selectOption('sent'); expect((await put).status()).toBe(200); await page.reload(); await expect(page.locator('.notify').getByText('1 位已寄出獎品')).toBeVisible();
  const pub = await a.ctx.newPage(); await pub.goto((await page.locator('.share a').getAttribute('href'))!); await expect(pub.getByText('驗算通過')).toBeVisible({ timeout: 20000 }); await expect(pub.locator('.brandmark')).toBeVisible(); await expect(pub.getByText('邀請加碼')).toBeVisible();
  await pub.getByLabel('得獎者名稱').fill('別人'); await expect(pub.getByText('指紋對不上')).toBeVisible();
  expect(bad).toEqual([]); await a.ctx.close();
});

test('搜尋引擎與分享：每個公開頁都有自己的標題、描述、標準網址；私人頁不收錄', async ({ request, page }) => {
  const map = await (await request.get('/sitemap.xml')).text(), urls = [...map.matchAll(/<loc>([^<]+)/g)].map(x => new URL(x[1]).pathname); expect(urls).toHaveLength(12); expect(urls).toContain('/zh-TW/guide/fair-draw'); await page.goto('/zh-TW'); await expect(page.getByText('免費使用，不用登入就能抽')).toBeVisible();
  const robots = await (await request.get('/robots.txt')).text(); expect(robots).toContain('Disallow: /api/'); expect(robots).toContain('Sitemap: ');
  const seen = new Set<string>();
  for (const u of urls) {
    const r = await request.get(u); expect(r.status(), u).toBe(200); const html = await r.text(), one = (re: RegExp) => html.match(re)?.[1] ?? '';
    const title = one(/<title>([^<]+)/), desc = one(/name="description" content="([^"]+)/); for (const x of [title, desc]) { expect(x, u).not.toBe(''); expect(seen.has(x), x).toBe(false); seen.add(x); }
    expect(new URL(one(/rel="canonical" href="([^"]+)/)).pathname).toBe(u); expect(html.match(/<link[^>]+hrefLang="/g)).toHaveLength(3); expect(html.match(/<h1/g)).toHaveLength(1); expect(html).not.toContain('noindex');
    for (const [, x] of html.matchAll(/<script type="application\/ld\+json">(.*?)<\/script>/g)) JSON.parse(x);
  }
  for (const u of ['/zh-TW/login', '/zh-TW/nope']) expect(await (await request.get(u)).text(), u).toContain('noindex');
  await page.goto('/zh-TW'); const og = (await page.locator('meta[property="og:image"]').getAttribute('content'))!; const r = await request.get(new URL(og).pathname); expect(r.status()).toBe(200); expect(r.headers()['content-type']).toBe('image/png');
});
