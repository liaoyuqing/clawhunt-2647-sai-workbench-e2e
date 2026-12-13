// 路径 01：新建线索 → 自动初判 → 侧栏显示分档 → 修改单一维度并填写原因 → 确认写回。
import { test, expect } from '../fixtures/test-base';
import { appBaseUrl } from '../../shared/net';
import { seedRun, runSuffix, loginAs, createLeadViaUi, createClient } from '../fixtures/seed';

test('路径 01 线索初判与人工调级写回', async ({ page, request, playwright }, testInfo) => {
  const seed = await seedRun(request, runSuffix(testInfo));
  await loginAs(page, 'sales_a');
  const lead = await createLeadViaUi(page, seed.enterprises[0].id);

  expect(['A', 'B', 'C']).toContain(lead.tier);
  await expect(page.getByTestId('tier-badge')).toContainText(`分档 ${lead.tier}`);
  await expect(page.getByTestId('assessment-summary')).not.toBeEmpty();
  await expect(page.getByTestId('dim-scale')).toContainText(lead.dims.scale);
  await expect(page.getByTestId('dim-intent')).toContainText(lead.dims.intent);
  await expect(page.getByTestId('dim-budget')).toContainText(lead.dims.budget);

  await page.getByTestId('tier-dim').selectOption('budget');
  await page.getByTestId('tier-value').selectOption('A');
  await page.getByTestId('tier-reason').fill('客户确认年度预算已批复');
  await page.getByTestId('save-tier').click();
  await expect(page.getByTestId('pending-override')).toContainText('budget → A');

  // 确认前不写回
  let state = await (await page.request.get('/api/leads/' + lead.id)).json();
  expect(state.dims.budget).toBe(lead.dims.budget);

  await page.getByTestId('confirm-tier').click();
  await expect(page.getByTestId('dim-budget')).toContainText('A');
  await expect(page.getByTestId('tier-badge')).toContainText('分档 A');
  state = await (await page.request.get('/api/leads/' + lead.id)).json();
  expect(state.dims.budget).toBe('A');
  expect(state.tier).toBe('A');

  const audit = await (await page.request.get(`/api/audit?entity_type=lead&entity_id=${lead.id}`)).json();
  const confirmed = audit.events.find((event: any) => event.action === 'tier_override_confirmed');
  expect(confirmed.changes[0]).toEqual({ field: 'dims.budget', old_value: lead.dims.budget, new_value: 'A' });
  expect(confirmed.note).toContain('年度预算');

  // 负面断言：另一个业务员越权调级与越权查看都被拒绝
  const other = await createClient(playwright, appBaseUrl(), 'sales_b');
  const deniedPatch = await other.patch(`/api/leads/${lead.id}/tier`, { data: { dim: 'scale', value: 'C', reason: '越权尝试' } });
  expect(deniedPatch.status()).toBe(403);
  expect((await deniedPatch.json()).error.code).toBe('E_FORBIDDEN');
  const deniedRead = await other.get(`/api/leads/${lead.id}`);
  expect(deniedRead.status()).toBe(403);
  await other.dispose();

  const after = await (await page.request.get(`/api/audit?entity_type=lead&entity_id=${lead.id}`)).json();
  expect(after.events.filter((event: any) => event.action === 'tier_override_confirmed').length).toBe(1);
  expect(after.events.filter((event: any) => event.action === 'tier_override_pending').length).toBe(1);
});
