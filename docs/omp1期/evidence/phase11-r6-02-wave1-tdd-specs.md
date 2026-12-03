# 第十一轮 R6-02：Wave 1（P0 正确性）TDD 红测规格

> 性质：只读产出。只写测试规格，不写实现代码、不提交、不改业务源码、不触碰上游仓库。
> 上游：`D:\code\oh-my-pi`，HEAD `2c974c4c29`（分析 HEAD 19.4.1），交付目标 `v19.4.0`；本文引用上游以 `v19.4.0` 行为为准，LSP 项按提交 `98ce7d5384`（已进入 19.4.x）。
> 下游：`D:\code\me\yuan-platform`，分支 `vite`，HEAD `362b6a8b79`。
> 范围：Wave 1 P0 正确性（W0 基础设施除外）——P0-03、P0-04、P0-05、P0-06、P0-08、P0-12、P0-13。
> 约束：下游强制 Jest、禁止 `any`、禁止 mock 到失去行为验证；下文 `文件:行号` 均为下游 HEAD 未被工作区修改的文件（`chatRpc.ts` 明确以 `git show HEAD:` 取行号）。
> 前置证据：`66` §2、`67` §4/§5、`phase11-r3-01`、`phase11-r3-03`、`phase11-r3-04`、`phase11-r4-03`、`phase11-r5-08`、`phase11-r5-09`、`phase11-r5-10`。

---

## 1. 结论摘要

- **覆盖 P0：7/7**（P0-03、P0-04、P0-05、P0-06、P0-08、P0-12、P0-13）；P0-02/P0-11 在本轮降级/延后，不在本文。
- **用例总数：81 条 `it` 级用例（74 条红测 + 7 条回归护栏）**；其中表驱动 `it.each` 展开后实际断言行更多（例如 P0-04 签名拒绝 4 行、P0-05 漂移 4 行）。
- **测试落点：12 个新文件 + 12 个既有测试文件扩展**；数量口径与 `R4-03` 的净新增清单一致，P0-13 按 `R5-09 CT-04` 新建。
- **红灯原则**：74 条红测都锚定“当前实现缺失/返回错误值”的失败原因，禁止“只断言字符串存在”；7 条回归护栏用于锁住既有正确行为，允许首跑即绿，但必须在清单中显式标注。首个红灯优先 P0-04 `fetchWithTransportRetry` 耗尽标记与 P0-05 unknown-tool 事件形态探针。
- **已知缺口：8 项**（见 §6），均为“上游已验证但下游设施/实现尚未就绪”或“上游无独立测试、需下游自建”的项，不阻塞本轮先红后绿。

---

## 2. 测试矩阵（P0 × 测试文件）

### 2.1 测试文件代码

| 代码 | 文件（相对下游根） | 类型 | 对应 P0 |
|---|---|---|---|
| A1 | `src/main/utils/aiRuntime/ide/chat/__tests__/restoreInterruptedTurnCore.test.ts` | 扩展 | P0-03 |
| A2 | `src/main/utils/aiRuntime/ide/chat/__tests__/retryRecoveryCore.test.ts` | 扩展 | P0-03 |
| A3 | `src/main/utils/aiRuntime/ide/chat/__tests__/subAgentCore.test.ts` | 扩展 | P0-03 |
| A4 | `src/main/utils/nodeServer/server/ideAsync/__tests__/chatRpcInterruptedSubagentRestore.test.ts` | 新增 | P0-03 |
| B1 | `src/main/utils/aiRuntime/core/__tests__/llmErrorClassifyCore.test.ts` | 扩展 | P0-04 |
| B2 | `src/main/utils/aiRuntime/ide/session/__tests__/providerRefusalCore.test.ts` | 扩展 | P0-04 |
| B3 | `src/main/utils/aiRuntime/ide/chat/__tests__/autoRetryGateCore.test.ts` | 扩展 | P0-04 |
| B4 | `src/main/utils/aiRuntime/ide/chat/__tests__/fallbackChainCore.test.ts` | 扩展 | P0-04 |
| B5 | `src/main/utils/aiRuntime/core/__tests__/streamErrorFlags.test.ts` | 扩展 | P0-04 |
| B6 | `src/main/utils/aiRuntime/core/__tests__/streamErrorHandler.test.ts` | 扩展 | P0-04 |
| B7 | `src/main/utils/aiRuntime/core/__tests__/fetchWithTransportRetry.test.ts` | 扩展 | P0-04 |
| B8 | `src/main/utils/aiRuntime/core/__tests__/signedContentRejection.test.ts` | 新增 | P0-04 |
| C1 | `src/main/utils/aiRuntime/ide/chat/__tests__/ideToolCallLoopGuard.test.ts` | 扩展 | P0-05 |
| C2 | `src/main/utils/aiRuntime/ide/chat/__tests__/ideToolCallLoopGuardUnresolved.test.ts` | 新增 | P0-05 |
| C3 | `src/main/utils/nodeServer/server/ideAsync/__tests__/ideToolCallLoopGuardWiring.test.ts` | 新增 | P0-05 |
| D1 | `src/main/utils/aiRuntime/mcp/host/__tests__/remoteHttpSseKeepalive.test.ts` | 新增 | P0-06 |
| D2 | `src/main/utils/aiRuntime/mcp/host/__tests__/remoteHost.test.ts` | 扩展 | P0-06 |
| E1 | `src/main/utils/aiHelper/ai/provider/omp/__tests__/secureCompare.test.ts` | 新增 | P0-08 |
| E2 | `src/main/utils/aiHelper/ai/provider/omp/__tests__/callbackServer.test.ts` | 新增 | P0-08 |
| E3 | `src/main/utils/aiHelper/ai/provider/omp/__tests__/oauthSignOut.test.ts` | 新增 | P0-08 |
| H1 | `src/main/utils/sqlite3/__tests__/sqliteSchemaGuard.test.ts` | 新增 | P0-12 |
| H2 | `src/main/utils/aiRuntime/core/__tests__/asyncSingletonCore.test.ts` | 新增 | P0-12 |
| H3 | `src/main/utils/aiRuntime/ide/stats/__tests__/statsConcurrentInit.test.ts` | 新增 | P0-12 |
| L1 | `src/main/utils/aiRuntime/ide/lsp/__tests__/lspServerExitDetection.test.ts` | 新增 | P0-13 |

### 2.2 覆盖矩阵

| P0 | 主测试文件 | 扩展文件 | 用例数 |
|---|---|---|---|
| P0-03 恢复不重放 | A4 | A1、A2、A3 | 15 |
| P0-04 签名拒绝/重试耗尽 | B8 | B1、B2、B3、B4、B5、B6、B7 | 16 |
| P0-05 工具循环 | C2、C3 | C1 | 18 |
| P0-06 MCP 传输 | D1 | D2 | 9（7 红测 + 2 回归护栏） |
| P0-08 OAuth 安全 | E1、E2、E3 | — | 10 |
| P0-12 SQLite 幂等 | H1、H2、H3 | — | 8 |
| P0-13 LSP 退出 | L1 | — | 5 |
| **合计** | **10 新文件** | **12 扩展文件** | **81** |

> 12 个新文件 = A4、B8、C2、C3、D1、E1、E2、E3、H1、H2、H3、L1；12 个扩展 = A1、A2、A3、B1..B7、C1、D2。

---

## 3. 逐项规格

### 3.1 P0-03 恢复不重放（15 条）

**下游锚点**

- `src/main/utils/aiRuntime/ide/chat/restoreInterruptedTurnCore.ts:17`（`InterruptedTurnCheckpoint`）、`:205`（`InterruptedTurnRestorePlan`）、`:242`（检查点键）、`:279`（恢复计划构造）。
- `src/main/utils/aiRuntime/ide/chat/subAgentCore.ts:11`（状态枚举）、`:19`（活跃态 `running|waiting_input`）、`:22`（`SubAgentTask.parentToolCallId`）、`:197`（registry snapshot/restore）。
- `src/main/utils/aiRuntime/ide/chat/retryRecoveryCore.ts:45`（恢复标记）、`:61`（过滤恢复项）；当前**无**失败尾连带删除、无 `replayTools`。
- `src/main/utils/nodeServer/server/ideAsync/chatRpc.ts`（HEAD）`:2208`、`:2296`、`:2306`、`:5624`、`:10962-10963`（`interruptedBootThreads` 与 `interrupted-restored`）。
- 上游：`packages/coding-agent/src/session/turn-recovery.ts:185`（`failedTurnStart`）、`:259`（`toolReplayStart`）、`:3794`（`retry(..., {replayTools})`）、`:3745`（`hasAbortedToolCallTail`）。

