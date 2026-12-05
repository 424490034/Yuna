# 第十一轮 R6-04：共享类型/接口迁移与编译驱动改造顺序

> 性质：**只读探索，仅写本文件**。未运行 `pnpm` / `jest` / `tsc` / 构建，未改上游，未改下游业务代码。
> 上游：`D:\code\oh-my-pi`，锁定 `v19.4.0`；`v19.4.1` 未发版，仅用于比对，不作为落点。
> 下游：`D:\code\me\yuan-platform`，分支 `vite`，源码基准 `git show HEAD:`，HEAD = `362b6a8b7`。工作区存在其它会话改动，**本文所有行号一律取 `HEAD:`**，不取工作区。
> 必读对齐：`66`（P0/P1）、`phase11-r3-06`（冲突矩阵）、`phase11-r4-05`（影响面）、`phase11-r5-05`（公共 API）、`phase11-r5-09`（CT-01..25）、`phase11-r6-01`（实施 DAG / 四阶段编译驱动）、`phase11-r6-05`（统一错误 kind 词表）。
> 约束：所有接口用 `interface` / 判别联合表达，**禁止 `any`**；错误分类词表以 R6-05 为唯一事实源，本文不另造一套。
> 证据说明：`contextEntries/types.ts` 等只读类型文件工作区与 HEAD 哈希一致（`98bed738…`），行号可信；`chatRpc.ts` 工作区有改动，行号取 `git show HEAD:`。

---

## 1. 结论摘要

1. 共盘点 **34 个编号项（T-01..T-34）**：33 个共享/领域类型项（含 T-32 显式不变量）+ 1 个 CT 落位表，覆盖 P0 全部与 P1 跨进程主项；另有 **25 条 adapter 契约（CT-01..CT-25）** 的请求/响应接口落位。
2. 迁移性质以**新增可选字段 / 追加联合成员**为主（占比约 80%），**零编译破坏**；真正的编译风险集中在 4 个共享热点：`contextEntries/types.ts`（`CompactionContextEntry`）、`sessionEntriesCore.ts`（`CompactionEntry`/`SessionEntry` 联合）、`mcp/types.ts`（`McpContentPart` 判别联合）、`core/types.ts`（`ModelCapabilities`，R6-01 统计 204 文件引用）。
3. 与 R6-01 四阶段一致，本文给出 **8 个「类型先行 PR」（TP-01..TP-08）**，按「词表/契约 → 纯数据结构 → 消费者接线 → JSON 产物」排列，每个 PR 的编译门禁见 §5。
4. 三项关键结论：
   - **`IdeChatHistoryItem.attribution` 必须先于 `retainedPrompts`**（R3-02/R4-05 硬阻塞）。且当前 `chatRpc` 历史映射 `chatRpc.ts:7073-7103` **根本不透传 `meta`**，只加字段而不改映射等于无效。
   - **错误 `kind` 不新造**：`ProviderFailureKind`（`providerRefusalCore.ts:23`）已存在，R6-05 已给 19 值 `LlmErrorKind`；两者必须「一个词表 + 一个映射」，禁止并存两套分类。`TransportRetryDecision.reason` 建议**只加新布尔位、不扩字面量联合**（R6-01 §4.2）。
   - **`retainedPrompts` 不在 19.4.0/19.4.1**（`git grep` 为空），属下游自研可选字段，必须版本门控、默认关闭。
5. 工具 schema 的 `cwd` 仅 **bash** 移除（catalog `:121`）；**debug 的 `cwd` 保留**（上游 `debug.ts:100` 仍在）。该改动是 JSON 产物、非 TS 类型，零编译影响，但必须随 W0（PR-00）落地，否则 19.2.1 worker 下模型会丢失 `cwd` 语义。
6. 影响面量级：类型相关源码引用约 **400 处 / ~70 文件**（多为可选字段零改动）；需实际改写的构造/守卫/分支约 **30 处**；测试引用约 **200 处 / 40 文件**。

---

## 2. 类型清单与目标形态

> 分 A~F 六组。每项给出：现状定义（`git show HEAD:` 行号）→ 目标形态（interface 草案）→ 性质（新增 / 扩展 / 改名）→ 版本门控。
> 动态字段一律 `readonly` 与否按调用方现有习惯；新增字段一律 `?`。

### A. Agent / 工具循环 / 恢复

#### T-01 `IdeChatHistoryItem.attribution` + 持久层同源位

- 现状：`src/main/utils/aiRuntime/ide/chat/ideChatService.ts:18563` 定义 `IdeChatHistoryItem`，字段止于 `:18595`；`meta` 见 `:18578`；**无 `attribution`**。持久层 `IdeChatMessage`（`nodeServer/server/ideAsync/chatRpc.ts:956`，`meta` 见 `:967-983`）同样无来源位。
- 上游形态：`@oh-my-pi/pi-ai` `MessageAttribution = "user" | "agent"`（`v19.4.0:packages/ai/src/types.ts:115`），compaction 条目 `attribution?: MessageAttribution`（`packages/agent/src/compaction/entries.ts:73`）。
- 目标形态：

```ts
// 新增（本地别名，不依赖未直连的上游包）
export type MessageAttribution = 'user' | 'agent';

export interface IdeChatHistoryItem {
  // ...既有字段保持不变（ideChatService.ts:18564-18594）
  /** 消息来源归因：user=真实用户输入；agent=异步结果/系统事件/摘要回注（billing 与 retained 依据） */
  attribution?: MessageAttribution;
}
```

```ts
// 持久层（chatRpc.ts:956 IdeChatMessage），与发送层同源
interface IdeChatMessage {
  // ...既有字段
  /** 落库来源归因（缺省时由 meta 推导；旧数据 undefined） */
  attribution?: MessageAttribution;
}
```

- 性质：**扩展（可选）**。`MessageAttribution` 新增。
- 版本门控：恒可选；旧数据 `undefined` 时按「role=user 且无 asyncJob/systemEvent/compaction → user，否则 agent」推导，**不回填、不迁移**。
- 关键点：必须在 `chatRpc.ts:7073-7103` 的 `historyItems` 映射里补 `attribution`（由 `m.meta?.asyncJob / m.meta?.systemEvent / m.meta?.compaction` 判定），否则 `IdeChatHistoryItem` 永远拿不到来源。

#### T-02 `IdeToolCallLoopGuard` 家族

- 现状：`ideToolCallLoopGuard.ts:11`（`IdeToolCallLoopGuardOptions`，仅 `threshold`/`exemptTools`）、`:17`（`IdeTurnToolCall`，无 `unresolved`）、`:29`（`IdeToolCallLoopDetection`，无 `kind`）、`:127`（类）、`:141`（`recordTurn`）、`:182`（`renderLoopRedirect`）。
- 上游：`v19.4.0:packages/ai/src/utils/tool-call-loop-guard.ts` 新增 `unresolvedToolCallIds`、`normalizeToolCallValue`、`kind: repeated_tool_call | unresolved_tool_call`。
- 目标形态（**严格向后兼容**：现有测试只传 `{ threshold, exemptTools }`，见 `__tests__/ideToolCallLoopGuard.test.ts:13-96`）：

