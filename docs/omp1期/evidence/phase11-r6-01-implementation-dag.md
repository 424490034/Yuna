# R6-01 第十一期实施依赖 DAG、13 PR 构建/合并顺序与编译驱动排序（只读）

> 性质：只读探索产出。仅写本文件；未改业务代码、未提交、未触碰上游、未执行 bun install/cargo build。
> 下游：`D:\code\me\yuan-platform`（分支 `vite`，现场 HEAD `362b6a8b79c56280510276cfedb9a65510d51439`）。工作区仅 `src/main/utils/nodeServer/server/ai/petDesktop/petChatMemoryRpc.ts` 等并行会话改动，本文件全部下游证据用 `git show HEAD:<path>` 取，避开脏工作区。
> 上游：`D:\code\oh-my-pi`，基线 tag `v19.2.1`，分析 tag `v19.4.1`，**交付目标 `v19.4.0`**（npm 19.4.1 未发版）。
> 输入：[66-第十一期OMP同步清单](../../66-第十一期OMP同步清单.md)、[67-第十一期并行搬运计划](../../67-第十一期并行搬运计划.md)、[R3-06 冲突矩阵](./phase11-r3-06-conflict-merge-plan.md)、[R4-05 影响面](./phase11-r4-05-impact-map.md)、[R5-09 adapter 契约](./phase11-r5-09-adapter-contracts.md)。

---

## 1. 结论摘要

1. **13 PR / 12 worktree 的关系**：worktree 为 `00` + `01..11` 共 12 个，但 01 轨拆成 `01-core` 与 `01-wiring` 两个 PR，故为 **13 个 PR（PR-00..PR-12）**（67 §5、R3-06 §5）。本 DAG 另建议拆出 3 个 PR：**PR-13 LSP 退出识别**、**PR-14 MCP 媒体/授权视图**、**PR-15 新 native 能力矩阵**，实施 DAG 共 **16 节点**。
2. **硬依赖边 17 条**（编译/同文件/语义），采用 DAG **0 环**。有 **4 处朴素落位会成环**（C1..C4）与 **1 处协作环**（C0），已通过 PR 拆分或所有权收口消解（§2.4）。
3. **关键路径 7 节点 / 6 条边（PR-00 即 W0）**：`PR-00 → PR-02 → PR-03 → {PR-04|PR-05} → PR-06 → PR-07 → PR-14`。业务主干（agent/provider/compaction）显著长于 native/交付线（`PR-00→PR-10→PR-11→PR-12→PR-15`）。
4. **编译驱动顺序统一为**：契约/类型 → 纯函数（含单测）→ 接线 → UI。全仓编译风险最高的共享类型是 `core/types.ts`（204 个文件 import）、`sessionEntriesCore.ts`（51 个文件 / 25 个测试）、`mcp/types.ts`（29 个文件）；三者只允许**新增可选字段/追加联合成员**（§4.2）。
5. **25 条 R5 契约全部可落位**：16 条单 PR 完整落地，6 条跨 PR 拆分（CT-01/02/03/11/12/24），CT-04/15/17 需调整（新增/降级/条件项）。**需新增 3 个 PR**（§5.2）。
6. **版本边界**：CT-12「登录后默认模型采纳」只在 `v19.4.1`（提交 `412e55c17f`），本轮 **No-Go**；CT-15 六项 native 能力中仅 `analyzeBashApproval`/`MessageCounter`/`ThinkingReplay` 在 `v19.4.0` 存在（§5.3）。
7. **待决 10 项**（§7.2），其中 6 项为既有文档口径/路径/可用性偏差，必须先冻结再开工：`fallbackChainCore` 路径、`20440` 锚点、`ideChatService` 测试引用数、压缩设置注册位置、`build/ide` 不受 HEAD 管控、CT-15 能力清单。

---

## 2. DAG

### 2.1 节点表

| 节点 | 轨道 | 来源 worktree | 交付内容 | 主要契约 | 波次 |
|---|---|---|---|---|---|
| PR-00 | W0 | 00-integration（09/02/10 配合） | worker 19.4.0 + catalog 重生成 + 矩阵常量 | P0-01 | W0 |
| PR-01 | 08-infra | 08-infra | SQLite 幂等、stats 并发、aiu、relay 退避 | CT-18/20/22 | W1-A |
| PR-02 | 01-core | 01-agent-core | 错误分类/恢复/循环纯核心与类型 | CT-01/02/03（纯） | W1-A |
| PR-03 | 05-ai | 05-ai | usage/thinking/overflow/discarded attempt 核心 | CT-24（核心） | W1-B |
| PR-04 | 06-catalog | 06-catalog | 身份键、thinking 阶梯、能力/价格 schema | CT-13、CT-12（schema） | W1-C |
| PR-05 | 01-wiring | 01-agent-core | `ideChatService`/`chatRpc` 恢复/重试/循环/空闲接线 | CT-01/02/03（接线）、CT-23/24（事件） | W1-C |
| PR-06 | 04-provider | 04-provider | OAuth 安全、reasoning 发现、默认模型、设置注册 | CT-10/11（注册）/12 | W1-D |
| PR-07 | 07-agent-memory | 07-agent-memory | 摘要分窗、690K、retainedPrompts、压缩取消 | CT-11（消费） | W1-E |
| PR-08 | 03-ext-mcp | 03-ext-mcp | MCP 传输/MRTR/mount/授权/插件依赖 | CT-05/06/07/08/19 | W1-A |
| PR-09 | 02-tools | 02-tools | job id 兼容、edit/bash/write/glob 围栏、工具设置 | CT-16/25 | W1-D |
| PR-10 | 09-peripheral | 09-peripheral | native vendor、加载复验、browser relay（条件） | CT-17 | W1-A |
| PR-11 | 10-delivery | 10-delivery | 版本单一来源、冒烟/回滚、文档 | CT-21 | W1-B |
| PR-12 | 11-rust | 11-rust | R1-R4 + loader 兜底 + nodeServer 路由 | CT-14 | W2 |
| **PR-13** | 10-delivery | 10-delivery 拆出 | LSP tsserver 退出识别 | CT-04 | W1-A |
| **PR-14** | 03-ext-mcp 拆出 | 03-ext-mcp | MCP 媒体 blob/resource_link + scoped grant | CT-09 | W1-F |
| **PR-15** | 09/11 拆出 | 11-rust | 新 native 能力矩阵/状态 | CT-15 | W2 |

> 波次为依赖层级，不是日历工期；相对工作量见 §6.3。

### 2.2 边表（17 条硬依赖）

