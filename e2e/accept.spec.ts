import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { fakeIp, fillPage, finishLogin, saved, source } from './login';
// 驗收門檻：無障礙沒有嚴重問題、按鈕夠大、畫面不亂跳、載入與反應夠快。數字存到 test-results/shots，方便和舊版對照
const AXE = readFileSync('node_modules/axe-core/axe.min.js', 'utf8');
test.use({ bypassCSP: true }); // 只為了把檢查工具放進頁面
type V = { lcp: number; cls: number; ev: number; moved: string[] };
const vitals = (p: Page) => p.addInitScript(() => {
  const v: any = (window as any).__v = { lcp: 0, cls: 0, ev: 0, moved: [] };
  new PerformanceObserver(l => { for (const e of l.getEntries()) v.lcp = e.startTime; }).observe({ type: 'largest-contentful-paint', buffered: true });
  new PerformanceObserver(l => { for (const e of l.getEntries() as any) if (!e.hadRecentInput) { v.cls += e.value; v.moved.push(...e.sources.map((s: any) => `${e.value.toFixed(3)} ${s.node?.className || s.node?.nodeName} ${Math.round(s.previousRect.y)}>${Math.round(s.currentRect.y)}`)); } }).observe({ type: 'layout-shift', buffered: true });
  new PerformanceObserver(l => { for (const e of l.getEntries() as any) if (e.interactionId) v.ev = Math.max(v.ev, e.duration); }).observe({ type: 'event', durationThreshold: 16, buffered: true } as any);
});
for (const [w, h] of [[375, 812], [1280, 800]] as const) test(`驗收門檻 ${w}`, async ({ page, browser }) => {
  const log: Record<string, V> = {}, bad: string[] = [], errors: string[] = [];
  const watch = (p: Page) => { p.on('pageerror', e => errors.push(e.message)); p.on('response', r => { if (r.status() >= 500) errors.push(`${r.status()} ${r.url()}`); }); };
  // .art 是裝飾用的滾動預覽，被裁掉的字會被誤判成對比不足；aria-hidden 的是防機器人欄位，人看不到
  // 同一頁只算一次位移；截整頁圖會讓數字失真，所以這裡不截圖
  const look = async (p: Page, n: string) => {
    log[n] = await p.evaluate(() => ({ ...(window as any).__v })); if (log[n].cls > 0.1) bad.push(`${n} 位移 ${log[n].cls.toFixed(3)}：${log[n].moved.join('；')}`); if (log[n].lcp > 2500) bad.push(`${n} 載入 ${Math.round(log[n].lcp)}`);
    await p.waitForTimeout(500); await p.evaluate(AXE);
    for (const scheme of ['light', 'dark'] as const) {
      await p.emulateMedia({ colorScheme: scheme }); await p.waitForTimeout(250);
      bad.push(...(await p.evaluate(async () => (await (window as any).axe.run({ exclude: ['.art'] }, { resultTypes: ['violations'], runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] })).violations.map((x: any) => `${x.impact} ${x.id}：${x.nodes.slice(0, 3).map((k: any) => k.target + ' ' + (k.any[0]?.message ?? '')).join('；')}`))).map((x: string) => `${n} ${scheme} ${x}`));
    }
    await p.emulateMedia({ colorScheme: 'light' });
    bad.push(...(await p.evaluate(() => { const root = document.querySelector('dialog[open]') ?? document; return [...root.querySelectorAll<HTMLElement>('button,.btn,select,summary,input:not([type=checkbox]):not([type=radio]):not([type=color]):not([hidden])')].filter(e => e.checkVisibility({ visibilityProperty: true }) && !e.closest('[aria-hidden=true]')).map(e => ({ e, b: e.getBoundingClientRect() })).filter(({ b }) => b.width > 1 && (b.height < 43.5 || b.width < 43.5)).map(({ e, b }) => `${(e.textContent || e.id).trim().slice(0, 14)} ${Math.round(b.width)}x${Math.round(b.height)}`); })).map((x: string) => `${n} 太小 ${x}`));
  };
  watch(page); await vitals(page); await page.setViewportSize({ width: w, height: h });
  await page.goto('/zh-TW/guide/fair-draw'); await page.waitForTimeout(600); await look(page, '教學頁');
  await page.goto('/zh-TW/privacy'); await page.waitForTimeout(400); await look(page, '隱私權頁'); await page.goto('/zh-TW/kit'); await page.waitForTimeout(400); await look(page, '元件總覽'); await page.goto('/zh-TW/nope'); await page.waitForTimeout(400); await look(page, '找不到頁面');
  await page.goto('/zh-TW'); await page.waitForTimeout(600); await look(page, '首頁'); await page.reload();
  await page.getByLabel('貼上名單').fill('甲\n乙\n丙\n丁'); await page.getByRole('button', { name: '變成票' }).click(); await page.locator('.bar .go').click(); await page.waitForTimeout(500); await page.keyboard.press('Escape'); await page.locator('.stage footer').waitFor(); await look(page, '抽獎結果'); await page.getByRole('button', { name: '關閉' }).click(); await look(page, '首頁有名單');
  await page.goto('/zh-TW/login'); await page.waitForTimeout(400); await look(page, '登入'); await finishLogin(page); await page.waitForTimeout(400); await look(page, '我的抽獎');
  await page.getByRole('button', { name: '新增抽獎' }).click(); await page.locator('#entry-page').waitFor(); await page.waitForTimeout(500); await look(page, '活動設定');
  await page.locator('#title').fill('週年慶抽獎'); await page.locator('#org').fill('綠意選物'); await page.locator('#p0').fill('耳機'); await fillPage(page); await saved(page); await page.reload(); await page.locator('.tix').waitFor(); await page.waitForTimeout(600); await look(page, '重新打開活動設定');
  await page.locator('.bar .go').click(); await page.locator('.qr').waitFor(); await look(page, '開放報名後'); const url = (await page.locator('.qr code').textContent())!;
  const g = await (await browser.newContext({ viewport: { width: w, height: h }, bypassCSP: true, locale: 'zh-TW' })).newPage(); await fakeIp(g); watch(g); await vitals(g);
  await g.goto(url); await g.waitForTimeout(600); await look(g, '報名頁'); await g.getByLabel('姓名').fill('蘇郁婷'); await g.getByLabel('Email').fill('su@mail.test'); await g.getByRole('checkbox').check(); await g.getByRole('button', { name: '送出報名' }).click(); await g.locator('.ticket').waitFor(); await look(g, '報名完成');
  await source(page, 1); await look(page, '自己貼名單'); await page.locator('.tix').getByRole('button', { name: '鎖定名單並開獎' }).click(); await look(page, '確認鎖定'); await page.getByRole('button', { name: '鎖定並開獎', exact: true }).click(); await page.locator('.waiting').waitFor(); await page.waitForTimeout(300); await look(page, '等待開獎');
  await page.getByRole('button', { name: '關閉' }).click({ timeout: 45000 }); await page.waitForTimeout(400); await look(page, '開獎後管理頁'); await page.reload(); await page.locator('.winners').waitFor(); await page.waitForTimeout(600); await look(page, '重新打開管理頁');
  await g.goto(url.replace('/e/', '/v/')); await expect(g.getByText('驗算通過')).toBeVisible({ timeout: 20000 }); await g.waitForTimeout(500); await look(g, '開獎頁');
  mkdirSync('test-results/shots', { recursive: true }); writeFileSync(`test-results/shots/vitals-${w}.json`, JSON.stringify({ log, bad }, null, 1));
  expect(errors).toEqual([]); expect(bad).toEqual([]);
});
