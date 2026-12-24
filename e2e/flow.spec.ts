import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { fillPage, finishLogin, saved, source } from './login';

const people = (n: number) => Array.from({ length: n }, (_, i) => `參加者${i}：我要抽`).join('\n');
const upload = (page: Page) => page.getByRole('dialog').getByRole('button', { name: '建立公開抽獎' }).click();
const watch = (page: Page) => { const bad: string[] = []; page.on('pageerror', e => bad.push(e.message)); page.on('console', m => { if (m.type() === 'error') bad.push(m.text()); }); return bad; };

test('依瀏覽器語言導向，切換語言會記住', async ({ page }) => {
  await page.goto('/'); await expect(page).toHaveURL(/\/zh-TW$/);
  await page.getByRole('link', { name: 'English' }).click(); await expect(page).toHaveURL(/\/en$/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Paste names, tear, draw');
  await page.goto('/privacy'); await expect(page).toHaveURL(/privacy$/);
  expect((await page.goto('/en/nope'))!.status()).toBe(404);
});

test('AC1：1 萬筆名單，貼上後一次點擊開獎，重新整理後名單還在', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const bad = watch(page), posts: string[] = [];
  page.on('request', r => { if (r.method() === 'POST') posts.push(r.url()); });
  await page.goto('/zh-TW');
  // 用真的貼上；Playwright 的 fill 對大量多行文字特別慢，不代表使用者的操作
  await page.evaluate(s => navigator.clipboard.writeText(s), people(10000) + '\n參加者1：再一次');
  await page.getByLabel('貼上名單').focus(); await page.keyboard.press('ControlOrMeta+V');
  await expect(page.locator('.bar').getByText('10,000 人可以抽')).toBeVisible();
  await page.getByRole('button', { name: '撕票開獎' }).click();
  await expect(page.getByRole('button', { name: '再抽一次' })).toBeVisible({ timeout: 15000 });
  await expect(page.locator('.board li')).toHaveText(/^參加者\d+$/);
  await page.getByRole('button', { name: '關閉' }).click();
  await page.reload();
  await expect(page.locator('.bar').getByText('10,000 人可以抽')).toBeVisible();
  expect(posts).toEqual([]); expect(bad).toEqual([]);
});

test('CSV、多獎項、條件、下載', async ({ page }) => {
  await page.goto('/zh-TW');
  await page.locator('input[type=file]').setInputFiles({ name: 'a.csv', mimeType: 'text/csv', buffer: Buffer.from('名稱,留言,時間\n=1+1,+1,2026-12-01 10:00\nB,"+1, 好",2026-12-01 11:00\nC,no,2026-12-01 11:00\nD,+1,2026-12-05 11:00') });
  await expect(page.getByText('4 人可以抽')).toBeVisible();
  await page.getByText('更多條件').click();
  await page.getByLabel('留言要包含').fill('+1'); await page.getByLabel('留言截止時間').fill('2026-12-02T00:00');
  await expect(page.getByText('2 人可以抽')).toBeVisible();
  await page.getByLabel('至少標註幾個人').fill('1'); await expect(page.getByText('Facebook 規定')).toBeVisible(); await page.getByLabel('至少標註幾個人').fill('');
  await page.getByRole('button', { name: '增加獎項' }).click();
  await page.getByRole('button', { name: '撕票開獎' }).click(); await page.getByRole('button', { name: '略過動畫' }).click();
  await expect(page.locator('.board li')).toHaveCount(2);
  const dl = page.waitForEvent('download'); await page.getByRole('button', { name: '下載 CSV' }).click();
  const text = (await (await dl).createReadStream().then(async s => { const a: Buffer[] = []; for await (const c of s) a.push(c as Buffer); return Buffer.concat(a); })).toString();
  expect(text).toContain(`"'=1+1"`);
});

