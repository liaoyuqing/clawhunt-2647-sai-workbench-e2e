// 路径 03：疑似重复 → 标记「不是重复」→ 徽标消失。
import { test, expect } from '../fixtures/test-base';
import { seedRun, runSuffix, loginAs, createLeadViaUi } from '../fixtures/seed';

test('路径 03 疑似重复标记与人工清除', async ({ page, request }, testInfo) => {
  const seed = await seedRun(request, runSuffix(testInfo));
  await loginAs(page, 'sales_a');
  const enterpriseId = seed.enterprises[2].id;
  const first = await createLeadViaUi(page, enterpriseId, '联系人 A');
  await expect(page.getByTestId('duplicate-state')).toContainText('无重复');

  const second = await createLeadViaUi(page, enterpriseId, '联系人 B');
  expect(second.duplicate.flag).toBe('suspected');
  await expect(page.getByTestId('duplicate-badge')).toBeVisible();
  await expect(page.getByTestId('duplicate-badge')).toContainText('疑似重复');

  await page.getByTestId('duplicate-clear').click();
  await expect(page.getByTestId('duplicate-badge')).toHaveCount(0);
  await expect(page.getByTestId('duplicate-state')).toContainText('已人工确认不是重复');

  const cleared = await (await page.request.get('/api/leads/' + second.id)).json();
  expect(cleared.duplicate.flag).toBe('cleared');
  expect(cleared.duplicate.decided_by).toBeTruthy();

  // 负面断言：重复清除同一线索会被拒绝
  const again = await page.request.post(`/api/leads/${second.id}/duplicates/${first.id}/not-duplicate`);
  expect(again.status()).toBe(409);
  expect((await again.json()).error.code).toBe('E_DUPLICATE_NOT_SUSPECTED');

  const firstState = await (await page.request.get('/api/leads/' + first.id)).json();
  expect(firstState.duplicate.flag).toBe('none');

  const audit = await (await page.request.get(`/api/audit?entity_type=lead&entity_id=${second.id}`)).json();
  expect(audit.events.some((event: any) => event.action === 'duplicate_cleared')).toBe(true);
});
