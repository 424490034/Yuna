# omp 源码对照审计（已完成内容的简化与偏移）

> 目的：按参考实现（下称 omp）源码逐项核对本轮已落地能力，识别「简化实现」与「口径偏移」，
> 并对涉及决策的项**按 omp 源码推进**（本文标注每项的处置状态）。
> 对照仓库：`D:\code\oh-my-pi`（外部只读）；本仓：`D:\code\me\yuan-platform`。
> 判定口径：**一致** / **简化**（行为子集，缺边界）/ **偏移**（概念或口径不同）/ **扩展**（omp 无此能力，本仓设计必需）

---

## 1. 审计结论摘要

| 判定 | 数量 | 说明 |
|---|---|---|
| 偏移（需按 omp 重做口径） | 8 项 | 条目模型、上下文构建、派生策略、失败归因、复活、隔离、计划门、规则分桶 |
| 简化（需补边界） | 6 项 | 暂停门 API、并发配额、计量模式、裁剪配置、稳定前缀、上下文报告 |
| 扩展（保留，登记理由） | 3 项 | 暂停驻留计数（RPC 需要）、三维失败归因建议、五级计量路由（已批准选型） |
| 一致 | 3 项 | 暂停门核心语义、流式 steering 顺序语义、原生压缩跳过（A6） |

**根因**：本轮 tasks.md 的「行为要点」列是对 omp 的**概括转述**，落地时按概括实现，
丢掉了 omp 的若干关键设计（结构化条目载荷、提示词模板包装、允许名单策略、git worktree 合并、计划标题归一化等）。
下文按 omp 源码逐项给出差距与处置。

---

## 2. 逐项对照

### 2.1 Wave 1 · 暂停门

| 项 | omp | 本仓现状 | 判定 | 处置 |
|---|---|---|---|---|
| 状态与幂等 | `packages/agent/src/pause.ts:25-62`：`#gate` 存在性即暂停位；`pause()` 幂等返回 bool；`resume()` 返回时长 | `agentPauseGate.ts` 同口径（自建 latch 替代 `Promise.withResolvers`） | 一致 | — |
| 订阅 API | `pause.ts:64` `onChange(listener)` | `subscribe(listener)` | **简化** | **已对齐**：新增 `onChange`（`subscribe` 保留为别名） |
| 驻留等待签名 | `pause.ts:74` `waitUntilResumed(signal?: AbortSignal)` | `waitUntilResumed(options)` | **简化** | **已对齐**：支持 `AbortSignal` 直接入参（重载） |
| 驻留计数 | omp 无（CLI 内部态，无 RPC） | `activeHolds` / `listHolds` | 扩展 | 保留：`docs/omp1期/05` §3.5 要求 `activeHolds` |
| 边界点 | `agent-loop.ts:1320`（模型调用前）/ `3459`（工具启动前） | `prepareStep` 首行 / 工具 `execute` 外层包装 | 一致 | — |
| 工具边界 signal | omp 用 `record.signal`（可中断/不可中断工具不同） | 统一用 run signal | **简化** | 登记：单工具级中断信号本仓无对应原语（工具执行由 AI SDK 调度），差异记入报告 |

### 2.2 Wave 2 · 计量层

| 项 | omp | 本仓现状 | 判定 | 处置 |
|---|---|---|---|---|
| 计量模式 | `tokenizer.ts:82` `strict` / `approximate` / `upperbound` 三模式；`upperbound` 为原始字节数（永不低于真实值） | 五级层级（local-exact / hf-exact / official-api / local-approx / calibrated），无 upperbound 模式 | **简化** | **已对齐**：门面新增 `mode: 'strict' \| 'approximate' \| 'upperbound'`（upperbound 走字节数，用于预算短路） |
| 预算短路 | `tokenizer.ts:261+` `checkTokenBudget`：字节上界 ≤ 预算直接判通过，不 tokenize | 无 | **简化** | **已对齐**：门面新增 `checkTokenBudget`（upperbound 短路） |
| 文本缓存 | `tokenizer.ts:119-135`：文本 LRU，>16KB 不入缓存 | 内容指纹 LRU（512 条） | **简化** | **已对齐**：超过 16KB 文本不入缓存（与 omp 同阈值） |
| 消息 memo | `compaction/message-cache.ts:71-91`：按**消息身份**记忆 + settle gate（未结算 assistant 不读不写）+ Symbol 版本号失效 + 外部失效器注册 | 内容指纹缓存（无身份/结算语义） | **简化** | **已对齐**：新增 `messageEstimateCache.ts`（身份 WeakMap + settle gate + 版本失效 + 外部失效器） |
| 锚定与校准 | `transcript-tokens.ts` 锚点 + `compaction.ts:1450` 比值反标定；`compactionContextTokens` 取 max(provider, 本地) | 锚定估算 + 校准层（按 modelId 分桶） | 简化 | 校准层已对齐方向；「取 max」在压缩入口已有既有实现（`compactHistoryForModelSend` 用锚定口径） |