test('公開抽獎：建立 → 鎖定 → 真實 drand 開獎 → 驗算 → 查詢 → 重抽 → 竄改被抓到', async ({ page, browser }) => {
  const bad = watch(page);
  await page.goto('/zh-TW');
  await page.getByLabel('貼上名單').fill(people(30));
  await page.getByRole('button', { name: '建立公開抽獎' }).click(); await finishLogin(page); await upload(page);
  await page.getByLabel('活動名稱').fill('週年慶抽獎'); await page.getByLabel('主辦單位', { exact: true }).fill('測試品牌');
  await saved(page);
  const link = await page.locator('.share code').textContent();
  // 沒有管理權限的訪客
  const guest = await browser.newContext({ locale: 'zh-TW' }), pub = await guest.newPage(), badPub = watch(pub);
  await pub.goto(link!); await expect(pub.getByRole('heading', { name: '還沒開獎' })).toBeVisible();
  const manage = page.url();
  await page.getByRole('button', { name: '鎖定名單並開獎' }).click(); await page.getByRole('button', { name: '鎖定並開獎', exact: true }).click();
  await expect(page.locator('.waiting')).toBeVisible({ timeout: 15000 }); // 鎖定時要向 drand 取得最新輪次，偶爾要好幾秒
  await expect(page.getByRole('button', { name: '關閉' })).toBeVisible({ timeout: 45000 });
  // 真的全螢幕，投影時看不到網址列
  await page.getByRole('button', { name: '全螢幕', exact: true }).click(); await expect(page.getByRole('button', { name: '離開全螢幕' })).toBeVisible(); await page.getByRole('button', { name: '離開全螢幕' }).click(); await expect(page.getByRole('button', { name: '全螢幕', exact: true })).toBeVisible();
  const [img] = await Promise.all([page.waitForEvent('download'), page.locator('.stage').getByRole('button', { name: '下載得獎圖片' }).click()]); expect(img.suggestedFilename()).toMatch(/^winners-\w+\.png$/); await img.saveAs('test-results/shots/card-one.png');
  await page.getByRole('button', { name: '關閉' }).click();
  await expect(pub.getByText('驗算通過')).toBeVisible({ timeout: 20000 }); // 提早打開的人不用重新整理
  expect(await pub.content()).not.toContain('參加者1');
  await pub.getByLabel('我有在名單裡嗎？').fill('參加者3'); await pub.getByRole('button', { name: '查詢' }).click(); await expect(pub.getByText(/^有，/)).toBeVisible();
  expect(badPub).toEqual([]);
  const g2 = await guest.newPage(); await g2.goto(manage); await expect(g2).toHaveURL(/login\?next=/);
  await finishLogin(g2); await expect(g2).toHaveURL(manage); await expect(g2.getByText('沒有管理權限')).toBeVisible(); // 登入了別的帳號也看不到
  // 重抽
  await page.getByRole('button', { name: /^換人 / }).first().click(); await expect(page.locator('.swap input:checked')).toHaveCount(1);
  await page.getByLabel('補充說明').fill('打 0912345678 沒接'); await page.getByRole('button', { name: '重抽 1 位遞補者' }).click(); await expect(page.getByText('請拿掉電話或 Email')).toBeVisible(); await page.getByLabel('補充說明').fill('三天未回覆'); await page.getByRole('button', { name: '重抽 1 位遞補者' }).click();
  // 還沒開出遞補者之前，公開頁不能說已經換掉
  // 開著的公開頁會自己發現重抽，不用重新整理
  await expect(page.locator('.waiting')).toBeVisible({ timeout: 15000 }); await pub.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); await expect(pub.getByText('等待遞補')).toBeVisible(); await expect(pub.locator('.winners s')).toHaveCount(0);
  await expect(page.getByRole('button', { name: '關閉' })).toBeVisible({ timeout: 45000 });
  await pub.reload(); await expect(pub.getByText('驗算通過')).toHaveCount(2); await expect(pub.getByText('已由第 2 次開獎遞補')).toBeVisible();
  // 匯出的是目前有效的完整名單，不是只有這一次抽到的
  await page.getByRole('button', { name: '關閉' }).click(); const fin = page.locator('.card.final'), out = await page.locator('.winners s').textContent(); await expect(fin.locator('dd span')).toHaveCount(1); await expect(fin).not.toContainText(out!);
  const [csv] = await Promise.all([page.waitForEvent('download'), fin.getByRole('button', { name: /CSV/ }).click()]), rows = readFileSync(await csv.path(), 'utf8'); expect(rows).toContain((await fin.locator('dd span').textContent())!); expect(rows).not.toContain(`"${out}"`);
  // 竄改公開資料：只換顯示的名稱，再換掉得獎者
  await pub.route('**/api/v/*', async r => { if (r.request().url().includes('?count')) return r.continue(); const res = await r.fetch(), j = await res.json(), d = j.draws[0]; d.labels[d.result[0].winners[0]].label = '陳*華'; await r.fulfill({ response: res, json: j }); });
  await pub.reload(); await expect(pub.getByText('驗算不通過').first()).toBeVisible(); await pub.unroute('**/api/v/*');
  await pub.route('**/api/v/*', async r => { if (r.request().url().includes('?count')) return r.continue(); const res = await r.fetch(), j = await res.json(), d = j.draws[0]; const o = j.tickets.find((x: any) => !d.result[0].winners.includes(x.h)).h; d.result[0].winners = [o]; await r.fulfill({ response: res, json: j }); });
  await pub.reload(); await expect(pub.getByText('驗算不通過').first()).toBeVisible();
  // 只有刻意送出的含電話原因會是 400
  expect(bad.filter(x => !x.includes('400'))).toEqual([]); expect(bad.length).toBeLessThanOrEqual(1);
  // 下一次活動：帶著獎項與活動頁設定，不帶名單
  await page.getByRole('button', { name: '用這個設定新增抽獎' }).click(); await expect(page).not.toHaveURL(manage);
  await expect(page.getByLabel('活動名稱')).toHaveValue('週年慶抽獎'); await expect(page.getByLabel('主辦單位', { exact: true })).toHaveValue('測試品牌'); await expect(page.locator('.batches')).toHaveCount(0);
});

test('兩個分頁編輯同一個抽獎：舊分頁不會蓋掉新內容，也不能鎖定', async ({ page, context }) => {
  await page.goto('/zh-TW'); await page.getByLabel('貼上名單').fill(people(5)); await page.getByRole('button', { name: '建立公開抽獎' }).click(); await finishLogin(page); await upload(page);
  await page.getByLabel('活動名稱').fill('測試抽獎'); await saved(page);
  const b = await context.newPage(); await b.goto(page.url()); await saved(b);
  await b.getByRole('button', { name: '再貼名單' }).click(); await b.getByLabel('貼上名單').fill('新來的人'); await b.waitForResponse(r => r.request().method() === 'PUT');
  await page.getByLabel('活動名稱').fill('舊分頁'); await expect(page.getByText('在別的分頁改過了')).toBeVisible();
  await expect(page.getByRole('button', { name: '鎖定名單並開獎' })).toBeDisabled();
  await page.getByRole('button', { name: '重新載入' }).click(); await expect(page.locator('.bar').getByText('6 人可以抽')).toBeVisible();
  // 活動頁設定也一樣：這裡存過之後，另一個分頁的舊設定存不進去
  await b.reload(); for (const x of [page, b]) await source(x, 0);
  const kept = page.waitForResponse(r => r.url().endsWith('/page') && r.ok()); await page.getByLabel('活動介紹').fill('新設定'); await kept; await saved(page);
  await b.getByLabel('活動介紹').fill('舊設定'); await expect(b.locator('.duo [role=alert]')).toContainText('在別的分頁改過了'); b.on('dialog', x => x.accept().catch(() => {}));
  // 改完馬上離開這一頁，內容仍會存起來
  await page.getByLabel('活動名稱').fill('馬上離開'); const put = page.waitForResponse(r => r.request().method() === 'PUT' && r.ok()); await page.locator('header a').first().click(); await put; await expect(page).toHaveURL(/zh-TW$/);
  await b.reload(); await expect(b.getByLabel('活動名稱')).toHaveValue('馬上離開'); await source(b, 0); await expect(b.getByLabel('活動介紹')).toHaveValue('新設定');
});

test('AC2：登入、新增抽獎、列表、登出', async ({ page }) => {
  await page.goto('/zh-TW'); await page.getByRole('link', { name: '登入' }).click(); await finishLogin(page);
  await expect(page.getByText('還沒有抽獎')).toBeVisible();
  await page.getByRole('button', { name: '新增抽獎' }).click(); await page.getByLabel('活動名稱').fill('春酒抽獎'); await source(page, 1); await page.getByLabel('貼上名單').fill(people(3)); await saved(page);
  await page.getByRole('link', { name: '我的抽獎' }).click(); await expect(page.getByRole('link', { name: /春酒抽獎/ })).toContainText('3 筆名單');
  await page.getByRole('button', { name: '登出' }).click(); await expect(page.getByRole('link', { name: '登入' })).toBeVisible();
  await page.goto('/zh-TW/campaigns'); await expect(page).toHaveURL(/login/);
  await page.goto('/zh-TW/login?error=1'); await expect(page.getByText('登入連結無效')).toBeVisible();
});

