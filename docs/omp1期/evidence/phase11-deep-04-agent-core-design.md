# 第十一期第二轮深挖 04：agent 核心 P0 实施设计

> 上游：`D:\code\oh-my-pi`（19.4.1，HEAD `2c974c4c29`，基线 `0ba99d7b35`）。
> 下游：`D:\code\me\yuan-platform`（Electron + React/TS，分支 `vite`）。
> 性质：**只读**。未运行 pnpm/build/test，未改除本文件外的任何仓库文件。
> 上游证据：A-1 `7bd3349bf4`/`f793019693`；A-2 `d143dae5a0`（+ HEAD `turn-recovery.ts` 的 `RetriesExhausted`）；A-3 `27ef250111`/`81728c2d69`。
> 关联：`phase11-01-agent-core.md`（任务卡 1/2/3）、`phase11-07-agent-memory-compact.md`（卡 2）。

---

## 1. 背景

三项 P0 的语义（上游真实实现）：

- **P0-03（A-1）**：`restoreInterruptedTurn` 在最后一批工具调用里若存在 `tool_execution_start` 标记，则 `replayTools:false`——批次可能已产生副作用，模型只能依据已记录/未知结果作答，绝不机械重放；`continuingFromLastBatch` 把「子代理仍在跑」的 task 调用映射为隐藏 `restored-subagents` 通知，禁止再次 spawn；`lastBatchStarted` 与 `continuingFromLastBatch` 共用 `lastToolBatch`。
- **P0-04（A-2 + B-10）**：Anthropic 400「不可变 latest thinking 被修改」或 `compaction_content_mismatch` 属于签名内容拒绝，任何凭据/模型/更短上下文都会同失败，**短路所有同请求重试、模型回退、额度标记、自动压缩、凭据轮换**；传输层重试耗尽（`RetriesExhausted`）**只禁止同模型重放，仍允许回退链继续**，且终态文案不得伪称「本层重试 N 次」。
- **P0-05（A-3）**：连续多轮「全部 call 都解析不到工具（unresolved）」在既有阈值上判 `unresolved_tool_call`，即使工具名/参数每轮都变；另加「参数漂移指纹」——字符串内数字折叠、数字字面量擦除、路径/分页类参数保留原值，且仅在 assistant 文本也重复时才计入；unresolved 平局优先于 repeated。

下游现状（与 01/07 号一致）：主聊天内核为自研 TS，worker 仍锁 19.2.1，本三项均需在 TS 内核回灌，不会随 worker 升级自动生效。

---

## 2. P0-03 设计：恢复不重放已启动工具调用 / 子代理不重复 spawn

### 2.1 下游现状与真实缺口

- `src/main/utils/aiRuntime/ide/chat/restoreInterruptedTurnCore.ts`
  - `InterruptedTurnCheckpoint`（:17-30）只有 text/structured/epoch/started，无「已启动工具调用」或「续跑子代理」语义。
  - `structuredPartsToTranscript`（:142-172）已能识别「有 tool 块但 `part.result` 为空」的未完成调用，但 `buildInterruptedTurnRestorePlan`（:279-316）把 `salvage` 作为纯文本转录动作，**不区分「未开始」与「已开始」**。
  - `buildInterruptedTurnRestorePlan` 的 `actions` 只有 `restore-record`/`salvage`，无隐藏子代理通知。
- `src/main/utils/nodeServer/server/ideAsync/chatRpc.ts`
  - 启动恢复 `hydrateSnapshotFromJsonl`（:2439-2487）**只消费 `restore-record`**，`salvage` 动作未被实现；恢复后 `interruptedBootThreads`（:2340-2343）禁止 `chat:continue` 自动续跑（:11562-11565）。
  - 子代理持久表 `snapshot.subAgentTasks` 由 `restoreSubAgentTasksOnBoot`（:4014-4030）恢复；`readSnapshot().subAgentTasks` 保留原始持久状态（**先于 registry 收敛**可读）。
- `src/main/utils/aiRuntime/ide/chat/subAgentCore.ts`
  - `SubAgentTask`（:22-99）**已有** `parentToolCallId`（:32）与 `spawnerAgentId`（:94）。
  - `snapshot()`（:685-714）剥离 runtime/live/queuedInputs；`restore()`（:715-743）把 running/waiting_input **统一收敛为 failed**（`result='应用重启导致任务中断'`）。即下游**没有真正的子代理复活**，只有「标记中断」。
- `ideChatService.ts`
  - 检查点写入点：轮首（:21722-21728）、流式节流（:21737-21744）、`onStepFinish`（:24630-24638）。
  - `tool-call` 事件即 `turnBuilder.pushTool`（:25039-25043）并推 `tool_progress: executing`（:25067-25073）；`tool-result`/`tool-error` 才 `fillResult`（:25183-25187）。
  - 子代理 spawn：`subAgentRegistry.create`（:13629）+ `task.parentToolCallId = options.toolCallId || ''`（:13757）。
  - `restoreSubAgentRegistry`（:2243-2247）、`snapshotSubAgentRegistry`（:2238-2240）。

**结论**：下游不会「机械重放已开始工具」，但有三个真实风险：
1. 恢复计划把未完成批次当作可 salvage 续跑，没有「已启动 ⇒ 禁止重放」的显式契约；一旦后续实现 salvage 自动派发，会重放。
2. 重启后 running 子代理被标 failed，但恢复父轮时模型可能再次 `TaskCreate` 相同任务 → 重复 spawn / 成本翻倍。
3. 失败尾后面若带合成 tool result，当前无「按尾整体裁剪」（与 B-12 同源）。

