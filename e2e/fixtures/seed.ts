// 虚构数据种子：每次用例生成唯一后缀，企业名一律由「代号-后缀」组成，禁止硬编码企业名。
import type { APIRequestContext, Page, TestInfo } from '@playwright/test';

type PlaywrightFactory = typeof import('playwright-core');
import { expect } from '@playwright/test';

export interface SeedUser {
  id: string;
  user_key: string;
  display_name: string;
  role: 'sales' | 'supervisor' | 'finance';
}

export interface SeedEnterprise {
  id: string;
  name: string;
  industry: string;
  employees: string;
  region: string;
  funding_stage: string;
}

export interface SeedData {
  run_suffix: string;
  users: SeedUser[];
  enterprises: SeedEnterprise[];
}

export function runSuffix(testInfo: TestInfo): string {
  const salt = Math.random().toString(36).slice(2, 6);
  return `w${testInfo.workerIndex}p${testInfo.parallelIndex}-${Date.now().toString(36)}-${salt}`;
}

export async function seedRun(request: APIRequestContext, suffix?: string): Promise<SeedData> {
  const response = await request.post('/api/test/seed', { data: { run_suffix: suffix } });
  expect(response.ok()).toBeTruthy();
  return (await response.json()) as SeedData;
}

export function userOf(seed: SeedData, role: SeedUser['role'], index = 0): SeedUser {
  const matched = seed.users.filter((user) => user.role === role);
  const user = matched[index];
  if (!user) throw new Error(`种子数据缺少角色 ${role} 的第 ${index + 1} 个账号`);
  return user;
}

export async function loginAs(page: Page, userKey: string): Promise<void> {
  const response = await page.request.post('/api/auth/login', { data: { user_key: userKey } });
  expect(response.ok()).toBeTruthy();
  await page.goto('/');
  await expect(page.getByTestId('workspace')).toBeVisible();
  await expect(page.getByTestId('current-user')).toContainText(userKey);
}

export async function switchTo(page: Page, userKey: string): Promise<void> {
  await page.getByTestId('logout').click();
  await expect(page.getByTestId('login-screen')).toBeVisible();
  await loginAs(page, userKey);
}

export async function createLeadViaUi(page: Page, enterpriseId: string, contact = '联系人 A'): Promise<any> {
  await expect(page.locator(`[data-testid="enterprise-select"] option[value="${enterpriseId}"]`)).toHaveCount(1);
  await page.getByTestId('enterprise-select').selectOption(enterpriseId);
  await page.getByTestId('contact-input').fill(contact);
  const [response] = await Promise.all([
    page.waitForResponse((candidate) => candidate.url().endsWith('/api/leads') && candidate.request().method() === 'POST'),
    page.getByTestId('create-lead').click(),
  ]);
  expect(response.status()).toBe(201);
  const lead = (await response.json()) as any;
  await expect(page.getByTestId('lead-detail')).toBeVisible();
  return lead;
}

export async function createClient(playwright: PlaywrightFactory, baseURL: string, userKey: string): Promise<APIRequestContext> {
  const client = await playwright.request.newContext({ baseURL });
  const response = await client.post('/api/auth/login', { data: { user_key: userKey } });
  expect(response.ok()).toBeTruthy();
  return client;
}

export async function postJson(page: Page, url: string, data?: unknown) {
  return page.request.post(url, { data });
}

export async function getJson(page: Page, url: string) {
  return page.request.get(url);
}

export function enterpriseCodeOrder(seed: SeedData): SeedEnterprise[] {
  return seed.enterprises.slice(0, 3);
}
