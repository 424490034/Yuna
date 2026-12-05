# 第十一期 OMP 同步（round 11）轨道 05：packages/ai 传输 / 流式 / 错误 / 类型

> 只读分析。上游 `D:\code\oh-my-pi`，HEAD `2c974c4c298004bdfd06ec43e153c5c7afabf1f8`（v19.4.1-636），基线 `0ba99d7b35`（19.2.1）。
> 下游 `D:\code\me\yuan-platform`，落点 `src/main/utils/aiRuntime/core`、`src/shared/types/codeCli.ts`、`src/main/utils/aiHelper/ai/provider`。
> 本文档不运行 pnpm/build/test。

## 1. 范围与方法

**范围**：`packages/ai` 全量（源码 + 测试 + CHANGELOG），聚焦语言模型抽象、SSE/流解析、传输重试/幂等、错误分类、usage/cost、tool-call 流、responses/messages/completions/gemini 协议适配、类型导出（breaking exports）。

**方法**：
- `git log 0ba99d7b35..HEAD -- packages/ai` 采集提交，按主题归并；结合 `CHANGELOG.md` 的 `[Unreleased]/[19.4.1]/[19.4.0]/[19.3.0]/[19.2.1]` 段核对功能级变化。
- 文件级 diff 统计：`packages/ai` 变更 **794 文件，+77463 / −213087**。净删除约 13.5 万行，主体为死代码/重复 helper 删除、测试表驱动化（如 `zai-*.test` 大幅压缩），**新增能力集中在少量 feature 提交**，以 CHANGELOG 与定向 `git show` 定位。
- 下游映射：先确认依赖关系（见 §5），再逐项比对 `src/main/utils/aiRuntime/core` 自有原生实现（nativeSseParser、nativeResponsesSseParser、llmErrorClassifyCore、streamErrorHandler、llmTransportCore、reasoningTiming 等）与 `aiHelper/ai` 的 AI SDK 特征层。

**关键消费事实（rg 确认）**：
- 下游 `package.json` / `pnpm-lock.yaml` **没有** `@oh-my-pi/pi-ai`、`pi-wire`、`pi-catalog` 依赖；`@oh-my-pi/*` 仅在 **IDE worker 运行期**经 OMP 运行时 bundle 解析。
- 全仓 `@oh-my-pi/pi-ai` 的**唯一实际值导入**：`src/main/utils/ai/tools/ide/worker/ideToolWorkerFrames.ts:4` → `import { toolWireSchema } from '@oh-my-pi/pi-ai'`（其余为 `pi-coding-agent` 的 lsp/browser/computer/async）。
- worker 运行时版本固定在 **19.2.1**（`docs/omp1期/evidence/omp-phase10-worker-1921-upgrade.md`；`build/ide-tool-poc/package.json` 为版本唯一源，`bun.lock`、`engine-version.json` 同步）。即下游当前 pi-ai 消费面 **等于基线 19.2.1**，以下 19.3/19.4 变化尚未进入 worker。

## 2. 改动概览（按主题）

### 2.1 错误分类 / 可重试性
- 新增 `error/provider.ts` 的 `ProviderResponseError`（`kind: incomplete-stream|output|empty-body|empty-output|envelope|content-blocked|runtime`），按 kind 自动打 `Flag.Transient/EmptyResponse/ContentBlocked`（`error/provider.ts`）。
- `error/finalize.ts` 统一 provider catch 块：`finalize()` 产出 `FinalizeResult{id,status,stopReason,message,modelScoped}`，替代各 provider 的 `errorStatus/errorId/errorMessage` 样板。
- 把中继 socket 失败归为 transient（#21111，`b49a75d27d`）；按 provider 错误**码**识别上下文溢出（#20401，`37730522cc/a37f01da62/a88a76b9b7`）；402 余额不足判定为 usage limit（`d17a2e9f13`）。
- 每模型限流块只锁该模型而非整登录（#21057，`9ec9329fb9`）；Gemini 日配额块按被限模型作用域（`e87ec8c608`）。