| # | 从 | 到 | 类型 | 证据（下游 `git show HEAD` / 上游 tag） |
|---|---|---|---|---|
| E01 | PR-01 | PR-03 | 同文件（Z） | `src/main/utils/aiRuntime/ide/stats/usageJournalCore.ts` 被 CT-18 与 CT-24 同时触及（R5-09 §3.5 CT-24 落点） |
| E02 | PR-02 | PR-03 | 同文件 + 编译 | `core/llmErrorClassifyCore.ts:335` `TransportRetryDecision`、`core/streamErrorFlags.ts:11`、`core/llmTransportCore.ts` 为 05 错误分类骨架 |
| E03 | PR-03 | PR-04 | 编译（类型） | `core/types.ts:10` `ModelCapabilities`；`core/types.ts:6` import `core/usageObserver.ts:9 AccumulatedUsage` |
| E04 | PR-04 | PR-06 | 语义（schema 冻结） | `aiHelper/ai/provider/discoveredModelMetadataCore.ts:17` `DiscoveredModelMetadata` 由 06 独占，04 只读消费（R3-06 §4.3） |
| E05 | PR-02 | PR-05 | 语义（纯核心→接线） | `ide/chat/autoRetryGateCore.ts:25`、`ide/chat/restoreInterruptedTurnCore.ts:205`、`ide/chat/ideToolCallLoopGuard.ts:24` |
| E06 | PR-03 | PR-05 | 语义（事件字段） | CT-24 事件由 `ide-chat:event` 发出（`ideChatService.ts:2437`，错误事件如 `:21508`） |
| E07 | PR-05 | PR-06 | 语义（设置口径） | 设置快照读取 `ideChatService.ts:5757 readAgentSettingsSnapshot()`；PR-06 再在 `ide/settings/defaultSettingsCatalogCore.ts:330` 邻位注册 `summaryMaxTokens` |
| E08 | PR-05 | PR-07 | 同文件（热点） | `ideChatService.ts:18563 IdeChatHistoryItem` 与摘要生成同文件（R3-06 §3） |
| E09 | PR-06 | PR-07 | 设置注册→消费 | CT-11 `summaryMaxTokens`/`handoffTimeoutSeconds`；R3-06 §6「注册 PR-06 / 消费 PR-07」 |
| E10 | PR-00 | PR-09 | 契约（catalog） | `build/ide-tool-poc/package.json:6` 与 `ide-tool-catalog.json`（bash 当前含 `cwd`，见 catalog 第 121 行） |
| E11 | PR-06 | PR-09 | 同文件（设置目录） | `ide/settings/defaultSettingsCatalogCore.ts:330`（`agent.compactionModelThresholds`）后追加 tools/images 项 |
| E12 | PR-00 | PR-10 | 版本常量 | `ide/chat/commit/piNativesVcs.ts:41` 修复提示写死 19.2.1；`scripts/natives-matrix.mjs:26/28` arm64 回退 19.2.0/19.2.1 |
| E13 | PR-10 | PR-11 | 同文件（版本真源） | `scripts/natives-matrix.mjs`、`scripts/bundle-ide-tool.mjs`、`piNativesVcs.ts` 在 PR-11 收敛为单一来源（R3-06 §6） |
| E14 | PR-11 | PR-12 | 语义（脚本/加载定稿） | CT-21 `readCanonicalEngineVersion`，Rust loader 读取版本戳（R3-06 PR-12 依赖） |
| E15 | PR-07 | PR-14 | 同文件（closeSession） | CT-09 落点 `ideChatService.ts`（R5-09 §3.2 CT-09），须待 PR-07 摘要接线完成 |
| E16 | PR-08 | PR-14 | 编译（联合类型） | `mcp/types.ts:172 McpContentPart`、`dataPlane/hostDataPlane.ts:147 mapContent`、`mcpSessionToolView*` |
| E17 | PR-12 | PR-15 | 语义（loader 先行） | CT-15 依赖 `aiRuntime/native/nativeAddonLoader.ts` 与 `server/ai/piNatives.ts`（PR-12 新建） |

### 2.3 文本图

```
PR-00(W0)
 ├─> PR-09 <── PR-06
 ├─> PR-10 ─> PR-11 ─> PR-12 ─> PR-15
 └─(全局门)─> 其余 PR

PR-02 ─> PR-03 ─> PR-04 ─> PR-06 ─> PR-07 ─> PR-14
  │        │        └──────┘        ^          ^
  │        └─> PR-05 ────────────────┘          │
  └──────────> PR-05                            │
PR-08 ──────────────────────────────────────────┘

PR-01 ─> PR-03
PR-13（独立，仅 W0 门）
```

### 2.4 环分析

- **采用 DAG：0 环。** 17 条边均满足 `from` 的波次早于 `to`。
- **朴素落位会成环 4 处**：
  - **C1（必须新增 PR）**：若按 R4-05「09-P1-b 新 native 能力」放入 PR-10，则 PR-10 需要 PR-12 的 loader，而 PR-12←PR-11←PR-10，形成 `PR-10→PR-12→PR-11→PR-10`。**消解：拆 PR-15，排在 PR-12 之后**。
  - **C2（必须拆分）**：若 CT-24 事件接线放入 PR-03，则 PR-03 需改 `ideChatService`（PR-05），而 PR-05←PR-03，形成 `PR-03→PR-05→PR-03`。**消解：CT-24 核心留 PR-03，事件发射留 PR-05**。
  - **C3（现有拆分已消解）**：CT-01/02/03 若「纯核心+接线」同 PR，则 PR-02 需 `ideChatService` 而 PR-05 又依赖 PR-02。**消解：01-core / 01-wiring 拆两个 PR**。
  - **C4（现有拆分已消解）**：CT-11 若全放 04，则 PR-06 需 07 的阈值核心，07 又需 06 注册，成环。**消解：注册 PR-06 / 消费 PR-07**。
- **协作环 C0（非硬环）**：67 §W0-1 写「02-tools 配合重生成 catalog」，而 PR-09 又消费 PR-00 的 catalog。若把「配合」当依赖则 `PR-00↔PR-09`。**消解：catalog 生成权归 PR-00 独占，PR-09 只比对不生成**（R3-06 §6 已定）。

### 2.5 上游 tag diff 证据基线

| 变更面 | `v19.2.1..v19.4.0` | `v19.4.0..v19.4.1` | 结论 |
|---|---|---|---|
| `session/turn-recovery.ts` | 223 行（`replayTools:false`、`toolReplayStart`） | 34 行（仅 reasoning refusal 归属） | P0-03 在 19.4.0 可做；19.4.1 增量不纳入 |
| `agent/compaction/compaction.ts` | 445 行（含 `DEFAULT_THRESHOLD_CEILING_TOKENS=690_000`） | 3 行（Codex item status） | P0-07/P0-09 在 19.4.0 可做 |
| `ai/error/flags.ts` | 112 行（`RetriesExhausted`、`isSignedContentRejection`） | 0 | P0-04 可做 |
| `ai/utils/tool-call-loop-guard.ts` | 123 行（`unresolvedToolCallIds`、`normalizeToolCallValue`） | 0 | P0-05 可做 |
| `mcp/host/peers.ts` / `http-upstream.ts` | 35 / 47 行（`LEGACY_HTTP_STATUS={400,404,405,415,422}`、SSE 只丢监听器） | 0 | P0-06 可做 |
| `ai/registry/oauth/callback-server.ts` + `auth/oauth.ts` | 84 + 25 行（`timingSafeEqual`、`access_denied`、超时） | 0 | P0-08 可做 |
| `coding-agent/src/lsp/client.ts` | 366 行（`98ce7d5384` 退出报告） | 0 | P0-13 可做 |
| 提交包含性 | `98ce7d5384`/`a6334dcd1a` ∈ 19.4.0；`412e55c17f`/`25a1c0e12e` ∉ 19.4.0；`1122fba3af` 两者皆无 | — | CT-12 默认模型 / P0-02 / P0-11 不在交付目标 |

> 命令：`git -C D:\code\oh-my-pi diff --stat v19.2.1 v19.4.0 -- <path>`、`git merge-base --is-ancestor <sha> v19.4.0`。

