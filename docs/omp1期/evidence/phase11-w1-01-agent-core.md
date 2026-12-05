# 第十一期 W1 - 01-agent-core 交付证据

> 工作区：`D:\code\me\yuan-platform-wt11\01-agent-core`；分支 `p14/01-agent-core`；基线 `c4b832697`。
> 实现提交：`99930c2cc`（`feat(omp): 补齐 01-agent-core 恢复重试与循环守卫`）。
> 说明：按任务约束未运行 pnpm/npm/node/npx/jest/tsc/eslint/build/install 等任何代码检查或构建命令，门禁由主控统一执行。

---

## 1. 覆盖任务

| 任务 | 状态 | 落点 |
|---|---|---|
| 恢复语义：已启动 tool call 不重放 | 完成（核心 + 检查点接线） | `restoreInterruptedTurnCore.ts`、`ideChatService.ts` |
| 恢复语义：子代理只 wait 不重派（不重复 spawn） | 完成（核心，恢复通知） | `subAgentCore.ts`、`restoreInterruptedTurnCore.ts` |
| 恢复语义：失败尾连同合成 result 删除 | 完成（核心） | `retryRecoveryCore.ts` |
| 错误分类：signedContentRejection 短路 | 完成 | `llmErrorClassifyCore.ts`、`providerRefusalCore.ts`、`autoRetryGateCore.ts`、`fallbackChainCore.ts`、`streamErrorFlags.ts`、`streamErrorHandler.ts` |
| 错误分类：RetriesExhausted 允许 fallback | 完成 | `nativeLanguageModel.ts`、`llmTransportCore.ts`、`streamErrorFlags.ts`、`autoRetryGateCore.ts`、`fallbackChainCore.ts` |
| 工具循环：unresolvedToolCallIds + 参数漂移 + wait/vibe_wait 豁免 | 完成（核心 + 接线） | `ideToolCallLoopGuard.ts`、`ideChatService.ts` |
| P1：压缩 reader-aware 方法序列 | 完成（纯核心） | `compactionMethodOrderCore.ts` |
| P1：跨 provider handoff 核心 | 完成（纯核心） | `compactionReplayCore.ts` |
| P1：摘要重试归属核心 | 完成（纯核心） | `summaryRetryOwnershipCore.ts`（新增） |
| P1：retainedPrompts / 笔记 journal | 未做（按边界与 07 合并，不抢） | — |

---

## 2. 改动文件

### 2.1 生产代码

- `src/main/utils/aiRuntime/ide/chat/restoreInterruptedTurnCore.ts`
  - `InterruptedTurnCheckpoint` 新增可选 `startedToolCallIds`、`lastToolStep`。
  - 新增 `ContinuingSubagents`、`lastToolBatchStarted`、`selectContinuingSubagentsForLastBatch`、`buildRestoredSubagentsNotice`、`collectStartedToolCallIds`。
  - 恢复计划新增 `replayToolsAllowed`、`suppressedToolCallIds`、`restoredSubagentIds`、`restoredSubagentsNotice` 与 `restored-subagents` 动作；已启动批次不再产出自动 salvage，二次恢复仍携带抑制集合。
- `src/main/utils/aiRuntime/ide/chat/retryRecoveryCore.ts`
  - 新增 `RetryTurnEntry`、`pruneTerminalFailure`、`buildRetryPlan`：失败 assistant 尾连同合成 tool result 整体删除；`replayTools=false` 清空重放调用。
- `src/main/utils/aiRuntime/ide/chat/subAgentCore.ts`
  - 新增 `collectContinuingSubagents`：仅收集 `running/waiting_input` 且父 toolCallId 命中的子代理，按父调用分组、顺序稳定。
- `src/main/utils/aiRuntime/ide/chat/ideChatService.ts`
  - 检查点写入 `startedToolCallIds`（仅结果未知的已启动调用）。
  - 工具循环接线：默认豁免 `wait`/`vibe_wait`，轮末透传 `unresolvedToolCallIds` 与 assistant 文本指纹。
  - 自动重试接线：inline 与外层 catch 均传入 `signedContentRejection`、`transportRetriesExhausted`。
  - 回退接线：`shouldTriggerFallback` 传入 `signedContentRejection`（拒绝回退）与 `retriesExhausted`（放行回退）。
- `src/main/utils/aiRuntime/core/llmErrorClassifyCore.ts`
  - 新增 `isSignedContentRejection`；`TransportRetryDecision.reason` 追加 `signed-content`；`decideTransportRetry` 新增可选 `api` 并在 abort 后最先短路。
- `src/main/utils/aiRuntime/ide/session/providerRefusalCore.ts`
  - `ProviderFailureKind` 追加 `signed_content_rejection`；`ProviderFailureInput.api`；签名拒绝先于账单/额度分类；`shouldBlockSameModelRetry` 纳入。
- `src/main/utils/aiRuntime/ide/chat/autoRetryGateCore.ts`
  - 新增 `signedContentRejection` / `transportRetriesExhausted` 否决位。
- `src/main/utils/aiRuntime/ide/chat/fallbackChainCore.ts`
  - `shouldTriggerFallback` 新增 `signedContentRejection`（直接拒绝）与 `retriesExhausted`（直接放行）。
- `src/main/utils/aiRuntime/core/streamErrorFlags.ts`
  - 新增 `signedContentRejection` / `transportRetriesExhausted` 标志与文本判定（400 门控）。
- `src/main/utils/aiRuntime/core/streamErrorHandler.ts`
  - `describeStreamError(error, api?)`；命中签名拒绝时补标志并改写稳定 code `AIRUNTIME_SIGNED_CONTENT_REJECTED`。
