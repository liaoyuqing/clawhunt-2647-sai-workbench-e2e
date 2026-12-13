// 跨路径守卫：CI 层拦截出站请求（零真实域名访问）、三名虚构企业与四个账号的数据范围。
import { test, expect } from '../fixtures/test-base';
import { appBaseUrl } from '../../shared/net';
import { seedRun, runSuffix, loginAs, createClient, createLeadViaUi } from '../fixtures/seed';

test('出站请求零放行且角色数据范围正确', async ({ page, request, playwright, blockedHosts }, testInfo) => {
  const seed = await seedRun(request, runSuffix(testInfo));
  expect(seed.enterprises.length).toBe(3);
  expect(seed.users.length).toBe(4);
  expect(seed.users.filter((user) => user.role === 'sales').length).toBe(2);

  await loginAs(page, 'sales_a');
  const lead = await createLeadViaUi(page, seed.enterprises[0].id);
  await page.getByTestId('enrich-generate').click();
  await expect(page.getByTestId('enrich-options')).toBeVisible();

  const own = await (await page.request.get('/api/leads')).json();
  expect(own.leads.every((item: any) => item.owner.user_key === 'sales_a')).toBe(true);

  const supervisor = await createClient(playwright, appBaseUrl(), 'supervisor');
  const all = await (await supervisor.get('/api/leads')).json();
  expect(all.leads.some((item: any) => item.id === lead.id)).toBe(true);

  const finance = await createClient(playwright, appBaseUrl(), 'finance');
  expect((await finance.get('/api/review/assignments')).status()).toBe(403);
  expect((await finance.get('/api/approvals')).status()).toBe(200);
  await supervisor.dispose();
  await finance.dispose();

  const outbound = await (await page.request.get('/api/test/outbound')).json();
  expect(outbound.external).toEqual([]);
  expect(outbound.attempts.every((attempt: any) => attempt.blocked === false)).toBe(true);
  expect(blockedHosts).toEqual([]);

  const stubs = await (await page.request.get('/api/test/stubs')).json();
  expect(stubs.specs.length).toBe(3);
  expect(stubs.calls.some((call: any) => call.stub === 'iam')).toBe(true);
});