**测试规格**

| ID | 文件 | describe / it | Arrange / Act / Assert | 红灯原因 | 上游参照 |
|---|---|---|---|---|---|
| R3-1 | A1 | `buildInterruptedTurnRestorePlan > 未启动批次允许重放` | 构造 `checkpoint={threadId:'t1',updatedAt:now,text:'run probe',structured:undefined,started:true}` 且无 `startedToolCallIds`；Act 调 `buildInterruptedTurnRestorePlan({checkpoint,messages:[],now})`；Assert `plan.actions` 含 `'salvage'` 且 `plan.suppressedToolCallIds` 为空、`plan.replayToolsAllowed===true`。 | 当前 `InterruptedTurnRestorePlan`（`:205`）无 `suppressedToolCallIds`/`replayToolsAllowed`，断言直接 `undefined` 失败。 | `agent-session-restore.test.ts:210-223`（未启动批次执行 `again`） |
| R3-2 | A1 | `buildInterruptedTurnRestorePlan > 已有 startedToolCallIds 时绝不重放` | `checkpoint.startedToolCallIds=['call_1']`，`structured` 中 `call_1` 已有成功 result；Act 同上；Assert `plan.suppressedToolCallIds` 深等于 `['call_1']`，`plan.replayToolsAllowed===false`，`plan.transcript` 包含该调用但**不**作为待重放项。 | 字段不存在且当前计划不区分“已启动”，`:279-315` 只会无条件 salvage。 | `agent-session-restore.test.ts:224-248`（`never runs a call that started again`） |
| R3-3 | A1 | `buildInterruptedTurnRestorePlan > 二次恢复仍不重放（检查点跨轮持久化）` | 第一次 `buildInterruptedTurnRestorePlan` 得到含 `suppressedToolCallIds` 的计划；将同一 checkpoint 写入 `restoredKeys` 后再次传入同一 `startedToolCallIds`；Act 第二次构造；Assert `plan.duplicate===true` 且 `plan.replayToolsAllowed===false`，不产生新的 salvage。 | 当前 `restoredKeys` 分支（`:297-299`）只返回空计划，不携带抑制集合，无法表达“二次恢复仍禁止重放”。 | `agent-session-restore.test.ts:394-427`（第二次 shutdown 仍 `executed===[]`） |
| R3-4 | A1 | `buildInterruptedTurnRestorePlan > 子代理通知只取最后一批 id 交集` | 构造 `checkpoint.startedToolCallIds=['call_1']`，输入 `continuing={call_1:['Cut'],call_old:['Stale']}`；Act 调新纯函数 `collectContinuingSubagents(checkpoint, continuing)`（建议命名，见 §6）；Assert 返回 `{call_1:['Cut']}`，不含 `Stale`。 | 下游不存在 `collectContinuingSubagents`，导入即失败。 | `agent-session-restore.test.ts:250-264`（只声明最后一批） |
| R3-5 | A1 | `collectContinuingSubagents > 通知文案不得声称仍在运行` | 同 R3-4 结果；Act 调 `buildContinuingSubagentsNotice(result)`（建议命名）；Assert 文案包含“已中断/请勿重新派发”，**不包含**“仍在运行”“they go on”。 | 无该通知构造函数；且文案需保守（设计风险 1/2）。 | `agent-session-restore.test.ts:250-264`；`R3-01 §7.2` |
| R3-6 | A3 | `subAgentCore > collectContinuingSubagents 只收活跃态` | 构造 4 个 task：`running`、`waiting_input`、`failed`、`completed`，均带 `parentToolCallId='call_x'`；Act 调 `collectContinuingSubagents(raw,threadId,['call_x'])`；Assert 只返回前两个 id。 | 当前 registry 只有 `snapshot/restore`（`:197-199`、`:685`、`:715`），无按线程/callIds 收集活跃子代理的函数。 | `task/restore.test.ts:128-182` |
| R3-7 | A3 | `subAgentCore > 按 parentToolCallId 分组且顺序稳定` | 构造 3 个活跃 task：`Cut(parent=call_cut)`、`Kid(parent=call_kid)`、`Kid2(parent=call_kid)`；Act 连续调用两次；Assert 两次结果深等且 `result[call_cut]=['Cut']`、`result[call_kid]=['Kid','Kid2']`（按创建序或 id 序固定）。 | 无分组函数。 | `task/restore.test.ts:232-...`（continuing map） |
| R3-8 | A3 | `subAgentCore > callIds 之外的子代理不返回` | 构造 `Cut(parent=call_cut)`、`Stale(parent=call_old)`；Act `collectContinuingSubagents(raw,threadId,['call_cut'])`；Assert 结果键仅 `call_cut`。 | 无函数；若误用全量 snapshot 会返回 `Stale`。 | `task/restore.test.ts:128-182` |
| R3-9 | A2 | `pruneTerminalFailure > 失败 assistant 尾连同合成 toolResult 整体删除` | 构造 entries：`user`、`assistant(stopReason:'error', content:[tool-call call_1])`、`toolResult(call_1,status:'error')`；Act 调 `pruneTerminalFailure(entries)`（建议命名）；Assert 返回 `{entries:[user], pruned:true}`，且被删项包含合成 tool result。 | 当前 `retryRecoveryCore` 只有 `markRetryRecovered`/`filterRetryRecoveredEntries`（`:45`、`:61`），无失败尾裁剪。 | `agent-session-manual-retry.test.ts:202-...`（prunes refused turn） |
| R3-10 | A2 | `pruneTerminalFailure > 健康 toolResult 尾不删除` | 构造 `user`、`assistant(stopReason:'stop',tool-call call_1)`、`toolResult(call_1,status:'completed')`；Act 同上；Assert `{entries: 原数组, pruned:false}`。 | 无函数；若误删会破坏正常完成轮。 | `turn-recovery-replay-unsafe.test.ts:570-...`（resolved interrupted tool turns） |
| R3-11 | A2 | `pruneTerminalFailure > aborted 尾也按失败裁剪，provider context 与 transcript 分离` | 构造 `assistant(stopReason:'aborted',tool-call call_1)` + `toolResult(call_1,status:'error')`；Act 返回裁剪后 provider entries；另保留 `transcript` 副本；Assert provider entries 不含两者，transcript 仍含两者。 | 无函数，无法表达双视图；下游目前只有展示层 `failedTurnPersist`，无 provider context 裁剪。 | `agent-session-manual-retry.test.ts:377-...`（rebuild provider context） |
| R3-12 | A2 | `pruneTerminalFailure > abort 后折叠 async-result 时禁止工具重放` | 构造 abort 边界后追加 `async-result` custom entry；Act `buildRetryPlan(entries,{replayTools:false})`（建议新增）；Assert `plan.replayToolCallIds` 为空且 `plan.requestContext` 含 async-result 文本。 | 无 `replayTools` 计划；当前恢复语义不区分是否重跑工具。 | `agent-session-manual-retry.test.ts:342-...`（background-job result folded） |
| R3-13 | A2 | `buildRetryPlan > replayTools=false 直接用例` | 构造正常失败轮；Act `buildRetryPlan(entries,{replayTools:false})`；Assert `replayToolCallIds===[]` 且 `replayToolsAllowed===false`；同一输入 `{replayTools:true}` 时返回被中断调用 id。 | 上游无该参数独立用例（`R3-01 §2.4`），下游也未实现；先红后绿。 | 自建（上游仅有 `replayTools:false` 间接路径） |
| R3-14 | A4 | `chatRpc 启动恢复 > 隐藏 system-notice 只含 continuing ids 且不自动 dispatch` | Arrange：mock `chatRpc` 依赖（`getThreadHistory` 返回含 checkpoint 的 JSONL），`interruptedBootThreads` 命中线程；Act：调用 `chat:continue`；Assert 响应 `ok:true`、`resumed:false`、`reason:'interrupted-restored'`，历史尾条 `role:'assistant'` 且内容含 `<system-notice>`，notice 只出现 `Cut`，不出现 `Stale`，且 `dispatchTurn` 未被调用。 | `chatRpc.ts`（HEAD）`:10962-10963` 当前只返回 `resumed:false`，无 notice 注入、无 continuing 过滤；断言失败。 | `agent-session-restore.test.ts:250-264`；`task/restore.test.ts:232` |
| R3-15 | A4 | `chatRpc 启动恢复 > 旧 checkpoint 无新字段零漂移` | Arrange：旧 checkpoint 仅 `{threadId,text,updatedAt}`，无 `startedToolCallIds`；Act：`chat:continue`；Assert 响应与旧行为一致（`interrupted-restored`）、不抛错、不追加 notice。 | **回归护栏（预期绿）**：当前旧 JSONL 即返回 `interrupted-restored`；新增字段后必须保持兼容，防止把旧数据当“已启动”。 | `agent-session-restore.test.ts:487-491`（`hasRestorableTurn` 表） |