### 2.2 流式 / SSE / tool-call 流
- openai-completions 流中**实时发布 tool-call 参数增量**（#19960，`f18dab15f4`）：tool 卡片随流填充、投机子代理可提前启动。
- 新增 `providers/assistant-stream.ts`：共享流生命周期（`createInitialAssistantMessage`、`stampStreamTiming`、`finishStream`、`failStream`、`assertStreamSucceeded`）。
- Anthropic 流式限流在文本已开始后仍上报 HTTP 429；输出前 overload 上报 529（#20835）。
- Codex 调用状态回放，使 GPT-6.2 保留既有 reasoning（#21228，`78bcabada8`）。
- 请求在准备阶段被取消则不再发送（即使自定义 fetch 忽略 abort）。

### 2.3 usage / cost / 计时
- Responses/Codex 仅报 `cache_write_tokens_details` TTL 桶时，缓存写入计为 0 的 bug 修复（#20955，`34f7d44bdf/ce66d11365`）。
- Thinking 块新增 `duration`（每块 thinking_start→thinking_end，落盘保留），`AssistantMessage`/`ThinkingContent` 扩展字段（19.4.1，`9f5f6fbfb5`）。
- 新增 `onDiscardedAttempt` 流回调：安全重试中可能已计费的被丢弃尝试（无 token 且无费用则省略）（#20806）。

### 2.4 类型 / 导出（breaking，见 §4）

## 3. P0 / P1 / P2 表格

> 状态：已有（等价）/ 部分（有基础但未覆盖新行为）/ 缺失 / 不适用。下游为**自研等价实现**，非直接 import。

| 级别 | 上游改动（可追溯） | 下游对应 | 判定 | 说明 |
|---|---|---|---|---|
| **P1** | Responses/Codex 缓存读/写计入 usage（含 `cache_write_tokens_details` TTL 桶，#20955） | `nativeResponsesSseParser.ts:100-113`、`nativeResponsesLanguageModel.ts:552-554`（`cacheRead/cacheWrite: undefined`）；`nativeSseParser.ts:350`、`nativeLanguageModel.ts:343` 仅 `cached_tokens`（读） | **部分** | Responses 路径读/写均被丢弃，cache-write 全缺；Chat 路径仅读命中 |
| **P1** | Thinking 块 `duration` 逐块计时并落盘（19.4.1） | `core/reasoningTiming.ts`（`withReasoningTimingMetadata` 仅测试引用，**未接线生产**）；`ide/chat/contextEntries/messageBlocks.ts` 无块级 duration | **部分** | 计时器存在但未接入流/持久化；无 `ThinkingContent.duration` |
| **P1** | `onDiscardedAttempt`：被丢弃安全重试的 usage/费用 | 全仓 `aiRuntime/aiHelper` 无匹配 | **缺失** | 重试丢弃尝试无法计费/观测 |
| **P2** | 按 provider **错误码**识别上下文溢出（#20401） | `ide/chat/contextOverflowFallbackCore.ts`、`runtimes/dsh/dshSessionMaintenance.ts`（`model_context_window_exceeded` 等文本匹配）；core 传输分类器 `llmErrorClassifyCore.ts` 无 overflow 分类 | **部分** | 有溢出兜底，但分散且偏文本匹配；核心重试分类未纳入 |
| **P2** | 每模型限流作用域（#21057、`e87ec8c608`） | `accountPoolCore.ts` / `accountPoolPolicy.ts` | **部分** | 未见 model-scoped 块的独立维度，需核对 |
| **P2** | openai-completions 流式 tool 参数增量（#19960） | `chatStreamAdapter.ts:319-451` 经 AI SDK `tool-input-start/delta` 转发；`streamCollector.ts` 收尾 | **已有** | AI SDK 已提供增量，等价满足 |
| **P2** | 中继 socket 失败判 transient（#21111） | `llmErrorClassifyCore.ts:393`、`streamErrorHandler.ts:488-516`（ECONNRESET/ETIMEDOUT/socket/premature close/nghttp2…） | **已有** | 覆盖充分 |
| **P2** | Anthropic 429（文本后）/ 529（输出前）流态 | `streamErrorHandler.ts:257-309`、`streamErrorFlags.ts`（rateLimited）、`inBandStreamErrorCore.ts` | **部分** | 429 有专门处理；529/文本后状态码需核对 |
| **P2** | `ProviderResponseError` + `finalize()` 统一错误盒 | `llmErrorClassifyCore.ts`（`decideTransportRetry`）、`serializeError.ts`、`streamErrorHandler.ts` | **部分** | 语义覆盖但无同构类型/kind 分类 |