### 2.2 插入点（精确）

| 文件 | 位置 | 改动 |
|---|---|---|
| `restoreInterruptedTurnCore.ts` | `InterruptedTurnCheckpoint`（:17-30） | 增 `startedToolCallIds?: readonly string[]`、可选 `lastToolStep?: number` |
| 同上 | 新增纯函数（`structuredPartsToTranscript` 附近） | `lastToolBatchStarted`、`continuingSubagentsFromLastBatch`、`buildRestoredSubagentsNotice` |
| 同上 | `InterruptedTurnRestorePlan`（:205-218） | 增 `replayToolsAllowed: boolean`、`restoredSubagentIds: readonly string[]`、`restoredSubagentsNotice: string \| null` |
| 同上 | `InterruptedTurnRestorePlanInput`（:221-234） | 增 `continuingSubagents?: ContinuingSubagents` |
| 同上 | `buildInterruptedTurnRestorePlan`（:279-316） | 计算 replay/ids；`actions` 插入 `'restored-subagents'`；`replayToolsAllowed === false` 时不产出自动 salvage |
| `turnCheckpointStore.ts` | 文件读写（:53-62 / :77-100） | 透传新字段（JSON 原样，无需改逻辑；读取校验保持宽松） |
| `ideChatService.ts` | 检查点写入（:21737-21744、:24630-24638） | 写入 `startedToolCallIds`（可在 `pushTool` 时维护 Set，见 2.4） |
| `subAgentCore.ts` | 新增导出纯函数（`snapshot`/`restore` 附近） | `collectContinuingSubagents(raw, threadId, callIds)` |
| `chatRpc.ts` | `hydrateSnapshotFromJsonl`（:2439-2487） | 读 `readSnapshot().subAgentTasks` 计算 `continuingSubagents`；处理 `'restored-subagents'`：追加隐藏 `<system-notice>`；不自动 dispatch |
| `chatRpc.ts` | `chat:continue`（:11562-11565） | 保持 `interruptedBootThreads` 阻断；补充「已启动批次不重放」注释与测试 |

### 2.3 接口草案（禁止 any）

```ts
/** 恢复上下文：父 task 工具调用 id → 仍在跑/被中断的子代理 id */
export type ContinuingSubagents = Readonly<Record<string, readonly string[]>>;

export interface InterruptedTurnCheckpoint {
  threadId: string;
  updatedAt: number;
  text: string;
  structured?: string;
  epoch?: number;
  started?: boolean;
  /** 已开始执行（可能已落副作用）的工具调用 id；缺省由结构化载荷推导 */
  startedToolCallIds?: readonly string[];
  /** 最后一批工具调用所在 step（缺省取结构化载荷中 tool 块的最大 step） */
  lastToolStep?: number;
}

export interface InterruptedTurnRestorePlan {
  key: string;
  actions: readonly (
    | 'restore-record'
    | 'restored-subagents'
    | 'salvage'
  )[];
  record: { role: 'assistant'; content: string; status: 'failed' } | null;
  transcript: string | null;
  clear: boolean;
  duplicate: boolean;
  /** 最后一批工具调用是否已开始；false=禁止任何机械重放/自动派发 */
  replayToolsAllowed: boolean;
  /** 需向模型声明的续跑/已中断子代理 id */
  restoredSubagentIds: readonly string[];
  /** 隐藏通知文本（无子代理为 null） */
  restoredSubagentsNotice: string | null;
}

export interface InterruptedTurnRestorePlanInput {
  checkpoint: InterruptedTurnCheckpoint | undefined;
  messages: readonly RestorableTurnMessage[] | undefined;
  restoredKeys?: ReadonlySet<string>;
  now?: number;
  maxAgeMs?: number;
  enabled?: boolean;
  /** 父 task 调用仍对应子代理的映射（缺省空） */
  continuingSubagents?: ContinuingSubagents;
}
```

### 2.4 判定伪代码 / 状态机

```
lastToolBatchStarted(cp):
  payload = parseAgentAssistantPayload(cp.structured)
  if !payload: return false
  tools = payload.parts.filter(type == 'tool')
  if tools.empty: return false
  lastStep = cp.lastToolStep ?? max(tool.step ?? 0)
  batch = tools.filter(step ?? 0 == lastStep)
  if cp.startedToolCallIds !== undefined:
      return batch.some(p => cp.startedToolCallIds.includes(p.toolUseId))
  // 下游约定：result 为空串=未完成；tool-call 事件即执行开始（pushTool 先于 fillResult）
  return batch.some(p => (p.result ?? '') === '')

continuingSubagentsFromLastBatch(cp, map):
  batch = 同上
  return unique(batch.flatMap(p => map[p.toolUseId] ?? []))

buildRestoredSubagentsNotice(ids):
  if ids.empty: return null
  return `<system-notice>\n应用在上一轮工具调用执行期间退出。以下子代理任务已中断：\n- ${ids.join('\n- ')}\n不要重复派发同 id/同目标的任务；需要结果时先查询其状态或等待恢复结果。\n</system-notice>`

buildPlan:
  ... existing validity/idempotency ...
  started = lastToolBatchStarted(cp)
  ids = continuingSubagentsFromLastBatch(cp, input.continuingSubagents ?? {})
  notice = buildRestoredSubagentsNotice(ids)
  replayAllowed = !started
  actions = ['restore-record']
            + (notice ? ['restored-subagents'] : [])
            + (transcript && replayAllowed ? ['salvage'] : [])
```

