// 路径 05：登记同意 → 上传虚构音频 → 转写（桩）→ 纪要 → 编辑 → 差异预览 → 写回 → 撤销。
import path from 'node:path';
import { test, expect } from '../fixtures/test-base';
import { seedRun, runSuffix, loginAs, createLeadViaUi } from '../fixtures/seed';

const audio = path.resolve('e2e/fixtures/audio/sample.wav');

test('路径 05 录音转写纪要与写回撤销', async ({ page, request }, testInfo) => {
  const seed = await seedRun(request, runSuffix(testInfo));
  await loginAs(page, 'sales_a');
  const lead = await createLeadViaUi(page, seed.enterprises[1].id);
  expect(lead.consent.granted).toBe(false);

  // 负面断言：未登记同意时上传被拒绝
  await page.getByTestId('recording-input').setInputFiles(audio);
  await page.getByTestId('upload-recording').click();
  await expect(page.getByTestId('action-error')).toContainText('E_CONSENT_REQUIRED');
  let state = await (await page.request.get('/api/leads/' + lead.id)).json();
  expect(state.transcript).toBeNull();

  await page.getByTestId('consent-grant').click();
  await expect(page.getByTestId('consent-state')).toContainText('已登记');

  await page.getByTestId('upload-recording').click();
  await expect(page.getByTestId('action-error')).toHaveCount(0);
  await page.getByTestId('transcribe').click();
  await expect(page.getByTestId('transcript')).toContainText('虚构转写');

  await page.getByTestId('minutes-generate').click();
  await expect(page.getByTestId('minutes-next-action')).toHaveValue('下周三前发送试点方案');
  await page.getByTestId('minutes-next-action').fill('下周三前提交试点方案');
  await page.getByTestId('save-minutes').click();
  await page.getByTestId('preview-diff').click();
  await expect(page.getByTestId('diff-next_action')).toContainText('下周三前提交试点方案');

  await page.getByTestId('writeback').click();
  await expect(page.getByTestId('minutes-versions')).toContainText('v1:written_back');
  state = await (await page.request.get('/api/leads/' + lead.id)).json();
  expect(state.next_action).toBe('下周三前提交试点方案');

  await page.getByTestId('undo-writeback').click();
  await expect(page.getByTestId('minutes-versions')).toContainText('v1:deleted');
  state = await (await page.request.get('/api/leads/' + lead.id)).json();
  expect(state.next_action).toBeNull();
  const version = state.minutes.find((item: any) => item.version === 1);
  expect(version.status).toBe('deleted');
  expect(version.deleted_at).toBeTruthy();

  // 负面断言：没有可撤销的写回时再次撤销被拒绝
  const again = await page.request.post(`/api/leads/${lead.id}/minutes/undo`);
  expect(again.status()).toBe(409);
  expect((await again.json()).error.code).toBe('E_NOTHING_TO_UNDO');

  const audit = await (await page.request.get(`/api/audit?entity_type=lead&entity_id=${lead.id}`)).json();
  const actions = audit.events.map((event: any) => event.action);
  expect(actions).toContain('minutes_written_back');
  expect(actions).toContain('minutes_writeback_undone');
  const undone = audit.events.find((event: any) => event.action === 'minutes_writeback_undone');
  expect(undone.changes[0].new_value).toBeNull();
});