---

### 3.2 P0-04 签名内容拒绝 / 传输重试耗尽（16 条）

**下游锚点**

- `src/main/utils/aiRuntime/core/llmErrorClassifyCore.ts:118`（`parseRateLimitReason`）、`:300`（`classifyUsageLimitKind`）、`:354`（`decideTransportRetry`）；全文无 `signed|compaction_content|RetriesExhausted`。
- `src/main/utils/aiRuntime/core/nativeLanguageModel.ts:245-246`（`isLast` 直接 `return response`，无耗尽标记）、`:270-276`（不可达的 `transport_retry_exhausted` 抛出）、`:309-316`（`buildModelHttpError` detail 无耗尽 token）。
- `src/main/utils/aiRuntime/core/streamErrorFlags.ts:15`（`StreamErrorFlags` 无两个新标志）、`:105`（`buildStreamErrorFlags`）。
- `src/main/utils/aiRuntime/core/streamErrorHandler.ts:678`（`describeStreamError(error)` 无 api 参数）。
- `src/main/utils/aiRuntime/ide/session/providerRefusalCore.ts:23`（`ProviderFailureKind`）、`:168`（`classifyProviderFailure`）、`:212`（`shouldBlockSameModelRetry`）。
- 上游：`packages/ai/src/error/flags.ts:62`、`:293`、`:557`；`packages/coding-agent/src/session/turn-recovery.ts:955`、`:1774`、`:1798`、`:2723`、`:2947`；`packages/ai/test/error-aierr.test.ts:158-173`；`packages/coding-agent/test/agent-session-retry-fallback.test.ts:825-849`、`:1869-1890`。

**测试规格**

| ID | 文件 | describe / it | Arrange / Act / Assert | 红灯原因 | 上游参照 |
|---|---|---|---|---|---|
| R3-16 | B1 | `isSignedContentRejection > 夹带 quota exceeded 仍判签名拒绝` | Arrange 输入 `api='anthropic-messages'`, `{errorStatus:400,errorMessage:'400 invalid_request_error: compaction_content_mismatch: unexpected EOF; quota exceeded'}`；Act 调新导出 `isSignedContentRejection(api,msg)`；Assert `true`。 | 函数不存在（`llmErrorClassifyCore` 零命中）；导入/调用失败。 | `error-aierr.test.ts:158-173` 行 1 |
| R3-17 | B1 | `isSignedContentRejection > prompt is too long 不被 overflow 分支截走` | 输入 `400 ... compaction_content_mismatch: prompt is too long`；Act 先调 `isSignedContentRejection`，再调 `decideTransportRetry(new Error(text),0)`；Assert predicate `true`，`decision.reason` 不为 `'QUOTA_EXHAUSTED'`，`decision.retryable===false`。 | predicate 不存在；当前只按 overflow/额度文本分类，签名措辞被误判。 | `agent-session-retry-fallback.test.ts:1873` 行 3 |
| R3-18 | B1 | `isSignedContentRejection > 表驱动对齐上游 4 行` | `it.each` 4 行：Anthropic 400 mismatch → true；Anthropic 400 immutable thinking → true；Anthropic 429 mismatch → false；`openai-responses` 400 mismatch → false。Act 调 predicate。 | 同上；429/非 anthropic 必须 false，当前无区分。 | `error-aierr.test.ts:160-173` |
| R3-19 | B2 | `classifyProviderFailure > 签名拒绝优先于余额不足` | 输入 `{message:'400 ... compaction_content_mismatch: ...; quota exceeded', status:400, quotaExceeded:true}`；Act `classifyProviderFailure(input)`；Assert `classification.kind==='signed_content_rejection'`（或 `label==='provider.signed-content-rejection'`，见 §6），`retryable:false`。 | 当前 `insufficientBalance()`/`unknown` 分支会抢走，且 union 无该 kind。 | `turn-recovery.ts:955`、`:2723` |
| R3-20 | B2 | `shouldBlockSameModelRetry > 签名拒绝同时阻止同模型与回退` | 用 R3-19 分类；Act `shouldBlockSameModelRetry(classification)` 与 `shouldTriggerFallback({fallbackOn:'any',retryable:false,usageLimit:false,signedContentRejection:true})`；Assert 前者 `true`，后者 `false`。 | 分类无法产生签名标志；fallback 入参无该字段。 | `turn-recovery.ts:1774`、`:1798` |
| R3-21 | B3 | `shouldAutoRetryTurn > transportRetriesExhausted 为 true 时即使 retryable 也 false` | 输入 `{aborted:false,hasVisibleOutput:false,retryable:true,usageLimit:false,attempt:0,transportRetriesExhausted:true}`；Act `shouldAutoRetryTurn(input)`；Assert `false`；去掉该字段时为 `true`。 | `AutoRetryGateInput`（`:29-44`）无该字段；当前返回 `true`。 | `turn-recovery.ts:2947-2949` |
| R3-22 | B4 | `shouldTriggerFallback > 签名拒绝并带 usageLimit 仍 false` | Act `shouldTriggerFallback({fallbackOn:'any',retryable:true,usageLimit:true,signedContentRejection:true})`；Assert `false`。 | `shouldTriggerFallback`（`:140-151`）只判 retryable/usageLimit，返回 `true`。 | `agent-session-retry-fallback.test.ts:1875-1889` |
| R3-23 | B4 | `shouldTriggerFallback > retriesExhausted 且 retryable=false 仍允许 fallback` | Act `shouldTriggerFallback({fallbackOn:'any',retryable:false,usageLimit:false,retriesExhausted:true})`；Assert `true`。 | 当前 `!retryable && !usageLimit` 直接 `false`。 | `agent-session-retry-fallback.test.ts:829-836` |
| R3-24 | B5 | `buildStreamErrorFlags > transport_retry_exhausted token 置位` | Act `buildStreamErrorFlags('NativeModel: transport_retry_exhausted')`；Assert `flags.transportRetriesExhausted===true`。 | `StreamErrorFlags` 无该键，返回 `{}`。 | `turn-recovery.ts:2947`；`R3-01 §5.2 R3-24` |
| R3-25 | B5 | `buildStreamErrorFlags > 签名文本置位` | Act `buildStreamErrorFlags('400 ... compaction_content_mismatch: signed compaction content was modified')`；Assert `flags.signedContentRejection===true`。 | 无该键，返回 `{}`。 | `agent-session-retry-fallback.test.ts:1872` |
| R3-26 | B6 | `describeStreamError > anthropic 400 签名拒绝先于 4xx 通用分支` | Act `describeStreamError(err, 'anthropic-messages')`，`err` 为带 `status=400` 与签名文本的 `Error`；Assert `res.flags?.signedContentRejection===true`，`res.code` 不为通用 `native_http_400`。 | `describeStreamError`（`:678`）只收一个参数，无法判断 api；签名标志缺失。 | `turn-recovery.ts:955` |
| R3-27 | B7 | `fetchWithTransportRetry > 最后一次可重试响应带 exhausted 标记` | Arrange `createScriptedFetch` 始终返回 `Response(null,{status:503})`，`YUNA_LLM_TRANSPORT_MAX_ATTEMPTS=2`；Act 调 `fetchWithTransportRetry('T',url,init,fetch)` 拿到最后 response，再 `buildModelHttpError('T',config,'doStream',response,'overloaded')`；Assert `error.detail` 含 `transport_retry_exhausted`，`error.retryable===true`。 | `nativeLanguageModel.ts:245-246` 在 `isLast` 直接返回原始 response，未打标；`buildModelHttpError` detail 无 token。 | `turn-recovery.ts:2947`；`R3-01 §5.2 R3-27` |
| R3-28 | B7 | `fetchWithTransportRetry > 非重试 400 单次尝试不受影响` | Arrange fetch 首次返回 `400`；Act 同上；Assert `fetchFn` 调用 1 次，返回 response 身份不变，不注入 exhausted 标记。 | **回归护栏（预期绿）**：现有 `nativeLanguageModel.ts:245` 对 400 只尝试一次；用于防止 R3-27 改成“所有终态都打标”导致 400 被误回退。 | `R3-01 §5.2 R3-28` |
| R3-29 | B8 | `签名拒绝跨模块 > 任一签名拒绝 → 无传输重试` | 输入 Anthropic 400 签名文本；Act 依次 `isSignedContentRejection`、`decideTransportRetry`、`shouldAutoRetryTurn`、`shouldTriggerFallback`；Assert 四者分别为 `true`、`retryable:false`、`false`、`false`。 | 四个模块均缺失签名输入；跨模块组合必然失败。 | `turn-recovery.ts:955/1774/2723` |
| R3-30 | B8 | `签名拒绝跨模块 > 普通 400 行为不变` | 输入 `400 invalid_request_error: bad parameter`；Act 同上；Assert predicate `false`，`decideTransportRetry.retryable` 与改造前一致（false 或按现有 4xx 规则），`shouldTriggerFallback` 不因新增字段改变。 | 防止把全部 400 误判为签名拒绝。 | `error-aierr.test.ts:169-170` |
| R3-31 | B8 | `签名拒绝跨模块 > 429 签名文本不算签名拒绝` | 输入 `429 compaction_content_mismatch`；Act predicate + transport；Assert predicate `false`，`decideTransportRetry` 仍按 429 规则处理。 | 当前 429 不应被签名拒绝短路。 | `error-aierr.test.ts:169` |

