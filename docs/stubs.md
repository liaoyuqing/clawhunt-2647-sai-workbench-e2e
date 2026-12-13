# 外部依赖桩与替换点

被测工作台把 S2-IAM、S3-SALES、ASR 与 LLM 全部桩化。服务端只调用 `e2e/fixtures/stubs.ts` 与
`app/server/llm.ts` 中的纯函数，不发起任何真实网络请求；`app/server/outbound.ts` 会包装 `fetch`，
任何非回环请求都会被记录并抛 `E_OUTBOUND_BLOCKED`，测试层再用 `context.route` 二次拦截。

## S2-IAM 身份与数据范围

| 项 | 内容 |
| --- | --- |
| 真实接口 | `POST /iam/v1/sessions`、`GET /iam/v1/users`、`GET /iam/v1/scopes` |
| 桩实现 | `iamDirectory()` 与 `app/server/store.ts` 的内存会话表 |
| 请求字段 | `user_key`、`org_id`、`role` |
| 响应字段 | `user_id`、`display_name`、`role`、`data_scope` |
| 替换方式 | 登录改为调用 IAM 会话接口，用返回的 `user_id` 与 `data_scope` 建立服务端会话；数据范围判定保留在 `assertReadable`，按 IAM 返回的 scope 取并集 |

当前固定 4 个虚构账号：业务员 A、业务员 B、招商主管、财务；数据范围规则为「业务员仅本人线索，主管与财务可读全部，审批页仅主管与财务」。

## S3-SALES 线索同步

| 项 | 内容 |
| --- | --- |
| 真实接口 | `POST /sales/v1/leads/{lead_id}/sync` |
| 桩实现 | `salesSync()`，调用记录写入 `/api/test/stubs` 的 `calls[]` |
| 请求字段 | `lead_id`、`tier`、`owner_user_id`、`updated_fields` |
| 响应字段 | `external_id`、`synced_at`、`status` |
| 替换方式 | 在 `syncSales()` 内改为带服务端凭据的 HTTP 调用，保留失败重试与审计；测试用 `stubCalls` 断言调用发生过 |

## ASR 转写

| 项 | 内容 |
| --- | --- |
| 真实接口 | `POST /asr/v1/transcriptions`（multipart） |
| 桩实现 | `asrTranscribe()`，按文件名与字节数派生固定虚构文本 |
| 请求字段 | `audio_filename`、`audio_bytes`、`language` |
| 响应字段 | `transcript`、`duration_ms`、`segments[]` |
| 替换方式 | 把 `e2e/fixtures/audio/sample.wav` 替换为真实录音流，调用转写接口后写入 `lead.transcript` 与 `duration_ms`；上传前的同意校验与软删逻辑不变 |

## FakeLLM

| 项 | 内容 |
| --- | --- |
| 真实接口 | `POST /llm/v1/chat/completions` |
| 桩实现 | `runScenario()` 按场景键返回固定 JSON，随后由 `validateAssessment`、`validateEnrich`、`validateMinutes`、`validateQuote`、`validateProposal`、`validateRewrite` 做结构与枚举校验 |
| 请求字段 | `task`、`scenario`、`payload` |
| 响应字段 | `content`（JSON 文本） |
| 替换方式 | 保留校验层，把 `runScenario()` 换成真实网关调用；非法输出场景 `invalid-structure`（非 JSON 自由文本）与 `invalid-bounds`（`intent` 不在 A/B/C 内）用于验证校验层必须拒绝 |

## 运行期注入点

- `APP_HOST`（默认回环）、`APP_PORT`（默认 8123）：被测服务监听地址与端口。
- `E2E_REUSE_SERVER=1`：复用已在运行的服务，默认由 Playwright 启动并在结束后关闭。
- `E2E_JSON_OUT`：指定 Playwright JSON 报告输出路径。