---

## 3. PR 任务卡

> 公共门禁（下称 **G0**）：`pnpm run typecheck`、受影响 Jest、`pnpm run lint -- <改动文件>`、`pnpm run rules:check`、`git diff --check`。最终门槛另加 `pnpm run docs:lint`、`pnpm run check:wiring`、`pnpm run build`（67 §5）。
> 回滚性口径：**高**=文件独立且无共享类型；**中**=有共享文件/设置但可单 PR revert；**低**=后续 PR 链依赖，回滚需同步重排。

### PR-00（W0）

- **Owned files**：`build/ide-tool-poc/package.json:6`（当前 `19.2.1`）、`build/ide-tool-poc/bun.lock`、`src/main/utils/ai/tools/ide/proxy/ide-tool-catalog.json`、`scripts/lib/worker-staging-core.ts:5`、`scripts/natives-matrix.mjs:26/28`、`scripts/verify-worker-staging.ts:89`、`src/main/utils/aiRuntime/ide/chat/commit/piNativesVcs.ts:41`（R3-06 写 `:45`，实际修复提示在 `:41`）。
- **新增/修改接口**：无 TS 接口；catalog JSON 契约（bash 删 `cwd`、含 `notify`）；engine 版本常量。
- **前置**：无。
- **TDD 起始点**：`scripts/__tests__/worker-staging-core.test.ts`、`scripts/__tests__/natives-matrix.test.ts`（既有）；`git show HEAD:...ide-tool-catalog.json` 当前 bash 含 `cwd`（第 121/340 行），先写 catalog 断言。
- **合并门禁**：G0 + `node scripts/natives-matrix.mjs --check --json` + `pnpm run verify:worker-staging -- --version 19.4.0` + `node scripts/smoke-13/run.mjs`；`dump failed=2`（hub/github）为基线（R4-01）。
- **回滚性**：**中**。保留旧 `bun.lock`/catalog 备份即可单 PR 还原；`bundle-ide-tool.mjs:175` 从 package.json 动态读版本，**无需改常量**（修正 R3-06 表述）。

### PR-01（08-infra）

- **Owned files**：新增 `src/main/utils/sqlite3/sqliteSchemaCore.ts`、`sqliteKnexInit.ts`；`src/main/utils/aiRuntime/ide/stats/{statsSingletonCore,usageJournalCore,usageJournalAggregate,usageRollupStore,toolApprovalMergeCore,costDashboardTypes}.ts`；`ide/collab/relayRetryCore.ts`（新）、`relayClientCore.ts`；`core/retryAfterCore.ts`；`ai/infra/{retry,retry-enhanced,backoff}.ts`。
- **新增/修改接口**：CT-18 `UsageAiu`/`ObservabilityRpc` 动作 `usageAiu`；CT-20 `SchemaEnsureOptions/Result/ensureSchemaIdempotent`；CT-22 `ReconnectBackoffPlan/computeReconnectDelay/parseRetryAfterMs`。
- **前置**：W0 门（无硬依赖边）。
- **TDD 起始点**：`server/ideAsync/__tests__/statsApprovalAiu.test.ts`（新）、`aiRuntime/core/storage/__tests__/sqliteIdempotentSchema.test.ts`（新）、`ide/stats/__tests__/statsConcurrentInit.test.ts`（新）、`ide/browser/v2/__tests__/relayReconnectBackoff.test.ts`（新）、`core/__tests__/retryAfterCore.test.ts`（扩）。
- **合并门禁**：G0 + 并发 init 单连接、BUSY 重试上限、`aiu NULL≠0`、退避单定时器。
- **回滚性**：**高**。几乎全新文件，`sqlite3/*` 与 stats 收口，不触共享类型。
- **路径修订**：R3-06 写 `sqlite3/sqliteSchemaCore.ts`，仓内实际目录是 `src/main/utils/sqlite3/`（`knex.ts`/`sqliteKnexCore.ts`）；R5-09 测试路径写 `aiRuntime/core/storage/`，二者需统一（建议实现放 `sqlite3/`，测试就近）。

### PR-02（01-core）

- **Owned files**：`core/{llmErrorClassifyCore,streamErrorFlags,llmTransportCore}.ts`、`ide/session/providerRefusalCore.ts`、`ide/chat/{autoRetryGateCore,fallbackChainCore,ideToolCallLoopGuard,restoreInterruptedTurnCore,turnCheckpointStore,retryRecoveryCore}.ts`。
- **新增/修改接口**：`TransportRetryDecision`（`llmErrorClassifyCore.ts:335`）、`ProviderFailureKind`/`ProviderErrorFlags`（CT-02）、`InterruptedTurnCheckpoint.startedToolCallIds?/subagentSpawned?`、`InterruptedTurnRestorePlan.suppressedToolCallIds/waitOnlySubagents`（`restoreInterruptedTurnCore.ts:17/205`）、`IdeToolCallLoopDetection.kind/driftFingerprint`（`ideToolCallLoopGuard.ts:24`）。
- **前置**：W0 门。
- **TDD 起始点**：`ide/chat/__tests__/llmErrorClassifyFlags.test.ts`（新）、`ide/chat/__tests__/ideToolCallLoopGuardDrift.test.ts`（新）、`ide/chat/__tests__/restoreInterruptedTurnNoReplay.test.ts`（新，纯函数部分）；扩 `core/__tests__/llmErrorClassifyCore.test.ts`、`ide/chat/__tests__/ideToolCallLoopGuard.test.ts`。
- **合并门禁**：G0 + 签名拒绝矩阵、`RetriesExhausted` 仍 fallback、unresolved/漂移矩阵、检查点零漂移；**全量 typecheck**（共享类型改动）。
- **回滚性**：**低**。PR-03/05/06 都消费其 `kind` 契约，回滚需连带。

### PR-03（05-ai）

- **Owned files**：`core/{nativeResponsesSseParser,nativeResponsesLanguageModel,nativeSseParser,nativeLanguageModel,reasoningTiming,usageObserver,types,streamErrorHandler,chatStreamAdapter,streamCollector,accountPoolPolicy,emptyCompletionRetryCore}.ts`、`ide/chat/contextEntries/messageBlocks.ts`、`ide/stats/usageJournalCore.ts`（与 PR-01 共写）。
- **新增/修改接口**：CT-24 `ChatUsageDelta`/`ChatTurnMetaEvent`（核心类型）；`AccumulatedUsage` **只加可选** `aiuNano?`；`onDiscardedAttempt` 回调；`overflow` 按错误码。
- **前置**：PR-01、PR-02。
- **TDD 起始点**：`ide/chat/__tests__/chatEventUsageFields.test.ts`（新，核心部分）、`core/__tests__/nativeResponsesSseParser.test.ts`（扩）、`core/__tests__/reasoningTiming.test.ts`（扩）、`core/__tests__/emptyCompletionRetryCore.test.ts`（扩）。
- **合并门禁**：G0 + cacheRead/Write 非 0、块级 duration、丢弃尝试计费、overflow-by-code。
- **回滚性**：**中**。类型均为可选追加；但 `core/types.ts` 影响面大（§4.2）。
- **拆分约束**：事件发射（`ideChatService`）**不得**在本 PR，否则成环 C2。

### PR-04（06-catalog）