test('API：跨站、壞資料與沒有權限都會擋', async ({ request }) => {
  expect((await request.post('/api/campaigns', { data: {}, headers: { origin: 'https://evil.com' } })).status()).toBe(403);
  const h = { origin: 'http://localhost:5174' };
  expect((await request.post('/api/campaigns', { data: { title: 'x', entries: [], prizes: [] }, headers: h })).status()).toBe(401);
  for (const [m, u] of [['PUT', ''], ['POST', '/lock'], ['POST', '/redraw']]) expect((await request.fetch(`/api/campaigns/00000000-0000-0000-0000-000000000000${u}`, { method: m, data: {}, headers: { origin: 'https://evil.com' } })).status()).toBe(403);
  expect((await request.post('/api/campaigns/00000000-0000-0000-0000-000000000000/lock', { data: {}, headers: h })).status()).toBe(401);
  expect((await request.get('/api/campaigns/00000000-0000-0000-0000-000000000000')).status()).toBe(401);
  expect((await request.get('/api/v/aaaaaaaaaa')).status()).toBe(404);
});

test('登入前留下的名單，不會自動傳到別人的帳號；存不下時留在原頁', async ({ page }) => {
  await page.goto('/zh-TW'); await page.getByLabel('貼上名單').fill('客戶甲\n客戶乙'); await page.getByRole('button', { name: '建立公開抽獎' }).click(); await expect(page).toHaveURL(/login/);
  // 換人用同一台電腦登入
  await page.goto('/zh-TW/login'); await finishLogin(page); await expect(page.getByText('還沒有抽獎')).toBeVisible();
  const posts: string[] = []; page.on('request', r => { if (r.method() === 'POST') posts.push(r.url()); });
  await page.goto('/zh-TW'); await expect(page.locator('.bar').getByText('2 人可以抽')).toBeVisible(); await expect(page.getByRole('dialog')).toHaveCount(0); expect(posts).toEqual([]);
  await page.context().clearCookies(); await page.reload();
  await page.evaluate(() => { const f = Storage.prototype.setItem; Storage.prototype.setItem = function (k, v) { if (k === 'ld-pending') throw new Error('quota'); f.call(this, k, v); }; });
  await page.getByRole('button', { name: '建立公開抽獎' }).click(); await expect(page.getByText('存不下這份名單')).toBeVisible(); await expect(page).toHaveURL(/zh-TW$/);
});

test('連續兩次存成功但沒收到回應，之後仍然存得進去，不會誤報別的分頁改過', async ({ page }) => {
  await page.goto('/zh-TW'); await page.getByRole('link', { name: '登入' }).click(); await finishLogin(page); await page.getByRole('button', { name: '新增抽獎' }).click(); await saved(page);
  let lost = 0; await page.route('**/api/campaigns/*', async r => { if (r.request().method() !== 'PUT' || lost >= 2) return r.continue(); expect((await r.fetch()).status()).toBe(200); lost++; await r.abort(); });
  for (const [i, x] of ['第一次', '第二次'].entries()) { await page.getByLabel('活動名稱').fill(x); await expect.poll(() => lost).toBe(i + 1); }
  await page.getByLabel('活動名稱').fill('第三次'); await saved(page); await expect(page.getByText('在別的分頁改過了')).toHaveCount(0);
  await page.reload(); await expect(page.getByLabel('活動名稱')).toHaveValue('第三次');
});

test('離開時儲存失敗會提醒，回來可以復原', async ({ page }) => {
  await page.goto('/zh-TW'); await page.getByRole('link', { name: '登入' }).click(); await finishLogin(page); await page.getByRole('button', { name: '新增抽獎' }).click();
  await saved(page); const url = page.url();
  await page.route('**/api/campaigns/*', r => (r.request().method() === 'PUT' ? r.abort() : r.continue()));
  await page.getByLabel('活動名稱').fill('差點不見'); await page.getByRole('link', { name: '我的抽獎' }).click(); await expect(page.getByText('已保留在這台裝置')).toBeVisible();
  await page.unroute('**/api/campaigns/*'); await page.goto(url); await page.getByRole('button', { name: '復原' }).click(); await expect(page.getByLabel('活動名稱')).toHaveValue('差點不見'); await saved(page);
});

