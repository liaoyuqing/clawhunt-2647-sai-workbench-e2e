// AC3：FakeLLM 返回非法输出时，相应用例必须失败。
// 这里刻意保留会让用例变红的断言（工作台应展示错误卡片，而不是伪装成成功初判），
// 失败时 Playwright 会按配置留下截图与 trace.zip，由 scripts/verify-invalid-run.mjs 校验。
import { test, expect } from '../fixtures/test-base';
import { seedRun, runSuffix, loginAs } from '../fixtures/seed';

test('非法输出-结构：初判返回不可解析内容时用例必须失败', async ({ page, request }, testInfo) => {
  const seed = await seedRun(request, runSuffix(testInfo));
  await loginAs(page, 'sales_a');
  const response = await page.request.post('/api/leads', {
    data: { enterprise_id: seed.enterprises[0].id, llm_override: 'invalid-structure' },
  });
  const lead = await response.json();
  expect(lead.stage).toBe('assessment_failed');

  await page.goto('/');
  await page.getByTestId('lead-item-' + lead.id).click();
  await expect(page.getByTestId('assessment-error')).toContainText('E_LLM_SCHEMA');
  await testInfo.attach('llm-result-structure.json', {
    body: JSON.stringify({ stage: lead.stage, error: lead.assessment_error }, null, 2),
    contentType: 'application/json',
  });

  // 预期失败：非法输出不应产生可用的初判摘要。
  await expect(page.getByTestId('assessment-summary')).toBeVisible();
});

test('非法输出-越界：初判等级超出枚举时用例必须失败', async ({ page, request }, testInfo) => {
  const seed = await seedRun(request, runSuffix(testInfo));
  await loginAs(page, 'sales_a');
  const response = await page.request.post('/api/leads', {
    data: { enterprise_id: seed.enterprises[1].id, llm_override: 'invalid-bounds' },
  });
  const lead = await response.json();
  expect(lead.stage).toBe('assessment_failed');

  await page.goto('/');
  await page.getByTestId('lead-item-' + lead.id).click();
  await expect(page.getByTestId('assessment-error')).toContainText('E_LLM_OUT_OF_BOUNDS');
  await testInfo.attach('llm-result-bounds.json', {
    body: JSON.stringify({ stage: lead.stage, error: lead.assessment_error }, null, 2),
    contentType: 'application/json',
  });

  // 预期失败：越界等级不应写入线索。
  await expect(page.getByTestId('assessment-summary')).toBeVisible();
});