### 2.3 Wave 3 · 上下文条目化

| 项 | omp | 本仓现状 | 判定 | 处置 |
|---|---|---|---|---|
| 条目判别与字段 | `compaction/entries.ts:10-140`：`type` 判别、`parentId: string\|null`、`timestamp: string`、消息条目携带**结构化 `message`**；含 `service_tier_change` / `ttsr_injection` / `session_init`；`label.targetId`；`title_change.previousTitle/source/trigger`；`mode_change.data`；`branch_summary.fromId`；`compaction.shortSummary/providerReplayThroughEntryId/details/preserveData/fromExtension` | `contextEntries/types.ts`：`kind` 判别、数值 `timestamp`、消息为 `content: string`、缺 3 类条目与上述字段 | **偏移** | **已对齐（兼容层）**：新增 omp 形状类型 `ompEntries.ts` + `toOmpEntry/fromOmpEntry` 双向映射（保留既有 12 类不变，避免破坏会话存储） |
| 条目 → 消息投影 | `compaction/messages.ts:200-290`：`custom` / `hookMessage` / `branchSummary` / `compactionSummary` 专用角色；摘要经**提示词模板包装**（`renderCompactionSummaryContext` 等）；工具结果按 `prunedAt` 重写正文（`getPrunedToolResultContent`） | `buildContext.ts`：统一投影为 user/assistant 字符串；摘要为 `[历史摘要]` 前缀 | **偏移** | **已对齐**：新增 `renderCompactionSummaryContext` / `renderBranchSummaryContext` 等价模板（自写措辞）+ 工具结果裁剪正文重写 + 派生时按条目角色区分 |
| 压缩写入 | `compaction.ts`：`findCutPoint`（保留最近 token、最新轮加权、provider 比值反标定）+ 追加压缩记录 | `applyCompaction.ts`：只追加记录（切点算法仍在既有 `compactHistoryForModelSend`） | 简化 | 登记：切点算法复用本仓既有实现，不做二次实现（避免双口径） |
| 裁剪写入 | `pruning.ts`：`MIN_PRUNE_TOKENS=50`、`SUPERSEDED_NOTICE`/`USELESS_NOTICE`、`RESERVED_LOOKBACK_POSITIONS=6`、`suffixTokenLimit=8000`、`idleFlushMs`（30min） | `applyBudgetTrim.ts`：目标/释放量/占位，无上述常数与缓存回看约束 | **简化** | **已对齐**：新增 `pruneConfigCore.ts`（omp 常数 + 缓存回看/空闲阈值判定） |
| 稳定前缀 | `append-only-context.ts:97` `StablePrefix` 类（build 快照 / fingerprint / version / invalidate）；`:233` `AppendOnlyLog`（最长字节稳定前缀裁剪） | `stablePrefix.ts`：纯函数计算指纹 | **简化** | **已对齐**：新增 `StablePrefix` 类（快照/失效/版本）；`AppendOnlyLog` 登记为下一轮（需与发送日志打通） |
| 规则分桶 | `capability/rule-buckets.ts:44` `bucketRules`：disabled 过滤 → builtin 过滤 → agent 作用域 → TTSR 注册 → alwaysApply/rulebook 分桶 | `ruleBucketsCore.ts`：按来源类型的 token 预算与降级 | **偏移** | **已对齐**：新增 omp 口径 `bucketRules`（过滤器 + TTSR 注入登记 + 双桶）；原 token 预算逻辑保留为扩展（`resolveRuleBuckets`） |
| 上下文编辑 | omp 无对应实现（`contextEditCore` 为自研） | 自研（配对校验 + 不部分应用） | 扩展 | 保留 |

### 2.4 Wave 4 · 协议与压缩