test('AC4、AC5：開放報名 → 訪客報名 → 重複被擋 → 開獎 → 用編號查詢', async ({ page, browser }) => {
  const bad = watch(page);
  await page.goto('/zh-TW'); await page.getByRole('link', { name: '登入' }).click(); await finishLogin(page); await page.getByRole('button', { name: '新增抽獎' }).click();
  // 主要按鈕寫著下一個還沒填的欄位，按了就到那一格；沒填完不能開放
  await page.getByRole('button', { name: '填活動名稱' }).click(); await expect(page.locator('#title')).toBeFocused(); await page.keyboard.type('夏日抽獎');
  await page.getByRole('button', { name: '填主辦單位' }).click(); await expect(page.locator('#org')).toBeFocused(); await page.keyboard.type('測試品牌');
  await page.locator('#p0').fill('耳機'); await expect(page.locator('.bar').getByText('還差 5 項')).toBeVisible(); await fillPage(page, 90); await expect(page.locator('.bar').getByText('都填好了')).toBeVisible();
  await page.getByRole('button', { name: '增加問題' }).click(); await page.getByLabel('問題 1', { exact: true }).fill('出貨地區'); await page.getByLabel('必填').check();
  await page.locator('.pg input[type=file]').setInputFiles({ name: 'a.png', mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64') }); await expect(page.getByAltText('目前的活動圖片')).toBeVisible(); await saved(page);
  // 伺服器拒絕的那次不能一直跟著送；拒絕的原因要看得到
  const open = page.locator('.bar .go'); await page.route('**/page', r => r.fulfill({ status: 400, json: { error: 'terms' } }), { times: 1 }); await open.click(); await expect(page.locator('.duo > .stack > [role=alert]')).not.toHaveText('');
  const again = page.waitForRequest(r => r.method() === 'PUT' && r.url().endsWith('/page')); await open.click(); const sent = (await again).postDataJSON(); expect(sent.tried).toEqual([]); expect(sent.terms).not.toContain('請填寫');
  const link = (await page.locator('.qr code').textContent())!; await expect(page.getByAltText('報名頁的 QR code')).toBeVisible();
  const guest = await browser.newContext({ locale: 'zh-TW' }), g = await guest.newPage(), badG = watch(g);
  await g.goto(link); await expect(g.getByRole('heading', { level: 1 })).toHaveText('夏日抽獎'); await expect(g.getByText('主辦單位：測試品牌').first()).toBeVisible(); await expect(g.getByText('開獎後 90 天自動刪除')).toBeVisible();
  const fill = async (p: Page, n: string, m: string) => { await p.getByLabel('姓名').fill(n); await p.getByLabel('Email').fill(m); await p.getByLabel('出貨地區').fill('台北'); await p.getByRole('checkbox').check(); await p.getByRole('button', { name: '送出報名' }).click(); };
  await fill(g, '王小明', 'ming@mail.test'); await expect(g.getByText('報名完成')).toBeVisible(); const code = (await g.locator('.ticket .code').textContent())!; expect(code).toMatch(/^[A-Z0-9]{4}-[A-Z0-9]{4}$/);
  await g.reload(); await expect(g.locator('.ticket .code')).toHaveText(code); expect(badG).toEqual([]);
  const g2 = await (await browser.newContext({ locale: 'zh-TW' })).newPage(); await g2.goto(link); await fill(g2, '王大明', 'Ming@mail.test'); await expect(g2.getByText('已經報名過了')).toBeVisible();
  await page.getByText('報名名單').first().click(); await page.getByRole('button', { name: '更新名單' }).click(); await expect(page.getByText('ming@mail.test')).toBeVisible();
  await page.getByRole('button', { name: '鎖定名單並開獎' }).click(); await page.getByRole('button', { name: '鎖定並開獎', exact: true }).click();
  await expect(page.getByRole('button', { name: '關閉' })).toBeVisible({ timeout: 45000 }); await page.getByRole('button', { name: '關閉' }).click(); await expect(page.locator('.winners').getByText('ming@mail.test')).toBeVisible();
  await g.reload(); await expect(g.getByText('報名完成')).toBeVisible(); await g.getByRole('link', { name: '查看開獎頁' }).click();
  await expect(g.getByText('驗算通過')).toBeVisible(); await g.getByLabel('我有在名單裡嗎？').fill(code); await g.getByRole('button', { name: '查詢' }).click(); await expect(g.getByText(/^有，/)).toBeVisible();
  await g2.goto(link); await expect(g2.getByText('報名已截止')).toBeVisible();
  expect(bad.filter(x => !x.includes('400'))).toEqual([]);
});

test('網頁程式還沒載入完就填好 Email，內容不會被清掉', async ({ page }) => {
  let go = () => {}; const wait = new Promise<void>(r => (go = r));
  await page.route('**/_next/static/**/*.js*', async r => { await wait; await r.continue(); });
  await page.goto('/zh-TW/login', { waitUntil: 'commit' }); await page.locator('#email').fill('early@example.test');
  await expect(page.locator('.login form .go')).toBeDisabled(); go();
  await page.locator('.login form .go').click(); await expect(page.getByText('登入連結已寄到 early@example.test')).toBeVisible(); expect(page.url()).not.toContain('early');
});

test('儲存途中又改內容，之後的修改仍然會存', async ({ page }) => {
  await page.goto('/zh-TW/login'); await finishLogin(page); await page.getByRole('button', { name: '新增抽獎' }).click(); await saved(page);
  let puts = 0; await page.route('**/api/campaigns/*', async r => { if (r.request().method() === 'PUT') { puts++; await new Promise(x => setTimeout(x, 300)); } await r.continue(); });
  const name = page.getByLabel('活動名稱'), sent = page.waitForRequest(r => r.method() === 'PUT');
  await name.fill('一'); await sent; await name.fill('二'); // 第一次還在存就再改，會接著存；原本排好的計時器稍後才到
  await expect.poll(() => puts).toBe(2); await page.waitForTimeout(1500);
  await name.fill('三'); await saved(page); expect(puts).toBe(3);
  await page.reload(); await expect(name).toHaveValue('三');
});

test('AC6：YouTube 匯入的錯誤與不完整狀態（模擬 YouTube 回應）', async ({ page }) => {
  await page.goto('/zh-TW'); await page.getByText('從社群匯入').click(); const box = page.getByLabel('YouTube 影片網址'), go = page.getByRole('button', { name: '匯入留言' });
  await box.fill('dQw4w9WgXcQ');
  let reply: [number, object] = [429, { error: 'quotaExceeded' }]; await page.route('**/api/youtube?*', r => r.fulfill({ status: reply[0], json: reply[1] }));
  for (const [s, e, m] of [[429, 'quotaExceeded', '額度已用完'], [403, 'commentsDisabled', '關閉了留言'], [404, 'videoNotFound', '找不到這支影片']] as const) { reply = [s, { error: e }]; await go.click(); await expect(page.locator('#yt-err')).toContainText(m); }
  const c = (i: number) => ({ id: 'c' + i, name: '觀眾' + i, text: '好看', time: '2026-12-01T00:00:00Z' });
  reply = [200, { videoId: 'dQw4w9WgXcQ', comments: [], truncated: false }]; await go.click(); await expect(page.locator('#yt-err')).toContainText('沒有公開留言');
  reply = [200, { videoId: 'dQw4w9WgXcQ', comments: [c(1), c(2)], truncated: true }]; await go.click(); await expect(page.getByText('這份名單不完整')).toBeVisible();
  await box.fill('dQw4w9WgXcQ'); await go.click(); await expect(page.locator('.batches li')).toHaveCount(1); await expect(page.locator('.bar').getByText('2 人可以抽')).toBeVisible();
  await page.getByRole('button', { name: '建立公開抽獎' }).click(); await finishLogin(page); await upload(page); await page.getByLabel('活動名稱').fill('測試抽獎'); await saved(page);
  await page.reload(); await expect(page.getByText('這份名單不完整')).toBeVisible();
  await page.getByRole('button', { name: '鎖定名單並開獎' }).click(); await expect(page.getByRole('dialog').getByText('匯入不完整的來源')).toBeVisible();
  await page.getByRole('button', { name: '鎖定並開獎', exact: true }).click(); await expect(page.locator('.waiting')).toBeVisible({ timeout: 15000 }); await page.goto((await page.locator('.share a').getAttribute('href'))!); await expect(page.getByText('YouTube 名單不完整')).toBeVisible();
});

test('AC12：刪除個資後公開頁仍可驗算；刪除草稿；刪除帳號', async ({ page }) => {
  await page.goto('/zh-TW'); await page.getByLabel('貼上名單').fill(people(3)); await page.getByRole('button', { name: '建立公開抽獎' }).click(); const email = await finishLogin(page); await upload(page);
  await page.getByLabel('活動名稱').fill('測試抽獎'); await saved(page); const link = (await page.locator('.share a').getAttribute('href'))!;
  await page.getByRole('button', { name: '鎖定名單並開獎' }).click(); await page.getByRole('button', { name: '鎖定並開獎', exact: true }).click(); await page.getByRole('button', { name: '關閉' }).click({ timeout: 45000 });
  await expect(page.getByText('自動刪除。')).toBeVisible(); await page.getByRole('button', { name: '立即刪除個人資料' }).click(); await page.getByRole('dialog').getByRole('button', { name: '立即刪除個人資料' }).click();
  await expect(page.getByRole('heading', { name: '個人資料已刪除' })).toBeVisible(); await expect(page.getByText('名稱已刪除')).toBeVisible();
  await page.goto(link); await expect(page.getByText('驗算通過')).toBeVisible(); await expect(page.getByText('名稱已刪除')).toBeVisible();
  await page.goto('/zh-TW/campaigns'); await expect(page.getByText('個人資料已刪除')).toBeVisible();
  await page.getByRole('button', { name: '新增抽獎' }).click(); await page.getByRole('button', { name: '刪除這個抽獎' }).click(); await page.getByRole('dialog').getByRole('button', { name: '刪除這個抽獎' }).click();
  await expect(page).toHaveURL(/campaigns$/); await expect(page.locator('.camps li')).toHaveCount(1);
  await page.getByRole('button', { name: '刪除帳號' }).click(); const go = page.getByRole('dialog').getByRole('button', { name: '刪除帳號' }); await expect(go).toBeDisabled(); await page.getByRole('dialog').getByRole('textbox').fill(email); await go.click();
  await expect(page.getByRole('link', { name: '登入' })).toBeVisible(); await page.goto(link); await expect(page.getByText('驗算通過')).toBeVisible();
});

test('儲存請求已送出才離開，失敗也會保留；活動頁儲存途中繼續改不會誤認已存', async ({ page }) => {
  await page.goto('/zh-TW/login'); await finishLogin(page); await page.getByRole('button', { name: '新增抽獎' }).click(); await saved(page); const url = page.url();
  await page.route('**/page', async r => { await new Promise(x => setTimeout(x, 600)); await r.continue(); });
  const first = page.waitForRequest(r => r.url().endsWith('/page')); await page.getByLabel('活動介紹').fill('舊'); await first; const second = page.waitForResponse(r => r.url().endsWith('/page') && r.request().postDataJSON().intro === '新'); await page.getByLabel('活動介紹').fill('新'); expect((await second).ok()).toBe(true); await saved(page);
  await page.route(/api\/campaigns\/[^/]+$/, async r => { if (r.request().method() !== 'PUT') return r.continue(); await new Promise(x => setTimeout(x, 600)); await r.abort(); });
  const sent = page.waitForRequest(r => r.method() === 'PUT'); await page.getByLabel('活動名稱').fill('送出途中'); await sent; await page.getByRole('link', { name: '我的抽獎' }).click(); await expect(page.getByText('已保留在這台裝置')).toBeVisible();
  await page.unrouteAll({ behavior: 'wait' }); await page.goto(url); await page.getByRole('button', { name: '復原' }).click(); await expect(page.getByLabel('活動名稱')).toHaveValue('送出途中'); await expect(page.getByLabel('活動介紹')).toHaveValue('新');
});

test('AC7、AC8：連結 Discord → 匯入反應者與發言者 → 重複匯入是更新（模擬 Discord）', async ({ page }) => {
  await page.goto('/zh-TW'); await expect(page.getByText('從 Discord 匯入')).toHaveCount(0);
  await page.goto('/zh-TW/login'); await finishLogin(page); await page.getByRole('button', { name: '新增抽獎' }).click(); await saved(page);
  await page.getByLabel('活動名稱').fill('測試抽獎'); await saved(page); await source(page, 1); await page.getByText('從社群匯入').click(); await page.getByText('從 Discord 匯入').click(); await page.getByRole('button', { name: '連結 Discord 伺服器' }).click();
  await expect(page.getByText('Discord 伺服器已連結')).toBeVisible(); await expect(page).not.toHaveURL(/discord=/); await expect(page.locator('.dc').getByText('測試伺服器')).toBeVisible();
  const link = page.getByLabel('訊息或頻道連結'), read = page.getByRole('button', { name: '讀取', exact: true }), go = page.getByRole('button', { name: '匯入名單' }), rows = page.locator('section > .batches li');
  await link.fill('https://discord.com/channels/200/210/1'); await read.click(); await expect(page.locator('.dc [role=alert]')).toContainText('還沒連結的伺服器');
  for (let i = 0; i < 2; i++) { await link.fill(`https://discord.com/${i ? 'CHANNELS' : 'channels'}/100/110/111`); await read.click(); await page.getByRole('button', { name: /🎉/ }).click(); await go.click(); await expect(link).toHaveValue(''); await expect(rows).toHaveCount(1); await expect(rows).toContainText('測試伺服器'); }
  await expect(page.locator('.bar').getByText('1,151 人可以抽')).toBeVisible();
  await link.fill('https://discord.com/channels/100/110'); await read.click(); await go.click(); await expect(page.locator('.dc [role=alert]')).toContainText('請選擇開始和結束時間');
  await page.getByLabel('從', { exact: true }).fill('2026-12-01T00:00'); await page.getByLabel('到', { exact: true }).fill('2026-12-03T00:00'); await go.click(); await expect(rows).toHaveCount(2);
  await expect(page.locator('.bar').getByText('1,191 人可以抽')).toBeVisible(); await saved(page); await page.reload(); await expect(rows).toHaveCount(2);
  await page.getByText('從社群匯入').click(); await page.getByText('從 Discord 匯入').click(); await page.getByRole('button', { name: '解除連結' }).click(); await expect(page.getByText('連結你管理的伺服器後')).toBeVisible();
});

test('T10 審查：在別的分頁登出後，首頁不會把名單存回這台裝置', async ({ page, context }) => {
  await page.goto('/zh-TW/login'); await finishLogin(page); await expect(page.getByRole('button', { name: '登出' })).toBeVisible();
  const home = await context.newPage(); await home.goto('/zh-TW'); await home.getByLabel('貼上名單').fill('機密甲\n機密乙'); await home.locator('.bar .go').click(); await home.keyboard.press('Escape');
  expect(await home.evaluate(() => JSON.stringify(localStorage))).toContain('機密甲');
  await page.getByRole('button', { name: '登出' }).click(); await expect(page.getByRole('link', { name: '登入' })).toBeVisible();
  // 重新載入後，樣式還沒套用時測試工具就能填字，真人看不到那個畫面；等程式接手再填
  await home.waitForFunction(() => document.readyState === 'complete' && !document.querySelector('.cloak')); await expect(home.getByLabel('貼上名單')).toHaveValue(''); await home.getByLabel('貼上名單').fill('新的人'); await expect(home.locator('.bar').getByText('1 人可以抽')).toBeVisible();
  expect(await home.evaluate(() => JSON.stringify(localStorage))).not.toContain('機密');
});

test('別的分頁登出時，這頁剛按下撕票：重新載入前也不會把得獎者存回這台裝置', async ({ page, context }) => {
  await page.goto('/zh-TW/login'); await finishLogin(page); await expect(page.getByRole('button', { name: '登出' })).toBeVisible();
  const home = await context.newPage(); await home.goto('/zh-TW'); await home.getByLabel('貼上名單').fill('機密甲\n機密乙'); await expect(home.locator('.bar').getByText('2 人可以抽')).toBeVisible();
  // 收到登出通知的當下就按撕票，並擋住重新載入，讓舊畫面有時間把結果存回去
  let free = () => {}, stuck = false; const held = new Promise<void>(r => { free = r; });
  await home.route(u => u.pathname === '/zh-TW', async r => { if (r.request().isNavigationRequest()) { stuck = true; await held; } await r.continue(); });
  await home.evaluate(() => new MutationObserver(() => { if (document.querySelector('.stage')) sessionStorage.setItem('drew', '1'); }).observe(document.body, { childList: true, subtree: true }));
  await home.evaluate(() => addEventListener('storage', e => { if (e.key === 'ld-out') document.querySelector<HTMLButtonElement>('.bar .go')!.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 })); }));
  await page.getByRole('button', { name: '登出' }).click(); await expect(page.getByRole('link', { name: '登入' })).toBeVisible();
  await page.waitForTimeout(1000); expect(stuck).toBe(true); expect(await page.evaluate(() => JSON.stringify(localStorage))).not.toContain('機密');
  free(); await expect(home.getByLabel('貼上名單')).toHaveValue(''); expect(await home.evaluate(() => sessionStorage.getItem('drew'))).toBe('1'); // 重新載入前真的抽出結果了，不是沒按到
  expect(await home.evaluate(() => JSON.stringify(localStorage))).not.toContain('機密');
});