---

### 3.3 P0-05 工具循环（18 条）

**下游锚点**

- `src/main/utils/aiRuntime/ide/chat/ideToolCallLoopGuard.ts:11`（options）、`:17`（`IdeTurnToolCall` 无 `unresolved`/`useless`/`noop`）、`:29`（detection 无 `kind`/`driftFingerprint`）、`:127`（class）、`:141`（`recordTurn`）、`:151-154`（canonicalize args，无数字/路径归一）。
- 上游：`packages/ai/src/utils/tool-call-loop-guard.ts:30`、`:41`、`:73`（`normalizeToolCallValue`）、`:170-175`（unresolved 累计）、`:226-233`（同轮优先 unresolved）；测试 `packages/ai/test/tool-call-loop-guard.test.ts:49-302`；会话集成 `packages/coding-agent/test/agent-session-tool-call-loop-guard.test.ts:53-...`。

**测试规格**

| ID | 文件 | describe / it | Arrange / Act / Assert | 红灯原因 | 上游参照 |
|---|---|---|---|---|---|
| R3-32 | C1 | `IdeToolCallLoopGuard > 多调用相同批次累计` | threshold 2；连续 3 轮同样 `[read a, grep b]`；Act `recordTurn`；Assert `[null, detection(count=2), detection(count=3)]`。 | 现有实现已支持 batch hash，但 detection 无 `kind`，断言 `kind:'repeated_tool_call'` 失败。 | `tool-call-loop-guard.test.ts:144-149` |
| R3-33 | C1 | `IdeToolCallLoopGuard > 乱序并行视为同批、交替批次不累计` | 同批调用顺序 `[a,b]` 与 `[b,a]` 交替；再构造 `[a]`/`[b]` 交替；Act；Assert 前者第 2 轮命中，后者始终 null。 | 现有排序（`:151-154`）可处理同批，但 `kind` 缺失导致精确断言失败。 | `tool-call-loop-guard.test.ts:238-248` |
| R3-34 | C1 | `IdeToolCallLoopGuard > __intent/INTENT_FIELD 不参与指纹` | 相同 name/args，但每轮附加 `__intent`/`INTENT_FIELD` 不同；Act；Assert 第 2 轮命中。 | `canonicalizeValue`（`:47-60`）会把 intent 字段纳入 hash，当前判为不同调用返回 null。 | `tool-call-loop-guard.test.ts:107-117` |
| R3-35 | C1 | `IdeToolCallLoopGuard > 达阈值后继续报告 [null,2,3,4]` | threshold 2，连续 4 轮相同 `todo`；Act；Assert counts `[null,2,3,4]`。 | 现有 `:161-170` 已持续报告，但 detection 无 `kind`/无结果摘要精确值；断言失败。 | `tool-call-loop-guard.test.ts:128-133` |
| R3-36 | C1 | `IdeToolCallLoopGuard > exempt idle 轮不重置、非 idle exempt 轮重置` | 构造 `wait` 轮 `result.useless=true`（idle）与 `result.useless=false`（非 idle），夹在相同 `pytest` 之间；Act；Assert idle 时第 3 个 pytest 命中 count=2，非 idle 时重新计数。 | `IdeTurnToolCall` 无 `useless` 字段，无法表达 idle；当前 `:147-150` 对所有全 exempt 轮一律 reset，行为错误。 | `tool-call-loop-guard.test.ts:155-203` |
| R3-37 | C1 | `IdeToolCallLoopGuard > noop 轮即便工具豁免也计入` | `vibe_wait` 轮 `result.noop=true` 且 `exemptTools:['vibe_wait']`；连续两轮；Act；Assert 第 2 轮命中。 | 无 `noop` 字段；当前会当作 exempt 重置。 | `agent-session-tool-call-loop-guard.test.ts:85-...`；`R3-01 §4.3` |
| R3-38 | C2 | `unresolved_tool_call > 变名变参连击` | threshold 3；三轮 `wri a.txt`、`wri b.txt`、`ed c.txt`，每轮 `unresolved:true`；Act；Assert 第 3 轮 `{kind:'unresolved_tool_call',toolName:'ed',count:3,resultSummary:'Tool ed not found',argumentsSummary:'{"path":"c.txt"}'}`，第 4 轮 `count=4`。 | 无 `unresolved` 输入与 unresolved 计数；当前按 args hash 判为不同调用，返回 null。 | `tool-call-loop-guard.test.ts:259-272` |
| R3-39 | C2 | `unresolved_tool_call > 相同 unresolved 不报 repeated` | threshold 2；两轮 `wri` 均 unresolved；Act；Assert `kind==='unresolved_tool_call'`，不是 `repeated_tool_call`。 | 无 kind；当前报 repeated。 | `tool-call-loop-guard.test.ts:274-282` |
| R3-40 | C2 | `unresolved_tool_call > 成功调用打断连击` | threshold 2；`wri`(miss) → `write`(hit) → `ed`(miss) → `edit`(hit)；Act；Assert 全 null。 | 无 unresolved 状态机；当前可能按调用名/args 误判。 | `tool-call-loop-guard.test.ts:284-288` |
| R3-41 | C2 | `unresolved_tool_call > 混合轮打断连击` | threshold 2；`wri`(miss) → 同轮 `read`(hit)+`ed`(miss，仅 ed 标 unresolved) → `ba`(miss)；Act；Assert 全 null。 | 无 `unresolvedToolCallIds` 逐调用位；当前无法区分“同轮部分未解析”。 | `tool-call-loop-guard.test.ts:290-301` |
| R3-42 | C2 | `drift > 数字漂移 + 文本重复命中` | threshold 5；`bash('echo merge-live-1..5')` + 固定 assistant 文本；Act；Assert 第 5 轮命中 count=5。 | 无数字归一化（`<n>`）；当前 args 不同，返回 null。 | `tool-call-loop-guard.test.ts:63-71` |
| R3-43 | C2 | `drift > 路径变化不误判` | threshold 5；`read src/file-1..8.ts` + 固定文本；Act；Assert 全 null。 | **回归护栏（预期绿）**：当前精确 args 比对已返回 null；新增数字归一化后路径键必须保留原值，防止误判。 | `tool-call-loop-guard.test.ts:72-91` 行 1 |
| R3-44 | C2 | `drift > 分页变化不误判` | threshold 5；`grep skip:i*100` + 固定文本；Act；Assert 全 null。 | **回归护栏（预期绿）**：当前精确比对已返回 null；新增归一化后分页键需保留原值。 | `tool-call-loop-guard.test.ts:72-91` 行 2 |
| R3-45 | C2 | `drift > 文本变化不误判` | threshold 5；`echo merge-live-${i}` + 文本 `Iteration ${i}.`；Act；Assert 全 null。 | **回归护栏（预期绿）**：assistant 文本/args 都变化，当前与未来都不应命中。 | `tool-call-loop-guard.test.ts:72-91` 行 4 |
| R3-46 | C3 | `loop guard wiring > 逐 step 记录且 redirect 只注入一次` | Arrange：mock `ideChatService` 的 `pushTool`/`onToolError`，构造一次 assistant 轮含 2 个相同调用；Act：驱动 step 收尾；Assert guard 收到逐 step 调用，模型下一次请求前只注入 1 条 `<system-interrupt reason="tool_call_loop_detected">`，`display:false`。 | 当前 `ideChatService` 仅在整轮末记录（`R3-01 §6`），无逐 step 接线，redirect 可能 0 次或重复。 | `agent-session-tool-call-loop-guard.test.ts:53-65` |
| R3-47 | C3 | `loop guard wiring > tool-error 采集 unresolved id` | Arrange：一次轮内 `read` 成功、`ed` 返回 `Tool ed not found`；Act：step 收尾；Assert 传递给 guard 的 `unresolvedToolCallIds` 仅含 `ed` 的 toolCallId，不误标 `read`。 | 下游 AI SDK 对未知工具可能先抛 `NoSuchToolError`（`R3-01 §5.3`），当前无采集点；先红。 | `agent-session-tool-call-loop-guard.test.ts:108-...` |
| R3-48 | C3 | `loop guard wiring > 默认豁免 wait/vibe_wait` | Arrange：连续两轮 `wait`（一次 `useless:false`、一次 `useless:true`）；Act；Assert 默认 `exemptTools` 含 `wait`/`vibe_wait`，非 noop wait 不触发 redirect。 | 当前默认 exempt 未包含 `vibe_wait`（`ideChatService` 接线缺失），会误报。 | `agent-session-tool-call-loop-guard.test.ts:66-107` |
| R3-49 | C3 | `loop guard wiring > 多工具不存在时 redirect 文案含不存在语义` | Arrange：可用工具仅 `write`，模型连续调 `wri`/`ed`；Act；Assert 1 条 redirect，`details.kind==='unresolved_tool_call'`，content 含 `tools that do not exist`。 | 无 unresolved redirect 渲染分支（`renderLoopRedirect` 只有 repeated 文案，`:182`）。 | `agent-session-tool-call-loop-guard.test.ts:108-...` |