```ts
export interface IdeToolCallLoopGuardOptions {
  threshold: number;
  exemptTools?: readonly string[];
  /** 未解析连击阈值（缺省回退 threshold） */
  unresolvedThreshold?: number;
}

export interface IdeTurnToolCall {
  name: string;
  args: unknown;
  toolCallId?: string;
  result?: unknown;
  /** 该调用未解析到任何工具（对应上游 unresolvedToolCallIds） */
  unresolved?: boolean;
}

export interface IdeToolCallLoopDetection {
  /** 新增：重复类型（缺省按 repeated_tool_call 兼容旧消费方） */
  kind: 'repeated_tool_call' | 'unresolved_tool_call';
  toolName: string;
  count: number;
  argumentsSummary: string;
  resultSummary: string;
  /** 归一化参数指纹（路径/进度键保原值，纯数字归 <n>） */
  driftFingerprint?: string;
}
```

- 性质：**扩展（可选）**。`kind` 若设为必填会破坏现有单测构造，建议先 `kind?:` 或提供默认值，再在 PR-05 接线时收紧。
- 版本门控：无。

#### T-03 `InterruptedTurnCheckpoint` 记录扩展

- 现状：`restoreInterruptedTurnCore.ts:17-30`，字段 `threadId/updatedAt/text/structured/epoch/started`；写盘 `turnCheckpointStore.ts:53`；幂等键 `:242`（只用 `started` 布尔）。
- 目标形态：

```ts
export interface InterruptedTurnCheckpoint {
  threadId: string;
  updatedAt: number;
  text: string;
  structured?: string;
  epoch?: number;
  started?: boolean;
  /** 本轮已真正派发的 toolCallId（恢复时禁止重放） */
  startedToolCallIds?: readonly string[];
  /** 本轮子代理是否已 spawn（true=只 wait，不重派） */
  subagentSpawned?: boolean;
}
```

- 性质：**扩展（可选）**。**必须纳入 `buildInterruptedTurnCheckpointKey`**（`:242`），否则同轮重复恢复无法去重。
- 版本门控：旧检查点缺字段按 undefined 处理；`startedToolCallIds` 为空时维持既有语义（不重放无法判定，保守只补失败记录）。

#### T-04 `InterruptedTurnRestorePlan` 动作扩展

- 现状：`restoreInterruptedTurnCore.ts:202`（`InterruptedTurnRestoreAction = 'restore-record' | 'salvage'`）、`:205-218`（`InterruptedTurnRestorePlan`）。
- 目标形态：

```ts
export type InterruptedTurnRestoreAction = 'restore-record' | 'salvage' | 'skip-replay';

export interface InterruptedTurnRestorePlan {
  key: string;
  actions: readonly InterruptedTurnRestoreAction[];
  record: { role: 'assistant'; content: string; status: 'failed' } | null;
  transcript: string | null;
  clear: boolean;
  duplicate: boolean;
  /** 恢复后 dispatchTurn 需跳过的 toolCallId */
  suppressedToolCallIds: readonly string[];
  /** 子代理仅等待，不重新 spawn */
  waitOnlySubagents: boolean;
}
```

- 性质：**扩展**。注意 `suppressedToolCallIds`/`waitOnlySubagents` 若设为必填，会迫使 `emptyRestorePlan`（`:262`）和单一构造点同步——可作为「临时置必填以枚举调用点」的编译驱动手段（见 §4）。
- 版本门控：无。

#### T-05 `QueueTakeRequest/Result`（CT-23）

- 现状：`chatRpc.ts` `queue:take` 分支（`HEAD:11434`），入参走 `args` 元组（`IdeChatRpcReq.args?: unknown[]`，`:4270-4273`）。
- 目标形态：新增显式请求/结果类型，`args` 仍兼容旧元组。

```ts
export interface QueueTakeRequest {
  threadId: string;
  /** 空闲窗口（毫秒），缺省 1000；0=立即 */
  idleWindowMs?: number;
  idleOnly?: boolean;
}
export interface QueueTakeResult {
  ok: boolean;
  item?: { id: string; threadId: string; text: string };
  waiting?: boolean;
  error?: string;
}
```

- 性质：**新增**（0 现有引用），旧 `args` 路径保留。

### B. 错误分类（以 R6-05 为唯一事实源）

> 本节**不重复** R6-05 §3 的 28 行矩阵与判定顺序；此处只落「类型落到哪个文件、如何与既有类型合并」。核心原则：**一个 `LlmErrorKind` 词表，`ProviderFailureKind` 作为其投影子集，禁止两套并存**。

#### T-06 `LlmErrorKind` 词表（新增，R6-05 §3.1）

- 现状：下游无统一 kind；`RateLimitReason`（`llmErrorClassifyCore.ts:16`）只管限流细分。
- 目标：新建 `src/main/utils/aiRuntime/core/llmErrorTaxonomyCore.ts`，导出 R6-05 §3.1 的 `LlmErrorKind`（19 值）、`LlmRetryScope`、`LlmErrorCount`、`LlmErrorCopyKey`。
- 性质：**新增**（0 现有引用）。**不改任何既有类型**，因此可作为 TP-01 首个零风险落子。

#### T-07 `LlmErrorInput/Decision/BackoffPolicy`（新增，R6-05 §3.2）

- 现状：无。`decideTransportRetry`（`llmErrorClassifyCore.ts:354`）只吃 `unknown` + attempt。
- 目标：R6-05 §3.2 三接口原样落 `llmErrorTaxonomyCore.ts`。
- 性质：**新增**。

#### T-08 `ProviderFailureKind` 扩展（既有类型，谨慎）

- 现状：`ide/session/providerRefusalCore.ts:23-28`：

```ts
export type ProviderFailureKind =
  | 'rate_limit' | 'content_refusal' | 'auth_failure' | 'insufficient_balance' | 'unknown';
```

- 消费方：`providerRefusalRecordCore.ts:21-29`（`ProviderRefusalRecord.kind`）、`:63-71`（**手写守卫** `isProviderFailureKind`）、`failureAttributionCore.ts:44`（`providerFailureKind?`）。
- 目标形态（二选一，推荐 A）：
  - **A. 子集别名**：`ProviderFailureKind` 保持不变，新增映射 `toProviderFailureKind(kind: LlmErrorKind): ProviderFailureKind`，record 只持久化投影值。
  - **B. 扩联合**：追加 `'signed_content_rejected' | 'context_overflow' | 'policy_denied'`，**必须同 PR 更新 `isProviderFailureKind` 守卫**（否则旧读回会静默丢弃新 kind）。
- 性质：**扩展**。推荐 A，避免 JSONL 回读分叉与版本迁移。
- 版本门控：若选 B，`PROVIDER_REFUSAL_ENTRY_VERSION`（`providerRefusalRecordCore.ts:18`，当前 1）必须升 2，并保留 v1 读分支。

#### T-09 `ProviderFailureInput.api` + `ProviderFailureClassification` 标志

- 现状：`providerRefusalCore.ts:31-44`（`ProviderFailureInput`，**缺 `api`**）、`:49-...`（`ProviderFailureClassification`）。R6-05 §8 U6 已指出：签名拒绝需要 `api`，否则 `signed` 永不命中。
- 目标形态：