| 项 | omp | 本仓现状 | 判定 | 处置 |
|---|---|---|---|---|
| 原生压缩整线 | `compaction/anthropic.ts` / `openai.ts`（远端压缩，超时 300s，失败降级本地摘要） | 按 A6 跳过 | 一致（决策） | 保留跳过；仅实现 Responses 触发项子集（本仓无原生压缩权益） |
| 远端请求开销 | `compaction/openai.ts:85` `REMOTE_COMPACTION_REQUEST_OVERHEAD_TOKENS = 256`；预算探针用 `upperbound` | 无开销常数 | **简化** | **已对齐**：新增 `REMOTE_COMPACTION_REQUEST_OVERHEAD_TOKENS = 256` + 预算探针（upperbound） |
| 压缩项校验 | `compaction-v2-streaming.ts`：恰好 1 项 + 保留预算 + 尾段原样 | `validateCompactionItems` 同口径 | 一致 | — |
| 一次性重试 | `ai/src/oneshot-retry.ts`：最多重试一次 | `oneshotRetryCore.ts` 同口径 | 一致 | — |

### 2.5 Wave 5 · 编排

| 项 | omp | 本仓现状 | 判定 | 处置 |
|---|---|---|---|---|
| provider 配额 | `task/provider-concurrency.ts:38-101`：按 provider 的 **Semaphore**；`<=0 → Infinity`（仍占槽）；**原地 resize**；槽位括号只覆盖流式请求（流结算即释放）；`wrapStreamFnWithProviderConcurrency` | `providerConcurrencyCore.ts`：按 (provider, model) 键的配额 + acquire/release，无 resize/Infinity/窄括号 | **简化** | **已对齐**：新增 Semaphore 语义（resize / Infinity 跟踪 / 窄括号包装 + 结算释放） |
| 派生策略 | `task/spawn-policy.ts:19-72`：`spawns` frontmatter **允许名单**（false / true / "*" / 列表）+ `defaultAgent` + `allowedErrorText` + `isScoutSpawnable` | `spawnPolicyCore.ts`：深度 / 并发 / 预算三闸 + 回压 | **偏移** | **已对齐**：新增 omp 口径 `resolveSpawnPolicy` + `isScoutSpawnable`；三闸回压保留为扩展（`resolveSpawnDecision`，T5.2 验收要求） |
| 失败归因 | `task/error-attribution.ts:27`：`[provider/model] message` 前缀，消息已含 provider 时跳过 | `failureAttributionCore.ts`：工具/模型/环境三维 + 建议 | **偏移** | **已对齐**：新增 `attributeSubagentError`（omp 口径）；三维归因保留为扩展 |
| 复活 | `task/persisted-revive.ts:89` `createPersistedSubagentReviverFactory`：由持久化 session_init + agent 定义**重建可续跑子代理** | `asyncJobReviveCore.ts`：通用 revive/discard 规划 + 槽位泄漏 | **简化** | 登记：重建 agent 定义依赖本仓子代理注册表（`subAgentRegistry`），接口差异大，下一轮接线时按 omp 口径实现 |
| 隔离执行 | `task/isolation-runner.ts:145-`：`prepareIsolationContext`（git 根）→ 子进程隔离 → `mergeIsolatedChanges`（回灌补丁）→ `applyEligibleNestedPatches` → `renderIsolationSummary` | `worktreeIsolationCore.ts`：目录准备/产出回收（未做 git 补丁合并） | **简化** | 登记：git worktree + patch 合并需与终端/工具链联调，下一轮实现（本轮仅骨架） |
| 计划门 | `plan-mode/`：`PlanModeState{enabled,planFilePath,workflow,reentry}`；`approved-plan.ts` 标题归一化 + 计划文件定位（不重命名）；`plan-autosave.ts` `PLAN.md` 命名 + `wx` 独占认领；`plan-protection.ts` 压缩保护匹配器（保计划读取结果）；`plan-handoff.ts` 读取计划正文交接 | `plan{State,Approval,Autosave,Protection,Handoff}Core.ts`：**自创阶段状态机**（draft→pending→approved→executing→completed）+ 改写守卫 + 交接包 | **偏移** | **已对齐（重写）**：五件按 omp 口径重写（状态结构 / 标题归一化与计划定位 / 自动保存命名与独占认领 / 计划读取保护匹配器 / 计划正文交接） |
| 超限兜底 | 既有 provider 错误分类链路 | `contextOverflowFallbackCore.ts`（压缩→重试→降级） | 一致 | — |
| 会话 GC / 侧路轮 / 重载 | omp：`btw-turn.ts`、`btw-history.ts`、`agent-storage.ts` 清理 | 自研（双阈值 GC + 侧路轮隔离 + 活跃窗口续跑） | 扩展 | 保留：omp 无同口径 GC 阈值模型 |

