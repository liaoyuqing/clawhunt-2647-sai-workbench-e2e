// 路径 02：企业信息补全 → 勾选 3 个字段采纳 → 线索字段更新。
import { test, expect } from '../fixtures/test-base';
import { seedRun, runSuffix, loginAs, createLeadViaUi } from '../fixtures/seed';

test('路径 02 企业信息补全与三字段采纳', async ({ page, request }, testInfo) => {
  const seed = await seedRun(request, runSuffix(testInfo));
  await loginAs(page, 'sales_a');
  const lead = await createLeadViaUi(page, seed.enterprises[1].id);
  expect(lead.enrichment).toBeNull();

  await page.getByTestId('enrich-generate').click();
  await expect(page.getByTestId('enrich-options')).toContainText('员工规模');
  await expect(page.getByTestId('enrich-options')).toContainText('行业细分');

  await page.getByTestId('enrich-option-employees').check();
  await page.getByTestId('enrich-option-industry').check();
  await page.getByTestId('enrich-option-funding_stage').check();
  await page.getByTestId('enrich-apply').click();
  await expect(page.getByTestId('enrich-applied')).toContainText('employees=120 人');
  await expect(page.getByTestId('enrich-applied')).toContainText('industry=智能装备制造');

  let state = await (await page.request.get('/api/leads/' + lead.id)).json();
  expect(state.enrichment.applied).toEqual(['employees', 'industry', 'funding_stage']);
  expect(state.enrichment.applied_values.funding_stage).toBe('B 轮');
  expect(state.enterprise.employees).toBe('120 人');
  expect(state.enterprise.industry).toBe('智能装备制造');
  expect(state.enterprise.region).toBe(lead.enterprise.region);

  // 负面断言：只勾选 2 个字段时服务端拒绝采纳（不是按钮置灰）
  await page.getByTestId('enrich-generate').click();
  const beforeRetry = await (await page.request.get('/api/leads/' + lead.id)).json();
  await page.getByTestId('enrich-option-funding_stage').uncheck();
  await page.getByTestId('enrich-apply').click();
  await expect(page.getByTestId('action-error')).toContainText('E_FIELDS_COUNT');

  const unchanged = await (await page.request.get('/api/leads/' + lead.id)).json();
  expect(unchanged.enrichment.applied_values).toEqual(beforeRetry.enrichment.applied_values);
  expect(unchanged.enterprise.employees).toBe('120 人');

  const audit = await (await page.request.get(`/api/audit?entity_type=lead&entity_id=${lead.id}`)).json();
  const applied = audit.events.find((event: any) => event.action === 'enrich_applied');
  expect(applied.note).toContain('employees');
});