`collectContinuingSubagents(raw, threadId, callIds)`（subAgentCore 纯函数）：
```
raw[threadId] ?? []
  .filter(t => (t.status === 'running' || t.status === 'waiting_input'))
  .filter(t => t.parentToolCallId && callIds.includes(t.parentToolCallId))
  .reduce 按 parentToolCallId 分组
```

**语义收紧（重要）**：下游当前不复活子代理（`restore()` 将其标 failed）。因此 P0-03 的**最小闭环**是：把「已启动批次」标为不可重放 + 隐藏通知声明这些 task 已中断、禁止盲目重派；**不**承诺它们会继续跑（如要承诺，需 P1 的 worker 复活，见风险）。通知文案必须避免「they go on」这种上游措辞。

### 2.5 测试文件

- 既有：`src/main/utils/aiRuntime/ide/chat/__tests__/restoreInterruptedTurnCore.test.ts`（:109-209 已覆盖 plan 顺序/幂等）
- 既有：`src/main/utils/aiRuntime/ide/chat/__tests__/subAgentCore.test.ts`（注册表 restore 语义）
- 既有：`src/main/utils/nodeServer/server/ideAsync/__tests__/chatRpcResumeWiring.test.ts`（续跑接线）
- 新增建议：`chatRpcInterruptedSubagentRestore.test.ts`（启动恢复 + 隐藏通知）

---

## 3. P0-04 设计：signed content rejection 短路 + RetriesExhausted 允许 fallback

### 3.1 下游现状与缺口

- `core/llmErrorClassifyCore.ts`
  - `decideTransportRetry`（:354-422）对 400 默认落到 `{retryable:false, reason:'UNKNOWN'}`；但：
    - 若错误文案含「quota / prompt too long」等，`classifyUsageLimitKind` 可能判额度（:371），或后续溢出分支判上下文超限；
    - 无 Anthropic 签名拒绝专用分类，也没有 `compaction_content_mismatch`。
  - `TransportRetryDecision.reason`（:335-342）无 `signed-content`/`retries-exhausted`。
- `ide/session/providerRefusalCore.ts`
  - `ProviderFailureKind`（:22-28）无签名拒绝；`classifyProviderFailure`（:168-206）会把「quota」措辞先归 `insufficient_balance`，且 `shouldBlockSameModelRetry`（:212-219）只覆盖 refusal/auth/balance。
- `ide/chat/autoRetryGateCore.ts`
  - `AutoRetryGateInput`（:29-44）与 `shouldAutoRetryTurn`（:47-62）无 `signedContentRejection` / `transportRetriesExhausted`；且 `ideChatService` 两处调用（:21227、:27605）**未传 `providerFailure`**。
- `core/streamErrorFlags.ts`
  - `StreamErrorFlags`（:15-38）无 `signedContentRejection` / `transportRetriesExhausted`；`buildStreamErrorFlags`（:105-171）只吃文本。
- `core/nativeLanguageModel.ts`
  - `fetchWithTransportRetry`（:199-277）在「状态码重试耗尽」时**返回最后一个可重试响应**（:245-246），未标记「传输重试已耗尽」；fetch reject 耗尽时直接抛原错误（:259-260）。
  - `buildModelHttpError`（:282-317）把 4xx 映射为 `native_http_<status>`，无耗尽标记。
- `core/llmTransportCore.ts`
  - `withLlmTransportRetry`（:109-141）耗尽直接 `throw e`，同样无标记（该包装用于 team/非主流路径）。
- `core/streamErrorHandler.ts`
  - `describeStreamError`（:678-697）不接收 model api；4xx 统一 `AIRUNTIME_BAD_REQUEST`（:404-418），因此 `compaction_content_mismatch: prompt is too long` 可能被 `isContextOverflowError` 命中 → 触发压缩/续跑。
- `ide/chat/fallbackChainCore.ts`
  - `shouldTriggerFallback`（:140-151）只看 `retryable || usageLimit`；签名拒绝若夹带 quota 措辞会误触发回退。
- `ideChatService.ts`
  - 自动重试：inline（:21169-21281）与外层 catch（:27594-27654）。
  - 溢出：`isContextOverflowError`（:27576、:27735），状态码/回退：:27847-27920。
  - 回退触发：`shouldTriggerFallback`（:27863）、`deriveModelFallbackTrigger`（:27883）。

### 3.2 插入点与新增类型