```ts
export interface ProviderFailureInput {
  // ...既有字段
  /** 请求 API（anthropic-messages 等；signed 判定必需） */
  api?: string;
  /** 传输层已耗尽重试预算 */
  retriesExhausted?: boolean;
}

export interface ProviderFailureClassification {
  kind: ProviderFailureKind;
  isRefusal: boolean;
  retryable: boolean;
  usageLimit: boolean;
  label: string;
  message: string;
  /** 新增可选处置位（与 R6-05 LlmErrorDecision 对齐） */
  signedContentRejection?: boolean;
  retriesExhausted?: boolean;
  fallbackAllowed?: boolean;
  compactionAllowed?: boolean;
}
```

- 性质：**扩展（可选）**。

#### T-10 `TransportRetryDecision` 扩展（只加布尔位）

- 现状：`llmErrorClassifyCore.ts:335-342`，`reason: RateLimitReason | 'transport' | 'auth' | 'abort'`（`:341`）。
- 目标：**不扩 `reason` 字面量**，加两个只读布尔 + 可选 kind：

```ts
export interface TransportRetryDecision {
  retryable: boolean;
  delayMs: number;
  reason: RateLimitReason | 'transport' | 'auth' | 'abort';
  /** 新增：签名内容拒绝（不可重试/不可轮转/不可 fallback） */
  signedContentRejection?: boolean;
  /** 新增：传输重试预算已耗尽（禁止同模型再试，允许 fallback） */
  retriesExhausted?: boolean;
  /** 新增：规范 kind（R6-05），供四层共享 */
  kind?: import('./llmErrorTaxonomyCore').LlmErrorKind;
}
```

- 性质：**扩展（可选）**。理由：`reason` 被 R6-01 E02 标为跨 05-ai 的 14 文件共享面，扩字面量会触发消费方穷举；加布尔位零破坏。

#### T-11 `AutoRetryGateInput` / `shouldTriggerFallback` 入参扩展

- 现状：`autoRetryGateCore.ts:29-44`（`AutoRetryGateInput`，无 `kind`/`retriesExhausted`）；`fallbackChainCore.ts:140-...`（`shouldTriggerFallback` 入参）。
- 目标：加可选 `kind?: LlmErrorKind`、`retriesExhausted?: boolean`；消费方按 R6-05 §5 处置。
- 性质：**扩展（可选）**。

#### T-12 `StreamErrorFlags` 追加位

- 现状：`streamErrorFlags.ts:15`（接口，11 个可选布尔）；填充 `:105`。
- 目标：追加 `signedContentRejection?`、`retriesExhausted?`、`contextOverflow?`、`payloadRejected?`；旧键不动。
- 性质：**扩展（可选）**，零破坏。

#### T-13 `ProviderRefusalRecord` v2（可选）

- 现状：`providerRefusalRecordCore.ts:21-...`（`ProviderRefusalRecord`，`version: 1`，`:63` 手写守卫）。
- 目标：若 T-08 选 B，则加 `signedContentRejection?`/`api?` 并升 `version: 2`，v1 读兼容。
- 性质：**扩展**。门控：仅 T-08 选 B 时。

### C. 压缩 / 记忆

#### T-14 `CompactionContextEntry.retainedPrompts`

- 现状：`contextEntries/types.ts:109-137`（`CompactionContextEntry`），**无 `retainedPrompts`**；构造点 `applyCompaction.ts:135-149`；投影 `buildContext.ts:112`。
- 目标形态：

```ts
export interface CompactionContextEntry extends ContextEntryBase {
  kind: 'compaction';
  summary: string;
  firstKeptEntryId: string;
  tokensBefore: number;
  tokensAfter?: number;
  warning?: string;
  method?: 'summary' | 'fallback';
  line?: 'native' | 'local-summary';
  signature?: string;
  usage?: { inputTokens?: number; outputTokens?: number };
  toolsRevision?: string;
  /** 新增：文本回退时保留的用户原文（仅 attribution==='user' 的历史；下游自研） */
  retainedPrompts?: readonly string[];
}
```

- 性质：**扩展（可选）**。版本门控：19.4.0/19.4.1 无此字段（`git grep` 空），**默认关闭**，2MB 门禁，旧数据 `undefined` 零漂移。
- 顺序硬约束：`retainedPrompts` 的填充依赖 T-01 `attribution`；若 `attribution` 缺失，**保守视为非用户原文、不保留**。

#### T-15 `CompactionEntry.retainedPrompts`（持久层）

- 现状：`session/sessionEntriesCore.ts:67-94`（`CompactionEntry`），无 `retainedPrompts`。这是 JSONL 落库真源。
- 目标：同名字段 `retainedPrompts?: readonly string[]`，反序列化缺省 `undefined`。
- 性质：**扩展（可选）**。影响面：`SessionEntry` 联合源码引用 134 处 / 26 文件、测试 109 处 / 24 文件（R6-01 §4.2）。

#### T-16 `ApplyCompactionInput.retainedPrompts`

- 现状：`contextEntries/applyCompaction.ts:16-41`（入参），构造点 `:135-149` 未透传。
- 目标：加入参可选字段，并在 `:135-149` 按 `undefined` 跳过透传。
- 性质：**扩展（可选）**。

#### T-17 `CompactionSettings` + `ModelCompactionThreshold.ceilingApplied`

- 现状：`prompt/compactionSettings.ts:23-48`（`CompactionSettings`）、`:67`（`DEFAULT_COMPACTION_SETTINGS`）；`modelCompactionThresholdCore.ts:41-50`（`ModelCompactionThreshold`）、`:108`（`resolveModelCompactionThreshold`）、`:34-38`（`MODEL_WINDOW_TIERS`，`standard` 0.85、`Infinity`）。
- 目标：

```ts
export interface CompactionSettings {
  // ...既有字段（compactionSettings.ts:25-47）
  summaryMaxTokens?: number;
  handoffTimeoutSeconds?: number;
  thresholdCeilingTokens?: number;   // 缺省 690000
  retainedPrompts?: number;          // 保留用户原文条数
}

export interface ModelCompactionThreshold {
  thresholdTokens: number;
  source: 'tier' | 'fallback' | 'config';
  tierKey: string | null;
  configKey?: string;
  /** 新增：是否触发绝对封顶（690K） */
  ceilingApplied?: boolean;
}
```

- 性质：**扩展（可选）**。`CompactionSettings` 仅 1 个源码文件引用（`compactionSettings.ts` 自身），零编译风险；`ModelCompactionThreshold` 4 处 / 1 文件。
- 门控：`thresholdCeilingTokens` 是否暴露 UI 未定（R5-09 §7.2-5），类型先可选、默认不写设置。

### D. Provider / Catalog

#### T-18 `DiscoveredModelMetadata` 扩展

- 现状：`aiHelper/ai/provider/discoveredModelMetadataCore.ts:17-30`（`DiscoveredModelMetadata`）、`:33-44`（`ModelLimitFields`）、`:328`（`parseDiscoveredModelMetadata`）、`:400`（`normalize`）、`:470`（`merge`）。
- 目标：

