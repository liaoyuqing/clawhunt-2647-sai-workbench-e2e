# 运行报告（最新一次全量）

- 生成时间：2026-12-13T04:18:38.753Z
- 命令：`npm run e2e`（CI=1，headless chromium，3 workers）
- 退出码：0
- 用例：7 个，通过 7，失败 0
- 墙钟总时长：15.6s（含前端构建与被测应用启动；Playwright 自身报告 7 passed (14.0s)）

## 逐用例耗时

| 用例 | 文件 | 状态 | 耗时 |
| --- | --- | --- | --- |
| 路径 01 线索初判与人工调级写回 | path-01-lead-intake.spec.ts | passed | 1812ms |
| 路径 02 企业信息补全与三字段采纳 | path-02-enrich.spec.ts | passed | 2015ms |
| 路径 03 疑似重复标记与人工清除 | path-03-duplicate.spec.ts | passed | 1232ms |
| 路径 04 主管复核分配建议并变更负责人 | path-04-review.spec.ts | passed | 1273ms |
| 路径 05 录音转写纪要与写回撤销 | path-05-recording.spec.ts | passed | 1848ms |
| 路径 06 报价与方案书双人审批及导出 | path-06-quote-proposal.spec.ts | passed | 3593ms |
| 出站请求零放行且角色数据范围正确 | outbound-and-roles.spec.ts | passed | 1669ms |

## 最慢三条

1. 路径 06 报价与方案书双人审批及导出：3593ms
2. 路径 02 企业信息补全与三字段采纳：2015ms
3. 路径 05 录音转写纪要与写回撤销：1848ms

## 非法输出证据（AC3，预期红）

命令：`npm run e2e:invalid`。两个用例按设计失败，退出码 1；脚本校验截图与 trace 均存在且非空后以 0 结束。

| 用例 | 截图 | 字节 | trace | 字节 |
| --- | --- | --- | --- | --- |
| 非法输出-结构（E_LLM_SCHEMA） | reports/artifacts/invalid/1-screenshot-test-failed-1.png | 53294 | reports/artifacts/invalid/1-trace-trace.zip | 197649 |
| 非法输出-越界（E_LLM_OUT_OF_BOUNDS） | reports/artifacts/invalid/2-screenshot-test-failed-1.png | 58093 | reports/artifacts/invalid/2-trace-trace.zip | 216609 |

原始产物位于 `test-results/invalid-llm-*`（运行时生成，不提交）；结构化的路径、字节数与失败原因见 `reports/invalid-llm-run.json`。

## 匿名访问复核

- 未登录、未使用任何 token，直接 `git ls-remote` 与 `git clone --depth 1` 公开仓库成功，main 分支共 58 个文件。
- 匿名克隆后可读取 README.md、e2e/specs 六条主路径、reports/run-report.md 与本报告，未出现 404 或权限拦截。
- 仓库内报告已去除本机绝对路径与回环地址，仅保留 `<node>`、`<repo>/…` 与展示用主机名，便于公开复核。

## 其他产物

- `reports/playwright-results.json`：Playwright JSON 报告（逐用例步骤与耗时；本机路径与回环地址已改为相对形式）。
- `reports/last-run.json` / `reports/last-run.txt`：退出码、墙钟总时长、最慢三条。
- `reports/artifacts/quote.pdf`：路径 06 导出的报价 PDF（941 字节，%PDF- 头）。
- `reports/artifacts/proposal.pdf`：路径 06 导出的方案书 PDF（936 字节，%PDF- 头）。
- `reports/artifacts/invalid/`：AC3 截图与 trace 的稳定副本。