| 文件 | 位置 | 改动 |
|---|---|---|
| `core/llmErrorClassifyCore.ts` | :280 附近新增谓词 | `isSignedContentRejection(api, {status, message})` + 两条正则 |
| 同上 | `TransportRetryDecision`（:335-342） | `reason` 增 `'signed-content'` |
| 同上 | `decideTransportRetry`（:354-422） | 在 abort 之后、任何额度/传输分类之前短路（需新增可选 `api` 参数） |
| `ide/session/providerRefusalCore.ts` | kind（:22-28）、input（:31-46）、classify（:168-206） | 增 `signed_content_rejection` 与 `api?`，置于账单判定之前 |
| 同上 | `shouldBlockSameModelRetry`（:212-219） | 签名拒绝返回 true；新增 `blocksFallback` 辅助或字段 |
| `ide/chat/autoRetryGateCore.ts` | input（:29-44）、gate（:47-62） | 增 `signedContentRejection?`、`transportRetriesExhausted?`，任一为 true → false |
| `core/streamErrorFlags.ts` | interface（:15-38）、build（:105-171） | 增 `signedContentRejection?`、`transportRetriesExhausted?`（文本/详情 token） |
| `core/streamErrorHandler.ts` | `describeStreamError`（:678-697） | 增可选 `api`；产出上述 flags；`buildClassifiedError` 4xx 前先做签名拒绝判定 |
| `core/nativeLanguageModel.ts` | `fetchWithTransportRetry`（:199-277）、`buildModelHttpError`（:282-317） | 最后一个可重试状态时给 Response 打 WeakSet 标记；`buildModelHttpError` 据标记在 `detail` 追加稳定 token `transport_retry_exhausted`，retryable 保持 true |
| `core/llmTransportCore.ts` | `withLlmTransportRetry`（:109-141） | 耗尽抛带 `detail` token 的 `AiRuntimeError`（retryable=true） |
| `ide/chat/fallbackChainCore.ts` | `shouldTriggerFallback`（:140-151） | 增 `signedContentRejection?`（false 直接拒）与 `retriesExhausted?`（true 直接放行） |
| `ideChatService.ts` | inline gate（:21227） | 传入 `signedContentRejection`、`transportRetriesExhausted`（需把 `modelApi` 透传进 `tryInlineTurnAutoRetry`） |
| 同上 | 外层 gate（:27605） | 同上；用 `describeStreamError(err, resolution.config.apiProtocol)` |
| 同上 | 溢出（:27576、:27735）/回退（:27863） | 签名拒绝时跳过压缩/溢出恢复/回退；回退传入两个新开关 |

### 3.3 接口草案（禁止 any）

```ts
/** 签名内容拒绝判定输入 */
export interface SignedContentRejectionInput {
  /** HTTP 状态码（400 才算） */
  status?: number;
  /** 原始错误文案 */
  message?: string;
}

/** Anthropic 400 签名内容拒绝：任何凭据/模型/更短上下文都会同失败 */
export function isSignedContentRejection(
  api: string | undefined,
  input: SignedContentRejectionInput,
): boolean;

export type ProviderFailureKind =
  | 'rate_limit'
  | 'content_refusal'
  | 'signed_content_rejection'
  | 'auth_failure'
  | 'insufficient_balance'
  | 'unknown';

export interface AutoRetryGateInput {
  aborted: boolean;
  hasVisibleOutput: boolean;
  retryable: boolean;
  usageLimit: boolean;
  attempt: number;
  maxAttempts?: number;
  providerFailure?: ProviderFailureClassification;
  /** Anthropic 签名内容拒绝：同请求/同模型必然复现 */
  signedContentRejection?: boolean;
  /** 传输层重试已耗尽：禁止同模型重放，但允许回退链 */
  transportRetriesExhausted?: boolean;
}

export function shouldTriggerFallback(input: {
  fallbackOn: RetryFallbackOn;
  retryable: boolean;
  usageLimit: boolean;
  /** 签名拒绝：任何模型都同失败，禁止回退 */
  signedContentRejection?: boolean;
  /** 传输耗尽：回退链仍须获得机会 */
  retriesExhausted?: boolean;
}): boolean;
```

### 3.4 判定伪代码

```
isSignedContentRejection(api, {status, message}):
  if api !== 'anthropic-messages': return false
  text = message ?? ''
  if status !== 400 && !text.startsWith('400 '): return false
  return IMMUTABLE_LATEST_THINKING.test(text) || /compaction_content_mismatch/i.test(text)

decideTransportRetry(e, attempt, api?):
  abort -> no
  if isSignedContentRejection(api, {status, message}):
      return { retryable:false, delayMs:0, reason:'signed-content' }
  ... existing ...

classifyProviderFailure(input):
  if input.api && isSignedContentRejection(input.api, {status, message}):
      return signedContentRejection()   // 先于 usage/billing 分支
  ... existing ...

shouldAutoRetryTurn(input):
  if aborted || hasVisibleOutput: return false
  if signedContentRejection || transportRetriesExhausted: return false
  if providerFailure?.blocks...: return false
  ...

shouldTriggerFallback(input):
  if signedContentRejection: return false
  if retriesExhausted: return true       // 回退链独立一次机会
  return (retryable || usageLimit) && retryFallbackAdmits(fallbackOn, usageLimit)
```

传输耗尽标记（下游跨错误对象/事件边界必须用**可序列化**载体）：
- `fetchWithTransportRetry` 在 `isLast && isRetryableBackoffStatus(status)` 时把该 `Response` 记入模块级 `WeakSet`（响应对象未冻结）；`buildModelHttpError` 用 `isTransportExhaustedResponse(response)` 判定后，在 `detail`（不污染 `message`）追加 `transport_retry_exhausted`。
- `withLlmTransportRetry` 耗尽抛 `new AiRuntimeError('transport_retry_exhausted', msg, 'transport_retry_exhausted', true)`。
- `describeStreamError` 的 flags 从 `classified.detail ?? classified.message` 正则识别该 token → `flags.transportRetriesExhausted=true`。

### 3.5 测试文件

