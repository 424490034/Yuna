# R3-06 跨轨冲突矩阵与合并顺序（只读）

> 范围：第十一期 11 条并行轨道（W0/01..11）实施前的文件/符号冲突分析与合并编排。
> 输入：[67-第十一期并行搬运计划](../../67-第十一期并行搬运计划.md)、[66-第十一期OMP同步清单](../../66-第十一期OMP同步清单.md)、`phase11-01..11-*.md`、`phase11-deep-01..11-*.md`。
> 下游：`D:\code\me\yuan-platform`（Electron + React/TS，分支 `vite`）。
> 约束：只读；不运行 build；除本文件外不写仓库文件。统计基于当前工作树，排除 `.worktree/**`、`dist-electron/**`、`node_modules/**`、`build/**`。

---

## 1. 背景

- 第十一期为 `19.2.1 → 19.4.0/19.4.1` 的 OMP 同步搬运，11 条轨道共享多处主聊天内核与会话/压缩基础设施。
- 真实冲突集中在 **自研 TS 内核**（`ideChatService`、`chatContextCore`、`contextEntries`、压缩阈值），而非随包 worker；worker 升级（W0）本身是独立前置。
- 本文件目标：给出无冲突的**文件所有权**、**冲突矩阵**、**拓扑合并顺序**与 **PR 拆分**，并标出必须由单一 PR 认领的同文件多轨事项。

---

## 2. 文件所有权（own 文件清单与目标落点）

> 路径前缀默认 `src/main/utils/aiRuntime/`；`renderer` 指 `src/renderer/packages/ide/src/features/yuna/`。