- `src/main/utils/aiRuntime/core/nativeLanguageModel.ts`
  - `fetchWithTransportRetry` 对最后一次可重试响应打 WeakSet 标记；`buildModelHttpError` 在 detail 追加 `transport_retry_exhausted`（retryable 保持 true）。
- `src/main/utils/aiRuntime/core/llmTransportCore.ts`
  - `withLlmTransportRetry` 耗尽抛带 detail token 的可重试 `AiRuntimeError`。
- `src/main/utils/aiRuntime/ide/chat/compactionMethodOrderCore.ts`
  - 新增 `filterIdeCompactionMethodsForReader`：手动链原样，自动/回退路径按 reader 可读性剔除 remote（无方法回落 soft）。
- `src/main/utils/aiRuntime/ide/chat/compactionReplayCore.ts`
  - 新增 `planCrossProviderHandoff`：跨 provider/协议 + native 压缩不可读 + 窗口装不下时要求先 handoff。
- `src/main/utils/aiRuntime/ide/chat/summaryRetryOwnershipCore.ts`（新增）
  - `resolveSummaryRetryOwnership`：内层摘要重试仅由最后候选 + 最后方法拥有。

### 2.2 测试（先写后实现）

- 扩展：`restoreInterruptedTurnCore.test.ts`、`retryRecoveryCore.test.ts`、`subAgentCore.test.ts`、`llmErrorClassifyCore.test.ts`、`providerRefusalCore.test.ts`、`autoRetryGateCore.test.ts`、`fallbackChainCore.test.ts`、`streamErrorFlags.test.ts`、`streamErrorHandler.test.ts`、`fetchWithTransportRetry.test.ts`、`ideToolCallLoopGuard.test.ts`、`compactionMethodOrderCore.test.ts`、`compactionReplayCore.test.ts`。
- 新增：`summaryRetryOwnershipCore.test.ts`。
- 覆盖要点：
  - 恢复：未完成批次禁止重放、completed 批次允许 salvage、`startedToolCallIds` 命中禁止重放、二次恢复仍禁止、子代理通知只取最后一批且不声称仍在运行、旧检查点零漂移、`collectStartedToolCallIds` 只取结果未知调用。
  - 失败尾：失败 assistant + 合成 tool result 整体删除、健康尾不删、aborted 尾裁剪、`replayTools=false` 清空、`replayTools=true` 返回中断调用 id。
  - 错误：签名拒绝优先于 quota/prompt-too-long、429/非 anthropic/普通 400 不误判、provider 分类 / 同模型重试 / 自动重试 / 回退链四处一致、传输耗尽打标与 detail token、flags 与 describeStreamError 写标志。
  - 循环：变名变参 unresolved 连击、混合/成功轮打断、数字漂移 + 文本重复、路径/分页/文本变化不误判、wait/vibe_wait 豁免、idle/noop 轮语义、unresolved 优先 repeated、unresolved 专用重定向文案。
  - P1 纯核心：reader-aware 方法序列、跨 provider handoff、摘要重试归属。

---

## 3. 接线点

- `ideChatService.ts`
  - 检查点写出：`flushTurnCheckpoint`、`onStepFinish` 两处 `startedToolCallIds`。
  - 工具循环：`resolveToolLoopGuardOptions` 默认豁免；`recordTurnToolLoop` 透传 options；轮末以 `isUnresolvedToolResult` 采集未解析 id。
  - 自动重试：`tryInlineTurnAutoRetry` 新增 `apiProtocol`/`detail`，inline 两处调用透传 `resolution.config.apiProtocol`；外层 catch 以 `describeStreamError(err, api)` 判定。
  - 回退：`shouldTriggerFallback` 透传两个新开关。
- 恢复计划：`chatRpc.hydrateSnapshotFromJsonl` 仍只消费 `restore-record`；新增动作 `restored-subagents` 已在计划中产出，但启动恢复的通知追加/子代理 map 装配留待 01-wiring 统一接线（见风险 3）。

---

## 4. 未完成 / 风险

1. **子代理真正复活未做**：下游 `SubAgentTask.restore` 仍把 running/waiting_input 收敛为 failed。本轨只承诺「不重复 spawn + 声明已中断」，不承诺任务继续运行。
2. **恢复通知未在 `chatRpc` 落地**：`buildInterruptedTurnRestorePlan` 已产出 `restored-subagents` 与通知文本，但 `chatRpc` 启动恢复循环仍只处理 `restore-record`，未追加隐藏通知、未传 `continuingSubagents`（该文件不在本轨目标内，按合并顺序由 01-wiring 处理）。
3. **P1 三项为纯核心**：`filterIdeCompactionMethodsForReader`、`planCrossProviderHandoff`、`resolveSummaryRetryOwnership` 已有测试但未接入 `ideChatService` 压缩/模型切换/摘要生成段（按边界避免与 07 摘要段冲突）。
4. **工具循环仍按整轮记录**：已补 unresolved 与文本指纹，但未改为逐 model step 记录；重定向仍在下一轮注入。若上游 unknown tool 直接抛 `NoSuchToolError` 中断整条流，unresolved 连击只覆盖「工具已注册但结果文本报不存在/不可用」子集。
5. **`subSessionLifecycleCore.ts` 未改**：其 cascade/reparent/detach 语义与「子代理只 wait 不重派」无交集；wait/不重派语义落在 `subAgentCore.collectContinuingSubagents` 与恢复计划，避免引入无调用方的孤儿逻辑。
6. **门禁未跑**：本轨未执行 typecheck/lint/jest/build；已人工核对类型与调用点，最终以主控统一门禁为准。

---

## 5. 提交

- `99930c2cc` — `feat(omp): 补齐 01-agent-core 恢复重试与循环守卫`
- 本证据文档随附提交（`docs(omp): 记录 W1 01-agent-core 证据`），仅本分支，未推送。
