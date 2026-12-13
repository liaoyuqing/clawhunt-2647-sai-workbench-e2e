# 招商 AI 工作台六条主路径 Playwright E2E

本仓库交付 S5-SAI-044 的端到端测试套件，以及一套**最小但真实可运行**的被测工作台（React + TypeScript 前端、
Fastify/TypeScript 模拟服务），用于在 S3-SALES / S2-IAM 尚未交付时先验证六条主路径与对应的负面断言。
所有外部模块（IAM、SALES 同步、ASR）与 LLM 均已桩化，运行期不发起任何真实网络请求。

## 交付物

| 路径 | 说明 |
| --- | --- |
| `e2e/specs/path-01-lead-intake.spec.ts` … `path-06-quote-proposal.spec.ts` | 六条主路径，每条含负面断言 |
| `e2e/specs/outbound-and-roles.spec.ts` | 出站拦截与角色数据范围 |
| `e2e/fixtures/seed.ts` | 虚构数据种子与登录/建线索辅助 |
| `e2e/fixtures/fakellm.ts` | FakeLLM 场景（含两类非法输出） |
| `e2e/fixtures/stubs.ts` | IAM / SALES / ASR 桩 |
| `e2e/invalid/invalid-llm.spec.ts` | AC3 证据用例（预期失败） |
| `playwright.config.ts` / `playwright.invalid.config.ts` | 常规与非法输出两套配置 |
| `app/` | 被测工作台：Fastify API + React 页面 |
| `ci/e2e.yml` | 可直接使用的 GitHub Actions 片段 |
| `reports/` | 真实运行报告、PDF 产物、非法输出截图与 trace 副本 |
| `docs/checks/ac-states.log` | 机器可读证据表（AC、状态项、期望值、实测值、证据文件） |

## 目录结构

```text
app/server/        Fastify 服务：路由、内存存储、校验、PDF、出站守卫
app/web/           React 工作台（Vite 构建后由同一服务托管）
e2e/fixtures/      种子、登录、桩、FakeLLM、测试基座
e2e/specs/         六条主路径 + 出站/角色
e2e/invalid/       AC3 预期失败用例
scripts/           运行、汇总、非法输出校验、禁止固定等待检查
docs/              桩替换点、证据说明、AC 证据表
reports/           运行报告与媒体证据
ci/                CI 片段
```

## 环境要求

- Node.js 20 及以上（本机实测 26.13.1）
- pnpm 11（本机实测 11.28.5）或 npm 10 及以上（本机实测 11.20.0）
- Chromium（由 Playwright 管理；本机复用 `%LOCALAPPDATA%\ms-playwright` 缓存，版本 1259）
- 不需要 Python、数据库、Redis、消息队列或任何外部账号；被测应用的数据存于进程内存，重启即清空

## 安装

```bash
pnpm install
# 或 npm install
npx playwright install chromium
```

预期：依赖安装成功，`node_modules` 就绪；Chromium 已可用（若本机已有对应版本则不会重复下载）。

## 构建与启动被测应用

```bash
npm run build          # Vite 构建前端到 app/web/dist，约 1-2s
npm start              # 启动 API + 静态前端，默认端口 8123
```

预期输出包含 `[sai-workbench] ready on port 8123`。健康检查：`GET /api/health` 返回 `{"ok":true}`。
监听地址与端口可用 `APP_HOST`、`APP_PORT` 覆盖；Playwright 默认会自行构建并启动服务，无需手工常驻。

## 运行测试

```bash
npm run typecheck      # 服务端 + 前端 + 测试代码，预期无输出且退出码 0
npm run lint:waits     # 预期输出「固定等待检查通过」
npm run e2e            # CI=1、headless、3 workers；自动构建并启停服务
```

预期输出（本机实测）：

```text
Running 7 tests using 3 workers
  ok 1 ... 路径 01 线索初判与人工调级写回 (1.8s)
  ...
  7 passed (14.0s)
退出码：0
总时长：15.6s（墙钟，含构建与被测应用启动）
用例：7，通过 7，失败 0，并发 worker 3
```

运行后生成：`reports/playwright-results.json`、`reports/last-run.json`、`reports/last-run.txt`、`reports/run-report.md`。
如需复用已启动的服务：`E2E_REUSE_SERVER=1 npm run e2e`。