| 轨道 | Own 文件 / 目标落点 |
|---|---|
| **W0**（09 主导，02/10 配合） | `build/ide-tool-poc/package.json`、`build/ide-tool-poc/bun.lock`、`src/main/utils/ai/tools/ide/proxy/ide-tool-catalog.json`、`scripts/lib/worker-staging-core.ts:5`、`scripts/natives-matrix.mjs`、`scripts/bundle-ide-tool.mjs`、`ide/chat/commit/piNativesVcs.ts:45`（REPAIR_HINT） |
| **01 agent-core** | `ide/chat/restoreInterruptedTurnCore.ts`、`ide/chat/retryRecoveryCore.ts`、`ide/session/subSessionLifecycleCore.ts`、`ide/chat/turnCheckpointStore.ts`、`core/llmErrorClassifyCore.ts`、`ide/session/providerRefusalCore.ts`、`ide/chat/autoRetryGateCore.ts`、`core/fallbackChainCore.ts`、`core/streamErrorFlags.ts`、`core/llmTransportCore.ts`、`core/nativeLanguageModel.ts`、`ide/chat/ideToolCallLoopGuard.ts`、`ide/chat/ideToolLoadModeCore.ts`、`ide/chat/asyncYieldQueue.ts`、`ideChatQueue.ts`、`ide/session/contextNotesCore.ts`，以及共享接线文件 `ide/chat/ideChatService.ts` |
| **02 tools** | `build/ide-tool-poc/package.json`（配合）、`ide-tool-catalog.json`（重生成）、`ide/chat/writeGuardCore.ts`、`ide/chat/ideConflictUriCore.ts`、`workerAsyncJobRegistry.ts`、`ide/chat/ideProcUrlCore.ts`、`asyncJobManagerCore.ts`、`renderer/utils/agentChatSegments.ts`、`ide/settings/defaultSettingsCatalogCore.ts`（images/tools 项） |
| **03 ext-mcp** | `mcp/host/remoteHttp.ts`、`mcp/host/peers.ts`、`mcp/host/protocol.ts`、`mcp/host/store.ts`、`mcp/host/endpoint.ts`、`mcp/dataPlane/hostDataPlane.ts`、`mcp/elicitation.ts`（新）、`mcp/McpService.ts`、`mcp/McpClientRuntime.ts`、`mcp/mcpOAuth*`、`mcp/mcpSessionToolView*`、`mcp/mcpResultSummaryCore.ts`、`ide/plugins/*`、`prompt/skills.ts`、`skillCollision.ts`、nodeServer 路由；接线 `ideChatService`（`closeSession` grants） |
| **04 provider** | `core/modelCompactionThresholdCore.ts`（690K 实归 07）、`aiHelper/ai/provider/omp/{oauthFlow,oauthPkce,deviceCode}.ts`、`omp/discovery.ts`、`omp/index.ts`、`discoveredModelMetadataCore.ts`（schema 归 06）、`ide/chat/modelResolveCore.ts`、`modelContextWindowCore.ts`、`ide/settings/defaultSettingsCatalogCore.ts`（`compaction.summaryMaxTokens`/`handoffTimeoutSeconds`）、`ide/chat/compactionBudgetCore.ts`、`compactionGuardCore.ts` |
| **05 ai** | `core/nativeResponsesSseParser.ts`、`core/nativeResponsesLanguageModel.ts`、`core/nativeSseParser.ts`、`core/nativeLanguageModel.ts`、`core/reasoningTiming.ts`、`ide/chat/contextEntries/messageBlocks.ts`、`core/usageObserver.ts`、`core/types.ts`（usage 字段）、`core/llmErrorClassifyCore.ts`、`core/streamErrorFlags.ts`、`core/streamErrorHandler.ts`、`core/chatStreamAdapter.ts`、`core/streamCollector.ts`、`core/accountPoolPolicy.ts`、`core/emptyCompletionRetryCore.ts` |
| **06 catalog** | `core/providerIdentityKeyCore.ts`（新）、`core/providerPresetRegistry.ts`（新）、`core/thinkingLadderCore.ts`（新）、`core/reasoningConstants.ts`、`aiHelper/ai/provider/discoveredModelMetadataCore.ts`、`core/serviceTierRequestCore.ts`、`core/types.ts`（ModelCapabilities）、`modelCapabilities.ts`、`renderer/types/codeCli.ts`、`renderer/types/ipcTypes.ts`、`aiHelper/ai/provider/{config,extensions}.ts`、`ModelPickerOptionsPanel` |
| **07 agent-memory** | `ide/chat/ideChatService.ts`（`generateHistorySummary`/`extendHistorySummary`/snapcompact）、`ide/chat/summaryWindowBudgetCore.ts`（新）、`ide/chat/modelCompactionThresholdCore.ts`、`ide/chat/compactionAbortCore.ts`、`nativeCompaction/*`、`ide/chat/contextEntries/types.ts`、`ide/chat/sessionEntriesCore.ts`、`ide/chat/buildContext.ts`、`ide/chat/chatContextCore.ts`、`ide/chat/snapcompactReaderViewCore.ts`、`ide/memory/*`、`core/memory/*` |
| **08 infra** | `sqlite3/sqliteSchemaCore.ts`（新）、`sqlite3/knexSchemaInit.ts`（新）、`ide/stats/statsSingletonCore.ts`（新）、`toolApprovalMergeCore.ts`、`usageJournalCore.ts`、`costDashboardTypes.ts`、`liveVersionThrottle.ts`、`ide/collab/relayRetryCore.ts`（新）、`relayClientCore.ts`、`core/retryAfterCore.ts`、`ai/infra/{retry,retry-enhanced,backoff}.ts` |
| **09 peripheral** | `build/ide/package.json`、`build/ide/bun.lock`、`build/ide/vendor/*`、`scripts/natives-matrix.mjs`、`scripts/bundle-ide-tool.mjs`、`scripts/verify-worker-staging.ts`、`ide/chat/commit/piNativesVcs.ts`、`ide/browser/v2/protocol.ts` |
| **10 delivery** | `scripts/bundle-ide-tool.mjs`、`scripts/natives-matrix.mjs`、`piNativesVcs.ts:45`、`build/ide-tool-poc/package.json`、`scripts/run-*`/`magicEdit` 版本断言、`ide/lsp/lspServerProcess.ts`（P0-13）、`docs/**` |
| **11 rust** | Rust crates（`omp-diff`/`omp-xfs` 等，仓外/独立）、PATH 注入脚本、**新建** `ide/chat/commit/piNativesDiff.ts`/`nativeFs/piNativesFs.ts`、nodeServer 路由（diff/token/grep/glob）、`openclaw/{grep,glob}/tool.ts`、renderer diff/tokenizer 调用面 |

---

## 3. 冲突矩阵（轨道 × 文件）

> 图例：**S** = 共享且必须由单一 PR/轨道独占认领（独占写权）；**Z** = 同区域/同符号，需串行或先落核心再重基；`·` = 无交集。