- `core/__tests__/llmErrorClassifyCore.test.ts`（:142 起）
- `ide/session/__tests__/providerRefusalCore.test.ts`（:14 起）
- `ide/chat/__tests__/autoRetryGateCore.test.ts`
- `ide/chat/__tests__/fallbackChainCore.test.ts`
- `core/__tests__/streamErrorHandler.test.ts`、`core/__tests__/streamErrorFlags.test.ts`
- `core/__tests__/fetchWithTransportRetry.test.ts`
- 新建议：`core/__tests__/signedContentRejection.test.ts`（跨模块矩阵）

---

## 4. P0-05 设计：未解析工具连击 + 参数漂移指纹

### 4.1 下游现状与缺口

- `ide/chat/ideToolCallLoopGuard.ts`
  - `IdeToolCallLoopGuardOptions`（:11-14）、`IdeTurnToolCall`（:16-26）、`IdeToolCallLoopDetection`（:28-38）无 `kind`、无 unresolved、无 assistant 文本。
  - `recordTurn`（:141-172）只比较「整轮 name+规范化 args 集合 hash」，参数轻微漂移（数字变化）会重置。
  - `renderLoopRedirect`（:181-192）只有 repeated 文案。
- `ideChatService.ts`
  - `resolveToolLoopGuardOptions`（:17762-17771）只读阈值，**未设豁免**；`recordTurnToolLoop`（:17782-17796）；待注入缓存（:17799-17805）；消费点（:24073-24078）；调用点（:26669-26677，整轮一次，非按 step）。
  - `turnToolNames`（:22342）在作用域内（可用作工具名全集）；`tool-call` 事件（:25019-25084）与 `tool-error`（:25162-25204）可用于采集 unresolved。
  - 成功路径 steps 循环（:26713-26725）已有「逐 step」遍历范式，可复用为逐 step 记录。

### 4.2 插入点

| 文件 | 位置 | 改动 |
|---|---|---|
| `ide/chat/ideToolCallLoopGuard.ts` | options/detection（:11-38） | detection 增 `kind`；新增 `IdeToolCallLoopTurnOptions` |
| 同上 | 常量区（:41-46） | 新增 PATH/PROGRESS/PATH_LIKE 正则与归一化函数 |
| 同上 | class（:127-179） | 新增 `lastNormalizedHash`/`lastAssistantText`/`unresolvedCount` |
| 同上 | `recordTurn`（:141-172） | 增第二参 `options`（unresolved ids + assistantText），实现 unresolved 连击与漂移指纹 |
| 同上 | `renderLoopRedirect`（:181-192） | 按 `kind` 分支文案 |
| `ideChatService.ts` | `resolveToolLoopGuardOptions`（:17762-17771） | 默认豁免 `['wait','vibe_wait']`（可加 env 覆盖） |
| 同上 | `recordTurnToolLoop`（:17782-17796） | 形参透传 `options` |
| 同上 | 成功路径（:26669-26677） | 改为按 model step 逐轮记录（复用 :26713 的 steps 遍历），传入该 step 的 unresolved ids 与 text；或保留整轮兜底 |
| 同上 | `tool-error`（:25162） | 采集「tool 不存在」类错误 id（文本兜底）到本线程 Set，供 step 记录消费 |
| 同上 | 消费点（:24073-24078） | 无需改（已按线程一次性注入） |

**unresolved 信号来源（需实测确认）**：主路径优先用 `turnToolNames`（初始工具全集）比对 `step.toolCalls[].toolName`；若 name 不在集合 → 未解析。MCP 动态/`tool_search` 发现的工具可能不在初始集合，因此必须叠加第二判据：该 call 无结果，或 `tool-error`/错误文本命中 `tool not found|unavailable tool|NoSuchTool|不存在`。若实测发现 AI SDK 对未知工具直接抛 `NoSuchToolError` 中断整条流（无法形成连击），则 unresolved 分支只覆盖「工具存在但无解析」的场景，需在交付说明注明。

### 4.3 接口草案（禁止 any）

```ts
/** 一轮工具调用（判定输入；toolCallId/result 原样保留） */
export interface IdeTurnToolCall {
  name: string;
  args: unknown;
  toolCallId?: string;
  result?: unknown;
}

/** 每轮附加信号 */
export interface IdeToolCallLoopTurnOptions {
  /** 本轮解析不到工具的调用 id（与 toolCalls 对应） */
  unresolvedToolCallIds?: readonly string[];
  /** 本轮 assistant 可见文本（漂移指纹仅在文本也重复时计入） */
  assistantText?: string;
}

export interface IdeToolCallLoopDetection {
  kind: 'repeated_tool_call' | 'unresolved_tool_call';
  toolName: string;
  count: number;
  argumentsSummary: string;
  resultSummary: string;
}

export class IdeToolCallLoopGuard {
  constructor(options: IdeToolCallLoopGuardOptions);
  recordTurn(
    toolCalls: readonly IdeTurnToolCall[],
    options?: IdeToolCallLoopTurnOptions,
  ): IdeToolCallLoopDetection | null;
}
```

### 4.4 判定伪代码 / 状态机