```ts
export interface DiscoveredReasoningLadder {
  efforts: string[];
  defaultEffort?: string;
  requiresEffort: boolean;
  source: 'flat' | 'object' | 'native' | 'none';
}

export interface DiscoveredModelMetadata {
  contextWindow?: number;
  maxOutputTokens?: number;
  supportsVision?: boolean;
  supportsReasoning?: boolean;
  supportsTools?: boolean;
  pricing?: DiscoveredModelPricing;
  /** 新增可选 */
  reasoningLadder?: DiscoveredReasoningLadder;
  identityKey?: string;
  longContext?: { thresholdTokens?: number; contextWindow?: number };
  serviceTierCost?: Record<string, number>;
}
```

- 性质：**扩展（可选）**。26 处 / 7 文件，全为读取 `?.`，追加零破坏。schema 所有权归 06（PR-04），04 只读（R6-01 E04）。

#### T-19 `ProviderModelIdentityKey` / `ThinkingLadder`（新增）

- 现状：无。注意已有 `ProviderIdentitySettings`（`ide/chat/providerIdentityRuntime.ts:26`）是 HTTP 客户端身份（UA/header），**语义不同**，新类型必须另名，避免误 import。
- 目标（命名显式区分，避免与 `ProviderIdentitySettings` 混淆）：

```ts
export interface ProviderModelIdentityKey {
  providerId: string;
  modelId: string;
  vendorId?: string;
}

export interface ThinkingLadder {
  levels: Array<{ id: string; label: string; budgetTokens?: number }>;
  defaultLevelId?: string;
  required: boolean;
}

export interface ModelThinkingMetadata {
  identity: ProviderModelIdentityKey;
  ladder?: ThinkingLadder;
}
```

- 性质：**新增**。落 `core/providerModelIdentityKeyCore.ts` / `core/thinkingLadderCore.ts`（R6-01 命名 `providerIdentityKeyCore`，建议加 `Model` 前缀以消歧）。
- 门控：thinking 阶梯 UI 消费时机未定（R5-09 §7.2-6）；本轮只做发现层解析与保存。

#### T-20 `ModelCapabilities` 能力标志（可选字段）

- 现状：`core/types.ts:12-...`（`ModelCapabilities`，204 文件引用，R6-01 §4.2）。
- 目标：只追加可选能力位（如 `supportsReasoningSummary?`、`supportedEfforts?`、`reasoningRequired?`），**禁止改既有必填字段/返回类型**。
- 性质：**扩展（可选）**。全仓最高编译面，单独成步、禁止与其它 PR 并行改。

### E. MCP

#### T-21 `McpTransportDiagnostics` + `McpStatusEvent.transport`

- 现状：`mcp/types.ts:97-106`（`McpStatusEvent`，无 `transport`）；生产 `McpClientRuntime.ts:288`（`notifyStatusChanged`）；SSE `server/ai/mcpStatusEvents.ts`。
- 目标：

```ts
export interface McpTransportDiagnostics {
  serverId: string;
  mode: 'modern' | 'legacy';
  sseConnected: boolean;
  lastStatus?: number;
  fallbackTriggered?: 400 | 404 | 405 | 415 | 422;
  keepaliveAt?: number;
  reconnects: number;
}

export interface McpStatusEvent {
  serverId: string;
  state: McpServerRuntimeState;
  toolCount: number;
  error?: string;
  transport?: McpTransportDiagnostics;
}
```

- 性质：**扩展（可选）**。SSE 旧客户端忽略新字段。

#### T-22 `McpContentPart` 判别联合扩展

- 现状：`mcp/types.ts:172-175`（仅 `text/image/resource`）；消费 `dataPlane/hostDataPlane.ts:147-174`（`mapContent`，`resource` 在 `:160`，**静默丢弃 audio/resource_link**）。
- 目标：

```ts
export type McpContentPart =
  | { type: 'text'; text: string }
  | { type: 'image'; data: string; mimeType: string }
  | { type: 'audio'; data: string; mimeType: string }
  | { type: 'resource'; resource: { uri: string; mimeType?: string; text?: string; blob?: string } }
  | { type: 'resource_link'; uri: string; name?: string; title?: string; description?: string; mimeType?: string };
```

- 性质：**扩展（联合追加）**。风险：`mapContent` 是 `if/else` 无 `default: never`，**加成员不会编译报错但会静默丢弃**——必须同 PR 补映射（R6-01 E16 要求 `mcp/types.ts` 与 `hostDataPlane.ts:147` 同 PR）。拆分见 PR-14。

#### T-23 `McpToolGrant` / `McpScopedToolEntry`（新增）

- 现状：0 引用；`mcpSessionToolView*` 无 entry/issuer。
- 目标：

```ts
export interface McpToolGrant {
  serverName: string;
  toolName: string;
  entry: number;
  issuer: string;
}
export interface McpScopedToolEntry {
  readonly id: number;
  readonly scopes: Set<string>;
}
```

- 性质：**新增**。门控：随 PR-14 媒体/授权视图。

#### T-24 MCP mount / reauthorize / elicitation 请求响应（新增）

- 现状：`router.ts:1035`（`McpReauthorize`）、`:1036`（`McpUnauthorize`）、`:1424`（`IdeMcpRpc`）；无 mount 路由。`McpServerConfig`（`mcp/types.ts:10-59`）无 `oauth`/`origin`/`sessionOwned`。
- 目标：按 R5-09 CT-06/07/08 落 `MountMcpServerInput`、`McpServerSummary`、`McpMountResult/ListResult/DescribeResult`、`McpElicitationFormRequest/Reply/Result`、`McpReauthorizeRequest`；`McpServerConfig` 追加 `oauth?: { scope?: string }`、`origin?: 'config' | 'ephemeral' | 'mounted'`、`sessionOwned?: boolean`（全可选）。
- 性质：**新增 + 扩展（可选）**。`McpServerConfig` 138 处 / 28 文件，**只允许加可选**。

### F. 基础设施 / 交付

#### T-25 `AccumulatedUsage.aiuNano` + `UsageAiu`

- 现状：`core/usageObserver.ts:9-22`（`AccumulatedUsage`，无 aiu）；`ide/stats` 无 `aiu`（`grep` 空）。
- 目标：

```ts
export interface AccumulatedUsage {
  // ...既有
  /** AI credits，nano 单位；undefined=缺失（NULL≠0） */
  aiuNano?: number;
}
export interface UsageAiu {
  nano?: number;
  unknownCalls: number;
}
```

- 性质：**扩展（可选）**。21 处 / 6 文件；口径：缺失用 `undefined`，禁止 `?? 0`。

#### T-26 LSP 状态类型（新增，CT-04）

- 现状：`serviceRpc.ts:26-36`（`IdeServiceRpcReq` / `IdeServiceRpcResp = Record<string, unknown>`），无 LSP 退出态类型。
- 目标：按 R5-09 CT-04 落 `LspStatusQuery`、`LspServerExitStatus`、`LspStatusResult`（`diagnosticsSeen` 必须显式）。
- 性质：**新增**。`IdeServiceRpcResp` 保持 `Record<string, unknown>`，新动作返回结构化对象，不破坏旧动作。

#### T-27 AsyncJobId 类型（新增，CT-16）