| 热点文件 | W0 | 01 | 02 | 03 | 04 | 05 | 06 | 07 | 08 | 09 | 10 | 11 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| `ide/chat/ideChatService.ts` | · | **S** | · | Z | · | · | · | Z | · | · | · | · |
| `ide/chat/chatContextCore.ts` | · | Z | · | · | · | · | · | **S** | · | · | · | · |
| `ide/chat/contextEntries/types.ts` | · | Z | · | · | · | · | · | **S** | · | · | · | · |
| `ide/settings/defaultSettingsCatalogCore.ts` | · | · | Z | · | **S** | · | Z | Z | · | · | · | · |
| `ide-tool-catalog.json` | **S** | · | Z | · | · | · | · | · | · | · | · | · |
| `scripts/bundle-ide-tool.mjs` | **S** | · | · | · | · | · | · | · | · | Z | Z | · |
| `scripts/natives-matrix.mjs` | **S** | · | · | · | · | · | · | · | · | Z | Z | · |
| `ide/chat/commit/piNativesVcs.ts` | Z | · | · | · | · | · | · | · | · | **S** | Z | Z |
| `mcp/host/{remoteHttp,peers}.ts` | · | · | · | **S** | · | · | · | · | · | · | · | · |
| `mcp/dataPlane/hostDataPlane.ts` + `mcpSessionToolView*` | · | · | · | **S** | · | · | · | · | · | · | · | · |
| `provider/omp/{oauthFlow,oauthPkce,deviceCode}.ts` | · | · | · | · | **S** | · | · | · | · | · | · | · |
| `omp/discovery.ts` + `discoveredModelMetadataCore.ts` | · | · | · | · | Z | · | **S** | · | · | · | · | · |
| `core/modelCompactionThresholdCore.ts` | · | · | · | · | Z | · | · | **S** | · | · | · | · |
| `ide/chat/ideToolCallLoopGuard.ts` | · | **S** | · | · | · | · | · | Z | · | · | · | · |
| `nativeCompaction/*` | · | Z | · | · | · | · | · | **S** | · | · | · | · |
| `core/llmErrorClassifyCore.ts`（+`streamErrorFlags`/`llmTransportCore`） | · | **S** | · | · | Z | Z | · | · | Z | · | · | · |
| `core/types.ts` | · | · | · | · | · | Z | **S** | · | · | · | · | · |
| `renderer/utils/agentChatSegments.ts` | · | · | **S** | · | · | · | · | · | · | · | · | · |
| `renderer/types/codeCli.ts` + `ModelPickerOptionsPanel` | · | · | · | · | · | · | **S** | · | · | · | · | · |
| `sqlite3/*` | · | · | · | · | · | · | · | · | **S** | · | · | · |
| nodeServer router | · | · | Z | Z | · | · | · | · | · | · | · | Z |
| `openclaw/{grep,glob}/tool.ts` | · | · | · | · | · | · | · | · | · | · | · | **S** |

### 3.1 当前测试引用面（回归评估，直接 import 统计）

| 文件/符号 | 引用测试文件数 | 说明 |
|---|---|---|
| `ideChatService` | **42** | 全仓最高回归面；任何接线 PR 必须跑全量相关 Jest |
| `chatContextCore` | 12 | 含 `chatContextCoreLegacyCases` |
| `agentChatSegments` | 14 | 02 渲染改动回归面较大 |
| `piNativesVcs` | 10 | 原生加载/版本哨兵，升级必跑 |
| `contextEntries/types` | 1 | 类型面，但影响 5+ 个 `applyCompaction`/`buildContext` 测试 |
| `defaultSettingsCatalogCore` | 3 | 设置序列化往返 |
| `modelCompactionThresholdCore` | 3 | 690K 三轨交叉 |
| `llmErrorClassifyCore` | 4 | 错误分类多轨交叉 |
| `ideToolCallLoopGuard` | 1（14 断言） | 01/07 重叠 |
| `snapcompactReaderViewCore` | 2 | retained 视图 |
| `mcp/host/__tests__` | 16 个文件 | remoteHttp/peers 经 `link` 间接覆盖（8 处引用），无直接测试 |
| `provider/omp/__tests__` | 11 个文件 | OAuth 仅 `oauthFlow/oauthPkce/deviceCode` 各 1 文件 |

> 注：`remoteHttp.ts`/`peers.ts`/`hostDataPlane.ts` 无直接 import 测试，回归依赖 `remoteHost.test.ts`/`legacyHost.test.ts`/`modernHost.test.ts` 的间接链路，改动需补直接用例。