## 4. 破坏性与协议变更

- **移除** `KnownProvider` / `OAuthProvider` → 用 `Provider` / `OAuthProviderId`，provider id 为普通字符串。
- **移动** `SPEECH_FORMATS` 到 `@oh-my-pi/pi-catalog/types`（`SpeechFormat` 类型仍由本包导出）。
- **重命名** OpenAI `promptCache.breakpoint`：`latest-stable-message` → `message-boundaries`（配置项，非代码）。
- **移除** provider：`google-antigravity`、Gemini CLI 传输 `google-gemini-cli`（Gemini 仍可经 API Key / Vertex）。
- **语义变更** `maxInFlightRequests`：改为**进程内**，跨进程需 `configureProviderSlotBroker(broker)` 协调（19.2.0）。
- **新增类型字段**（向后兼容可选）：`AssistantMessage.duration/ttft/credentialId/errorStatus/errorId/errorMessage/errorModelScoped/errorFromAgentLoop/input_transformations/disabledFeatures`；`ThinkingContent.duration`；`ToolChoice` 联合扩展（`{type:"tool"|"computer"}` 等）。
- **下游影响评估**：下游只对 `toolWireSchema` 做值导入，且该导出未变 → **无编译期断裂**。breaking 变更主要作用于 **worker 运行时升级到 19.4.1** 的一次性迁移，及 OMP 运行时内部对 `pi-coding-agent` 的连带。

## 5. 下游映射与冲突

- **直接依赖**：无 build-time 依赖；仅 worker 运行期经 OMP runtime bundle 解析 `pi-ai`。`toolWireSchema` 是唯一直接消费的运行时符号。
- **等价自研层**（`aiRuntime/core`）：`nativeSseParser`、`nativeResponsesSseParser`、`nativeResponsesLanguageModel`、`chatStreamAdapter`、`llmTransportCore`、`llmErrorClassifyCore`、`streamErrorHandler`、`streamErrorFlags`、`inBandStreamErrorCore`、`reasoningTiming`、`usageObserver`、`tokenCounterCore`、`responsesWebSocket*`、`encryptedReasoningReplayCore`、`thinkingReplayGuard` 等。下游已把 pi-ai 传输/错误/流的主要语义“本土化”，故多数改动为**对齐补充**而非移植。
- **冲突点**：
  1. 下游 `usageObserver` 走 AI SDK 嵌套 `inputTokenDetails.cacheRead/Write`，与 `nativeResponses*` 的 `undefined` 不一致——统一到同一 usage 契约需小心双路径。
  2. `reasoningTiming` 语义为“reasoning 阶段总时长”，upstream 为“每 thinking 块时长 + 消息级 duration/ttft”，字段含义不同，勿直接复用命名。
  3. worker 版本固定 19.2.1，升级 19.4.1 会连带 `pi-coding-agent`/`pi-natives`/Bun 版本矩阵，需独立验收（非本轨道范围）。
- **不适用**：`dsh-llm-pi-ai` 是另一家（deepseek）包，与本 packages/ai 无关，勿混淆。

## 6. 建议任务卡