- 现状：`workerAsyncJobRegistry.ts`（无 classify）、`ideProcUrlCore.ts:34`（`IdeAsyncJobView`）、`asyncJobSnapshotCore.ts:54`（`IdeAsyncJobSnapshot`）。下游无 `bg_` 字面量（`grep` 空），id 已不透明透传。
- 目标：`AsyncJobIdOrigin`、`AsyncJobIdClass`、`classifyAsyncJobId`（宽进 slug∪`bg_`∪`job_`，不改写 id）。
- 性质：**新增**。4 处 / 3 文件消费者后续接入。

#### T-28 其余 infra 请求/响应（新增）

- CT-18：`UsageAiu`/`ApprovalRecordView`/`ObservabilityRpcResult`（已含于 T-25 组，另列路由结果）。
- CT-19：`PluginDependencyInstallRequest/Result`。
- CT-20：`SchemaEnsureOptions/Result`。
- CT-21：`EngineVersionSource`/`NativesArm64Fallback`。
- CT-22：`ReconnectBackoffPlan`。
- CT-24：`ChatUsageDelta`/`ChatTurnMetaEvent`。
- CT-25：`EditNoticeFencePayload`/`BashChangePreview`/`BashChangesFencePayload`/`WriteTruncationFencePayload`/`GlobLimitFencePayload`。
- 性质：**新增**，均为新建核心/服务文件的自有类型，0 现有引用。

#### T-29 原生适配请求/结果（新增，CT-14/15）

- 目标：`DiffTextRequest`、`CountTokensRequest`、`PiNativesGrepRequest`、`PiNativesGlobRequest`、`PiNativesStatusResult`、`NativeCapabilityMatrix`（R5-09 CT-14/15 原样）。
- 性质：**新增**。落 `aiRuntime/native/nativeTypes.ts`，禁止直接依赖上游包类型。

#### T-30 browser relay 协议扩展（条件，CT-17）

- 现状：`ide/browser/v2/protocol.ts`（`PanelCall`/`ToNativeHostMessage`），无 `pastSessions`/`resume`。
- 目标：仅方案 B 时追加可选协议成员；推荐方案 A（不移植）。
- 性质：**条件新增**。未确认（R5-09 §7.2-1）。

#### T-31 bash schema `cwd` 移除（JSON 产物）

- 现状：`src/main/utils/ai/tools/ide/proxy/ide-tool-catalog.json:121-123`（bash `cwd`）；`ideToolCatalog.ts:9-16`（`IdeToolCatalogEntry.parameters: Record<string, unknown>`）。
- 目标：删除 bash 的 `cwd` 属性；**保留** debug 的 `cwd`（`catalog:340-342`，上游 `debug.ts:100` 仍在）。
- 性质：**JSON 产物**，非 TS 类型，**零编译影响**。门控：必须随 PR-00（W0/catalog 重生成）落地；19.2.1 worker 下模型需 `cwd` 时不得提前删。

#### T-32 `IdeToolCatalogEntry`（不变）

- 现状/目标：`ideToolCatalog.ts:9-16` 的 `parameters: Record<string, unknown>` **保持不变**；禁止把 JSON schema 收窄成强类型（会牵动 dump 产物与 14 工具）。
- 性质：**无改动**（登记，防止误改）。

#### T-33 adapter 请求信封（新增语义类型）

- 现状：`IdeChatRpcReq`（`chatRpc.ts:4270-4273`，`args?: unknown[]`）、`IdeChatRpcResp`（`:4279-4283`）、`IdeSettingsRpcReq/Resp`（`settingsRpc.ts:42-64`）、`IdeSettingsActionsReq/Resp`（`settingsActionsRpc.ts:43-52`）、`IdeProviderOauthRpcReq/Resp`（`providerOauthRpc.ts:70-80`）。
- 目标：**不改信封形状**（保持扁平 `{ok,...,[k]:unknown}`），仅为各 action 增加**具名请求/结果 interface**（供 handler 与 `useRequest` 泛型使用），信封本身不动。
- 性质：**新增具名接口**，信封零破坏。

#### T-34 适配契约 CT-01..CT-25 落位表

> 详细定义见 `phase11-r5-09 §3`，此处只给「每个 CT 命中哪个类型项、定义文件、落地 PR」。类型项编号回引 §2。

| CT | 主题 | 类型项 | 定义/落点文件 | 落地 PR（R6-01） |
|---|---|---|---|---|
| CT-01 | 恢复不重放 | T-03/T-04 | `restoreInterruptedTurnCore.ts` | PR-02（类型）+PR-05（接线） |
| CT-02 | 错误短路 | T-06..T-13 | `llmErrorTaxonomyCore.ts`（新）+ `llmErrorClassifyCore.ts` | PR-02+PR-05 |
| CT-03 | 工具循环 | T-02 | `ideToolCallLoopGuard.ts` | PR-02+PR-05 |
| CT-04 | LSP 退出 | T-26 | `serviceRpc.ts` + 新 LSP 类型 | PR-13 |
| CT-05 | MCP SSE/415/422 | T-21 | `mcp/types.ts` | PR-08 |
| CT-06 | MCP mount | T-24 | `mcp/types.ts` | PR-08 |
| CT-07 | MRTR/elicitation | T-24 + `shared/types/codeCliAcp.ts:179-240` 复用 | `mcp/types.ts` | PR-08 |
| CT-08 | MCP OAuth 所有权 | T-24 | `mcp/types.ts` | PR-08 |
| CT-09 | 媒体/grant | T-22/T-23 | `mcp/types.ts` + `hostDataPlane.ts:147` | PR-14 |
| CT-10 | OAuth 安全 | 新 `ProviderOAuthLogin/SignOut*` | `providerOauthRpc.ts` + `omp/*` | PR-06 |
| CT-11 | 690K/summaryMax | T-17 | `compactionSettings.ts`/`modelCompactionThresholdCore.ts` | PR-06（注册）+PR-07（消费） |
| CT-12 | reasoning 发现 | T-18 | `discoveredModelMetadataCore.ts` | PR-04+PR-06 |
| CT-13 | 身份键/thinking | T-19 | 新 `providerModelIdentityKeyCore.ts`/`thinkingLadderCore.ts` | PR-04 |
| CT-14 | Rust 路由 | T-29 | `native/nativeTypes.ts`（新） | PR-12 |
| CT-15 | 新 native 能力 | T-29 | `nativeTypes.ts` | PR-15 |
| CT-16 | job id 兼容 | T-27 | `workerAsyncJobRegistry.ts`/`ideProcUrlCore.ts` | PR-09 |
| CT-17 | browser relay | T-30（条件） | `browser/v2/protocol.ts` | PR-10 |
| CT-18 | stats/aiu | T-25/T-28 | `usageJournalCore.ts` + observability | PR-01 |
| CT-19 | 插件依赖安装 | T-28 | `pluginRpc.ts` | PR-08 |
| CT-20 | SQLite 幂等 | T-28 | `sqliteSchemaCore.ts`（新） | PR-01 |
| CT-21 | 版本单一来源 | T-28 | `scripts/lib/engine-version.mjs`（新） | PR-11 |
| CT-22 | relay 退避 | T-28 | `retryAfterCore.ts`/`relayRetryCore.ts` | PR-01 |
| CT-23 | 空闲 takeIdle | T-05 | `chatRpc.ts` | PR-05 |
| CT-24 | usage/thinking/overflow | T-25/T-28 | `core/types.ts`/`usageObserver.ts` | PR-03+PR-05 |
| CT-25 | 工具结果围栏 | T-28 | `ideNativeTools.ts` + `agentChatSegments.ts` | PR-09 |