test('離開活動時還沒存完，接著在別的分頁登出：存檔失敗也不會把名單備份回這台裝置', async ({ page, context }) => {
  await page.goto('/zh-TW/login'); await finishLogin(page); await page.getByRole('button', { name: '新增抽獎' }).click(); await source(page, 1); await saved(page);
  const other = await context.newPage(); await other.goto('/zh-TW/campaigns'); await expect(other.getByRole('button', { name: '登出' })).toBeVisible();
  let fail = () => {}; const held = new Promise<void>(r => { fail = r; }), sent = page.waitForRequest(r => r.method() === 'PUT');
  await page.route('**/api/campaigns/*', async r => { if (r.request().method() !== 'PUT') return r.fallback(); await held; await r.abort(); });
  await page.getByLabel('貼上名單').fill('機密甲\n機密乙'); await page.getByRole('link', { name: '我的抽獎' }).click(); await sent; await expect(page.getByRole('heading', { name: '我的抽獎' })).toBeVisible();
  await other.getByRole('button', { name: '登出' }).click(); await expect(other.getByRole('link', { name: '登入' })).toBeVisible();
  const gone = page.waitForEvent('requestfailed', r => r.method() === 'PUT'); fail(); await gone; await page.waitForTimeout(500);
  expect(await other.evaluate(() => JSON.stringify(localStorage))).not.toContain('機密');
});

