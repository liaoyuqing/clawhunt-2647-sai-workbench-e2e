import { defineConfig } from '@playwright/test';
import { appBaseUrl } from './shared/net';

// CI 下由 webServer 负责构建并启动被测应用；本地调试可设置 E2E_REUSE_SERVER=1 复用已启动实例。
const reuseExistingServer = process.env.E2E_REUSE_SERVER === '1';

export default defineConfig({
  testDir: './e2e/specs',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: 0,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  workers: process.env.E2E_WORKERS ? Number(process.env.E2E_WORKERS) : 3,
  reporter: [
    ['list'],
    ['json', { outputFile: process.env.E2E_JSON_OUT ?? 'reports/playwright-results.json' }],
    ['html', { outputFolder: 'playwright-report', open: 'never' }],
  ],
  use: {
    baseURL: appBaseUrl(),
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'off',
    acceptDownloads: true,
  },
  webServer: {
    command: 'npm run build && npm run start',
    url: `${appBaseUrl()}/api/health`,
    reuseExistingServer,
    timeout: 180_000,
    stdout: 'pipe',
    stderr: 'pipe',
  },
  projects: [
    {
      name: 'chromium',
      use: { browserName: 'chromium', headless: true, viewport: { width: 1440, height: 960 } },
    },
  ],
});