---

## 4. 推荐合并顺序（拓扑）

### 4.1 拓扑分层

```
W0（串行前置）
 └─> A 组（可并行）：08-infra | 01-core(纯核心) | 03-MCP传输卡01 | 02-renderer
        A 组完成后：
        ├─> 05-ai（依赖 01-core 的错误分类/流标记）
        ├─> 06-catalog-core（依赖 05 的 core/types.ts 落定）
        └─> 01-wiring（ideChatService P0-03/04/05 接线）
                 └─> 04-provider（OAuth/发现/设置注册；690K 延后）
                        └─> 07-agent-memory（折叠+690K+retainedPrompts）
                               └─> 03-wiring（ideChatService closeSession grants）
 B 组（native/交付，可并行于 A 的主干）：
 W0 -> 09-peripheral -> 10-delivery -> 11-rust
 02-tools 在 W0（catalog）后即可做 job slug/渲染/设置，与 A 主干并行
```

### 4.2 线性合并序列（推荐）

1. **W0** worker/ natives / catalog / staging 版本（串行）
2. **08-infra**（SQLite/stats/relay，文件独立）
3. **01-core**（`llmErrorClassifyCore`/`providerRefusalCore`/`autoRetryGateCore`/`fallbackChainCore`/`streamErrorFlags`/`ideToolCallLoopGuard` 纯核心）
4. **05-ai**（在 01 分类骨架上加 usage/thinking duration/onDiscardedAttempt/overflow）
5. **06-catalog-core**（provider 身份键/thinking 阶梯/元数据 schema）
6. **01-wiring**（`ideChatService` 恢复/重试/循环接线 + `restoreInterruptedTurnCore`/`subSessionLifecycle`）
7. **04-provider**（OAuth 安全、reasoning 发现、登录默认模型、`summaryMaxTokens` **注册**）
8. **07-agent-memory**（摘要分窗折叠、690K、retainedPrompts schema/持久化、压缩取消）
9. **03-ext-mcp**（MCP 传输/MRTR/mount/grants + `ideChatService.closeSession` 接线）
10. **02-tools**（job slug、edit notice/bash changes、images/tools 设置；catalog 已在 W0）
11. **09-peripheral**（native 单 addon 最终落地、browser relay）
12. **10-delivery**（版本单一来源、LSP 退出识别、文档）
13. **11-rust**（R1 diff → R2 tokenizer → R3 grep → R4 glob，新建 loader 文件）

### 4.3 必须串行 vs 可并行

| 关系 | 约束 |
|---|---|
| W0 → 全部 | worker/native/catalog 未定版前，02/09/10/11 不得动版本常量 |
| 01-core → 05 | `llmErrorClassifyCore`/`streamErrorFlags`/`llmTransportCore` 同文件 |
| 01-core → 01-wiring | 纯核心先落地，接线一次改完 |
| 01-wiring → 07 | 同一 `ideChatService`，且 01 的 signed-rejection 门控须先于压缩回退 |
| 04 → 07 | `defaultSettingsCatalogCore` 注册与 `modelCompactionThresholdCore` 消费 |
| 07 → 03-wiring | `ideChatService` 第三处接线 |
| 06 → 04 | `discoveredModelMetadataCore` schema 由 06 独占，04 只读消费 |
| 09 → 10 → 11 | native vendor → 版本单一来源（会改 `piNativesVcs`/脚本）→ Rust loader（应新建文件而非改 `piNativesVcs`） |
| 08 ∥ A 主干 | `sqlite3`/stats/relay 无共享文件 |
| 03-MCP传输卡 ∥ 01/05/06 | `mcp/host/*` 与 agent 主干无交集，可并行先行 |
| 02-renderer ∥ A 主干 | `agentChatSegments` 仅 02 独占 |

---

## 5. PR 拆分建议

> 共 **13 个 PR**（W0 + 11 轨 + 1 拆分）。每 PR 改动面/依赖/验收如下。