test('T10 審查：沿用設定不帶排除帳號；活動頁沒帶成功會說明；有人報名後刪除日期跟著變', async ({ page }) => {
  await page.goto('/zh-TW/login'); await finishLogin(page); await page.getByRole('button', { name: '新增抽獎' }).click(); await page.getByLabel('活動名稱').fill('測試抽獎'); await source(page, 1); await page.getByLabel('貼上名單').fill(people(5) + '\n討厭鬼'); await page.getByText('更多條件').click(); await page.locator('#block').fill('討厭鬼'); await saved(page);
  const id = page.url().split('/').pop(), day = page.locator('.account p', { hasText: '自動刪除。' }), first = await day.textContent();
  // 活動頁開著時有人報名：從 90 天改成截止後的天數
  await page.route(`**/api/campaigns/${id}/signups*`, r => r.fulfill({ json: [{ id: '1', name: '甲', email: 'a@x.test', code: 'abcd2345', answers: [], at: new Date().toISOString() }] }));
  await page.route(`**/api/campaigns/${id}`, async r => { if (r.request().method() !== 'GET') return r.continue(); const res = await r.fetch(); await r.fulfill({ response: res, json: { ...(await res.json()), deleteAt: '2027-01-05T00:00:00.000Z' } }); });
  await page.reload(); await expect(day).toContainText('2027'); await expect(day).not.toHaveText(first!); await page.unrouteAll({ behavior: 'wait' });
  await page.reload(); await page.getByRole('button', { name: '鎖定名單並開獎' }).click(); await page.getByRole('button', { name: '鎖定並開獎', exact: true }).click(); await page.getByRole('button', { name: '關閉' }).click({ timeout: 45000 });
  await page.route('**/api/campaigns/*/page', r => r.fulfill({ status: 500, json: { error: 'server' } }));
  await page.getByRole('button', { name: '用這個設定新增抽獎' }).click(); await expect(page.getByText('報名頁的內容沒有帶過去')).toBeVisible(); await expect(page).not.toHaveURL(new RegExp(id!));
  await source(page, 1); await page.getByLabel('貼上名單').fill('新的人'); await page.getByText('更多條件').click(); await expect(page.locator('#block')).toHaveValue('');
});

