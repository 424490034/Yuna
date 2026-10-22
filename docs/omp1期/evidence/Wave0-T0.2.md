# Wave 0 · T0.2 证据 — Anthropic 压缩 beta 契约探针

> 任务：`openspec/changes/2026-10-21-ide-kernel-runtime-phase1/tasks.md` → T0.2
> 落点：`src/main/utils/aiRuntime/ide/chat/nativeCompaction/anthropicCompactionProbe.ts`
> 执行器：`scripts/probe-anthropic-compaction.ts`
> 机器记录：`docs/omp1期/evidence/T0.2-anthropic-compaction-probe.json`

## 1. 探针契约

按 `docs/omp1期/02-原生压缩-Anthropic.md` §3.2 与外部成熟运行时的实际请求构造：

| 项 | 取值 |
|---|---|
| 方法与地址 | `POST {端点}/messages` |
| 端点规整 | 端点缺版本段时补 `/v1`；已含 `/messages` 时不重复拼接 |
| 关键请求头 | `anthropic-beta: compact-2026-09-04`、`anthropic-version: 2023-06-01`、`x-api-key`、`content-type: application/json` |
| 请求体 | `model`、`max_tokens`、`messages`（与常规轮同源）、`compaction: { type: 'summarize' }` |
| 请求次数 | 1 次（不做重试） |

响应解析同时兼容普通 JSON 与事件流两种形态，取出顶层字段名、内容块类型列表、压缩块字段名、签名是否存在，并据此给出权限结论与契约结论。

## 2. 凭据前置探测（阶段 0 · 0.7）

只输出存在性与计数，不打印密钥与域名。

| 探测项 | 结果 |
|---|---|
| `anthropic` 厂商账户数 | **0** |
| `anthropic-messages` 协议账户数 | 2 |
| 端点形态 | 均为 `custom-relay`（第三方中转） |
| 凭据可用性 | 打包态凭据库中 2 个账户均有可用凭据（长度 51）；开发态凭据库无凭据 |

凭据库位置（阶段 0 体检结论）：`%APPDATA%\Yuna\yuanx-providers.json`（打包态）、`%APPDATA%\Yuna-dev\yuanx-providers.json`（开发态），账户与密钥分别位于 `providerAccounts` 与 `providerSecrets` / `apiKeys` 字段；`~/.openclaw/openclaw.json` 的 `models.providers` 是账户清单真源。

## 3. 探针实测结果

执行命令：`pnpm exec tsx scripts/probe-anthropic-compaction.ts`

| 观测项 | 取值 |
|---|---|
| 端点形态 | `custom-relay` |
| 探测模型 | 该端点自有模型（`anthropic-messages` 协议账户下非 Claude 族模型） |
| HTTP 状态 | `200` |
| 响应内容类型 | `application/json; charset=utf-8` |
| 响应顶层字段 | `id`、`type`、`role`、`content`、`stop_reason`、`model`、`usage` |
| 内容块类型 | `text`（**无** `compaction`） |
| 压缩块字段 | 空 |
| 带签名压缩块 | 否 |
| 权限结论 | `allowed` |
| 契约结论 | `mismatch` |

**结论**：该端点完整实现了 Anthropic Messages 响应契约（顶层字段与内容块结构齐备），但**忽略了压缩请求位**（`compaction: { type: 'summarize' }` 与 `anthropic-beta: compact-2026-09-04` 头均未生效），返回的是普通文本补全而非压缩块。

### 探测过程中的路径修正

首轮探针命中 `200` + `text/html`，原因是端点缺版本段时打到了网关首页。本仓 `src/main/utils/aiRuntime/core/modelFactory.ts` 的 `resolveAnthropicBaseUrl` 已明确记载该失败形态（裸域名会打到网关 SPA 首页得到 200 + HTML，SDK 表现为流立即结束且无 finish chunk）。据此在共享模块 `anthropicCompactionProbe.ts` 中补入 `buildAnthropicMessagesUrl` 版本段规整，并补 4 条单测锁定（含「已含 `/messages` 不重复拼接」）。修正后探针取得确定的 JSON 响应。

## 4. 判定：R1 触发

`tasks.md` T0.2 证据口径为「探针记录落档（响应字段、权限结论）；失败即判定 R1 触发并切备选方案」。

- 探针已执行、记录已落档 → **T0.2 的交付物完成**。
- 当前环境下**不存在可用原生压缩端点**：官方 Anthropic 厂商凭据缺失（0 个账户），唯一可达的 `anthropic-messages` 端点为第三方中转且未实现压缩 beta → **R1 触发**。
- 按启动包 §2 决策表 A6 自动切备选路线：不实现 provider 原生压缩，转「本地摘要降本」优化；WS-A 相关后续任务（T4.1 / T4.2 / T4.3 / T4.4 / T4.5）在补齐官方 Anthropic 凭据前标注跳过原因。

### 未覆盖部分（不得伪造通过）

官方端点 `api.anthropic.com` 的压缩 beta 行为**本轮未验证**——本机无 `anthropic` 厂商凭据。已实测的仅是第三方中转端点。补齐凭据后需重跑 `pnpm exec tsx scripts/probe-anthropic-compaction.ts` 复测。

## 5. 对照检查 C1~C7

| 检查项 | 结论 | 依据 |
|---|---|---|
| C1 落点与基线表一致 | ✓ | 基线表 T0.2 行「本仓落点」为 `ide/chat/nativeCompaction/`（探针），实际落在 `src/main/utils/aiRuntime/ide/chat/nativeCompaction/anthropicCompactionProbe.ts` |
| C2 行为要点覆盖 | ✓ | 「用真实请求核对响应结构与账号权限」双结论齐备；失败即触发 R1 并切备选 |
| C3 搬运方式口径 | ✓ | 复用公开契约：beta 标志值、接口版本、请求体形状、压缩块字段名均取自 Anthropic 公开契约，无私有格式复刻 |
| C4 端点范围 | ✓ | 仅对 `anthropic-messages` 协议端点发探针请求；聚合端点已在 T0.1 判定层拦截 |
| C5 传输复用 | ✓ | 复用本仓端点版本段规整口径；探针只发 1 次不重试，错误分类交由传输层既有能力承担 |
| C6 无新增依赖 | ✓ | 仅用 Node 内置 `fetch`，未新增依赖 |
| C7 验收判据达成 | ✓ | 探针记录落档（响应字段、权限结论齐备），并给出 R1 判定与备选路线 |

## 6. 门禁结果

| 门禁 | 命令 | 结果 |
|---|---|---|
| typecheck | `pnpm run typecheck` | exit 0 |
| jest（改动目录） | `npx jest src/main/utils/aiRuntime/ide/chat/nativeCompaction` | 2 套件 / 34 用例全绿 |
| rules | `pnpm run rules:check` | 通过 |

## 7. 脱敏确认

探针记录、终端摘要、证据文档三处均不含 API Key、不含完整端点地址；仅保留端点形态标识（`custom-relay`）、状态码、内容类型与字段名。