---

## 3. 调用点影响矩阵

> 计数口径：`src` = `src/main` 下非测试文件的符号名匹配数 / 文件数；`test` = `__tests__`/`*.test.ts` 匹配数 / 文件数（由脚本 `\bSymbol\b` 统计）。「编译错误预期」以**当前实际代码结构**判断，不臆测。

| 类型项 | 符号 | src | test | 编译错误预期 | 需改写点 |
|---|---|---|---|---|---|
| T-01 | `IdeChatHistoryItem` / `IdeChatMessage` | 12/2 · 43/1 | 5/3 | **0**（新增可选）；映射未透传时会静默缺失 | `chatRpc.ts:7073-7103` 补 attribution；`ideChatService.ts:4621-4622` 摘要回注标 agent |
| T-02 | `IdeTurnToolCall` / `Detection` / `Options` | 6/2 · 3/1 · 4/2 | 12/1（类） | **0**（可选）；`kind` 若必填则破坏旧单测构造 | `recordTurn`（`:141`）新增 unresolved 分支；`ideChatService` 轮末记录 |
| T-03 | `InterruptedTurnCheckpoint` | 13/2 | 0 | **0**（可选） | `turnCheckpointStore.ts:53` 写/读；`buildInterruptedTurnCheckpointKey:242` |
| T-04 | `InterruptedTurnRestorePlan` | 3/1 | 0 | **0**（可选）；置必填可枚举 `emptyRestorePlan:262` | `restoreInterruptedTurnCore.ts` 构造 |
| T-05 | `QueueTakeRequest` | 0（新） | 0 | 0 | `chatRpc.ts:11434` 接线 |
| T-06/T-07 | `LlmErrorKind` 等 | 0（新） | 0 | 0 | 新文件 |
| T-08 | `ProviderFailureKind` | 7/3 | 0 | **0**（手写守卫不触发穷举）；语义遗漏需测试兜底 | `providerRefusalRecordCore.ts:63-71` 守卫；`failureAttributionCore.ts:236` |
| T-09 | `ProviderFailureInput`/`Classification` | 10/2 | 0 | **0**（可选） | `classifyProviderFailure:168`、`shouldBlockSameModelRetry:212` |
| T-10 | `TransportRetryDecision` | 2/1 | 0 | **0**（布尔位，不扩 reason） | `decideTransportRetry:354` |
| T-11 | `AutoRetryGateInput` / fallback 入参 | 2/1 · 4/1 | 18 块 / 2 文件 | **0**（可选） | `shouldAutoRetryTurn:47`、`shouldTriggerFallback:140` |
| T-12 | `StreamErrorFlags` | 5/2 | 7 块 | **0**（可选） | `buildStreamErrorFlags:105` |
| T-13 | `ProviderRefusalRecord` | 3/1 | 0 | **0**（升版需读兼容） | `isProviderFailureKind:63`、`readProviderRefusalRecord:117` |
| T-14 | `CompactionContextEntry` | 7/3 | 0（间接 5/17/25 组） | **0**（可选） | `applyCompaction.ts:135-149`、`buildContext.ts:112` |
| T-15 | `CompactionEntry` / `SessionEntry` | 6/3 · 134/26 | 109/24 | **0**（可选）；联合面最大 | `sessionEntriesCore.ts:67` 序列化/反序列化 |
| T-16 | `ApplyCompactionInput` | 2/1 | 0 | **0**（可选）；置必填可枚举唯一构造点 | `applyCompaction.ts:16-41` |
| T-17 | `CompactionSettings` / `ModelCompactionThreshold` | 6/1 · 4/1 | 3/1 | **0**（可选） | `resolveModelCompactionThreshold:108` 封顶 |
| T-18 | `DiscoveredModelMetadata` | 26/7 | 0 | **0**（可选） | `parse:328`/`normalize:400`/`merge:470` |
| T-19 | 新身份键/阶梯 | 0（新） | 0 | 0 | 新文件 |
| T-20 | `ModelCapabilities` | 70/23 | 35/11 | **0**（仅可选）；**204 文件全仓编译面** | `core/types.ts:12`（单独 PR/步骤） |
| T-21 | `McpStatusEvent` | 9/3 | 5/1 | **0**（可选） | `McpClientRuntime.ts:288`、`mcpStatusEvents.ts` |
| T-22 | `McpContentPart` | 5/2 | 4/2 | **0**（if/else 静默忽略，需同 PR 映射） | `hostDataPlane.ts:147-174` |
| T-23 | 新 grant | 0（新） | 0 | 0 | `mcpSessionToolView*` |
| T-24 | `McpServerConfig` 等 | 138/28 | 50/15 | **0**（仅可选） | mount/reauth 服务层新文件 |
| T-25 | `AccumulatedUsage` | 21/6 | 1/1 | **0**（可选） | `usageObserver.ts:9-22`、聚合层 |
| T-26 | LSP 新类型 | 0（新） | 0 | 0 | `serviceRpc.ts` 新动作 |
| T-27 | AsyncJobId 新类型 | 0（新） | 0 | 0 | `workerAsyncJobRegistry.ts`/`ideProcUrlCore.ts` |
| T-28 | 其余 infra 新类型 | 0（新） | 0 | 0 | 各 PR 新文件 |
| T-29 | native 新类型 | 0（新） | 0 | 0 | `nativeTypes.ts` |
| T-30 | browser 协议 | 0（条件） | 0 | 0 | 方案 B 才做 |
| T-31 | bash `cwd`（JSON） | 1/1（catalog） | 0 | **0**（JSON，非 TS） | PR-00 重生成 catalog |
| T-32 | `IdeToolCatalogEntry` | 不变 | — | 0 | 禁止收窄 |

**汇总**：新增/扩展类型项 34，其中「零编译错误」33 项、「JSON 产物」1 项。源码引用约 **400 处 / ~70 文件**；需改写构造/守卫/分支约 **30 处**；测试涉及约 **200 处 / 40 文件**。最大的编译面是 `SessionEntry`（134/26/109/24）、`ModelCapabilities`（70/23/35/11）、`McpServerConfig`（138/28/50/15）。

---

## 4. 编译驱动顺序

> 结论先行：本任务的类型改动 **绝大多数是「新增可选字段」，TS 不会报错**，因此「编译驱动」不能只靠 `tsc`。必须采用 R6-01 §4.1 的四阶段 + 本文的「临时收紧法」：**先把字段设为必填以枚举全部构造点，再按结论改回可选**。

### 4.1 六步序列（每步后跑 `pnpm run typecheck`）

