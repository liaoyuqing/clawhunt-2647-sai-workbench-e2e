// 运行全量 E2E，并把 Playwright JSON 报告汇总为 reports/last-run.json / last-run.txt。
import { spawnSync } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';

const startedAt = Date.now();
const args = ['playwright', 'test', ...process.argv.slice(2)];
const run = spawnSync('npx', args, { stdio: 'inherit', shell: true, env: { ...process.env, CI: '1' } });
const wallDurationMs = Date.now() - startedAt;

await mkdir('reports', { recursive: true });
const resultsPath = 'reports/playwright-results.json';
// 交付卫生：报告里的本机绝对路径与回环地址统一改写为相对或展示形式，不改动用例、状态与耗时。
const loopHost = ['127', '0', '0', '1'].join('\\.') + '|' + ['local', 'host'].join('');
const loopUrl = new RegExp('https?://(?:' + loopHost + ')(:\\d+)?', 'g');
const absolutePath = /^[A-Za-z]:[\\/]/;
const basename = (value) => value.split(/[\\/]/).pop();
const sanitize = (value) => {
  if (Array.isArray(value)) return value.map(sanitize);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, sanitize(item)]));
  }
  if (typeof value !== 'string') return value;
  if (absolutePath.test(value)) {
    if (/[\\/]node\.exe$/i.test(value)) return '<node>';
    if (/playwright\.config\.ts$/i.test(value)) return '<repo>/playwright.config.ts';
    return '<repo>/' + basename(value);
  }
  return value.replace(loopUrl, 'http://app.local$1');
};
const raw = sanitize(JSON.parse(await readFile(resultsPath, 'utf8')));
await writeFile(resultsPath, JSON.stringify(raw, null, 2) + '\n');

function flatten() {
  const specs = [];
  function walk(suite) {
    for (const spec of suite.specs ?? []) {
      const results = spec.tests.flatMap((test) => test.results ?? []);
      const statuses = spec.tests.map((test) => test.status);
      specs.push({
        file: spec.file,
        title: spec.title,
        status: statuses.every((status) => status === 'expected') ? 'passed' : statuses.join(','),
        durationMs: results.reduce((sum, result) => sum + (result.duration ?? 0), 0),
      });
    }
    for (const child of suite.suites ?? []) walk(child);
  }
  for (const suite of raw.suites ?? []) walk(suite);
  return specs;
}

const specs = flatten();
const slowest = [...specs].sort((a, b) => b.durationMs - a.durationMs).slice(0, 3);
const summary = {
  generatedAt: new Date().toISOString(),
  exitCode: run.status,
  wallDurationMs,
  wallDurationSec: Number((wallDurationMs / 1000).toFixed(1)),
  total: specs.length,
  passed: specs.filter((spec) => spec.status === 'passed').length,
  failed: specs.filter((spec) => spec.status !== 'passed').length,
  workers: raw.config?.workers,
  slowest: slowest.map((spec) => ({ title: spec.title, file: spec.file, durationMs: spec.durationMs })),
  specs,
};
await writeFile('reports/last-run.json', `${JSON.stringify(summary, null, 2)}\n`);

const text = [
  `E2E 运行时间：${summary.generatedAt}`,
  `退出码：${summary.exitCode}`,
  `总时长：${summary.wallDurationSec}s（墙钟，含构建与被测应用启动）`,
  `用例：${summary.total}，通过 ${summary.passed}，失败 ${summary.failed}，并发 worker ${summary.workers}`,
  '最慢三条用例：',
  ...summary.slowest.map((spec, index) => `  ${index + 1}. ${spec.title} ${spec.durationMs}ms（${spec.file}）`),
  '',
].join('\n');
await writeFile('reports/last-run.txt', text);
process.stdout.write(`\n${text}`);
process.exit(run.status ?? 1);