- **Owned files**：新增 `core/providerIdentityKeyCore.ts`、`core/providerPresetRegistry.ts`、`core/thinkingLadderCore.ts`；`core/reasoningConstants.ts`、`aiHelper/ai/provider/discoveredModelMetadataCore.ts`、`core/serviceTierRequestCore.ts`、`core/types.ts`（`ModelCapabilities` 可选字段）、`core/modelCapabilities.ts`、`src/renderer/packages/ide/src/features/yuna/types/{codeCli,ipcTypes}.ts`、`components/panel/ModelPickerOptionsPanel.tsx`。
- **新增/修改接口**：CT-13 `ProviderIdentityKey`/`ThinkingLadder`/`ModelThinkingMetadata`；CT-12 `DiscoveredReasoningLadder`（schema）；能力标志族。
- **前置**：PR-03。
- **TDD 起始点**：`aiHelper/ai/provider/__tests__/providerIdentityThinkingLadder.test.ts`（新）、`core/__tests__/thinkingLadderCore.test.ts`（新）、`core/__tests__/modelCapabilities.discovered.test.ts`（扩）。
- **合并门禁**：G0 + 身份键解析、阶梯 clamp/routing、序列化往返、明暗主题下 `ModelPickerOptionsPanel`。
- **回滚性**：**中**。schema 由本 PR 独占，后续只读；UI 为可选渲染。
- **路径修订**：R3-06 写 `renderer/types/*`，实际是 `features/yuna/types/*`；`ModelPickerOptionsPanel` 在 `components/panel/`。

### PR-05（01-wiring）

- **Owned files**：`ide/chat/ideChatService.ts`（恢复/重试/循环/事件接线）、`nodeServer/server/ideAsync/chatRpc.ts`、`ide/session/subSessionLifecycleCore.ts`、`ide/chat/{asyncYieldQueue,ideChatQueue}.ts`、`ide/session/contextNotesCore.ts`、`ide/chat/autoRetryGateCore` 接线。
- **新增/修改接口**：无新导出类型（消费 PR-02/03）；CT-01 `restored-subagents` 隐藏通知、CT-23 `QueueTakeRequest/Result`、CT-24 事件字段发射。
- **前置**：PR-02、PR-03。
- **TDD 起始点**：`server/ideAsync/__tests__/chatRpcResumeWiring.test.ts`（扩）、`chatGateResumeThinking.test.ts`（扩）、`chatIdleDelivery.test.ts`（新）、`chatEventUsageFields.test.ts`（接线部分）、`restoreInterruptedTurnNoReplay.test.ts`（接线部分）。
- **合并门禁**：G0 + **全部 `ideChatService` 相关 Jest**。实测 `git grep -l "ideChatService'"` 命中 **74 个测试文件**（R3-06 记 42，已偏低）；另跑 `chatRpc`、`subAgentCore`、`ideChatQueue`。
- **回滚性**：**低**。全仓最高热点，PR-07/PR-14 在其后串行。

### PR-06（04-provider）

- **Owned files**：`aiHelper/ai/provider/omp/{oauthFlow,oauthPkce,deviceCode,types}.ts`、新增 `omp/{callbackServer,secureCompare}.ts`、`nodeServer/server/ai/ompProvider.ts`、`server/ideAsync/{providerOauthRpc,settingsActionsRpc}.ts`、`aiHelper/ai/provider/{discoveredModelMetadataCore,listModelsParse,omp/discovery}.ts`、`ide/settings/defaultSettingsCatalogCore.ts`（`summaryMaxTokens` 注册点待定，见 §7.2-4）、`ide/chat/ideChatService.ts`（仅在需要新增设置读取入口时）、登录/登出 UI。
- **新增/修改接口**：CT-10 `ProviderOAuthLoginRequest/Result`、`SignOut`；CT-11 `CompactionSettings.summaryMaxTokens/handoffTimeoutSeconds/thresholdCeilingTokens`；CT-12 `DiscoverProviderModelsResult.defaultModelId`。
- **前置**：PR-05、PR-04。
- **TDD 起始点**：`aiHelper/ai/provider/omp/__tests__/ompOAuthCallbackServer.test.ts`（新）、`ompSecureCompare.test.ts`（新）、`aiHelper/ai/provider/__tests__/reasoningLadderDiscovery.test.ts`（新）、`providerDefaultModelAdoption.test.ts`（新）、`prompt/__tests__/compactionSettingsCeiling.test.ts`（新）。
- **合并门禁**：G0 + 22 条 OAuth/reasoning 用例、state 不匹配拒绝、`access_denied` 取消、signOut 失败仍移除、登录 loading/canceled 态。
- **回滚性**：**中**。OAuth 基本为新文件；设置字段为可选追加。
- **版本降级**：`412e55c17f`（登录采纳默认模型）∉ `v19.4.0`（`git merge-base --is-ancestor` 返回非 0），**CT-12 该子项本轮 No-Go**，降级为自研可选。

### PR-07（07-agent-memory）

- **Owned files**：`ide/chat/ideChatService.ts`（`generateHistorySummary`/`extendHistorySummary`/snapcompact）、新增 `summaryWindowBudgetCore.ts`、`modelCompactionThresholdCore.ts`、`compactionAbortCore.ts`、`nativeCompaction/*`、`contextEntries/types.ts`、`session/sessionEntriesCore.ts`、`buildContext.ts`、`chatContextCore.ts`、`snapcompactReaderViewCore.ts`、`ide/memory/*`、`core/memory/*`、新增 `retainedPromptsCore.ts`。
- **新增/修改接口**：CT-11 `ModelCompactionThreshold.ceilingApplied`、`CompactionSettings.retainedPrompts`；`CompactionContextEntry.retainedPrompts?`（`contextEntries/types.ts:109`）、`CompactionEntry.retainedPrompts?`（`sessionEntriesCore.ts:67`）；`IdeChatHistoryItem.attribution?`（`ideChatService.ts:18563`，当前无该字段）。
- **前置**：PR-05、PR-06。
- **TDD 起始点**：`ide/chat/__tests__/compactionSummaryWindow.test.ts`（新）、`modelCompactionThresholdCore.test.ts`（扩）、`snapcompactReaderViewCore.test.ts`（扩）、`chatContextCore.test.ts`（扩）、`retainedPromptsCore.test.ts`（新）。
- **合并门禁**：G0 + 折叠覆盖所有窗、1M=690_000、retained 旧数据零漂移、兄弟摘要取消；**必须**跑 `applyCompaction`（5 文件）、`buildContext`（17 文件）、`sessionEntriesCore`（25 文件）三组 Jest（R4-05）。
- **回滚性**：**低**。`contextEntries/types.ts` + `chatContextCore.ts` + `ideChatService` 三热点同 PR。

### PR-08（03-ext-mcp）