---

### 3.4 P0-06 MCP 传输（9 条）

**下游锚点**

- `src/main/utils/aiRuntime/mcp/host/remoteHttp.ts:283-309`（`startSSEListener`）、`:312-325`（`#readListener` 流结束即 `connected=false` 并 `settleExit`）、`:37`（`HttpUpstreamMode`）。
- `src/main/utils/aiRuntime/mcp/host/peers.ts:661`（`LEGACY_HTTP_STATUS` 仅 `400/404/405`）、`:672-697`（`probeHttp`）、`:940-963` 上游实现对应。
- 夹具：`src/main/utils/aiRuntime/mcp/host/__tests__/helpers/remoteMcpServer.ts:8`（`RemoteServerMode`）、`:67`（`startRemoteMcpServer`）、`:317`（`listen(0,'127.0.0.1')`）、`:324-330`（`failNext/malformedNext/dropStreams`）。
- 上游：`packages/coding-agent/src/mcp/host/peers.ts:944`、`:963`；`http-upstream.ts:255-387`、`:644-848`；测试 `packages/coding-agent/test/mcp-host/upstream-http.test.ts:580-658`、`:798-...`、`:1263-...`、`:1293-1312`。

**测试规格**

| ID | 文件 | describe / it | Arrange / Act / Assert | 红灯原因 | 上游参照 |
|---|---|---|---|---|---|
| T1 | D1 | `legacy GET listener > 200 application/json 保持会话` | F1 legacy-sse 模式，GET 返回 `200 application/json`；Act `startSSEListener()` 后连续两次 `request('tools/list')`；Assert `connected===true`、两次均成功、`onClose` 调用 0 次。 | `remoteHttp.ts:318-323` 在 GET body 结束时把 `connected=false` 并 `settleExit()`，第二次 POST 失败。 | `upstream-http.test.ts:1294-1312` 行 1 |
| T2 | D1 | `legacy GET listener > SSE 无 event id 主动结束仍保持会话` | F1 legacy-sse，GET 返回单帧无 id 的 SSE 后自然结束；Act/Assert 同 T1。 | 同 T1，`#readListener` finally 误判会话丢失。 | `upstream-http.test.ts:1294-1312` 行 2 |
| T3 | D2 | `handshake era > GET 结束后连续两次 POST 成功` | F1 legacy-http；Act 建立会话后调用 `startSSEListener()`，再两次 `tools/list`；Assert 两次成功、`connected===true`。 | 同 T1。 | `upstream-http.test.ts:1293-1312` |
| T4 | D2 | `era probe > plain 422 回落 legacy` | F1 legacy-http 预置 `failNext('server/discover',422)`；Act `probe`/`connect`；Assert `era==='legacy'`，`seen` 的 POST 方法序列严格为 `['server/discover','initialize','notifications/initialized']`。 | `peers.ts:661` 不含 422，`probeHttp` 直接抛错，不回落。 | `upstream-http.test.ts:623-637`；`peers.ts:944` |
| T5 | D2 | `era probe > plain 415 回落 legacy` | F1 预置 `failNext('server/discover',415)`；Act/Assert 同 T4。 | `peers.ts:661` 不含 415。 | `upstream-http.test.ts:600-622`；`peers.ts:944` |
| T6 | D2 | `era probe > 422 + -32022 支持现代版本留 modern` | F1 返回 `422` + JSON-RPC `{code:-32022,data:{supported:['2026-07-28']}}`；Act；Assert `era==='modern'`，只发一次 `server/discover`，不 `initialize`。 | **回归护栏（预期绿）**：`eraOfDiscoverError` 纯函数已判 modern（`eraRecovery.test.ts:50`），`probeHttp`（`peers.ts:683-684`）已短路；用于锁住新增 415/422 状态回退不得误伤可识别 `-32022`。 | `upstream-http.test.ts:638-646` |
| T7 | D2 | `era probe > 401/403 透传不回退` | F1 返回 `401` + `WWW-Authenticate: Bearer`；Act；Assert 抛错 message 含 `WWW-Authenticate`，`seen` 只有 1 条 discover，无 initialize。 | **回归护栏（预期绿）**：`peers.ts:688-691` 对 401 不会进入 legacy 分支；`remoteShared.ts:134-148` 已透传 `WWW-Authenticate`。用于防止把 401 加入 `LEGACY_HTTP_STATUS`。 | `upstream-http.test.ts:647-658` |
| T8 | D1 | `handshake era > 请求顺序 initialize → initialized → GET` | F1 legacy-http；Act `connect` + `startSSEListener`；Assert `seen.map(m=>m.method)` 严格等于 `['initialize','notifications/initialized','GET']`。 | 下游无有序 `seen` 日志（helper 当前仅统计计数，`R5-10 §3.1` 指出缺 `seen`），需先补助手；当前无法断言，直接失败。 | `upstream-http.test.ts:798-...` |
| T9 | D1 | `handshake era > GET 断流带 Last-Event-ID 续传不报会话丢失` | F1 legacy-sse 第一帧带 `id: poll-1` 后断流，第二次 GET 断言带 `Last-Event-ID: poll-1`；Act；Assert `onClose` 不触发，第二次请求头含 `Last-Event-ID`。 | `remoteHttp.ts:312-325` 不续传、直接判会话丢失；helper 也无 `Last-Event-ID` 断言能力。 | `upstream-http.test.ts:1263-1292` |

---

### 3.5 P0-08 OAuth 安全与生命周期（10 条）

**下游锚点**

