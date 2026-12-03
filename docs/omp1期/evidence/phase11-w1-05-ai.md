# 第十一期 W1 轨道 05-ai 交付证据

> 工作区：`D:\code\me\yuan-platform-wt11\05-ai`；分支 `p14/05-ai`；基线 `c4b832697`。
> 任务范围：67 §4 05-ai 五项（Responses/Codex 缓存 usage、thinking duration、onDiscardedAttempt、overflow/流态 429-529/模型级限流、tool 参数增量验证）。
> 约束遵守：未修改 `llmErrorClassifyCore.ts`、`streamErrorFlags.ts`、`llmTransportCore.ts`、`ideChatService.ts`、`defaultSettingsCatalogCore.ts`、`usageJournalCore.ts`、lock 文件、`66/67/68/69`。未运行任何 pnpm/build/test/typecheck 命令。

## 1. 提交

- 交付提交（代码/测试/证据初版）：`1df67a447`
- 证据 sha 回填提交：以分支 `git log -1` 为准
- 提交信息：`feat(omp): 补齐 05-ai usage 与限流分类`
- 仅本分支，未推送。

## 2. 改动文件清单

### 2.1 新增纯核心

| 文件 | 职责 |
|---|---|
| `src/main/utils/aiRuntime/core/responsesUsageCore.ts` | Responses/Codex usage 缓存读取（`input_tokens_details.cached_tokens` / `cache_read_input_tokens`）与写入（`cache_creation_input_tokens` / `cache_write_tokens_details` TTL 桶求和）归属，计算 noCache 并映射 `LanguageModelV3Usage` |
| `src/main/utils/aiRuntime/core/thinkingDurationCore.ts` | `yuna` 命名空间时长元数据构造与三来源读取（逐块 start→end 计时在各原生流解析器内完成） |
| `src/main/utils/aiRuntime/core/discardedAttemptCore.ts` | 丢弃尝试相对基线的 usage 增量、是否可计费、计费快照解析（无 token 省略） |
| `src/main/utils/aiRuntime/core/llmErrorTaxonomyCore.ts` | overflow 按错误码（429/402 否决）、模型级限流文案、日/周配额文案、流态 429-529 映射、文本后 429 / 输出前 529 上报判定 |

### 2.2 改动业务文件

| 文件 | 改动 |
|---|---|
| `core/nativeResponsesSseParser.ts` | `ResponsesUsage` 增缓存字段；`buildUsage` 改用 `responsesUsageCore`；思考块记录开始时间并在 `reasoning-end` 携带 `yuna.durationMs` |
| `core/nativeResponsesLanguageModel.ts` | 同步 usage 结构；流式/轮询 `buildUsage` 统一走 `responsesUsageCore` |
| `core/nativeSseParser.ts` | Chat 路径增缓存写入归属；主 reasoning 与 `<think>` 围栏思考记录逐块时长并在 `reasoning-end` 携带元数据 |
| `core/nativeLanguageModel.ts` | 非流式 Chat usage 增缓存写入归属 |
| `core/usageObserver.ts` | `UsageAccumulator` 增丢弃尝试累计（`accumulateDiscarded`），`reset` 同步清零 |
| `core/AiRuntimeCore.ts` | peek 失败重试前按基线增量结算被丢弃尝试：累计、日志、触发 `onDiscardedAttempt`，再回滚当前快照 |
| `core/types.ts` | `AiRuntimeStreamParams` 追加可选 `onDiscardedAttempt?: (usage) => void`（仅追加，不改既有字段） |
| `ide/session/sessionMessageBlocksCore.ts` | `SessionThinkingBlock` 追加可选 `durationMs`，读盘保留合法值、丢弃非法值 |
| `ide/chat/contextEntries/messageBlocks.ts` | `reasoning` 分片投影思考块时读取直接字段 / `providerOptions` / `providerMetadata` 的时长 |
| `runtimes/dsh/dshSessionMaintenance.ts` | `isContextOverflowError` 优先按结构化 `code` 判定溢出；429/402 否决本层文本误判；兼容 `status/statusCode/contextTokens/contextWindow` |

## 3. 测试清单（仅新增/扩展，未运行）

### 3.1 新增测试