1. **零依赖词表/Leaf**：T-06/T-07（`LlmErrorKind` 组）、T-19（身份键/阶梯）、T-26（LSP）、T-27（AsyncJobId）、T-29（native）、T-28（infra）。
   - 这些文件无消费方，`typecheck` 必过；作为所有后续 PR 的地基。
2. **纯数据可选字段（无消费者改动）**：T-01/T-03/T-04/T-05/T-09/T-10/T-11/T-12/T-18/T-20/T-21/T-24/T-25。
   - 每加一项立即 `typecheck`，预期 0 错误；若出现错误，说明该字段被 `Record<Union,...>` 或穷举 switch 引用，必须先处理（见 4.2）。
3. **联合追加（需同 PR 补分支）**：T-02（`kind`）、T-08（`ProviderFailureKind`）、T-13（record v2）、T-22（`McpContentPart`）、T-04（`RestoreAction`）。
   - 这类改动 **tsc 不报错**，但会产生「静默忽略」；必须在同一步补：
     - `providerRefusalRecordCore.ts:63` 手写守卫
     - `hostDataPlane.ts:147` `mapContent` 分支
     - `renderLoopRedirect` 对新 `kind` 的文案
   - 门禁：补失败单测（TDD）而非依赖编译。
4. **持久层字段（JSONL）**：T-15（`CompactionEntry`）、T-01（`IdeChatMessage`）。
   - 顺序：先加 `?` 字段并让反序列化缺省 undefined → 跑 `sessionEntriesCore` 相关 25 测试 → 再造写入。
5. **消费者接线（含来源位）**：T-01 的 `chatRpc.ts:7073-7103` 映射、T-14/T-16 的 `applyCompaction.ts`、T-17 的阈值封顶、T-18 的 parse/merge。
   - 接线时**临时把目标字段改为必填**（如 `IdeChatHistoryItem.attribution`），`typecheck` 会枚举全部构造点；确认后再改回 `?`（若产品要求必填则保留）。
6. **JSON 产物最后**：T-31（bash `cwd`）必须等 PR-00 worker 19.4.0 落地后重生成，避免 19.2.1 下丢 `cwd` 能力。

### 4.2 会触发真实编译错误的三类结构

| 结构 | 位置 | 触发条件 | 处置 |
|---|---|---|---|
| `Record<Union, X>` | `DIMENSION_LABELS: Record<FailureDimension,string>`（`failureAttributionCore.ts:88`）、`EFFORT_RATIO: Record<ReasoningEffortOption,number>`（`reasoningConstants.ts:19`） | 仅在**新增联合成员**到这些 key 时 | 本任务不新增 `FailureDimension`/`ReasoningEffortOption` 成员，规避 |
| 穷举 `never` 断言 | 下游当前 **无** `default: never` on `McpContentPart`/`ProviderFailureKind` | — | 禁止新增 `never` 断言，否则 T-08/T-22 会打断 |
| 必填字段扩散 | `TransportRetryDecision.reason`、`LlmErrorDecision.kind` | 若把 `reason` 扩字面量，14 文件消费方需改 | **不扩 `reason`**，加布尔位（T-10） |

### 4.3 「临时收紧法」示例（编译驱动的核心手法）

```ts
// 第 1 步：临时必填，暴露所有构造点
export interface InterruptedTurnRestorePlan {
  // ...
  suppressedToolCallIds: readonly string[]; // 先必填
  waitOnlySubagents: boolean;               // 先必填
}
// pnpm run typecheck → 列出 emptyRestorePlan 与唯一构造点
// 第 2 步：按需求改回可选
```

同理对 `ApplyCompactionInput.retainedPrompts` 与 `IdeChatHistoryItem.attribution` 使用，可在不写全仓搜索的前提下拿到精确调用点清单。

---

## 5. 类型先行 PR 与门禁

> 命名 TP-xx（Type-Prefix），与 R6-01 PR 对应但**只含 S1 类型/契约阶段**，可作为对应业务 PR 的「前置可合并小块」。公共门禁 G0 = `pnpm run typecheck` + 受影响 Jest + `pnpm run lint -- <改动文件>` + `pnpm run rules:check`。

| TP | 内容 | 对应 R6-01 PR | 编译门禁 |
|---|---|---|---|
| **TP-01** | 错误词表骨架：T-06/T-07 新文件 + T-08/T-09/T-10/T-11/T-12/T-13 可选扩展（对齐 R6-05） | PR-02 | `typecheck` 全仓 0 错；`llmErrorClassifyCore`/`providerRefusalCore`/`streamErrorFlags` 现有测试不回归；`rules:check` |
| **TP-02** | 恢复/循环类型：T-02/T-03/T-04（`kind` 暂可选） | PR-02 | `typecheck`；`ideToolCallLoopGuard.test.ts`（18 断言）与 `restoreInterruptedTurnCore` 测试不回归 |
| **TP-03** | 压缩/记忆类型：T-01（attribution）+ T-14/T-15/T-16/T-17 | PR-07（attribution 与 PR-05 共认领） | `typecheck`；`applyCompaction`(5)/`buildContext`(17)/`sessionEntriesCore`(25) 三组 Jest；`CompactionContextEntry` 旧数据读回零漂移 |
| **TP-04** | Provider/Catalog 类型：T-18/T-19/T-20 | PR-03/PR-04 | `typecheck`（**`core/types.ts` 单独跑，204 文件面**）；`discoveredModelMetadataCore` 相关测试；禁止与其它轨并行改 `core/types.ts` |
| **TP-05** | MCP 类型：T-21/T-22/T-23/T-24 | PR-08/PR-14 | `typecheck`；T-22 必须与 `hostDataPlane.ts:147` 同 PR；MCP host 既有 16 测试不回归；SSE 旧客户端字段兼容 |
| **TP-06** | 适配契约具名接口：T-05/T-33 + R5-09 CT 请求/结果（除 MCP/native） | PR-05/PR-06/PR-09/PR-11 | `typecheck`；`useRequest` 泛型编译通过；`chatRpc`/`settingsRpc` 既有测试不回归；信封形状不变 |
| **TP-07** | Infra/Usage/Native 类型：T-25/T-26/T-27/T-28/T-29 | PR-01/PR-09/PR-12/PR-13/PR-15 | `typecheck`；`usageJournal`/`retryAfter`/`serviceRpc` 现有测试不回归；native 类型不 import 上游包 |
| **TP-08** | JSON 产物：T-31 bash `cwd` 移除（debug 保留） | PR-00 | `typecheck`（应 0 变化）；catalog 14 工具条目齐全；`ideToolProxies.test.ts` 通过；`--version 19.4.0` 冒烟 |

> 依赖顺序：TP-01 → TP-02 → TP-03；TP-04 依赖 TP-01（`LlmErrorKind` 可选引用）；TP-05/TP-06/TP-07 可在 TP-01 后并行（文件不相交）；TP-08 最后且必须晚于 PR-00。

---

## 6. 兼容与回滚

### 6.1 向后兼容策略