```
state: lastHash, count, lastNormalizedHash, lastAssistantText, unresolvedCount

recordTurn(calls, options):
  if calls.empty: resetAll(); return null

  unresolvedIds = options.unresolvedToolCallIds ?? []
  if unresolvedIds not empty && calls.every(c => unresolvedIds.includes(c.toolCallId)):
      unresolvedCount += 1
  else if calls.every(c => exempt.has(c.name)):
      idle = allExemptToolResultIdle(calls)   // 保留现有“豁免轮可重置”语义
      if idle: resetAll()
      return null                              // 非 idle 豁免轮不参与但也不断连击? 与上游一致：进入 else 重置
  else:
      unresolvedCount = 0

  exactHash  = sort(JSON.stringify([name, canonicalize(args)]))
  normHash   = sort(JSON.stringify([name, normalize(args)]))
  text       = normalizeAssistantText(options.assistantText)
  normRepeat = text.length > 0 && normHash === lastNormalizedHash && text === lastAssistantText

  if exactHash === lastHash || normRepeat: count += 1
  else: count = 1
  lastHash = exactHash
  lastNormalizedHash = text ? normHash : undefined
  lastAssistantText  = text || undefined

  if unresolvedCount >= threshold:
      return detection('unresolved_tool_call', calls.last, unresolvedCount)
  if count < threshold: return null
  return detection('repeated_tool_call', firstNonExempt(calls), count)

normalize(value, key?):
  verbatim = key matches PATH_ARGUMENT_KEY || PROGRESS_ARGUMENT_KEY
  string  -> verbatim ? value : normalizeStringDigits(value)   // 字符串内数字折叠，路径 token 保留
  number  -> verbatim ? value : ['number']
  array   -> map
  object  -> sort keys, 跳过 __intent
```

- 默认豁免：`wait`、`vibe_wait`（上游 settings 默认），下游在 `resolveToolLoopGuardOptions` 注入；unresolved 轮即使全豁免也优先按 unresolved 计（上游：解析不到的工具不豁免）。
- 平局优先级：先判 `unresolvedCount >= threshold`，再判 repeated。
- 向后兼容：`recordTurn(calls)` 第二参缺省 = 旧行为（无 unresolved、无文本指纹）。

### 4.5 测试文件

- `src/main/utils/aiRuntime/ide/chat/__tests__/ideToolCallLoopGuard.test.ts`（既有 167 行，:11-101 guard、:136-166 render）
- 新建议：`__tests__/ideToolCallLoopGuardUnresolved.test.ts`（漂移 + unresolved 矩阵）
- 接线：`__tests__/loopCleanseWiring.test.ts`（nodeServer 侧）与 `ideChatService` grep 型接线测试

---

## 5. 接口与类型汇总（新增/变更清单）

| 类型/函数 | 文件 | 变更 |
|---|---|---|
| `InterruptedTurnCheckpoint.startedToolCallIds/lastToolStep` | restoreInterruptedTurnCore.ts | 新增可选字段 |
| `InterruptedTurnRestorePlan.replayToolsAllowed/restoredSubagentIds/restoredSubagentsNotice` | 同上 | 新增只读字段 |
| `ContinuingSubagents` + 3 个纯函数 | 同上 | 新增 |
| `collectContinuingSubagents` | subAgentCore.ts | 新增导出 |
| `'restored-subagents'` action + 隐藏通知 | chatRpc.ts | 新增行为 |
| `isSignedContentRejection` | llmErrorClassifyCore.ts | 新增 |
| `TransportRetryDecision.reason += 'signed-content'` | 同上 | 扩展联合 |
| `ProviderFailureKind += 'signed_content_rejection'` | providerRefusalCore.ts | 扩展联合 |
| `AutoRetryGateInput.signedContentRejection/transportRetriesExhausted` | autoRetryGateCore.ts | 新增可选字段 |
| `StreamErrorFlags.signedContentRejection/transportRetriesExhausted` | streamErrorFlags.ts | 新增可选字段 |
| `shouldTriggerFallback` 两个新参数 | fallbackChainCore.ts | 函数签名扩展（可选，向后兼容） |
| `IdeToolCallLoopDetection.kind` | ideToolCallLoopGuard.ts | 新增字段 |
| `IdeToolCallLoopTurnOptions` | 同上 | 新增 |
| `recordTurn(calls, options?)` | 同上 | 第二参可选 |

约束：所有新字段一律可选或带默认值，保证旧检查点/旧快照/旧测试零漂移；禁止 `any`，`unknown` 输入需显式窄化。

---

## 6. TDD 用例清单（正常 / 边界 / 回归）

> 项目强制 Jest；下列为新增/扩展用例，标注目标文件。

### P0-03（约 12 例）

`__tests__/restoreInterruptedTurnCore.test.ts`
1. 正常：最后一批存在 `result===''` 的 tool 块 → `replayToolsAllowed=false`。
2. 正常：最后一批 tool 全部有 result → `replayToolsAllowed=true`。
3. 正常：`startedToolCallIds` 命中 → 即使 result 非空也 `false`。
4. 正常：`continuingSubagents` 映射 → `restoredSubagentIds` 去重且顺序稳定。
5. 正常：通知文本包含全部 id 且含「不要重复派发」。
6. 边界：无 structured / 旧检查点 → `replayToolsAllowed=true`、无通知（零漂移）。
7. 边界：`started` 空检查点 → 仅 restore-record，replay=true。
8. 边界：重复/并发恢复幂等键 → 不重复产出通知。
9. 回归：过期检查点仍 `clear=true`、无动作。
10. 回归：`buildInterruptedTurnMessage` 结构化优先不变。

`__tests__/subAgentCore.test.ts`
11. 正常：raw 中 running/waiting_input 且 parentToolCallId 命中 → 分组正确。
12. 边界：failed/completed 子代理不纳入；registry.restore 后仍可从 raw 取到。

