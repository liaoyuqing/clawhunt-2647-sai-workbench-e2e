import { defineConfig } from '@playwright/test';
import { appBaseUrl } from './shared/net';

// 仅用于 AC3 证据采集：让 FakeLLM 返回非法输出，用例预期失败并留下截图 / trace。
export default defineConfig({
  testDir: './e2e/invalid',
  fullyParallel: false,
  retries: 0,
  workers: 1,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: [
    ['list'],
    ['json', { outputFile: process.env.E2E_JSON_OUT ?? 'reports/invalid-llm-results.json' }],
  ],
  use: {
    baseURL: appBaseUrl(),
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'off',
  },
  webServer: {
    command: 'npm run build && npm run start',
    url: `${appBaseUrl()}/api/health`,
    reuseExistingServer: process.env.E2E_REUSE_SERVER === '1',
    timeout: 180_000,
  },
  projects: [{ name: 'chromium', use: { browserName: 'chromium', headless: true } }],
});