| PR | 轨道 | 改动面 | 依赖 | 验收 |
|---|---|---|---|---|
| PR-00 | W0 | 引擎 19.4.0、`bun.lock`、catalog 重生成、matrix/bundle 常量、staging 版本 | 无 | `natives-matrix --check`、`verify:worker-staging --version 19.4.0`、13 步冒烟、catalog bash 无 `cwd`/含 `notify` |
| PR-01 | 08-infra | `sqlite3/*`(新)、stats 并发/审批/credits、relay 退避、Retry-After | W0（无硬依赖） | 并发 init 单连接、BUSY 重试、`aiu_nano` NULL≠0、退避单定时器 |
| PR-02 | 01-core | 错误分类骨架、`RetriesExhausted`、`ideToolCallLoopGuard` 纯核心、恢复/检查点纯函数 | W0 | 签名拒绝矩阵、unresolved 漂移矩阵、检查点零漂移 |
| PR-03 | 05-ai | Responses/Codex usage、thinking duration、`onDiscardedAttempt`、overflow-by-code、模型级限流 | PR-02 | cacheRead/Write 非 0、块级 duration、丢弃尝试计费 |
| PR-04 | 06-catalog | `providerIdentityKeyCore`/`thinkingLadderCore`/`providerPresetRegistry`、元数据 schema、capabilities、UI 类型 | PR-03（`core/types.ts`） | 身份键解析、thinking 阶梯 clamp/routing、序列化往返 |
| PR-05 | 01-wiring | `ideChatService` P0-03/04/05 接线、`restoreInterruptedTurnCore`、`subSessionLifecycle`、`asyncYieldQueue`/`takeIdle` | PR-02、PR-03 | 42 个 `ideChatService` 相关 Jest、恢复不重放、子代理不重复 spawn |
| PR-06 | 04-provider | OAuth 恒定时间/取消/超时/signOut、reasoning 发现、登录默认模型、`summaryMaxTokens` 注册 | PR-05 | 22 条 OAuth/reasoning 用例、state 不匹配拒绝、默认模型采纳 |
| PR-07 | 07-agent-memory | 摘要分窗折叠、**690K**、retainedPrompts schema/持久化、split 取消、snapcompact 文本回退 | PR-05、PR-06 | 折叠覆盖所有窗、1M=690_000、retained 旧数据零漂移、兄弟取消 |
| PR-08 | 03-ext-mcp | GET SSE 保活、415/422、MRTR/elicitation、mount/unmount、`MCPToolGrant`、插件依赖、Skills | PR-07（`ideChatService.closeSession` 接线） | 假 rmcp 422 回退、MRTR 补答、grant 恢复、`--prod --ignore-scripts` |
| PR-09 | 02-tools | job slug 兼容、edit notice/checkoutNotice、bash access/changes、images/tools 设置 | PR-00、PR-06（settings 串行） | `proc://<slug>` + 旧 `bg_N`、明暗主题渲染、`limit>200` 通知 |
| PR-10 | 09-peripheral | native 单 addon 最终落地、junction/哨兵复验、browser relay `pastSessions`、SDK wire 登记 | PR-00 | 实机加载、`pi_natives.<tag>.node`、旧变体缺失预期、双主题会话切换 |
| PR-11 | 10-delivery | 版本单一来源、13 步冒烟/回滚、LSP tsserver 退出识别、文档脱敏 | PR-10 | `pnpm run build`、LSP reload→restart、`rules:check` |
| PR-12 | 11-rust | R1 diff → R2 tokenizer → R3 grep → R4 glob、`createRequire(.node)` 兜底、新建 loader | PR-00、PR-11（`piNativesVcs`/脚本定稿） | diff/token 金样全等、grep/glob 结果集对拍、缺导出 fail-loud |

**PR 间并行批**：`PR-01 ∥ PR-02 ∥ PR-04前置 ∥ PR-08传输卡 ∥ PR-09渲染`；`PR-10 ∥ PR-01..08`（native 线与业务线独立）。

---

## 6. 单 PR 认领项（同文件多轨，禁止拆分双改）