`__tests__/chatRpcInterruptedSubagentRestore.test.ts`
13. 正常：启动 hydrate 追加隐藏 `<system-notice>`，不自动 dispatch。
14. 回归：`interruptedBootThreads` 下 `chat:continue` 返回 `interrupted-restored`。

### P0-04（约 17 例）

`core/__tests__/llmErrorClassifyCore.test.ts`
1. 正常：anthropic 400 不可变 thinking → `isSignedContentRejection=true`。
2. 正常：`compaction_content_mismatch` + quota 措辞 → true。
3. 边界：同文案 429 → false。
4. 边界：非 anthropic → false。
5. 正常：`decideTransportRetry` 命中 → `retryable:false, reason:'signed-content'`，即使 `x-should-retry:true`。
6. 回归：普通 400 仍 `retryable:false, reason:'UNKNOWN'`；429 限流仍 retryable。

`ide/session/__tests__/providerRefusalCore.test.ts`
7. 正常：签名拒绝 → kind=signed_content_rejection、`shouldBlockSameModelRetry=true`。
8. 边界：签名拒绝 + quota 文案 → 不归 `insufficient_balance`。
9. 回归：普通 400/内容安全拒绝分类不变。

`ide/chat/__tests__/autoRetryGateCore.test.ts`
10. 正常：`signedContentRejection=true` → false。
11. 正常：`transportRetriesExhausted=true` → false。
12. 回归：普通可重试且无可见产出 → true。

`ide/chat/__tests__/fallbackChainCore.test.ts`
13. 正常：签名拒绝 → `shouldTriggerFallback=false`（含 usageLimit=true 场景）。
14. 正常：`retriesExhausted=true` → true（即使 retryable=false）。
15. 回归：`fallbackOn` 策略与普通错误行为不变。

`core/__tests__/streamErrorHandler.test.ts` / `streamErrorFlags.test.ts`
16. 正常：`describeStreamError` 产出 `flags.signedContentRejection`。
17. 正常：详情 token `transport_retry_exhausted` → `flags.transportRetriesExhausted`。

`core/__tests__/fetchWithTransportRetry.test.ts`
18. 正常：最后一次可重试状态耗尽 → `buildModelHttpError.detail` 含 token 且 retryable=true。
19. 回归：4xx 非重试状态/流式 body 单次尝试不变。

### P0-05（约 14 例）

`ide/chat/__tests__/ideToolCallLoopGuard.test.ts`
1. 正常：连续变名变参 unresolved 达阈值 → `kind:'unresolved_tool_call'`。
2. 正常：相同 unresolved → 报 unresolved 而非 repeated。
3. 边界：解析成功轮打断连击（打错一次再修正不触发）。
4. 边界：混合轮（部分解析成功）打断连击。
5. 回归：变参的已解析调用永不触发。
6. 正常：数字漂移 + assistant 文本重复 → 触发 repeated。
7. 边界：路径/URL 参数变化 → 不触发。
8. 边界：skip/offset/cursor/page 变化 → 不触发。
9. 边界：assistant 文本变化 → 不触发（仅参数漂移不计）。
10. 正常：`wait`/`vibe_wait` 不触发。
11. 正常：unresolved 与 repeated 同时达阈值 → 优先 unresolved。
12. 回归：`recordTurn(calls)` 旧签名行为不变。
13. 正常：`renderLoopRedirect` unresolved 文案含「只调用已定义工具」。
14. 回归：阈值钳制 threshold=0/1 行为不变。

### 合计
P0-03 ≈ 14、P0-04 ≈ 19、P0-05 ≈ 14，共 **约 47 例**（含回归）。

---

## 7. 冲突与顺序

### 7.1 文件冲突矩阵（重点 ideChatService）

| 事项 | 共享文件 | 冲突区域 | 处理 |
|---|---|---|---|
| P0-03 | `ideChatService.ts`（检查点 :21722/:21744/:24630） | 与 P0-04/P0-05 区域不相交 | 最后合入亦可 |
| P0-03 | `chatRpc.ts`（hydrate :2439、continue :11562） | 与 B-6 空闲投递/恢复可能共享 | 先占位 action 分支 |
| P0-04 | `ideChatService.ts`（:21169-21281、:27576-27920） | 与 B-1/B-2/B-3 压缩、B-10、B-11 共享 | 核心文件先落地，接线一次改完 |
| P0-05 | `ideChatService.ts`（:17762、:26669、:25162） | 与 07 卡 2 完全重叠 | **与 07 卡 2 合并为同一卡** |
| P0-05 | `ideToolCallLoopGuard.ts` | 与 07 卡 2 完全重叠 | 同上 |
| P0-04 `RetriesExhausted` | `llmErrorClassifyCore/llmTransportCore/nativeLanguageModel/autoRetryGateCore` | 即 B-10 | **与 B-10 合并** |

### 7.2 本轮 P1 中共享文件的事项