- `src/main/utils/aiHelper/ai/provider/omp/oauthFlow.ts:31`（授权 URL）、`:108`（code 交换）；**无** `callbackServer.ts`、`secureCompare.ts`。
- `src/main/utils/aiHelper/ai/provider/omp/oauthPkce.ts:20`（PKCE）、`:35`（state 生成）；`deviceCode.ts:92`（轮询）。
- `src/main/utils/nodeServer/server/ideAsync/providerOauthRpc.ts:248`（入口）、`:253`（action 分发）、`:255`（cancel）；**无 signOut**。
- 上游：`packages/ai/src/registry/oauth/callback-server.ts:74-75`（`stateMatches` 恒定时间）、`:589-593`（`access_denied` + 匹配 state = canceled）、`:634-638`（`AbortSignal.timeout`）；`packages/ai/src/auth/oauth.ts:159-176`（signOut 失败仍删）；测试 `callback-server-security.test.ts:46-109`、`callback-server-manual-input.test.ts:31-68`、`callback-server-port-fallback.test.ts:9-54`；`auth-hooks-registry.test.ts:16-33`（signOut hook 存在）。

**测试规格**

| ID | 文件 | describe / it | Arrange / Act / Assert | 红灯原因 | 上游参照 |
|---|---|---|---|---|---|
| O1 | E1 | `secureCompare > 等长/不等长/超长恒定时间比较` | `it.each`：相同字符串、长度不同、仅首字节不同、空串、超长 4KB；Act `secureCompare(a,b)`；Assert 布尔正确；把内部比较实现 spy 为逐字节遍历时，遍历长度为两输入最大长度，不因首字节不同提前返回。 | 文件/函数不存在，导入失败。 | `callback-server.ts:74-75` |
| O2 | E2 | `callbackServer > state 不匹配的伪造回调被忽略并继续等待` | F3，`expectedState='s'`；Act `sendCallback({code:'attacker',state:'wrong'})` 后用 `Promise.race` 50ms 断言 `waitForOutcome()` 仍 pending；再 `sendCallback({code:'legit',state:'s'})`；Assert 最终 `{kind:'code',code:'legit'}`。 | 下游无 Provider 级回调服务器；无法启动。 | `callback-server-security.test.ts:69-80` |
| O3 | E2 | `callbackServer > access_denied 且 state 匹配为取消` | `sendCallback({error:'access_denied',error_description:'User denied',state:'s'})`；Act `waitForOutcome()`；Assert `{kind:'canceled',error:'...'}`，HTTP `status===200`。 | 无实现。 | `callback-server-security.test.ts:82-91` |
| O4 | E2 | `callbackServer > access_denied 且 state 不匹配被忽略` | 先 `{error:'access_denied',state:'other'}`，50ms 仍 pending；再合法 code；Assert 最终 code，且第一次 HTTP 不结算。 | 无实现。 | `callback-server-security.test.ts:69-80`；`callback-server-manual-input.test.ts:32-43` |
| O5 | E2 | `callbackServer > 超时返回 timeout 非 canceled` | F3 `timeoutMs=50`；Act 不发送回调，`waitForOutcome()`；Assert `{kind:'timeout'}`，不是 `canceled`。 | 无实现；`deviceCode` 的 timeout 是设备码语义，不能替代。 | `callback-server-security.test.ts` 超时语义；`callback-server.ts:634-638` |
| O6 | E2 | `callbackServer > 只绑 127.0.0.1 且端口占用回退` | F3 `port=14581` 先 `occupyPort(14581)`，`allowPortFallback=true`；Act 启动；Assert `boundHost==='127.0.0.1'`、`redirectUri` 端口 ≠ 14581；再测 `allowPortFallback=false` 抛配置错误且 `requests.length===0`。 | 无实现；项目还要求不能用 `localhost`。 | `callback-server-security.test.ts:93-109`；`callback-server-port-fallback.test.ts:9-54` |
| O10 | E2 | `callbackServer > 手动粘贴 denied（本流程/他流程）` | F3 manual 模式按序给 `?error=access_denied&state=other` 后合法 code；Assert prompts=2 且最终 code；再单次给 `state=expected` 的 access_denied；Assert 登录抛出 `OAuthError` 且 `code==='access_denied'`。 | 无实现；`oauthFlow` 只做 URL/交换，不解析手动粘贴。 | `callback-server-manual-input.test.ts:31-68` |
| O7 | E3 | `oauthSignOut > hook 抛错仍移除凭证并回传 signOutError` | Arrange：注入 `removeById` 成功、`signOut` hook 抛 `boom`；Act `signOut(provider,{credentialId})`；Assert `{removed:true,signOutError:'boom'}`。 | 下游 `providerOauthRpc` 无 signOut action，`oauthFlow` 无 signOut。 | `auth/oauth.ts:159-176` |
| O8 | E3 | `oauthSignOut > 无凭证不调用 hook` | Arrange：`getCredential` 返回 undefined，hook spy；Act；Assert `{removed:false}`，hook 调用 0 次。 | 无实现。 | `auth/oauth.ts:165-166` |
| O9 | E3 | `oauthSignOut > deviceBound 不进共享存储` | Arrange：credential `{deviceBound:true}`；Act signOut；Assert 仅删本地标记、共享/代理存储未写入，返回 `removed:true`。 | 下游无 `deviceBound` 语义；上游无独立测试，需下游自建（`R3-04 O9◇`）。 | 自建；`R5-09 CT-10` |

---

### 3.6 P0-12 SQLite 幂等 schema / stats 并发 init（8 条）

**下游锚点**

- `src/main/utils/sqlite3/sqliteConnectionPragmas.ts:18`（`SQLITE_BUSY_TIMEOUT_MS=10000`）、`:21`（PRAGMA 列表）、`:33`（应用 PRAGMA）。
- `src/main/utils/sqlite3/knex.ts:194`（WAL/NORMAL/busy_timeout）、`:379`（createTable）；`src/main/utils/aiRuntime/ide/stats/usageJournalStore.ts:190`（`getUsageJournalStore` registry）。
- 上游：`packages/utils/src/sqlite.ts:437`（`initializeSqliteSchema`）、`:788`（`isSqliteBusyError`）；测试 `packages/utils/test/sqlite-schema.test.ts:29-99`；`packages/ai/test/auth-storage-sqlite-busy.test.ts:31-160`；`packages/stats/src/db.ts:199-204`（initDb 二次判空）；`packages/stats/test/db-open-lock.test.ts:112-141`。

**测试规格**

| ID | 文件 | describe / it | Arrange / Act / Assert | 红灯原因 | 上游参照 |
|---|---|---|---|---|---|
| S1 | H1 | `ensureSchemaIdempotent > 最新 schema 零写锁` | F4 真实临时库；先应用 schema；另开连接 `BEGIN IMMEDIATE` 持写锁；Act `ensureSchemaIdempotent(db,{maxBusyRetries:0,baseBackoffMs:0})`；Assert `{changed:false,version:当前}`，`apply` 调用 0 次，不抛 BUSY。knex 路径单独用例断言 `schema_meta` 版本未变时 `changed:false` 且不进事务。 | 下游无 `ensureSchemaIdempotent`；knex 路径也没有“版本未变直接返回”的幂等门。 | `sqlite-schema.test.ts:30-44` |
| S2 | H1 | `ensureSchemaIdempotent > 需写 schema 等待写锁后单事务应用` | F4；holder `BEGIN IMMEDIATE`，`busy_timeout=0`；Act 先 `expect(...).rejects` 含 `SQLITE_BUSY`，holder commit 后再调；Assert 第一次 `changed:false` 且 added 表未建；第二次 `changed:true` 且 added 有行；第三次在持锁下 `changed:false`（幂等）。 | 无实现；当前 knex 无版本表/单事务门。 | `sqlite-schema.test.ts:46-66` |
| S3 | H1 | `isSqliteBusyError / isSqliteReadOnlyError > BUSY 家族与 READONLY` | 表驱动构造 `SqliteError`：`SQLITE_BUSY`、`SQLITE_BUSY_RECOVERY`、`SQLITE_BUSY_SNAPSHOT`、`SQLITE_BUSY_TIMEOUT`、`SQLITE_LOCKED`、`SQLITE_CORRUPT`、非 Error、`SQLITE_READONLY`；Act 两函数；Assert BUSY 家族 true，LOCKED/CORRUPT/非 Error false，READONLY 由 readOnly 函数 true。 | 下游 `sqlite3` 下无该判定函数；`better-sqlite3` 只暴露字符串 `code`，需映射扩展码（`R5-10 §3.4`）。 | `auth-storage-sqlite-busy.test.ts:31-47`；`sqlite.ts:788` |
| S4 | H1 | `withSqliteBusyRetry > 两次 BUSY 后成功 / 耗尽 / 文件身份变化` | 注入 `sleep` spy 与 `run`：前 2 次抛 BUSY、第 3 次成功；Act；Assert `sleep` 序列 `[100,200]`、结果成功；再构造始终 BUSY，Assert 抛错且 `sleep` 次数 `maxAttempts-1`；文件 `identity` 变化时返回 `undefined` 不重试。 | 下游无有界 BUSY 重试原语；`statsStoreLock` 是文件锁，不是 SQLite BUSY。 | `auth-storage-sqlite-busy.test.ts:64-160`；`sqlite-schema` |
| S5 | H1 | `sqliteFileIdentity > 不存在 null / stat 失败 undefined` | Arrange 路径不存在、权限错误；Act；Assert 分别为 `null`、`undefined`，不抛错。 | 无实现。 | `R3-04 S5◇`（推导） |
| Q1 | H2 | `createAsyncSingleton > 并发 3 次只调 factory 1 次，reject 后可重试` | Arrange factory 返回 pending promise；Act 并发 3 次 `get()`；Assert factory 调用 1 次、三次同 promise；reject 后再次 `get()` 调 factory 并成功。 | 无 `createAsyncSingleton`。 | `stats/db.ts:199-204`；`R3-04 T1★` |
| Q2 | H3 | `stats 并发 init > 并发 init 复用同一在途 promise` | mock store opener（真实临时库或注入 opener）；Act `Promise.all([ensureStatsStore(),ensureStatsStore()])`；Assert opener 调用 1 次、两结果同一 store 句柄。 | 下游 `getUsageJournalStore`（`usageJournalStore.ts:190`）是同步 registry，无法覆盖异步 init 竞态。 | `stats/db.ts:199-204` |
| Q3 | H3 | `stats 并发 init > 失败 init 不发布单例、重试补完迁移` | Arrange opener 首次抛 BUSY、二次成功；Act 首次 `ensureStatsStore()` rejects；Assert `currentStore()===null`；Act 重试；Assert 成功且迁移回填执行的 spy 调用 1 次。 | 无 async singleton/未发布单例语义。 | `db-open-lock.test.ts:112-141` |