test('AC14：系統設定減少動態時，直接顯示結果，不播動畫', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' }); await page.goto('/zh-TW'); await page.getByLabel('貼上名單').fill(people(5));
  await page.locator('.bar .go').click(); await expect(page.locator('.stage footer')).toBeVisible({ timeout: 1000 }); await expect(page.locator('.reelbox')).toHaveCount(0);
});

test('AC14：只用鍵盤完成一次抽獎，焦點看得到', async ({ page }) => {
  await page.goto('/zh-TW'); const at = () => page.evaluate(() => { const e = document.activeElement as HTMLElement; return (e.id || e.textContent || '').trim(); });
  const to = async (want: string) => { for (let i = 0; i < 40; i++) { if ((await at()) === want) return; await page.keyboard.press('Tab'); } throw new Error('Tab 到不了：' + want); };
  await to('raw'); await page.keyboard.type('甲\n乙\n丙'); await to('撕票開獎');
  expect(await page.evaluate(() => getComputedStyle(document.activeElement!).outlineStyle)).not.toBe('none');
  await page.keyboard.press('Enter'); await expect(page.locator('.stage')).toBeVisible(); await page.keyboard.press('Escape'); await expect(page.locator('.stage footer')).toBeVisible();
  await to('再抽一次'); await page.keyboard.press('Escape'); await expect(page.locator('.stage')).toHaveCount(0); await expect.poll(at).toBe('撕票開獎'); // 關掉後焦點回到原本的按鈕
});

test('ACM3：沒有不能用的社群登入，改說明現在能用的做法；沒有名單也能先建立活動', async ({ page }) => {
  await page.goto('/zh-TW'); await expect(page.getByRole('button', { name: /Facebook|Instagram|Threads|Meta/ })).toHaveCount(0); await expect(page.locator('a:not([href*="/guide/"])', { hasText: /Facebook|Instagram|Threads|Meta/ })).toHaveCount(0);
  await page.getByText('從社群匯入').click(); await expect(page.getByText('把報名網址或 QR code 放進貼文')).toBeVisible();
  await page.getByRole('button', { name: '建立公開抽獎' }).click(); await finishLogin(page); await expect(page.getByRole('button', { name: /Facebook|Google|Meta/ })).toHaveCount(0); await expect(page.locator('#entry-page')).toBeVisible();
});

test('票：重複與排除的當場標出來，按一下就能排除或放回；名額比人多會先提醒', async ({ page }) => {
  await page.goto('/zh-TW'); await page.getByLabel('貼上名單').fill('甲\n乙\n甲\n丙'); await page.getByRole('button', { name: '變成票' }).click();
  const bar = page.locator('.bar'), off = page.locator('.pile .off'); await expect(bar).toContainText('3 人可以抽'); await expect(off).toHaveText(['甲重複']);
  await page.locator('.pile').getByRole('button', { name: '乙' }).click(); await expect(bar).toContainText('2 人可以抽'); await expect(off).toHaveCount(2);
  await page.locator('.pile').getByRole('button', { name: /^乙/ }).click(); await expect(bar).toContainText('3 人可以抽');
  await page.getByRole('button', { name: /^一人一張/ }).click(); await expect(bar).toContainText('3 人可以抽'); await expect(off).toHaveCount(0); await page.getByRole('button', { name: /^一人一張/ }).click();
  await page.getByLabel('加一個人').fill('丁'); await page.keyboard.press('Enter'); await expect(bar).toContainText('4 人可以抽');
  await page.locator('#q0').fill('9'); await expect(bar).toContainText('9 個名額，比人數多');
  await page.locator('#q0').fill(''); await bar.locator('.go').click(); await expect(page.locator('#q0')).toBeFocused(); await page.locator('#q0').fill('1');
  // 拖到一半放開不算；拖過去才撕開。關掉後結果留在頁面上
  const b = (await bar.locator('.go').boundingBox())!, drag = async (d: number) => { await page.mouse.move(b.x + 20, b.y + 20); await page.mouse.down(); await page.mouse.move(b.x + 20 + d, b.y + 20, { steps: 8 }); await page.waitForTimeout(150); await page.mouse.up(); };
  await drag(20); await page.waitForTimeout(400); await expect(page.locator('.stage')).toHaveCount(0); await drag(110); await expect(page.locator('.stage')).toBeVisible();
  await page.keyboard.press('Escape'); await page.locator('.stage footer').waitFor(); const won = await page.locator('.board li').textContent(); await page.getByRole('button', { name: '關閉' }).click(); await expect(page.locator('.last .tk')).toHaveText(won!);
});

test('公開頁：親手改名單，指紋就對不上', async ({ page }) => {
  await page.goto('/zh-TW/guide/fair-draw'); await expect(page.getByText('這是原本的指紋')).toBeVisible(); await page.getByLabel('改改看這份名單').fill('王小明\n林美玲'); await expect(page.getByText('名單變了，指紋也變了')).toBeVisible(); await expect(page.locator('.fp .x').first()).toBeVisible();
});