- **B-10 传输层重试耗尽仍走 fallback**：完全并入 P0-04（`llmErrorClassifyCore`、`llmTransportCore`、`nativeLanguageModel`、`autoRetryGateCore`、`streamErrorFlags`、`ideChatService`）。
- **B-11 推理拒绝跨 resume 持久化**：共享 `providerRefusalCore.ts`、`ideChatService.ts`、`turnCheckpointStore.ts`；依赖 P0-04 的 kind 扩展。建议 P0-04 完成后做。
- **B-12 失败尾裁剪含合成 tool result**：共享 `restoreInterruptedTurnCore.ts`、`retryRecoveryCore.ts`；与 P0-03 同文件，建议与 P0-03 同批。
- **07 卡 2 未解析工具连击**：与 P0-05 完全重叠，合并。
- **B-1/B-2/B-3 压缩回退可读性/跨 provider/摘要重试**：共享 `ideChatService.ts`、`compactionMethodOrderCore.ts`、`compactionReplayCore.ts`；P0-04 的 signed rejection 门控在压缩入口，必须先做。
- **B-5 上下文笔记 journal 位置**、**B-6 空闲投递 takeIdle**、**B-8 690K**：共享 `ideChatService.ts`/`chatContextCore.ts`/`modelCompactionThresholdCore.ts`；B-8 独立无冲突，B-5/B-6 建议最后。
- **07 卡 1/卡 4/卡 5（摘要折叠/压缩取消/retainedPrompts）**：`ideChatService.ts`、`contextEntries/types.ts`、`snapcompactReaderViewCore.ts`；卡 5 与 B-4 重叠，合并后再做。

### 7.3 建议合并顺序

1. **P0-04 纯核心**（llmErrorClassifyCore / providerRefusalCore / autoRetryGateCore / fallbackChainCore / streamErrorFlags / streamErrorHandler / nativeLanguageModel / llmTransportCore）——文件独立、可并行。
2. **P0-05 纯核心**（ideToolCallLoopGuard）——单文件，与 P0-04 无冲突，可与 1 并行。
3. **ideChatService 接线（P0-04）**：inline/outer gate + 溢出/回退短路 + 传输标记透传。
4. **ideChatService 接线（P0-05）**：逐 step 记录 + unresolved 采集 + 默认豁免。
5. **P0-03 检查点字段 + 恢复核心 + subAgentCore 纯函数**。
6. **P0-03 chatRpc 启动恢复**（隐藏通知、不自动 dispatch）。
7. **P1 顺延**：B-12（随 P0-03）→ B-11 → B-1/B-2/B-3 → 07 卡 1/4/5 → B-5/B-6/B-8。
8. B-4 与 07 卡 5 合并；B-10、07 卡 2 不单独建卡。

---

## 8. 风险

1. **P0-03 保守判定**：下游无 `tool_execution_start` 独立标记，只能以「tool 块存在但 result 为空」近似「已开始」。这会漏放行一些实际未执行的批次（不重放）。由于下游当前不机械重放，功能损失为零；但通知可能对未执行批次也提示「已中断」——文案需用「可能已执行」措辞。
2. **P0-03 子代理不复活**：下游 `SubAgentTask.restore` 把 running 标 failed，若通知声称「继续运行」就是谎言。P0 只承诺「不重复 spawn + 声明已中断」；真正复活（worker 续跑、结果回投）需 P1，且要改 worker 生命周期与 async job 恢复。
3. **P0-03 检查点字段跨版本**：旧检查点无新字段必须零漂移；`buildInterruptedTurnCheckpointKey` 若纳入新字段会改变幂等键，建议**不纳入**（或仅纳入 startedToolCallIds 的稳定 hash 且带版本前缀），避免二次恢复重复插入。
4. **P0-04 误判**：签名拒绝必须同时满足 api=`anthropic-messages` + 400 + 两条高信号正则；不得把普通 400、网关 flaky 400、`content policy` 安全拒绝误吞（否则合法 fallback 被阻断）。`compaction_content_mismatch` 归一化小写匹配。
5. **P0-04 标记跨边界丢失**：传输耗尽必须用可序列化 token（detail/横幅），不能只靠 `WeakSet`/自定义错误类——错误经 `rebuildErrorFromStreamEvent` 与 SSE 帧重建后会丢失 `instanceof`。
6. **P0-04 回退预算**：`retriesExhausted` 直接放行回退时，仍受 `canAttemptFallback`/`RETRY_FALLBACK_MAX_ATTEMPTS` 与候选集合约束；无候选时按终态收尾，不伪造「本层重试 N 次」。
7. **P0-05 信号可用性**：若 AI SDK 对未知工具抛 `NoSuchToolError` 直接中断流，则 unresolved 连击在下游无法形成（工具名不存在的循环被更早阻断）。落地前必须写一个失败复现用例确认；若确认中断，则 unresolved 分支只覆盖「工具已注册但解析失败/动态工具未广告」场景，并在交付说明标注。
8. **P0-05 逐 step 记录改动**：把轮末整轮记录改为逐 model step 记录，会改变重定向注入时机（同轮内后续 step 即可被重定向）。需回归：用户中断、压缩中止、`resetThreadLoopGuard`、多轮重发（`allStreamResults`）顺序。
9. **P0-05 误伤合法 sweep**：归一化必须保留路径/文件/目录/cwd/url 与 skip/offset/limit/page/cursor/since/before/after/start/from/first/take 的原值；字符串内「路径样式 token」中的数字也保留，否则批量读文件会被误判。
10. **测试成本**：约 47 例，尤其 P0-04 跨 7 个文件；建议先补「签名拒绝矩阵」与「unresolved 漂移矩阵」两组表驱动测试，再补接线 grep 型测试。
11. **验证缺口**：本文件为只读设计，未运行 jest/typecheck；上述结论来自上游 diff 与下游源码/grep，落地前须在目标分支先写失败用例复现（尤其 P0-03 重启不重放、P0-04 夹带 quota 的 400、P0-05 unknown tool 实际事件形态）。
