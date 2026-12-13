// 静态检查：e2e 规格与页面对象中禁止固定等待（waitForTimeout / sleep）。
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';

const roots = ['e2e', 'app/web/src'];
const banned = [/waitForTimeout\s*\(/, /\bsleep\s*\(\s*\d+/];
const offenders = [];

async function walk(dir) {
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'node_modules' || entry.name === 'dist') continue;
      await walk(full);
      continue;
    }
    if (!/\.(ts|tsx|mjs|js)$/.test(entry.name)) continue;
    const text = await readFile(full, 'utf8');
    text.split(/\r?\n/).forEach((line, index) => {
      for (const rule of banned) {
        if (rule.test(line)) offenders.push(`${full}:${index + 1}: ${line.trim()}`);
      }
    });
  }
}

for (const dir of roots) await walk(path.resolve(dir));
if (offenders.length) {
  process.stderr.write(`固定等待检查失败，共 ${offenders.length} 处：\n${offenders.join('\n')}\n`);
  process.exit(1);
}
process.stdout.write('固定等待检查通过：e2e 与前端源码未出现 waitForTimeout/sleep\n');
