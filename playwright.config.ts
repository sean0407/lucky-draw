import { defineConfig } from '@playwright/test';
export default defineConfig({
  testDir: 'e2e', timeout: 150000, workers: 3, fullyParallel: true, reporter: 'list',
  use: { baseURL: 'http://localhost:5174', locale: 'zh-TW', timezoneId: 'Asia/Taipei', screenshot: 'only-on-failure', trace: 'retain-on-failure' },
  webServer: { command: 'npm run build:worker && PORT=5174 node scripts/dev.mjs --worker', url: 'http://localhost:5174/zh-TW', timeout: 300000, gracefulShutdown: { signal: 'SIGTERM', timeout: 8000 } },
});