test('報名頁開放後：改了要按更新才上線，沒填完不能更新，離開或鎖定都不會悄悄上線或丟掉', async ({ page, request }) => {
  await page.goto('/zh-TW/login'); await finishLogin(page); await page.getByRole('button', { name: '新增抽獎' }).click(); await page.locator('#entry-page').waitFor();
  // 伺服器本身也不讓缺主辦單位的活動開放
  const id = page.url().split('/').pop(), api = `/api/campaigns/${id}`, no = await page.evaluate(async u => (await fetch(u + '/page', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ intro: '', terms: '辦法', contact: 'a@brand.test', fields: [], links: [], invite: 0, open: true, closesAt: new Date(Date.now() + 864e5).toISOString(), retentionDays: 90, seen: '' }) })).status, api); expect(no).toBeGreaterThanOrEqual(400); expect(no).toBeLessThan(500); await page.reload(); await page.locator('#entry-page').waitFor();
  await page.locator('#title').fill('夏日抽獎'); await page.locator('#org').fill('品牌'); await page.locator('#p0').fill('耳機'); await fillPage(page);
  await page.getByRole('button', { name: '增加連結' }).click(); await page.getByLabel('連結 1 名稱', { exact: true }).fill('官網'); await page.getByLabel('連結 1 網址', { exact: true }).fill('https://example.com/shop'); await saved(page);
  // 圖片換分頁預覽再回來還在；自己寫的辦法換掉後可以復原
  await page.locator('.pg input[type=file]').setInputFiles({ name: 'a.png', mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64') }); await expect(page.getByAltText('目前的活動圖片')).toBeVisible();
  await page.locator('.tabs button').nth(2).click(); await page.locator('.tabs button').first().click(); await expect(page.getByAltText('目前的活動圖片')).toBeVisible();
  await page.getByText('看完整辦法').click(); await page.getByRole('button', { name: '自己寫' }).click(); await page.locator('#pt').fill('我自己寫的辦法'); await page.getByRole('button', { name: '改用選的' }).click(); await page.getByRole('button', { name: '復原' }).click(); await expect(page.locator('#pt')).toHaveValue('我自己寫的辦法');
  await page.getByRole('button', { name: '改用選的' }).click(); await fillPage(page); await saved(page);
  await page.locator('.bar .go').click(); const link = (await page.locator('.qr code').textContent())!, live = async () => (await request.get(link)).text(); expect(await live()).toContain('example.com/shop');
  // 辦法改回沒選完：不能更新，也不能鎖定
  await page.locator('#ta').selectOption(''); await expect(page.locator('.bar .go')).toHaveText(/^填/); await page.locator('#ta').selectOption({ index: 1 });
  // 連結改到一半就離開：線上的內容不變
  await page.getByLabel('連結 1 網址', { exact: true }).fill('http'); await page.getByRole('link', { name: '我的抽獎' }).click(); await expect(page.getByText('報名頁的修改沒有存到')).toBeVisible(); expect(await live()).toContain('example.com/shop');
  await page.getByRole('link', { name: /夏日抽獎/ }).click(); await page.locator('#pi').fill('改過的介紹'); await expect(page.getByRole('button', { name: '更新報名頁' })).toBeVisible(); await expect(page.locator('.tix').getByRole('button', { name: '鎖定名單並開獎' })).toBeDisabled();
  await page.getByRole('link', { name: '我的抽獎' }).click(); await expect(page.getByText('還沒更新，參加者看不到')).toBeVisible(); expect(await live()).not.toContain('改過的介紹'); await page.getByRole('button', { name: '更新報名頁' }).click(); await expect.poll(live).toContain('改過的介紹');
  // 只靠報名收名單，也能決定一個人能不能中好幾個獎
  await page.goto(`/zh-TW/campaigns/${id}`); await page.locator('.tix').getByRole('button', { name: '增加獎項' }).click(); await page.locator('#p1').fill('貼紙'); await page.locator('.tix').getByRole('button', { name: '每人最多一個獎' }).click(); await saved(page); await page.reload(); await expect(page.locator('.tix').getByRole('button', { name: '每人最多一個獎' })).toHaveAttribute('aria-pressed', 'false');
  // 有人報名後關閉報名：下一步就是開獎
  await page.goto(link); await page.getByLabel('姓名').fill('王小明'); await page.getByLabel('Email').fill('ming@mail.test'); await page.getByRole('checkbox').check(); await page.getByRole('button', { name: '送出報名' }).click(); await page.locator('.ticket').waitFor();
  await page.goto(`/zh-TW/campaigns/${id}`); await page.getByRole('button', { name: '關閉報名' }).click(); await expect(page.locator('.bar .go')).toHaveText('鎖定名單並開獎'); await expect(page.locator('.bar .go')).toBeEnabled();
});

test('自動儲存沒存到會說，可以再試；打到一半的信箱不會蓋掉存好的', async ({ page }) => {
  await page.goto('/zh-TW/login'); await finishLogin(page); await page.getByRole('button', { name: '新增抽獎' }).click(); await page.locator('#pm').fill('help@brand.test'); await saved(page);
  await page.route('**/page', r => r.abort(), { times: 1 }); await page.locator('#pi').fill('介紹'); await expect(page.locator('.hero .status')).toContainText('報名頁沒存到'); await page.getByRole('button', { name: '再試一次' }).click(); await saved(page);
  const put = page.waitForResponse(r => r.url().endsWith('/page')); await page.locator('#pm').fill('help@'); await put; await expect(page.locator('.hero .status')).toContainText('沒填完整的信箱或連結除外'); page.on('dialog', d => d.accept()); await page.reload(); await expect(page.locator('#pm')).toHaveValue('help@brand.test'); await expect(page.locator('#pi')).toHaveValue('介紹');
});

test('開放報名不會帶上試抽時排除的人；首頁的名單和條件留著', async ({ page }) => {
  await page.goto('/zh-TW'); await page.getByLabel('貼上名單').fill('客戶甲\n客戶乙\n客戶丙'); await page.getByRole('button', { name: '變成票' }).click(); await page.locator('.pile').getByRole('button', { name: '客戶甲' }).click(); await expect(page.locator('.bar')).toContainText('2 人可以抽');
  await page.locator('.hero .seg button').nth(1).click(); await page.getByRole('button', { name: '建立報名頁' }).click(); await expect(page).toHaveURL(/login/); expect(await page.evaluate(() => localStorage.getItem('ld-pending'))).not.toContain('客戶');
  const post = page.waitForRequest(r => r.method() === 'POST' && r.url().endsWith('/api/campaigns')); await finishLogin(page); expect((await post).postData()).not.toContain('客戶'); await page.locator('#entry-page').waitFor();
  await page.goto('/zh-TW'); await expect(page.locator('.bar')).toContainText('2 人可以抽');
});