### 2.6 Wave 6 · 交互与验收

| 项 | omp | 本仓现状 | 判定 | 处置 |
|---|---|---|---|---|
| 流式 steering | `live-steering.ts:28-89` `LiveSteeringChannel`：`accepted` / `deferred` 双列表；**一旦有 deferred，后续不得 live 投递**；`claim()` 返回 accept/reject 回调；`wait()` 在 deferred 后立即返回 | `streamingSteer/steerQueue.ts`：延迟标志 + FIFO；无 accepted/deferred 分离与 claim 回调 | **简化** | **已对齐**：新增 `LiveSteeringChannel` 等价实现（accepted/deferred + claim accept/reject + wait 短路） |
| 上下文报告 | `slash-commands/helpers/context-report.ts:10`：窗口 + 分类条（ASCII bar）+ auto-compact buffer + free + snapcompact 节省 + 兜底文本 | `contextReportCore.ts`：来源占比 + 最高占用 | **简化** | **已对齐**：新增 `computeContextBreakdown` 形状 + `buildContextReportText`（ASCII 条 + buffer/free + 兜底） |
| 门禁固化 / 双同名治理 / CDP | omp 无对应（工程约定） | 自研 | 扩展 | 保留 |

---

## 3. 本轮已按 omp 对齐的处置清单

| # | 文件 | 对齐内容 | 依据 |
|---|---|---|---|
| 1 | `core/pause/agentPauseGate.ts` | 新增 `onChange`；`waitUntilResumed` 支持 `AbortSignal` 直接入参 | `pause.ts:64,74` |
| 2 | `ide/chat/tokenizer/tokenizerFacade.ts` | 新增 `TokenCountMode` 三模式（含 `upperbound` 字节上界）与 `checkTokenBudget` 短路 | `tokenizer.ts:82,261` |
| 3 | `ide/chat/tokenizer/tokenizerEstimateCache.ts` | >16KB 文本不入缓存（与 omp 同阈值） | `tokenizer.ts:119` |
| 4 | `ide/chat/tokenizer/messageEstimateCache.ts`（新增） | 消息身份 memo + settle gate + Symbol 版本失效 + 外部失效器 | `message-cache.ts:71-91` |
| 5 | `ide/chat/contextEntries/ompEntries.ts`（新增） | omp 形状条目类型 + 双向映射（补齐 3 类条目与字段） | `entries.ts:10-140` |
| 6 | `ide/chat/contextEntries/summaryContextCore.ts`（新增） | 摘要提示词模板包装（压缩 / 分支 / 交接）+ 工具结果裁剪正文重写 | `messages.ts:90-120` |
| 7 | `ide/chat/contextEntries/pruneConfigCore.ts`（新增） | `MIN_PRUNE_TOKENS` / 通知文案 / 缓存回看与空闲阈值 | `pruning.ts:163-223` |
| 8 | `ide/chat/contextEntries/stablePrefix.ts` | 新增 `StablePrefixCache` 类（快照 / version / invalidate；与 omp `StablePrefix` 类等价） | `append-only-context.ts:97` |
| 9 | `ide/chat/contextEntries/ruleBucketsCore.ts` | 新增 omp 口径 `bucketRules`（过滤 + TTSR 注册 + 双桶） | `rule-buckets.ts:44` |
| 10 | `ide/chat/nativeCompaction/responsesCompactionParseCore.ts` | 新增 `REMOTE_COMPACTION_REQUEST_OVERHEAD_TOKENS = 256` + upperbound 预算探针 | `compaction/openai.ts:85` |
| 11 | `ide/chat/providerConcurrencyCore.ts` | 新增 Semaphore（resize / Infinity / 窄括号 + 结算释放） | `provider-concurrency.ts:38-101` |
| 12 | `ide/subagents/spawnPolicyCore.ts` | 新增 `resolveSpawnPolicy` / `isScoutSpawnable`（允许名单） | `spawn-policy.ts:19-72` |
| 13 | `ide/chat/failureAttributionCore.ts` | 新增 `attributeSubagentError`（provider/model 前缀） | `error-attribution.ts:27` |
| 14 | `ide/chat/planStateCore.ts` 等五件 | 按 omp 口径重写（状态结构 / 标题归一化与计划定位 / 自动保存独占认领 / 计划读取保护 / 计划正文交接） | `plan-mode/*` |
| 15 | `ide/chat/streamingSteer/liveSteeringChannel.ts`（新增） | accepted/deferred + claim accept/reject + wait 短路 | `live-steering.ts:28-89` |
| 16 | `ide/chat/contextReportCore.ts` | 新增 breakdown + 文本报告（ASCII 条 / buffer / free / 兜底） | `context-report.ts:10` |

