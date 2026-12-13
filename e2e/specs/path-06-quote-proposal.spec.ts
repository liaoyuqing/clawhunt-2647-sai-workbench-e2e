// 路径 06：报价草稿 → 核实假设 → 提交 → 主管/财务双人审批 → 导出 PDF → 方案书生成、重写、审批、导出。
import { mkdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { test, expect } from '../fixtures/test-base';
import { seedRun, runSuffix, loginAs, switchTo, createLeadViaUi } from '../fixtures/seed';

const artifacts = path.resolve('reports/artifacts');

test('路径 06 报价与方案书双人审批及导出', async ({ page, request }, testInfo) => {
  const seed = await seedRun(request, runSuffix(testInfo));
  await loginAs(page, 'sales_a');
  const lead = await createLeadViaUi(page, seed.enterprises[2].id);

  // 负面断言：报价未审批时不能生成方案书
  await page.getByTestId('proposal-generate').click();
  await expect(page.getByTestId('action-error')).toContainText('E_QUOTE_NOT_APPROVED');

  await page.getByTestId('quote-generate').click();
  await expect(page.getByTestId('quote-status')).toHaveText('draft');
  await expect(page.getByTestId('quote-status')).toBeVisible();

  // 负面断言：未审批时导出被拒绝（接口 409，而非按钮置灰）
  await page.getByTestId('quote-export').click();
  await expect(page.getByTestId('action-error')).toContainText('E_APPROVAL_REQUIRED');

  // 负面断言：假设未核实不能提交审批
  await page.getByTestId('quote-submit').click();
  await expect(page.getByTestId('action-error')).toContainText('E_ASSUMPTIONS_UNVERIFIED');

  let quoteState = await (await page.request.get('/api/leads/' + lead.id)).json();
  const quote = quoteState.quote;
  expect(quote.assumptions.length).toBe(2);
  for (const assumption of quote.assumptions) {
    await page.getByTestId('verify-' + assumption.id).click();
    await expect(page.getByTestId('assumption-' + assumption.id)).toContainText('已核实');
  }
  await page.getByTestId('quote-submit').click();
  await expect(page.getByTestId('quote-status')).toHaveText('pending_approval');

  // 主管登录并审批
  await switchTo(page, 'supervisor');
  await page.getByTestId('tab-approvals').click();
  await page.getByTestId('approve-quote-' + quote.id).click();
  await expect(page.getByTestId('quote-approval-status-' + quote.id)).toHaveText('pending_approval');

  // 负面断言：同一账号不能完成第二次审批
  await page.getByTestId('approve-quote-' + quote.id).click();
  await expect(page.getByTestId('approvals-error')).toContainText('E_DUAL_CONTROL_SAME_USER');

  // 财务（另一个账号）登录并审批
  await switchTo(page, 'finance');
  await page.getByTestId('tab-approvals').click();
  await page.getByTestId('approve-quote-' + quote.id).click();
  await expect(page.getByTestId('approve-quote-' + quote.id)).toHaveCount(0);

  quoteState = await (await page.request.get('/api/quotes/' + quote.id)).json();
  expect(quoteState.quote.status).toBe('approved');
  expect(quoteState.quote.approvals.map((item: any) => item.role)).toEqual(['supervisor', 'finance']);

  // 回到业务员导出 PDF
  await switchTo(page, 'sales_a');
  await page.getByTestId('lead-item-' + lead.id).click();
  await expect(page.getByTestId('quote-status')).toHaveText('approved');
  await mkdir(artifacts, { recursive: true });
  const quoteDownload = page.waitForEvent('download');
  await page.getByTestId('quote-export').click();
  const quoteFile = await quoteDownload;
  expect(quoteFile.suggestedFilename()).toBe('quote.pdf');
  const quotePath = path.join(artifacts, 'quote.pdf');
  await quoteFile.saveAs(quotePath);
  expect((await readFile(quotePath)).subarray(0, 5).toString()).toBe('%PDF-');

  // 方案书：生成 → 重写一章 → 提交 → 双人审批 → 导出
  await page.getByTestId('proposal-generate').click();
  await expect(page.getByTestId('proposal-status')).toHaveText('draft');
  const originalBody = await page.getByTestId('chapter-body-0').textContent();

  await page.getByTestId('chapter-rewrite-0').click();
  await expect(page.getByTestId('action-error')).toContainText('E_INSTRUCTION_REQUIRED');
  await page.getByTestId('chapter-instruction-0').fill('补充 ROI 测算与验收口径');
  await page.getByTestId('chapter-rewrite-0').click();
  await expect(page.getByTestId('chapter-version-0')).toHaveText('v2');
  await expect(page.getByTestId('chapter-body-0')).not.toHaveText(originalBody ?? '');

  await page.getByTestId('proposal-submit').click();
  await expect(page.getByTestId('proposal-status')).toHaveText('pending_approval');
  await page.getByTestId('proposal-export').click();
  await expect(page.getByTestId('action-error')).toContainText('E_APPROVAL_REQUIRED');

  const proposalState = await (await page.request.get('/api/leads/' + lead.id)).json();
  const proposal = proposalState.proposal;
  await switchTo(page, 'supervisor');
  await page.getByTestId('tab-approvals').click();
  await page.getByTestId('approve-proposal-' + proposal.id).click();
  await expect(page.getByTestId('proposal-approval-status-' + proposal.id)).toHaveText('pending_approval');

  await switchTo(page, 'finance');
  await page.getByTestId('tab-approvals').click();
  await page.getByTestId('approve-proposal-' + proposal.id).click();
  await expect(page.getByTestId('approve-proposal-' + proposal.id)).toHaveCount(0);

  const approvedProposal = await (await page.request.get('/api/proposals/' + proposal.id)).json();
  expect(approvedProposal.proposal.status).toBe('approved');
  expect(approvedProposal.proposal.approvals.map((item: any) => item.role)).toEqual(['supervisor', 'finance']);

  await switchTo(page, 'sales_a');
  await page.getByTestId('lead-item-' + lead.id).click();
  const proposalDownload = page.waitForEvent('download');
  await page.getByTestId('proposal-export').click();
  const proposalFile = await proposalDownload;
  expect(proposalFile.suggestedFilename()).toBe('proposal.pdf');
  const proposalPath = path.join(artifacts, 'proposal.pdf');
  await proposalFile.saveAs(proposalPath);
  expect((await readFile(proposalPath)).subarray(0, 5).toString()).toBe('%PDF-');

  const audit = await (await page.request.get(`/api/audit?entity_type=proposal&entity_id=${proposal.id}`)).json();
  const actions = audit.events.map((event: any) => event.action);
  expect(actions).toContain('chapter_rewritten');
  expect(actions.filter((action: string) => action === 'approved').length).toBe(2);
});
