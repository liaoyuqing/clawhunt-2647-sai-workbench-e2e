// AC3 验证：让 FakeLLM 返回两类非法输出，确认相应用例「失败」并真实产出截图与 trace。
import { spawnSync } from 'node:child_process';
import { copyFile, mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';

const jsonOut = 'reports/invalid-llm-results.json';
await mkdir('reports', { recursive: true });
await rm('test-results', { recursive: true, force: true });
await rm(jsonOut, { force: true });

const startedAt = Date.now();
const run = spawnSync(
  'npx',
  ['playwright', 'test', '--config', 'playwright.invalid.config.ts', 'e2e/invalid/invalid-llm.spec.ts'],
  {
  stdio: 'inherit',
  shell: true,
  env: { ...process.env, CI: '1', E2E_JSON_OUT: jsonOut },
});
const wallDurationMs = Date.now() - startedAt;
const raw = JSON.parse(await readFile(jsonOut, 'utf8'));

const failures = [];
function walk(suite) {
  for (const spec of suite.specs ?? []) {
    const results = spec.tests.flatMap((test) => test.results ?? []);
    const failed = spec.tests.some((test) => test.status !== 'expected') || results.some((r) => r.status !== 'passed');
    if (!failed) continue;
    const attachments = results.flatMap((result) => result.attachments ?? []);
    failures.push({
      title: spec.title,
      file: spec.file,
      errors: results.flatMap((result) => (result.errors ?? []).map((e) => e.message ?? '')),
      attachments: attachments.map((a) => ({ name: a.name, contentType: a.contentType, path: a.path })),
    });
  }
  for (const child of suite.suites ?? []) walk(child);
}
for (const suite of raw.suites ?? []) walk(suite);

const problems = [];
const checked = [];
for (const failure of failures) {
  const screenshot = failure.attachments.find((a) => a.name === 'screenshot');
  const trace = failure.attachments.find((a) => a.name === 'trace');
  for (const [kind, attachment] of [['screenshot', screenshot], ['trace', trace]]) {
    if (!attachment || !attachment.path) {
      problems.push(`${failure.title}: 缺少 ${kind}`);
      continue;
    }
    const relative = path.relative(process.cwd(), attachment.path);
    try {
      const info = await stat(attachment.path);
      if (info.size <= 0) problems.push(`${failure.title}: ${kind} 文件为空`);
      const copyName = `${failures.indexOf(failure) + 1}-${kind}-${path.basename(attachment.path)}`;
      const copiedTo = path.join('reports/artifacts/invalid', copyName);
      await mkdir(path.dirname(copiedTo), { recursive: true });
      await copyFile(attachment.path, copiedTo);
      checked.push({ test: failure.title, kind, file: relative, bytes: info.size, copiedTo });
    } catch {
      problems.push(`${failure.title}: ${kind} 文件不存在（${relative}）`);
    }
  }
}

if (run.status === 0) problems.push('非法输出用例本应失败，但整体运行退出码为 0');
if (failures.length < 2) problems.push(`应至少有两个非法输出用例失败，实际 ${failures.length}`);

const summary = {
  generatedAt: new Date().toISOString(),
  exitCode: run.status,
  wallDurationMs,
  failedTests: failures.map((failure) => ({ title: failure.title, file: failure.file, errors: failure.errors })),
  artifacts: checked,
  problems,
};
await writeFile('reports/invalid-llm-run.json', `${JSON.stringify(summary, null, 2)}\n`);

const lines = [
  `非法输出验证：退出码 ${run.status}，失败用例 ${failures.length}，总时长 ${(wallDurationMs / 1000).toFixed(1)}s`,
  ...failures.map((failure, index) => `  ${index + 1}. ${failure.title}`),
  '产出文件：',
  ...checked.map((artifact) => `  ${artifact.kind}: ${artifact.file} (${artifact.bytes} bytes) → ${artifact.copiedTo}`),
];
if (problems.length) lines.push('问题：', ...problems.map((problem) => `  - ${problem}`));
process.stdout.write(`\n${lines.join('\n')}\n`);
process.exit(problems.length ? 1 : 0);