| 事项 | 涉及轨道 | 单一认领 PR | 说明 |
|---|---|---|---|
| `retainedPrompts` schema/投影 | 01 B-4/B-5、07 卡5、deep-05 | **PR-07** | 同一 PR 改 `contextEntries/types.ts` + `sessionEntriesCore.ts` + `buildContext.ts` + `snapcompactReaderViewCore.ts` + `chatContextCore.ts`；投影顺序：摘要 → retained → 笔记 → kept |
| `summaryMaxTokens` | 04 TC-04-03、07 卡1、deep-05 | **注册 PR-06 / 消费 PR-07**（字段名 `compaction.summaryMaxTokens` 冻结） | 设置注册与读取消费分 PR，但字段名/默认值必须先在 PR-06 冻结，PR-07 只消费 |
| 690K 封顶 | 04 TC-04-01、07 卡3、deep-05 | **PR-07** | `modelCompactionThresholdCore.ts` 纯核心 + 单测由 07 独占；04 仅负责 `/models` 预览文案 |
| 未解析工具连击 | 01 P0-05、07 卡2 | **PR-02（纯核心）+ PR-05（接线）** | `ideToolCallLoopGuard.ts` 与 `ideChatService` 轮末记录合并为一条线，07 不重复建卡 |
| `ideChatService` 三处接线 | 01、07、03 | **PR-05 → PR-07 → PR-08** | 恢复/重试/循环 → 摘要折叠/snapcompact → `closeSession` grants，严格串行 |
| native 版本常量 | W0、09、10、11 | **PR-00 独占改值**；PR-11 才做单一来源重构 | `bundle-ide-tool.mjs`/`natives-matrix.mjs`/`piNativesVcs.ts`/staging 一次改完 |
| native loader 扩展 | 09、11 | **PR-10 保留 `piNativesVcs`；PR-12 新建 `piNativesDiff.ts`/`piNativesFs.ts`** | 避免 Rust 轨改共用 `piNativesVcs` 触发 10 个测试文件回归 |
| 错误分类扩展 | 01、04、05、08 | **PR-02 定骨架；PR-03/06/01 各自 PR 追加** | `llmErrorClassifyCore` 只允许顺序追加，禁止并行重写 |
| nodeServer 路由 | 02、03、11 | 各自 PR 在 `router.ts` 末尾追加，禁止改既有 handler | 冲突仅在同一行插入，需重基 |
| `ide-tool-catalog.json` | W0、02 | **PR-00** | 02 只消费比对，不二次生成 |

---

## 7. 风险

1. **`ideChatService` 单点风险（最高）**：42 个测试文件引用，PR-05/07/08 串行且每次须全量相关 Jest；任一 PR 冲突会导致后续全体重基。
2. **`llmErrorClassifyCore` 四轨叠加**：01/04/05/08 都改，语义易互相覆盖（签名拒绝、overflow、限流、传输耗尽）；必须以 PR-02 的统一 `kind` 枚举为唯一契约。
3. **690K 双语义**：04 的「比例模型」与 07 的「封顶」并存，若阈值预览与计算分叉会导致「显示 690K、实际 850K」；由 PR-07 单一实现 + PR-06 预览只读。
4. **W0 版本偏斜**：19.4.1 未发布、darwin/arm64 leaf 缺口；W0 只能到 19.4.0，PR-10/12 的 native 依赖必须 fail-loud，禁止静默回退旧 leaf。
5. **`piNativesVcs` 共用 10 测试**：Rust 轨若直接扩展该文件会连带 native 版本哨兵回归；强制新建 loader。
6. **MCP 测试盲区**：`remoteHttp.ts`/`peers.ts`/`hostDataPlane.ts` 无直接单测，PR-08 必须先补直接用例再改传输层，否则 16 个 host 测试只覆盖间接链路。
7. **设置目录三轨**：`defaultSettingsCatalogCore.ts` 由 02/04/06 触及，PR-06 先落 `summaryMaxTokens`，PR-09/04 只追加，避免字段冲突。
8. **contextEntries 类型面**：虽仅 1 个直接 import，但影响 `applyCompaction`（5 文件）/`buildContext`（17 文件）/`sessionEntriesCore`（25 文件）；PR-07 必须跑这三组 Jest。
9. **验证缺口**：本轮只读、未跑 build/jest；上述回归面为静态统计，落地前以目标分支失败用例复现为准（尤其 01 重放、03 422 回退、07 折叠、11 grep/glob 对拍）。

---

## 8. 结论摘要

- **Top 冲突文件**：`ideChatService.ts`（01/07/03）、`llmErrorClassifyCore.ts`（01/04/05/08）、`defaultSettingsCatalogCore.ts`（02/04/06）、`piNativesVcs.ts`（W0/09/10/11）、`contextEntries/types.ts`+`chatContextCore.ts`（01/07）。
- **推荐顺序**：W0 → 08 → 01-core → 05 → 06-core → 01-wiring → 04 → 07 → 03 → 02 → 09 → 10 → 11。
- **必串行轨道**：W0→全部；01→05；01-wiring→07→03-wiring；04→07；09→10→11。
- **PR 数**：13 个（PR-00..PR-12）。