- **Owned files**：`mcp/host/{remoteHttp,peers,protocol,store,endpoint}.ts`、`mcp/dataPlane/{hostDataPlane,hostDataPlaneResources,types}.ts`（仅非媒体部分）、新增 `mcp/mcpElicitationBroker.ts`、`mcp/McpService.ts`、`mcp/McpClientRuntime.ts`、`mcp/mcpOAuth*`、`mcp/mcpResultSummaryCore.ts`（非媒体）、`ide/plugins/*`、`prompt/skills.ts`、`skillCollision.ts`、`nodeServer/server/ai/{mcp,mcpElicitation}.ts`、`router/ai/mcp.ts`、`consts/router.ts`、`router/index.ts`、`src/main/utils/codeCliAcp/*`（表单队列共享点）、`src/shared/types/codeCliAcp.ts`。
- **新增/修改接口**：CT-05 `McpTransportDiagnostics` + `McpStatusEvent.transport?`（`mcp/types.ts:97`）；CT-06 `McpMount/McpUnmount/McpMountList/McpDescribe` 与 `McpServerSummary`；CT-07 `McpElicitationFormRequest/Reply`；CT-08 `McpReauthorizeRequest.sessionOwned/scope`；CT-19 `plugins:installDependencies`。
- **前置**：W0 门（**CT-09 拆出后无硬依赖**，可与 agent 主干并行）。
- **TDD 起始点**：`mcp/host/__tests__/mcpRemoteSseKeepalive.test.ts`（新）、`mcp/__tests__/mcpMountService.test.ts`（新）、`server/ai/__tests__/mcpMountHandlers.test.ts`（新）、`mcpElicitationBroker.test.ts`（新）、`mcpElicitationHandler.test.ts`（新）、`mcpOAuthOwnership.test.ts`（新）、`pluginDependencyInstall.test.ts`（新）；**先扩** `remoteHost.test.ts`/`legacyHost.test.ts`/`modernHost.test.ts`（现有 19 个 host 测试文件，且 remoteHttp/peers 无直接单测，R3-06 §3.1）。
- **合并门禁**：G0 + 假 rmcp 415/422 回退、SSE 结束只丢监听器、MRTR 8 轮上限、`__proto__` 安全、grant 恢复、`--prod --ignore-scripts`；两处新增路由与 PR-12 同区域追加需重基。
- **回滚性**：**中**。MCP 独立域，但 `mcp/types.ts` 联合类型是共享编译面。

### PR-09（02-tools）

- **Owned files**：`ide/chat/{workerAsyncJobRegistry,ideProcUrlCore,asyncJobManagerCore,ideNativeTools}.ts`、`src/main/utils/ai/tools/ide/proxy/ideToolResultDetails.ts`、`src/main/utils/ai/tools/ide/proxy/ide-tool-catalog.json`（只读比对）、`src/renderer/packages/ide/src/features/yuna/utils/agentChatSegments.ts`、`ide/settings/defaultSettingsCatalogCore.ts`、`ideAsyncJobs.ts`。
- **新增/修改接口**：CT-16 `AsyncJobIdOrigin/AsyncJobIdClass`、`isValidAsyncJobId/classifyAsyncJobId`；CT-25 `EditNoticeFencePayload`/`BashChangesFencePayload`/`WriteTruncationFencePayload`/`GlobLimitFencePayload`；`tools.maxTimeout` 设置。
- **前置**：PR-00、PR-06。
- **TDD 起始点**：`ide/chat/__tests__/asyncJobIdCompat.test.ts`（新）、`ide/chat/__tests__/toolResultFences.test.ts`（新）、`renderer/.../utils/__tests__/agentChatSegments.*.test.ts`（扩，现有 13 个文件）、`defaultSettingsCatalogCore.test.ts`（扩）。
- **合并门禁**：G0 + `proc://<slug>` 与旧 `bg_N` 并存、围栏截断上限（单段 64KB/总 256KB）、明暗双主题实机（notice 非错误色、无重复卡、无粘连）。
- **回滚性**：**高/中**。渲染围栏为主，设置只追加。

### PR-10（09-peripheral）

- **Owned files**：`build/ide/package.json`、`build/ide/bun.lock`、`build/ide/vendor/*`（**均为 gitignore，见 §7.2**）、`scripts/{natives-matrix,bundle-ide-tool}.mjs`（Z）、`ide/chat/commit/piNativesVcs.ts`、`ide/browser/v2/protocol.ts`（CT-17 条件）。
- **新增/修改接口**：native vendor 版本戳；CT-17 `PanelPastSession`/`resume`（仅方案 B）。
- **前置**：PR-00。
- **TDD 起始点**：`piNativesVcs` 相关（`git grep -l -F "piNativesVcs'"` 命中 10 个测试文件，与 R3-06 一致）、`scripts/__tests__/natives-matrix.test.ts`、`ide/browser/v2/__tests__/browserRelayPastSessions.test.ts`（条件）。
- **合并门禁**：G0 + 实机 native 加载/导出探测、junction/哨兵、矩阵 `--check`；P0-02 单 addon **不做**。
- **回滚性**：**中**。vendor 可整体还原；`piNativesVcs` 回归面 10 个测试文件（R3-06 正确）。

### PR-11（10-delivery）

- **Owned files**：新增 `scripts/lib/engine-version.mjs`、`scripts/{bundle-ide-tool,natives-matrix}.mjs`、`scripts/lib/worker-staging-core.ts`、`scripts/verify-worker-staging.ts`、`piNativesVcs.ts`、`scripts/smoke-13/*`、`docs/**`；若未拆 PR-13，则含 `ide/lsp/*`。
- **新增/修改接口**：CT-21 `EngineVersionSource/NativesArm64Fallback/readCanonicalEngineVersion/resolveArm64Fallback`。
- **前置**：PR-10。
- **TDD 起始点**：`scripts/__tests__/engineVersionSource.test.ts`（新）、`worker-staging-core.test.ts`（扩）、`natives-matrix.test.ts`（扩）；LSP 测试见 PR-13。
- **合并门禁**：G0 + `pnpm run build`、`rules:check`、`docs:lint`、13 步冒烟/回滚演练。
- **回滚性**：**中**。脚本真源重构影响后续 Rust loader。

### PR-12（11-rust）

- **Owned files**：新增 `src/main/utils/aiRuntime/native/{nativeAddonLoader,nativeDiffCore,nativeTokenCore,nativeFsCore,nativeFeatureFlags,nativeTypes}.ts`、`server/ai/piNatives.ts`、`router/ai/piNatives.ts`、`router/lazyGroups.ts`、`consts/router.ts`（追加 9 条）、`router/index.ts`（追加）、`ai/tools/openclaw/{grep,glob}/tool.ts`、渲染侧 diff/token 调用面、`native/{piNativesDiff,piNativesFs}.ts`。
- **新增/修改接口**：CT-14 `PiNativesDiffLines/DiffWords/DiffLineRuns/DiffLineRunsWithin/StructuredPatch/CountTokens/Grep/Glob/Status` 与请求/结果类型；`PiNativesStatusResult`。
- **前置**：PR-11。
- **TDD 起始点**：`native/__tests__/piNativesRoutes.test.ts`（新）、`nativeAddonLoader.test.ts`（新）；diff/token 金样全等、grep/glob 结果集对拍。
- **合并门禁**：G0 + 金样全等、缺导出 fail-loud、`createRequire(.node)` 兜底、性能对照（diff 3.2–12x、grep 4.8–5x、glob 9–17x）。
- **回滚性**：**高**。新文件 + 路由追加，回退开关可关。

### PR-13（新增：LSP 退出识别）