---

## 4. 首轮登记项的第二轮处置

| # | 项 | 依据 | 状态 |
|---|---|---|---|
| 1 | `AppendOnlyLog`（最长字节稳定前缀） | `append-only-context.ts:233-386` | **已实现**：`contextEntries/appendOnlyLogCore.ts`（身份+版本摘要、公共前缀回退、追加/丢弃统计） |
| 2 | 子代理复活工厂 | `persisted-revive.ts:89` | **已实现**：`ide/chat/subagentReviveCore.ts`（由持久化初始化重建定义；工具不可用/任务为空即废弃） |
| 3 | 隔离执行 git 补丁合并 | `isolation-runner.ts:145-` | **已实现**：`ide/chat/isolationGitCore.ts`（仓库根解析 / 工作树创建与复用 / 补丁回灌 / 冲突清单 / 摘要） |
| 4 | 压缩切点算法 | `compaction.ts` | **已实现**：`contextEntries/cutPointCore.ts`（尾部累计 + 轮次起点切分），未替换既有发送路径（避免双口径） |
| 5 | 工具边界单工具中断信号 | `agent-loop.ts:3459` | 仍登记：本仓工具由 AI SDK 调度，无 per-record signal 原语 |
| 6 | 原生压缩整线（T4.1~T4.5） | `compaction/anthropic.ts` | **协议层已实现**：客户端（beta 头/退避/错误分类）、前缀切分、签名回放、持久化字段、仲裁；**未接入默认路径**（无官方凭据，实机契约未验证） |

---

## 5. 第二轮复审结论（对已对齐实现的复核）

| # | 发现 | 严重度 | 处置 |
|---|---|---|---|
| R1 | `strict` 模式在精确层全不可用时回退到近似/校准值，与「strict 失败退字节上界」不符 | 中 | **已修**：回退 `byteUpperBound`，原因码 `strict-fallback-upperbound` |
| R2 | `LiveSteeringChannel.wait` 在有 deferred 时立即返回；上游语义是「只等中止」，否则消费端会空转 | 中 | **已修**：改为等 `AbortSignal` 中止 |
| R3 | 轮内压缩记账用消息数组下标推账本 id；轮内注入会使两者错位，导致 `firstKeptEntryId` 指向错误条目 | 高 | **已修**：按正文锚点定位（`entryIdByContent`），缺失时回退下标 |
| R4 | 消息计量只走内容指纹缓存，缺「按消息身份 + 结算门」的记忆，长会话重复分词 | 中 | **已修**：`tokenizerMessageCore` 接入 `messageEstimateCache`（身份记忆 + 结算门） |
| R5 | `rewriteablePositions` 是「总位置 − 预留」近似，未按尾部预算动态收敛 | 低 | 登记：真实收敛需与发送日志联动，待接线时实现 |
| R6 | `resolveApprovedPlan` 对「状态计划已在扫描列表内」的优先级做了简化 | 低 | 登记：当前去重后行为等价，接线时按上游顺序细化 |
| R7 | 新增模块尚无调用点（隔离 / 复活 / 追加日志 / 切点 / 原生客户端） | 中 | 登记：接线清单见 `docs/omp1期/evidence/Wave4-6-T4-T5-T6.md` §4；本轮只交付可测内核 |

### 5.1 复审后的门禁

| 门禁 | 结果 |
|---|---|
| 新增/受影响单测 | **38 套件 / 520 用例全绿** |
| `pnpm run typecheck` | 退出码 0 |
| `pnpm run lint:changed` | 退出码 0 |
| `pnpm run rules:check` | 通过 |

