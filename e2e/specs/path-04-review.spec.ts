// 路径 04：主管复核页审批分配建议 → 线索负责人变更。
import { test, expect } from '../fixtures/test-base';
import { seedRun, runSuffix, loginAs, switchTo, createLeadViaUi } from '../fixtures/seed';

test('路径 04 主管复核分配建议并变更负责人', async ({ page, request }, testInfo) => {
  const seed = await seedRun(request, runSuffix(testInfo));
  await loginAs(page, 'sales_a');
  const lead = await createLeadViaUi(page, seed.enterprises[0].id);

  const state = await (await page.request.get('/api/leads/' + lead.id)).json();
  const assignment = state.assignment;
  expect(assignment.status).toBe('pending');
  expect(assignment.suggested_owner_id).not.toBe(state.owner_user_id);
  expect(state.owner.user_key).toBe('sales_a');

  // 负面断言：业务员看不到复核策略页签，接口也拒绝读取与审批
  await expect(page.getByTestId('tab-review')).toHaveCount(0);
  const policy = await page.request.get('/api/review/policy');
  expect(policy.status()).toBe(403);
  expect((await policy.json()).error.code).toBe('E_FORBIDDEN');
  const denied = await page.request.post(`/api/review/assignments/${assignment.id}/approve`);
  expect(denied.status()).toBe(403);

  await switchTo(page, 'supervisor');
  await page.getByTestId('tab-review').click();
  await expect(page.getByTestId('review-policy')).toContainText('双人审批 开启');
  await expect(page.getByTestId('assignment-' + assignment.id)).toContainText('建议');

  await page.getByTestId('approve-assignment-' + assignment.id).click();
  await expect(page.getByTestId('assignment-status-' + assignment.id)).toHaveText('approved');

  const updated = await (await page.request.get('/api/leads/' + lead.id)).json();
  expect(updated.owner_user_id).toBe(assignment.suggested_owner_id);
  expect(updated.owner.user_key).toBe('sales_b');

  const audit = await (await page.request.get(`/api/audit?entity_type=assignment&entity_id=${assignment.id}`)).json();
  const approved = audit.events.find((event: any) => event.action === 'assignment_approved');
  expect(approved.changes[0].field).toBe('owner_user_id');
  expect(approved.changes[0].new_value).toBe(assignment.suggested_owner_id);
});