## 非法输出证据（AC3）

```bash
npm run e2e:invalid
```

该命令让 FakeLLM 返回结构非法与内容越界两类输出，两个用例按设计失败；脚本随后校验 `test-results/` 下的截图与
`trace.zip` 均存在且非空，把副本写入 `reports/artifacts/invalid/`，并在 `reports/invalid-llm-run.json` 列出原始路径、
字节数与失败原因。本机实测：2 failed，截图 53294 / 58093 字节，trace 197649 / 216609 字节。

## 六条主路径

| # | 链路 | 关键负面断言 |
| --- | --- | --- |
| 01 | 新建线索→自动初判→侧栏分档→改一维等级并填原因→确认写回 | 另一业务员调级与查看均 403 |
| 02 | 企业信息补全→勾选 3 字段采纳→线索字段更新 | 只勾 2 个字段返回 400 `E_FIELDS_COUNT` |
| 03 | 疑似重复→标记「不是重复」→徽标消失 | 对非疑似线索重复清除返回 409 |
| 04 | 主管复核页审批分配建议→负责人变更 | 业务员无复核页签，策略与审批接口均 403 |
| 05 | 登记同意→上传虚构音频→转写→纪要→编辑→差异预览→写回→撤销 | 未同意上传 409；无写回可撤销时再撤销 409 |
| 06 | 报价草稿→核实假设→提交→主管+财务双审→导出 PDF→方案书→重写一章→提交→双审→导出 | 未批导出、未核实提交、同账号二次审批、未批生成方案书均被拒 |

所有负面断言校验的是**接口返回码与错误码**或页面错误条，而不是按钮样式变灰。

## 虚构数据与隔离

- 3 家虚构企业：名称统一为「示例企业甲/乙/丙-<运行后缀>」，种子脚本生成，不硬编码企业名。
- 4 个账号：业务员 A、业务员 B、招商主管、财务；1 名主管、1 名财务、2 名业务员。
- 每次用例用 `run_suffix`（含 workerIndex、parallelIndex、时间戳与随机串）隔离数据，3 workers 并行不串号。
- 录音使用 `e2e/fixtures/audio/sample.wav`（1.2 秒 440Hz 合成音），不含任何人声或真实个人信息。

## 桩与替换点

外部模块的桩替换点、对应真实接口路径、请求/响应字段见 [`docs/stubs.md`](docs/stubs.md)。LLM 的替换点在
`app/server/llm.ts` 的 `runScenario()`：保留 `validate*` 校验层，把场景函数换成真实网关调用即可。

## 数据一致性断言

写回、审批、撤销、负责人变更之后，用例都通过 `GET /api/leads/:id`、`GET /api/quotes/:id`、`GET /api/approvals`
或 `GET /api/audit` 回查状态，不依赖前端展示。被测服务的数据模型字段（UUID、org_id、软删、金额以分）
与需求中的 PostgreSQL 约定保持一致，便于后续替换为真实 DAO。

## CI

`ci/e2e.yml` 是完整可用的 GitHub Actions 工作流：安装依赖与 Chromium、类型检查、固定等待检查、六路径测试、
非法输出证据，并在结束时上传 `reports/` 与 `test-results/`。

## 证据

- `reports/run-report.md`：最新全量运行的总时长、逐用例耗时、最慢三条、AC3 产物清单。
- `reports/invalid-llm-run.json`：非法输出用例的失败原因与截图/trace 原始路径、副本路径、字节数。
- `reports/artifacts/quote.pdf`、`reports/artifacts/proposal.pdf`：双人审批后导出的真实 PDF。
- `reports/artifacts/invalid/*.png`、`*.zip`：AC3 截图与 trace 副本，画面说明见 [`docs/evidence.md`](docs/evidence.md)。
- `docs/checks/ac-states.log`：机器可读的 AC × 期望 × 实测 × 证据表。

## 已知限制

- 数据存于进程内存，服务重启后清空；这是为了在缺少 S3/S2 时仍能真实跑通链路，替换为 PostgreSQL 时字段形态不变。
- 仅在 Chromium headless 上验证；未覆盖 Firefox/WebKit。
- ASR 与 LLM 均为桩，转写文本与初判内容为固定虚构数据。
- 未包含真实录音上传的合规评估与真实 KMS 加密；上传前的同意登记与软删语义已覆盖。