| 文件 | 覆盖 |
|---|---|
| `core/__tests__/responsesUsageCore.test.ts` | 缓存读取回退、TTL 桶求和、noCache 扣除、缺失不伪造、raw 透传 |
| `core/__tests__/thinkingDurationCore.test.ts` | 元数据统一键构造、直接字段/`providerOptions`/`providerMetadata` 三来源读取、直接字段优先、非法值丢弃 |
| `core/__tests__/discardedAttemptCore.test.ts` | 增量钳制、可计费判定、有/无 token 的计费快照 |
| `core/__tests__/llmErrorTaxonomyCore.test.ts` | overflow 错误码、429/402 否决、request_too_large 证据、模型级/日/周限流、429-529 映射、429/529 上报 |
| `ide/chat/contextEntries/__tests__/thinkingBlockDuration.test.ts` | 读盘保留/丢弃 `durationMs`、`providerOptions`/`providerMetadata` 投影 |

### 3.2 扩展测试

| 文件 | 新增用例 |
|---|---|
| `core/__tests__/nativeResponsesSseParser.test.ts` | Responses 缓存读写归属；思考结束分片携带块级 duration |
| `core/__tests__/nativeSseParser.test.ts` | Chat 缓存读写归属；工具参数增量逐帧产出且与最终入参一致、start/end id 一致 |
| `runtimes/dsh/__tests__/dshSessionMaintenance.test.ts` | 结构化错误码命中溢出；429/402 否决文本误判 |

## 4. 覆盖任务

| 67 §4 05-ai 项 | 状态 | 落点 |
|---|---|---|
| 1. Responses/Codex 缓存 usage 归属 | 完成 | `responsesUsageCore` + 两个 Responses 模型 + Chat 原生路径缓存写入 |
| 2. thinking duration | 完成（纯核心+块持久化+解析器元数据） | `thinkingDurationCore` + `SessionThinkingBlock.durationMs` + 解析器 `reasoning-end` 元数据 |
| 3. `onDiscardedAttempt` 丢弃重试计费 | 完成（核心+接线+回调+累计日志） | `discardedAttemptCore` + `AiRuntimeCore` + `UsageAccumulator` + `types.ts` |
| 4. overflow 按错误码、流态 429-529、模型级限流 | 完成（overflow 已接 `dshSessionMaintenance`；流态/模型级为纯核心待 01/00 消费） | `llmErrorTaxonomyCore` + `dshSessionMaintenance` |
| 5. tool 参数增量验证 | 完成（验证性测试） | `nativeSseParser` 增量 `tool-input-delta` 用例 |

## 5. 未完成 / 风险

1. **AI SDK 聚合链路未实机验证**：思考块时长通过 `reasoning-end.providerMetadata.yuna.durationMs` 下发，依赖 AI SDK 将流式 `providerMetadata` 聚合到最终 `ReasoningPart.providerOptions`。已在本仓库既有的 reasoning 签名 `providerMetadata` 读取路径上对齐，但未运行 Jest/实机，需主控门禁验证；若聚合丢失，需在 `chatStreamAdapter`/持久化层补显式戳记。
2. **流态 429-529 / 模型级限流尚未接线**：按边界未改 `streamErrorFlags.ts`/`llmErrorClassifyCore.ts`/账户轮转层，`llmErrorTaxonomyCore` 目前仅被 `dshSessionMaintenance` 消费 overflow 部分；`classifyStreamStatus`、`shouldReportStreamStatus`、`isModelScopedLimitText`、日/周配额待 01-core 或 00 集成时消费。
3. **丢弃尝试计费未入账本**：`onDiscardedAttempt` 已在 `AiRuntimeStreamParams` 暴露并触发，但未写入 `usageJournal`（08 归属），当前仅累计与日志；需 08/00 决定是否落账。
4. **无运行验证**：本轨按指令未运行 pnpm/jest/tsc/eslint，类型与用例正确性由主控统一门禁确认。

## 6. 与 01 / 08 的冲突点

- **01-core**：未修改 `llmErrorClassifyCore.ts`/`streamErrorFlags.ts`/`llmTransportCore.ts`。新增 `llmErrorTaxonomyCore.ts` 为 05 自有纯核心，若 01 亦按 R6-05 创建同名文件将冲突，需合并时二选一或由 01 直接消费本文件（overflow/429-529/模型级谓词）。`dshSessionMaintenance.ts` 的 overflow 判定属 05；01/07 若改动同一函数需先认领。
- **08-infra**：未修改 `usageJournalCore.ts`。`onDiscardedAttempt` 的用量目前不落 usage journal；若 08 扩展 aiu/journal 三层口径，应将丢弃尝试用量接入同一账本，避免只在日志可见。
- **00 集成**：`nativeSseParser`/`nativeResponsesSseParser` 的思考时长元数据键为 `yuna`，渲染层/持久化如另设键需统一。