---

### 3.7 P0-13 LSP 退出识别（5 条）

**下游锚点**

- `src/main/utils/aiRuntime/ide/lsp/lspServerProcess.ts:218`（`handleExit` 已区分 expected）、`:196-215`（exit/stderr 订阅）；**无** tsserver 子进程退出日志解析。
- `src/main/utils/aiRuntime/ide/lsp/lspJsonRpcClient.ts:324-335`（`handleProcessExit` 只处理进程退出）、`:275-277`（`onNotification` 通用）、`:355-361`（仅 `PublishDiagnostics`）；**无** `window/logMessage` 解析、无 `TSSERVER_EXIT_LOG`。
- 上游：`packages/coding-agent/src/lsp/client.ts:1401-1402`（`TSSERVER_EXIT_LOG`）、`:746-762`（logMessage 判定并 `recordClientExit`）、`:790-816`（reader 结束/失败处理）、`:1412-1419`（reject pending）；测试 `packages/coding-agent/test/tools/lsp-regressions.test.ts:3407-3502`、`:604-626`、`:3203-3247`。

**测试规格**

| ID | 文件 | describe / it | Arrange / Act / Assert | 红灯原因 | 上游参照 |
|---|---|---|---|---|---|
| L1 | L1 | `tsserver 子进程退出日志 > 标记 error 并拒绝待处理诊断` | 用假 LSP transport 发 `window/logMessage`，`{type:1,message:'[tsclient] [tsserver] Exited. Code: 23'}`；Act 触发通知；Assert client status `error`，该 client 所有 pending request 被 reject 且错误 message 含 `Run lsp reload`，后续诊断请求不再返回“空诊断”。 | 下游 `lspJsonRpcClient` 不解析 `window/logMessage`（`:355-361` 只订阅 diagnostics/progress），wrapper 存活时永远 pending 或返回空。 | `lsp-regressions.test.ts:3438-3479`；`client.ts:746-762` |
| L2 | L1 | `进程退出诊断 > 旧 client 请求被拒绝` | 构造真实子进程退出（`process.exit(23)`）后继续向旧 client 发 `request`；Act；Assert reject 错误 message 含 `LSP server exited`/`process exit`，不挂起到超时。 | `lspJsonRpcClient.ts:324-335` 只 `connection.dispose()`，旧 client 引用仍可能存在；无退出错误缓存（上游 `clientExitErrors`）。 | `lsp-regressions.test.ts:3408-3437` |
| L3 | L1 | `stdout 先于 exit 发布关闭 > 仍给出进程诊断` | 假 transport 先关闭 stdout，再发布 exit；Act 请求；Assert 收到进程退出诊断而非空结果。 | 下游无 shared `clientExitErrors`/不存在“stdout closes before exit publication”分支。 | `lsp-regressions.test.ts:3481-3490` |
| L4 | L1 | `reader 失败但进程存活 > kill/evict 并在下次请求重启` | 假 transport stdout `error` 但进程 `isRunning()===true`；Act 请求；Assert client 被移除/状态 error、kill 被调用；下一次请求触发新 spawn（`spawnCount===2`）。 | `lspServerProcess.ts:218-228` 只处理进程 exit；reader 失败不会驱逐 client。 | `lsp-regressions.test.ts:3491-3502` |
| L5 | L1 | `reload 后重启并清除退出错误` | Arrange 先触发 tsserver exit 诊断；Act 调 `reloadServer(serverId)` 或 `restartServers`（`lspSessionManager.ts:229`/`:329`）；Assert 新进程 spawn、`status` 回到 running、后续 `diagnostics` 成功；旧退出错误不再命中新 client。 | 下游 reload 存在但不会因“wrapper 存活、tsserver 已死”而重启，因为没有退出识别输入。 | `lsp-regressions.test.ts:3203-3247`（reload 重启） |

---

## 4. 夹具依赖

| 夹具 | 路径 | 涉及 P0 | 用法与约束 |
|---|---|---|---|
| F1 假 MCP HTTP/SSE | 现状 `src/main/utils/aiRuntime/mcp/host/__tests__/helpers/remoteMcpServer.ts`；目标提升为 `src/main/utils/aiRuntime/testing/fakeMcpHttpServer.ts` | P0-06 | `modern/legacy-http/legacy-sse`、`failNext(method,status)`、`malformedNext`、`dropStreams`；只绑 `127.0.0.1:0`。T8/T9 需补“有序 seen 日志”和“Last-Event-ID 断言”能力（见 §6 G5）。迁移既有 helper 需 Sir 确认（`R5-10 §7 #1`），未确认前测试继续 import 现状路径。 |
| F2 假 MCP stdio | `src/main/utils/aiRuntime/testing/fakeMcpStdioServer.ts` + `fixtures/fakeMcpStdioServer.mjs` | P0-06（可选） | 本轮 P0-06 传输主线走 F1；F2 仅用于确认 stdio 不受 415/422 改动影响（回归）。 |
| F3 OAuth 回调测试台 | `src/main/utils/aiRuntime/testing/oauthCallbackHarness.ts` | P0-08 | `127.0.0.1` 随机端口、`expectedState`、`timeoutMs=50~200`、`allowPortFallback`、`occupyPort`；生产 `callbackServer.ts` 落地后改为包装生产实现。 |
| F4 临时 SQLite | `src/main/utils/sqlite3/testing/tempSqlite.ts` | P0-12 | 真实 `better-sqlite3` 文件，`fs.mkdtemp`，`holdWriteLock()` 制造 BUSY，`classifySqliteError` 映射 BUSY 家族扩展码；禁止用 `:memory:` 覆盖 WAL/BUSY/文件身份场景。 |
| F5 确定性 tokenizer | `src/main/utils/aiRuntime/testing/tokenizerMock.ts` | 本轮 P0 不直接使用 | P0-07/P0-09 使用；本文引用仅为保持 R5-10 夹具编号完整，P0-04 的用量断言不依赖 token 近似值。 |
| 假 provider 流 | 现状 `src/main/utils/aiRuntime/testing/fakeProviderStream.ts` | P0-04（可选） | R3-27/R3-28 的 `fetchWithTransportRetry` 可直接用 `createScriptedFetch`；无需新增 MockModel。 |
| 假 LSP transport | **新增缺口（建议 F6）** | P0-13 | 需在 `src/main/utils/aiRuntime/ide/lsp/__tests__/helpers/fakeLspServer.ts` 实现进程/流/JSON-RPC 三态注入（spawn 计数、stdout close/error、exit code、`window/logMessage`）。上游用 Bun `ReadableStream` + `ptree` spy，不可直接搬运。 |