- **Owned files**：`src/main/utils/aiRuntime/ide/lsp/{lspServerProcess,lspJsonRpcClient,lspServerReloadCore,lspSessionReloadOps}.ts`、`nodeServer/server/ideAsync/serviceRpc.ts`。
- **新增/修改接口**：CT-04 `LspStatusQuery`/`LspServerExitStatus`/`LspStatusResult`，新动作 `services:lspStatus`。
- **前置**：W0 门（无硬依赖）。
- **TDD 起始点**：`ide/lsp/__tests__/lspServerExitDetection.test.ts`（新）；扩 `lspServerProcess.test.ts`、`lspServerReloadCore.test.ts`、`lspJsonRpcClient.test.ts`。
- **合并门禁**：G0 + 解析 `window/logMessage type=1`、`diagnosticsSeen=false` 不得当「无问题」、reload→restart。
- **回滚性**：**高**。文件独立，`serviceRpc.ts` 只追加一个 action。
- **拆分理由**：P0-13 目前挂在最后一个 PR-11，一旦延期会把 P0 拖到尾声；文件与所有业务轨无交集，W1-A 即可并行。

### PR-14（新增：MCP 媒体/授权视图）

- **Owned files**：`mcp/types.ts`（`McpContentPart` 扩展）、`dataPlane/hostDataPlane.ts`、`mcpResultSummaryCore.ts`、`McpToolAdapter.ts`、`mcpSessionToolView{Types,State,CatalogCore}.ts`、`ide/chat/ideChatService.ts`（`closeSession` grants）。
- **新增/修改接口**：CT-09 `McpContentPart` 增 `audio`/`resource_link`、`McpMediaSink`、`McpToolGrant{entry,issuer}`、`McpScopedToolEntry`。
- **前置**：PR-07（`ideChatService`）、PR-08（MCP 类型/服务）。
- **TDD 起始点**：`mcp/__tests__/mcpMediaBlobAndGrants.test.ts`（新）；扩 `mcpResultSummaryCore.test.ts`、`mcpSessionToolViewCore.test.ts`、`mcpSessionToolViewScopeCore.test.ts`。
- **合并门禁**：G0 + 媒体写失败仅 warn、sha256 去重路径、跨 manager grant 不复活、`NULL≠0` 无关（AIU 在 PR-01）。
- **回滚性**：**中**。联合类型改动需与 PR-08 同批验证。
- **拆分理由**：CT-09 是 PR-08 唯一依赖 `ideChatService` 的点；拆出后 PR-08 可在 W1-A 完全并行，关键路径缩短。

### PR-15（新增：新 native 能力矩阵）

- **Owned files**：`aiRuntime/native/{nativeAddonLoader,nativeFeatureFlags}.ts`、`server/ai/piNatives.ts`（CT-14 后扩展）。
- **新增/修改接口**：CT-15 `NativeCapabilityMatrix`、`PiNativesStatusResult.capabilities`。
- **前置**：PR-12。
- **TDD 起始点**：`native/__tests__/nativeCapabilitiesStatus.test.ts`（新）。
- **合并门禁**：G0 + 缺失能力 fail-loud（必需项）或告警（可选项）、探测结果进程内缓存。
- **回滚性**：**高**。只扩展状态响应。
- **能力边界**：`analyzeBashApproval`/`MessageCounter`/`ThinkingReplay` 在 `v19.4.0` 的 `packages/natives/native/index.d.ts` 存在；`ShellDeadline`/`ShellAccess`/`TouchSession` 在该 tag **不存在**（`git grep` 无命中），故本轮只能登记 3/6，其余保持 false（§5.3）。

---

## 4. 编译驱动顺序

### 4.1 四阶段（所有 PR 内强制执行）

| 阶段 | 内容 | 主要 PR | 门禁 |
|---|---|---|---|
| S1 类型/契约 | 新增 interface、可选字段、联合成员、常量 | PR-02/03/04/07/08/11/12 | 单包 `typecheck` 通过；不允许先接线 |
| S2 纯函数 | 解析、判定、折叠、退避、指纹、schema 等无副作用核心 | PR-01/02/03/04/06/07/08/11/12/13/15 | 先写失败单测，再实现；金样/矩阵 |
| S3 接线 | 服务层调用、`ideChatService`、`chatRpc`、nodeServer handler/router、脚本 | PR-05/06/07/08/09/10/11/12/14 | 受影响 Jest + 全量 typecheck |
| S4 UI | 设置面板、登录取消态、聊天分段卡、表单弹窗 | PR-04/06/08/09/13 | 明暗双主题实机、loading/禁用 |

> 例外：PR-00 只有配置/JSON/脚本，无 S1-S4；PR-13 的 S1-S3 可在一个 PR 内按序完成。

### 4.2 会引发全仓编译错误的共享类型改动与最小化策略

> 引用数用 `git grep -l -F "<import 路径>" HEAD -- 'src/**/*.ts(x)'` 统计；测试引用同法过滤 `__tests__`/`.test.`。

| 共享类型 | 位置 | 引用面 | 改动 | 最小化策略 |
|---|---|---|---|---|
| `core/types.ts`（`ModelCapabilities`/`AIAssistantRuntimeConfig`） | `src/main/utils/aiRuntime/core/types.ts:10` | **204 文件** | PR-03 加 usage 可选；PR-04 加能力可选 | 只加 `?` 字段；禁止改必填字段/返回类型；禁止重排 union；两 PR 顺序追加 |
| `sessionEntriesCore.ts`（`CompactionEntry`） | `src/main/utils/aiRuntime/ide/session/sessionEntriesCore.ts:67` | **51 文件 / 25 测试** | PR-07 加 `retainedPrompts?` | 只加可选字段；旧 JSONL 反序列化缺省 undefined；跑 25 个相关测试 |
| `mcp/types.ts`（`McpContentPart` 判别联合） | `src/main/utils/aiRuntime/mcp/types.ts:172` | **29 文件 / 5 测试** | PR-08 `McpStatusEvent.transport?`；PR-14 加 `audio`/`resource_link` | 状态事件只加可选；联合成员与所有 `switch`/`mapContent`（`hostDataPlane.ts:147`）同 PR 更新；不保留 `default: never` 断言 |
| `consts/router.ts`（`NodeIPCServerUrl`） | `src/main/utils/nodeServer/consts/router.ts:2` | **106 文件** | PR-08 加 5 条、PR-12 加 9 条 | 只在枚举组末追加，禁止改既有键名/顺序；`router/index.ts` 末尾追加 |
| `llmErrorClassifyCore.ts`（`TransportRetryDecision`） | `src/main/utils/aiRuntime/core/llmErrorClassifyCore.ts:335` | 14 文件 / 4 测试 | PR-02 扩 `reason`/flags | 新语义优先用**新布尔字段**（`signedContentRejection`），避免扩 `reason` 字面量联合；如必须扩，消费者补 `default` 分支 |
| `contextEntries/types.ts`（`CompactionContextEntry`） | `src/main/utils/aiRuntime/ide/chat/contextEntries/types.ts:109` | 2 文件直接 import，但影响 5/17/25 组测试 | PR-07 加 `retainedPrompts?` | 只加可选字段；按 R3-06 §6 由 PR-07 单点认领 `types.ts + sessionEntriesCore + buildContext + chatContextCore + snapcompactReaderViewCore` |
| `chatContextCore.ts` | `src/main/utils/aiRuntime/ide/chat/chatContextCore.ts` | 18 文件 / 12 测试 | PR-07 投影顺序 | 不改导出签名；只加内部参数/可选字段；投影顺序「摘要→retained→笔记→kept」 |
| `ideChatService.ts`（`IdeChatHistoryItem`） | `src/main/utils/aiRuntime/ide/chat/ideChatService.ts:18563` | **74 个测试文件** | PR-05/07/14 接线；PR-07 加 `attribution?` | 只加可选字段；PR-05→07→14 严格串行；每步全量相关 Jest |

