# 文件证据清单与画面说明

截图与 trace 均由 Playwright 在用例失败瞬间自动采集（`screenshot: only-on-failure`、`trace: retain-on-failure`）。
每个文件旁边给出同值文本日志，便于不打开图片也能核对。

## 1-screenshot-test-failed-1.png

- 路径：`reports/artifacts/invalid/1-screenshot-test-failed-1.png`（53294 字节，1280x720）
- 画面状态：工作台线索详情页；顶栏「业务员 A（sales_a）· sales」；右侧分档徽标为「分档 未判定」，规模/意向/预算均为「-」；
  AI 初判区块显示浅红错误条「AI 初判失败：E_LLM_SCHEMA · LLM 输出不是 JSON 对象（场景 invalid-structure）」，
  其下不存在「初判摘要」卡片；再往下是等级调整、企业信息补全、录音同意与转写等区块。
- 同值文本日志：`reports/invalid-llm-run.json` → `failedTests[0].errors[0]` 含 `E_LLM_SCHEMA` 与 `assessment-summary` 未找到；
  接口回查字段见 `stage=assessment_failed`、`assessment_error.code=E_LLM_SCHEMA`（用例内断言并通过）。

## 1-trace-trace.zip

- 路径：`reports/artifacts/invalid/1-trace-trace.zip`（197649 字节）
- 内容：该用例从 seed、登录、创建线索、打开详情到最终断言失败的全部网络与 DOM 快照；可用 `npx playwright show-trace <文件>` 打开。

## 2-screenshot-test-failed-1.png

- 路径：`reports/artifacts/invalid/2-screenshot-test-failed-1.png`（58093 字节，1280x720）
- 画面状态：同类详情页，企业为「示例企业乙-<后缀>」，错误条为「AI 初判失败：E_LLM_OUT_OF_BOUNDS · 维度 intent 取值 Z 超出 A/B/C（场景 invalid-bounds）」；
  分档仍为「未判定」，初判摘要不存在。
- 同值文本日志：`reports/invalid-llm-run.json` → `failedTests[1].errors[0]` 含 `E_LLM_OUT_OF_BOUNDS`；接口回查 `assessment_error.code=E_LLM_OUT_OF_BOUNDS`。

## 2-trace-trace.zip

- 路径：`reports/artifacts/invalid/2-trace-trace.zip`（216609 字节）
- 内容：第二类非法输出的完整 trace（含越界值 Z 的返回体与页面错误态）。

## 导出 PDF

- `reports/artifacts/quote.pdf`：双人审批通过后由业务员导出的报价单，`%PDF-1.4` 头，含报价行与合计。
- `reports/artifacts/proposal.pdf`：方案书经主管与财务双人审批后导出，`%PDF-1.4` 头，含重写后的章节。