| 改动类 | 兼容方式 | 旧数据/旧客户端 |
|---|---|---|
| 新增可选字段（多数） | `?` + 读取缺省 undefined | JSONL 旧记录读回 undefined，零漂移 |
| 联合追加（T-08/T-22/T-04） | 读取守卫接受新值；旧值不变 | **旧程序读新数据会丢新值**（见 6.2） |
| 持久层字段（T-13/T-15） | 升 `version` + 保留 v1 读分支 | 旧记录按 v1 解析 |
| `LlmErrorKind`（新） | 不替换既有 `ProviderFailureKind`，用映射 | 旧消费方继续用旧枚举 |
| bash `cwd` | 仅 PR-00 后移除；debug 保留 | 19.2.1 worker 期间不删 |
| Adapter 信封 | 保持 `{ok,...,[k]:unknown}`，只加具名接口 | 渲染侧旧调用不受影响 |

### 6.2 回滚风险分级

- **A 级（文件独立，可单 PR revert）**：TP-01/TP-04/TP-06/TP-07/TP-08（新文件或 JSON）。
- **B 级（有共享类型但可 revert）**：TP-02/TP-05（`ideToolCallLoopGuard.ts`、`mcp/types.ts`）。
- **C 级（共享热点，revert 需同步重排）**：TP-03（`contextEntries/types.ts`+`sessionEntriesCore.ts`+`ideChatService`）；TP-04 中的 `core/types.ts`（204 文件）。

### 6.3 联合成员写入后的回滚防护

若 T-08 选 B（扩 `ProviderFailureKind`）或 T-13 升 v2：旧二进制读到新 `kind` 会被 `isProviderFailureKind`（`:63`）拒绝，导致会话拒绝标记被丢。防护：
1. 新值一律写入 `version: 2` 记录；
2. 读取时 `v2` 走新守卫，`v1` 走旧守卫；
3. 灰度期内新 kind 同时写 `legacyKind`（映射回旧值），保证回滚可读。

### 6.4 `retainedPrompts` 回滚

文本回退字段为下游自研（上游无），回滚只需忽略 `retainedPrompts`；因它是**附加内容**，忽略后等同旧行为（不保留用户原文），不会破坏上下文完整性，但会降低可读性。`attribution` 回滚后旧读方按 undefined 处理，`retained` 保守不生效。

---

## 7. 风险与待决

| # | 类型 | 说明 | 处置 |
|---|---|---|---|
| R1 | 风险（高） | `chatRpc.ts:7073-7103` 历史映射**不透传 `meta`**，只加 `attribution` 字段而不改映射则来源位恒空，`retainedPrompts` 仍会误判 | TP-03 必须把映射与字段同 PR；单测覆盖 async/summary/systemEvent 三种来源 |
| R2 | 风险（高） | `ProviderFailureKind` 与 R6-05 `LlmErrorKind` 并存会形成双词表；手写守卫 `:63` 不会编译报错 | TP-01 明确「一个词表 + 映射函数」；禁止两套 kind 直接比较 |
| R3 | 风险（高） | `McpContentPart` 追加 audio/resource_link 是 if/else 静默丢弃，tsc 不报错 | T-22 与 `hostDataPlane.ts:147` 同 PR（R6-01 E16） |
| R4 | 风险（中） | `SessionEntry` 联合 134 处 / 26 文件；`CompactionEntry` 加字段需跑 24 测试文件 | TP-03 单点认领；序列化/反序列化双测 |
| R5 | 风险（中） | `core/types.ts` 204 文件编译面，`ModelCapabilities` 追加也会全仓重编译 | TP-04 单独步骤，禁止与其它轨并行（R6-01 §4.2） |
| R6 | 风险（中） | `TransportRetryDecision.reason` 若被误扩字面量，14 文件消费方需改 | 只加布尔位（T-10），不扩 reason |
| R7 | 风险（中） | `bash cwd` 在 PR-00 前移除会使 19.2.1 worker 下模型丢失 `cwd` | TP-08 严格排 PR-00 后；debug `cwd` 不删 |
| R8 | 风险（低） | `ProviderIdentityKey`（CT-13）与既有 `ProviderIdentitySettings`（HTTP 身份）易混 | 命名 `ProviderModelIdentityKey`，文件 `providerModelIdentityKeyCore.ts` |
| R9 | 待决 | R6-05 已定 `LlmErrorKind`，但 `ProviderFailureKind` 是「别名/子集/直接引用」未拍板（R6-05 §6.1 给两选项） | 需 R6-01/合稿统一；本文推荐投影子集 + `toProviderFailureKind`，避免 JSONL 迁移 |
| R10 | 待决 | `restoreInterruptedTurnCore.ts` 无 `tool_execution_start` 事件，`startedToolCallIds` 只能以「tool 块存在但 result 空」近似（R4-05 风险 8） | 类型先可选，语义在 PR-05 用「可能已执行」文案 |
| R11 | 待决 | `retainedPrompts` 上游 v19.4.0/v19.4.1 均无（`git grep` 空），无对拍基准 | 默认关闭 + 2MB 门禁 + 自研单测；不纳入 P0 |
| R12 | 待决 | `McpElicitation` 是否与 ACP 共用队列、`sessionOwned` 语义需产品/安全确认（R5-09 §7.2） | 类型先按 R5-09 草案落，行为延后 |
| R13 | 待决 | `thresholdCeilingTokens` 是否暴露 UI、`summaryMaxTokens` 默认值未定 | 类型可选、默认不写；由 PR-06 注册时冻结 |
| R14 | 观察 | 工作区有其它会话改动，`chatRpc.ts` 等行号随工作区漂移 | 本文行号基于 HEAD `362b6a8b7`；落地时以目标分支重取 |
| R15 | 观察 | 本轮只读、未跑 typecheck/jest；「0 编译错误」为静态推断 | 每个 TP 落地前以实际 `typecheck` 与基线 Jest 复现为准 |

---

## 8. 结论

1. **编号项 34 个（33 类型项 + 1 CT 落位表）+ adapter 契约 25 条**，迁移以「新增可选字段 / 追加联合成员」为主，唯一的「必改共享热点」是 `SessionEntry`/`ModelCapabilities`/`McpServerConfig` 三个大引用面，但它们只允许加可选字段。
2. **顺序铁律**：`attribution`（T-01）→ `retainedPrompts`（T-14/T-15/T-16）；`LlmErrorKind`（T-06/T-07）→ `ProviderFailureKind` 映射（T-08）；`McpContentPart`（T-22）必须与 `mapContent` 同 PR；bash `cwd`（T-31）必须晚于 W0。
3. **编译驱动不是「靠 tsc 找错」**：绝大多数可选字段 tsc 不报错，必须用「临时置必填枚举构造点」+ TDD 补足；真正由 tsc 暴露的只有 `Record<Union,X>` 与必填扩散，且本文已通过「不扩 reason、不新增 FailureDimension/ReasoningEffortOption 成员」规避。
4. 交付建议：先合并 TP-01（零风险词表）与 TP-02（恢复/循环），再按 R6-01 业务 PR 的 S1 阶段逐个落地 TP-03..TP-08；每个 TP 以 `pnpm run typecheck` + 受影响 Jest 为硬门禁，`core/types.ts` 与 `contextEntries/types.ts` 严禁并行。
5. 未确认项（R9/R10/R11/R12/R13）一律保持「可选、默认关闭」，不阻塞其它类型项先行；本次未改任何业务代码、未提交、未触碰上游。