### 4.3 单 PR 内的“先类型后实现”顺序（关键三例）

- **PR-02**：`TransportRetryDecision`/`ProviderFailureKind` 类型 → `isSignedContentRejection`/`decideTransportRetry` 纯函数 → `autoRetryGateCore`/`ideToolCallLoopGuard` → 单测 → 不改 `ideChatService`。
- **PR-07**：`CompactionSettings`/`CompactionEntry`/`IdeChatHistoryItem.attribution` 类型 → `summaryWindowBudgetCore`/`resolveModelCompactionThreshold` 纯函数 → `chatContextCore` 投影 → `ideChatService.generateHistorySummary` 接线 → 最后 retained 视图。
- **PR-12**：`nativeTypes` 请求/结果 → `nativeAddonLoader`/`nativeDiffCore`/`nativeFsCore` 纯函数与金样 → nodeServer handler/router → 主进程调用点 → 渲染侧异步调用与回退开关。

---

## 5. R5 契约落位与新 PR 建议

### 5.1 CT-01..CT-25 落位表

| CT | 主题 | 落位 PR | 形态 | 说明 |
|---|---|---|---|---|
| CT-01 | 恢复不重放/子代理不重派 | PR-02 + PR-05 | 拆分 | 类型/纯函数在 02；`chatRpc`/`ideChatService` 接线在 05 |
| CT-02 | 错误分类短路 | PR-02 + PR-05 | 拆分 | flags/纯函数在 02；`ide-chat:event` 发射在 05 |
| CT-03 | 工具循环升级 | PR-02 + PR-05 | 拆分 | guard 纯核心在 02；逐 step 记录在 05 |
| CT-04 | LSP 退出识别 | **PR-13**（原 PR-11） | 迁移 | 独立文件，提前到 W1-A |
| CT-05 | MCP SSE 保活/415/422 | PR-08 | 完整 | `remoteHttp`/`peers`/`mcp/types` |
| CT-06 | MCP mount/unmount/list/describe | PR-08 | 完整 | 4 条新 URL |
| CT-07 | MRTR/elicitation | PR-08 | 完整 | 1 条回执 URL + 表单事件 |
| CT-08 | MCP OAuth 所有权/scope | PR-08 | 完整 | 扩既有 reauthorize/unauthorize |
| CT-09 | 媒体 blob/resource_link + grant | **PR-14**（从 PR-08 拆出） | 拆分 | 唯一依赖 `ideChatService` 的 MCP 项 |
| CT-10 | OAuth 安全/生命周期 | PR-06 | 完整 | 新 `secureCompare`/`callbackServer` |
| CT-11 | 690K + summaryMaxTokens | PR-06 + PR-07 | 拆分 | 注册 06 / 消费与阈值核心 07 |
| CT-12 | reasoning 发现 + 默认模型 | PR-04 + PR-06 | 拆分/降级 | schema 04；发现 06；**默认模型采纳仅 v19.4.1，No-Go** |
| CT-13 | provider 身份键/thinking 阶梯 | PR-04 | 完整 | 映射层，不照搬封闭枚举 |
| CT-14 | Rust R1-R4 路由 | PR-12 | 完整 | 9 条 URL + loader |
| CT-15 | 新 native 能力 | **PR-15**（从 PR-10/12 拆出） | 拆分/降级 | 3/6 能力在 v19.4.0，其余 false |
| CT-16 | 异步 job id 兼容 | PR-09 | 完整 | 只做宽进，不改写 id |
| CT-17 | browser relay `pastSessions`/`resume` | PR-10 | 条件 | R5 推荐方案 A（不移植）；走 B 才做 |
| CT-18 | stats 审批 + aiu | PR-01 | 完整 | `aiu_nano` NULL≠0 |
| CT-19 | 市场插件依赖安装 | PR-08 | 完整 | 独立 action 或并入 install 待确认 |
| CT-20 | SQLite 幂等/并发 init | PR-01 | 完整 | 新 schema 核心 + 单飞 |
| CT-21 | 版本单一来源 | PR-11 | 完整 | `scripts/lib/engine-version.mjs` |
| CT-22 | relay 退避/Retry-After | PR-01 | 完整 | 纯函数 + 单定时器 |
| CT-23 | 空闲 1s + takeIdle | PR-05 | 完整 | `chatRpc.queue:take` 扩参 |
| CT-24 | usage/thinking/overflow/discarded | PR-03 + PR-05 | 拆分 | 类型/核心 03；事件发射 05 |
| CT-25 | 工具结果围栏 | PR-09 | 完整 | 主进程围栏 + 渲染解析 |

**计数**：单 PR 完整 16（CT-05/06/07/08/09/10/13/14/16/18/19/20/21/22/23/25）；跨 PR 拆分 6（01/02/03/11/12/24）；迁移 1（04）；条件/降级 2（15/17）。

### 5.2 需新增/拆分的 PR

| 新 PR | 性质 | 触发原因 | 不改的后果 |
|---|---|---|---|
| PR-13 | 迁移（推荐） | CT-04 是 P0 但挂在最后一个 PR-11 | P0 到期尾部，延期不可控 |
| PR-14 | 拆分（必须） | CT-09 依赖 PR-07 的 `ideChatService` | PR-08 被 agent 主干阻塞，MCP 全线延后 |
| PR-15 | 拆分（必须） | CT-15 依赖 PR-12 loader，若放 PR-10 则成环 C1 | 依赖图不可拓扑排序 |

> 结论：**需新增 3 个 PR**；PR-08 与 PR-10 相应缩减，节点从 13 增至 16，硬边 17 条。

### 5.3 版本/可用性边界（禁止臆测）

- **CT-12 默认模型采纳**：`git -C D:\code\oh-my-pi merge-base --is-ancestor 412e55c17f v19.4.0` 返回非 0、对 `v19.4.1` 返回 0 → 仅 19.4.1。本轮不实现，或由下游自研（需产品确认）。
- **CT-15 能力**：`git -C D:\code\oh-my-pi grep -n "analyzeBashApproval" v19.4.0 -- packages/natives/native/index.d.ts` 命中；`MessageCounter`、`ThinkingReplay` 命中；`ShellDeadline`/`ShellAccess`/`TouchSession` **无命中**。R4-05 标注「依赖 19.4.1」不准确：已有能力在 19.4.0，缺的 3 项在 19.4.0/19.4.1 的 d.ts 均未出现于本次检索。
- **P0-02/P0-11**：单 addon `25a1c0e12e` ∉ 19.4.0；job slug `1122fba3af` ∉ 19.4.0 且 ∉ 19.4.1 → 均不纳入本轮（与 66 §6 一致）。

---

## 6. 波次与关键路径

### 6.1 甘特/波次表（依赖层级，非日历）