1. **[P1] Native Responses usage 缓存读/写归属**
   - 目标：`src/main/utils/aiRuntime/core/nativeResponsesSseParser.ts`、`nativeResponsesLanguageModel.ts`（必要时 `nativeSseParser.ts`、`nativeLanguageModel.ts`）。
   - 内容：解析 `input_tokens_details.cached_tokens`（读）与 `cache_write_tokens_details` TTL 桶（写），映射到 `LanguageModelV3Usage.inputTokens.cacheRead/cacheWrite` 与 `usageObserver.AccumulatedUsage`，不再置 `undefined`；覆盖仅报 TTL 桶的用例。
   - 对齐：upstream `#20955 / 34f7d44bdf / ce66d11365`。验收：一条 Responses/Codex 流用例，断言 cacheRead/cacheWrite 非 0。

2. **[P1] Thinking 块级 duration 计时并落盘**
   - 目标：`core/reasoningTiming.ts`（接线）、`ide/chat/contextEntries/messageBlocks.ts`（`ThinkingContentBlock`）、assistant 消息渲染与 session 持久化。
   - 内容：以每个 thinking_start→thinking_end 计 `duration`，写入块字段并随回复落盘；重载会话读取持久值，回退实时时钟。
   - 对齐：upstream 19.4.1 `9f5f6fbfb5`（`types.ts` + `utils/event-stream.ts`）。注意与现 `reasoningDurationMs` 语义区分。

3. **[P1] `onDiscardedAttempt` 丢弃重试计费/观测**
   - 目标：`core/llmTransportCore.ts`、`core/usageObserver.ts`、`core/types.ts`。
   - 内容：安全重试时对已丢弃尝试回调 usage/费用；无 token 且无费用则省略；接入 `usageObserver` 累加与日志。

4. **[P2] 核心错误分类对齐：上下文溢出按码 + ProviderResponseError 语义**
   - 目标：`core/llmErrorClassifyCore.ts`、`core/streamErrorFlags.ts`；复用 `ide/chat/contextOverflowFallbackCore.ts`、`runtimes/dsh/dshSessionMaintenance.ts`。
   - 内容：在传输重试分类中按 provider 错误码（`context_length_exceeded`/`model_context_window_exceeded` 等）判定 overflow，排除 429/402；为 incomplete-stream/empty-body/empty-output 建 transient 语义映射。
   - 对齐：`#20401`、`ProviderResponseError`。

5. **[P2] 流式错误状态对齐：文本后 429 / 输出前 529；每模型限流作用域**
   - 目标：`core/streamErrorHandler.ts`、`core/streamErrorFlags.ts`、`core/accountPoolPolicy.ts`。
   - 内容：核对文本已流式后 429 仍上报、输出前 overload 报 529；usage/限流块增加 model 维度作用域，避免整登录锁死。
   - 对齐：`#20835`、`#21057`、`e87ec8c608`。

6. **[P2] 验证 openai-completions 流式 tool 参数增量**
   - 目标：`core/chatStreamAdapter.ts`、`core/streamCollector.ts`。
   - 内容：确认 AI SDK `tool-input-start/delta` 已实时反映到 tool 卡；若不满足 #19960 的“卡片随流填充”，补增量事件发布。多为验证性任务。

## 7. 未纳入与风险

- **未纳入**：`auth/*`（池/凭据/oauth/refresh/usage 账号轮换）、`auth-broker`、`auth-gateway`、`providers/*` 中 provider 专属（cursor/devin/gitlab/factory-droid/antigravity）、`dialect/*` 深挖、`speech/images/video/transcription/embeddings/rerank/judgment`。这些属其他轨道或非本范围。
- **上游质量**：`packages/ai` 大量为去除重复 helper 的重构（`560efa4cd6` 等）与测试压缩，不代表功能变化；本报告只取 feature 语义。
- **版本风险**：worker 运行时锁 19.2.1；采用 19.3/19.4 行为需一次性升级 `build/ide-tool-poc/package.json` + `bun.lock` + natives + Bun，属独立高风险变更，建议单独验收。
- **验证缺口**：本次仅静态比对，未运行 pnpm/build/test；任务卡落地前需以 jest 用例（项目强制 jest）验证，尤其 usage 与 think-duration 两条涉及持久化。
- **冲突提示**：`usageObserver` 与 `nativeResponses*` 两条 usage 路径需统一契约后再改，避免 AI SDK 主路径回归。