---

## 5. 红灯验证清单

> 执行顺序建议：先纯函数（B1/B2/B3/B4/B5/B8、C1/C2、S3/S5、L1 的纯解析部分），再注入式（A1/A2/A3、B6/B7、H1/H2/H3），最后接线/真实 IO（A4、C3、D1/D2、E1/E2/E3、L1 集成）。

| 序 | 用例 | 首红断言 | 必须确认的红灯原因 |
|---|---|---|---|
| 1 | R3-27 | `error.detail` 不含 `transport_retry_exhausted` | 证明不是“字符串存在即已实现”：`nativeLanguageModel.ts:245-246` 在最后可重试响应直接返回，未打标。 |
| 2 | R3-32 | detection 无 `kind` | 证明守卫仍是旧结构，不是测试断言写错。 |
| 3 | R3-38 | 变名变参三轮返回 `null` | 证明 unresolved 未实现，而非夹具错误。 |
| 4 | T4/T5 | `era` 抛错而非 `legacy` | 证明 `LEGACY_HTTP_STATUS` 缺 415/422。 |
| 5 | T1/T2 | 第二次 POST 失败或 `onClose>0` | 证明 GET 流结束误判会话丢失（`remoteHttp.ts:318-323`）。 |
| 6 | O1 | 导入 `secureCompare` 失败 | 证明文件不存在，而不是断言值错误。 |
| 7 | S1/S2 | `ensureSchemaIdempotent` 不存在 | 证明幂等原语未实现；knex 路径另断言不进事务。 |
| 8 | L1 | tsserver 退出日志后仍 pending/空诊断 | 证明 `window/logMessage` 未解析，不是“LSP 无诊断”。 |
| 9 | R3-1..5 | `plan.suppressedToolCallIds` 为 `undefined` | 证明恢复计划未扩展，不是夹具传错字段。 |
| 10 | R3-16..18 | `isSignedContentRejection` 不存在 | 证明 P0-04 完全未实现，而非分类优先级问题。 |

**验收口径**：每条用例先证明“红在预期原因”（错误消息/缺失字段/调用次数），再进入实现；实现后只允许该原因转绿，不允许用放宽断言或 mock 掉行为来转绿。

---

## 6. 风险与待决

### 6.1 已知缺口（8 项）

| # | 缺口 | 影响 | 处置建议 |
|---|---|---|---|
| G1 | P0-03 子代理真正复活（上游 `task/restore` 的 job 恢复、结果回投） | 下游 `SubAgentTask.restore` 把 running 收敛为 failed（`subAgentCore.ts:715-738`），P0 无法兑现 | 本文只承诺“不重复 spawn + 声明已中断”，复活留 P1；测试不得断言 job 复活。 |
| G2 | P0-03 “已启动”判定差异 | 上游有 `tool_execution_start` custom entry；下游只有 `structured.parts[].result===''` | 测试按 `startedToolCallIds` 新字段断言；`result===''` 作为缺省回退（保守不重放），文案只能写“可能已执行”。 |
| G3 | P0-04 `RetriesExhausted` 置位点 | 上游在 provider 层 `addFlag`；下游需在 `fetchWithTransportRetry`/`buildModelHttpError` 两段补 | 本文 R3-27 覆盖消费端；置位端测试需在 B7 增加“最后一次 429/5xx Response 被标记”的单元用例（与 R3-27 同文件，另加 1 条）。 |
| G4 | P0-05 unresolved 信号可用性 | 下游 AI SDK 对未知工具可能先抛 `NoSuchToolError` 中断整条流（`R3-01 §7.7`） | C3 R3-47 作为探针；若无法形成连击，只能覆盖“已注册但解析失败”子集并在交付说明标注。 |
| G5 | P0-06 F1 夹具能力 | 现状 helper 无有序 `seen`、无 `Last-Event-ID`/续传断言 | 先在 helper 增补只读记录与断流续传注入；该改动触碰既有测试设施，需按 `R5-10 §7 #1` 获 Sir 确认。 |
| G6 | P0-08 Provider 回调服务器/signOut 实现缺失 | `oauthFlow` 为纯函数、未接线；`callbackServer.ts`/`secureCompare.ts`/`oauthSignOut` 不存在 | 先由 F3 参考实现跑红；生产模块落地后切换包装。`deviceBound` 上游无独立测试（O9◇），需安全负责人确认语义。 |
| G7 | P0-12 knex 无 `query_only` | 下游 knex 路径无法真正只读事务（`R3-04 §6`） | S1 必须按路径分派断言：原生 better-sqlite3 断言 zero write lock；knex 断言“版本未变直接返回且不进事务”，不得照搬上游 `query_only` 断言。 |
| G8 | P0-13 下游无 LSP 假 transport；上游 Bun 夹具不可直搬 | `lsp-regressions.test.ts` 依赖 `Bun`/`ptree`/`ReadableStream` | 新建 F6（见 §4），用 Node `child_process`/`Readable`/JSON-RPC 帧模拟；先跑 L1 纯解析红灯，再做集成。 |

### 6.2 未确认项（禁止臆测）

1. **P0-03 新函数命名**：`collectContinuingSubagents`、`buildContinuingSubagentsNotice`、`pruneTerminalFailure`、`buildRetryPlan` 为规格建议名，落地前需在设计中定名；断言可用等价行为替代，但不得改名后丢失语义。
2. **P0-04 新枚举字面量**：`signed_content_rejection`（providerRefusalCore 命名风格）与 CT-02 的 `signed-content-rejection`（事件 kebab）需统一；本文以 `label==='provider.signed-content-rejection'` 作为稳定断言锚点。
3. **P0-05 `noop`/`useless` 字段来历**：上游从 toolResult 元数据读取；下游需确认由 `ideChatService` 的 tool-result 事件映射，还是由 `IdeTurnToolCall` 直接携带；未确认前 R3-36/R3-37 只写接口期望。
4. **P0-06 T8/T9 夹具增强范围**：是否允许改动既有 `remoteMcpServer.ts` 未决（`R5-10 §7 #1`）。
5. **P0-08 `deviceBound` 语义**：下游以 `safeStorage`/本地存储为主，是否还需“不进入共享/代理存储”的显式标记，需安全负责人确认（`R5-09 §7.2 #4`）。
6. **P0-12 新模块落点**：`sqliteSchemaCore.ts`（CT-20）与 R4-03 的 `sqliteSchemaGuard.test.ts` 命名是否合并，需实现前确认；本文保留 H1 路径。
7. **P0-13 tsserver 日志文本**：上游正则 `^\[tsclient\] \[tsserver\] Exited(?:\. Code: | with error\. )` 是否覆盖下游打包的 `typescript-language-server` 版本，需实机抓一次日志确认。
8. **上游 19.4.1 未发版**：本文引用 `98ce7d5384` 已进入 19.4.x，但任务交付目标为 19.4.0；LSP 项按提交语义实现，不受 worker 版本锁定影响。

---

## 7. 结论

1. 本文把 Wave 1 的 **7 个 P0 正确性项** 落成 **81 条可直接照写的 Jest 规格（74 条红测 + 7 条回归护栏）**，覆盖恢复不重放、签名拒绝/重试耗尽、工具循环、MCP 传输、OAuth 安全、SQLite 幂等、LSP 退出。
2. 74 条红测都给出下游 `文件:行号` 与上游测试/实现锚点，并把红灯原因锚在“当前实现确实缺失或返回错误值”，避免空测与“字符串存在即通过”；7 条回归护栏显式标注，允许首跑即绿。
3. 测试设施以 R5-10 的 F1..F5 为基础；P0-13 额外需要 F6 假 LSP transport，P0-06 需增强 F1 的 `seen`/`Last-Event-ID` 能力。
4. 8 项缺口均不改变“先红后绿”的实施顺序，但其中 G1/G4/G6/G8 会影响最终可交付语义，须在 Wave 1 实施前由 Sir/设计确认。