| 波次 | 可并行 PR | 进入门禁 | 退出门禁 |
|---|---|---|---|
| **W0** | PR-00 | 无 | 矩阵 `--check`、staging 19.4.0、13 步冒烟、catalog 断言 |
| **W1-A** | PR-01 ∥ PR-02 ∥ PR-08 ∥ PR-10 ∥ PR-13 | W0 完成 | 各自 G0；PR-02/08 先落类型与失败测试 |
| **W1-B** | PR-03 ∥ PR-11 | PR-01/02、PR-10 | G0 + 共享类型全量 typecheck |
| **W1-C** | PR-04 ∥ PR-05 ∥ PR-12 | PR-03；PR-02/03；PR-11 | G0 + 受影响 Jest |
| **W1-D** | PR-06 ∥ PR-09 | PR-04/05；PR-00/06 | G0 + OAuth/设置/渲染实测 |
| **W1-E** | PR-07 | PR-05/06 | G0 + 5/17/25 三组 Jest |
| **W1-F** | PR-14 | PR-07/08 | G0 + MCP 联合类型全量 typecheck |
| **W2** | PR-15（PR-12 已在 W1-C 完成 R1-R4 时可提前） | PR-12 | G0 + 能力探测 |

> 67 原定「W2 才做 Rust」，但 R3-08/R4-02 证明 19.2.1 natives 已够 R1-R4；若 W0 后资源允许，PR-12 可提前到 W1-C，关键路径不变（native 线不是最长路径）。

### 6.2 关键路径

```
PR-00 → PR-02 → PR-03 → PR-05 → PR-06 → PR-07 → PR-14
                    ↘ PR-04 ↗
```

- 节点数 7（PR-00 即 W0）；边 6。`PR-04` 与 `PR-05` 为并行分支，汇入 `PR-06`。
- 次长路径：`PR-00→PR-10→PR-11→PR-12→PR-15`（5 节点）。
- 关键路径全部落在 agent/provider/compaction 与 `ideChatService` 热点上，因此 **PR-05 `ideChatService` 与 PR-07 类型面是最大进度风险**。

### 6.3 相对工作量（依据 R4-05 文件数/测试数，非工期承诺）

| 规模 | PR |
|---|---|
| S | PR-13、PR-15 |
| M | PR-00、PR-01、PR-02、PR-03、PR-04、PR-09、PR-10、PR-11、PR-14 |
| L | PR-05、PR-06、PR-07、PR-08、PR-12 |

---

## 7. 风险与待决

### 7.1 风险

1. **`ideChatService` 单点（最高）**：实测 74 个测试文件引用（R3-06 记 42），PR-05→07→14 必须串行，任一冲突全体重基。
2. **`llmErrorClassifyCore` 四轨叠加**：01/04/05/08 都想改；以 PR-02 的 flags/`kind` 为唯一契约，后续只追加。
3. **`sessionEntriesCore`/`contextEntries` 类型面**：51 个文件 / 25 个测试；PR-07 只加可选字段并跑三组 Jest。
4. **`core/types.ts` 全仓面**：204 个文件 import；PR-03/04 只加可选字段，禁止改必填/返回类型。
5. **`mcp/types.ts` 判别联合**：加成员会破坏穷尽 `switch`；PR-08/14 必须同 PR 更新 `hostDataPlane.ts:147` 等所有消费点。
6. **压缩设置注册位置口径不一致**：`defaultSettingsCatalogCore.ts` 只有 `agent.compactionModelThresholds`（第 330 行），无 `compaction.*`；`prompt/compactionSettings.ts` 仅被自身测试 import（`git grep -l "compactionSettings'"` 仅测试）→ CT-11 若只改该文件不会生效。PR-06 必须先决定注册到 `defaultSettingsCatalogCore` 还是把 orphan 模块接线。
7. **`build/ide` 不受 HEAD 管控**：`git check-ignore` 命中 `.gitignore:128 build/ide/`；`git cat-file -e HEAD:build/ide/package.json` 失败（工作区 `Test-Path` 为真）→ W0/PR-10 的 vendor 证据只能靠工作区/矩阵，不能靠 tag diff。
8. **CT-15 能力缺口**：3/6 缺失（见 §5.3），不能把矩阵字段全置 true。
9. **CT-12 默认模型**：仅 19.4.1，交付目标 19.4.0 不包含；若强行搬运会引入未发版行为。
10. **版本偏斜**：19.4.1 未发版、`25a1c0e12e` 单 addon 不可用、job slug 未发版；native/worker 依赖必须 fail-loud，禁止静默回退旧 leaf。

### 7.2 待决（未确认，禁止臆测）

1. **`fallbackChainCore` 路径**：R3-06 §2 写 `core/fallbackChainCore.ts`，实际为 `ide/chat/fallbackChainCore.ts`（`git show HEAD` 成功、`core/` 下不存在）。以实际路径为准。
2. **`ideChatService.ts:20440` 锚点**：R5-09 CT-02 把它当错误事件锚点，实际该行是 `writeTurnCheckpoint`（`started: true`）；错误事件在 `:21508` 等多个点。需重标锚点。
3. **`ideChatService` 测试引用数**：R3-06 记 42，实测 74（`git grep -l -F "ideChatService'"` 过滤测试文件）。以 74 作为回归面。
4. **压缩设置注册位置**：`defaultSettingsCatalogCore.ts` vs `prompt/compactionSettings.ts`（orphan）未定；影响 PR-06/07 的 owned files 与 TDD。
5. **`build/ide` 证据缺口**：gitignored，无法用 `git show HEAD` 取证；W0/PR-10 验收需明确以工作区 + `natives-matrix --check` 为准。
6. **CT-15 能力清单**：`ShellDeadline`/`ShellAccess`/`TouchSession` 在 v19.4.0 d.ts 未检索到；是否改名/在 JS 层提供，需上游索引或实机探测确认。
7. **CT-19 安装形态**：独立 `plugins:installDependencies` 还是并入 `plugins:install` 事务，需插件市场负责人确认；`--ignore-scripts` 是否对所有市场源强制。
8. **CT-17 方案 A/B**：是否移植 `pastSessions`/`resume`（omp RPC 会话模型）需产品确认；当前推荐方案 A（不移植）。
9. **CT-10 device-bound 存储**：Electron `safeStorage` 下是否还需「不进入共享/代理存储」显式标记，需安全负责人确认。
10. **CT-11 `thresholdCeilingTokens` UI 暴露**：上游为内置常量，下游是否允许用户覆盖未定。

---

## 8. 结论

1. **可排序**：以 13 PR 为基础，补 3 个拆分 PR 后得到 16 节点、17 条硬边、**0 环**的实施 DAG；4 处朴素落位环（C1..C4）与 1 处协作环（C0）已给出消解。
2. **顺序**：`W0(PR-00)` → `PR-01/02/08/10/13`（并行）→ `PR-03/11` → `PR-04/05/12` → `PR-06/09` → `PR-07` → `PR-14` → `PR-15`；关键路径为 `PR-00→02→03→05→06→07→14`。
3. **编译驱动**：所有 PR 按「类型→纯函数→接线→UI」四阶段；共享类型（`core/types.ts` 204 文件、`sessionEntriesCore.ts` 51 文件、`mcp/types.ts` 29 文件）只允许可选追加，禁止改必填与穷尽联合。
4. **契约**：CT-01..CT-25 全部落位；6 条拆分、1 条迁移、2 条条件/降级；需新增 PR-13/14/15。
5. **前置纠偏**：CT-12 默认模型仅 19.4.1、CT-15 能力 3/6、`build/ide` 不受 HEAD 管控、压缩设置注册点与 `fallbackChainCore`/`20440`/测试引用数口径需先修正，再启动 W0。
