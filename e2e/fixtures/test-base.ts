// 全局测试基座：拦截一切非回环地址的浏览器请求，用例结束断言零真实域名访问。
import { test as base, expect } from '@playwright/test';
import { LOOPBACK_HOST } from '../../shared/net';

type Fixtures = { blockedHosts: string[] };

export const test = base.extend<Fixtures>({
  blockedHosts: [
    async ({ context }, use) => {
      const blocked: string[] = [];
      await context.route('**/*', async (route) => {
        const url = new URL(route.request().url());
        if (url.hostname === LOOPBACK_HOST) {
          await route.continue();
          return;
        }
        blocked.push(url.href);
        await route.abort();
      });
      await use(blocked);
      expect(blocked, '浏览器不应访问任何真实域名').toEqual([]);
    },
    { auto: true },
  ],
});

export { expect };
