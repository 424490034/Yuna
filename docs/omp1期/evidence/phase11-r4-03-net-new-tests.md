# 第十一期第四轮 R4-03：净新增 TDD 清单去重（只读）

> 性质：**只读**。未运行 pnpm / jest / tsc；除本文件外未写任何仓库文件。
> 下游：`D:\code\me\yuan-platform`（分支 `vite`）。
> 输入证据：`phase11-r3-01-tests-agent-core.md`、`phase11-r3-02-tests-compaction.md`、`phase11-r3-03-tests-mcp.md`、`phase11-r3-04-tests-provider-infra.md`（已合并 `phase11-deep-04~08` 的设计用例）；`phase11-r3-05-downstream-jest-baseline.md`。
> 目的：把设计 TDD 用例与现有 Jest 测试逐条比对，产出「净新增 / 需扩展」清单，标注测试设施缺口与实施顺序。

---

## 1. 背景

- 上游 `D:\code\oh-my-pi` 测试为 `bun:test`，下游强制 Jest（`jest@29.7` + `ts-jest`，`testEnvironment=./.erb/scripts/jest-custom-environment.cjs`，`setupFilesAfterEnv=src/renderer/setupTests.ts`）。
- 下游测试体量已非常大，`src/main/utils/aiRuntime` 下约 **2135** 个 `*.test.ts`（其中 `ide/chat/__tests__` 466、`core/__tests__` 172、`mcp/**` 96）；设计用例若直接全部落地会与既有文件严重重复。
- R3 证据给出的「现有 N 例」为早期静态计数，本轮核对发现多数已**显著增长**（如 `llmErrorClassifyCore` 52→59、`restoreInterruptedTurnCore` 18→22、`fallbackChainCore` 21→28、`modelCompactionThresholdCore` 现有 27 例 it）。因此本文以**当前文件实际 describe/it 结构**为准重新判定「已存在 / 需扩展 / 净新增」。

---

## 2. 现有测试索引方法

1. 目录盘点（本机 `rg` 不在 PATH，改用 PowerShell + 内置 glob）：
   - `Get-ChildItem -Recurse -Include *.test.ts` 统计各轨道测试文件数与路径；
   - `Get-Content | Select-String -Pattern "describe\(|it\(|test\("` 提取每个目标文件的 describe/it 名称与块数。
2. 目标目录：
   - Agent / 压缩：`src/main/utils/aiRuntime/ide/chat/__tests__`、`ide/session/__tests__`、`core/__tests__`、`src/main/utils/nodeServer/server/ideAsync/__tests__`；
   - MCP：`src/main/utils/aiRuntime/mcp/**/__tests__`（`host`、`dataPlane`、根 `__tests__`）；
   - Provider / Infra：`src/main/utils/aiHelper/ai/provider/{omp,}__tests__`、`src/main/utils/sqlite3/__tests__`、`aiRuntime/ide/{stats,collab,plugins}/__tests__`、`src/main/utils/ai/{errors,tools}`。
3. 符号级去重：对设计新增的能力做全仓 grep 确认是否已有实现/测试：
   - `retainedPrompts|summaryMaxTokens|signedContentRejection|transport_retry_exhausted|RetriesExhausted|summaryWindowBudget|thinkingLadderCore` → 仅 `core/nativeLanguageModel.ts:271` 命中一处 `transport_retry_exhausted` 字符串，其余**零命中**；
   - `isSqliteBusyError|initializeKnexSchema|sqliteFileIdentity|relayRetryCore|createAsyncSingleton|toolApprovalMergeCore` → 实现与测试均**不存在**；
   - `690_000|capped`（压缩阈值）→ 阈值测试中无 690K/capped 断言。
4. 判定口径：
   - **已存在**：现有文件已有同名或等价断言（不计入净新增）；
   - **需扩展**：现有文件存在，但缺少设计用例的断言/边界，直接在原文件加 `it`；
   - **净新增**：无对应文件或现有文件语义不匹配，需要新文件。

---

## 3. 去重结果表（按轨道）

| 轨道 | 已存在（覆盖，不再新建） | 需扩展（现有文件加用例） | 净新增（新文件） |
|---|---|---|---|
| A. Agent 核心（恢复/重试/签名拒绝/工具循环） | OAuth 无关；`oauthFlow` 的 2xx 缺 token 已覆盖；`chatStreamAdapter.loopGuard` 仅 thinking 循环（不合并）；`loopCleanseWiring` 实为 `/loop`+`/cleanse`（不合并） | 12 个文件，约 **33** 例 | **4** 文件 / **18** 例 |
| B. 压缩链（阈值/分窗/retained/取消） | 阈值档位/来源/覆盖解析、budget trim、摘要完整性与截断拒绝、oneshot 重试核心（`core/oneshotRetryCore`）已存在 | 4 个文件，约 **23** 例 | **4** 文件 / **35** 例 |
| C. MCP（传输/MRTR/mount/授权/媒体/插件依赖） | `remoteHost`（会话隔离/401）、`eraRecovery`（-32022/420 判定）、`link`（deadline/通知）、`mcpSessionToolViewCore`（15 例）、`mcpToolBridgeCore`（schema/重试 26 例）已存在 | 2 个文件，约 **10** 例 | **8** 文件 / **37** 例 |
| D. Provider / OAuth / Catalog / SQLite / Stats | `oauthFlow`（PKCE/device/2xx 缺 token）、`discoveredModelMetadataCore`（context/maxOutput/capabilities/pricing）、`retryAfterCore`（18 例）、`emptyCompletionRetryCore`（11 例）、`usageLimitKindCore`、`errors.contextOverflow`、`sqliteKnexCore`（keyset 分页）已存在 | 5 个文件，约 **13** 例 | **9** 文件 / **28** 例 |
| **合计** | — | **约 23 文件 / 79 例** | **25 文件 / 118 例** |

> 净新增口径：**新文件 25 个、新增用例约 197 条**（118 条落在新文件 + 79 条扩展进现有文件）。

### 3.1 A 轨明细（Agent 核心，来源 R3-01）

需扩展：
- `ide/chat/__tests__/restoreInterruptedTurnCore.test.ts`（现 22 块）+R3-1..5（5）
- `ide/chat/__tests__/subAgentCore.test.ts`（现 20 块）+R3-6..8（3）
- `ide/chat/__tests__/retryRecoveryCore.test.ts`（现 14 块）+R3-9..13（5）
- `nodeServer/server/ideAsync/__tests__/chatRpcResumeWiring.test.ts`（现 21 例）+D4-14（1）
- `core/__tests__/llmErrorClassifyCore.test.ts`（现 59 块）+R3-16..18（3）
- `ide/session/__tests__/providerRefusalCore.test.ts`（现 29 块）+R3-19..20（2）
- `ide/chat/__tests__/autoRetryGateCore.test.ts`（现 18 块）+R3-21（1）
- `ide/chat/__tests__/fallbackChainCore.test.ts`（现 28 块）+R3-22..23（2）
- `core/__tests__/streamErrorFlags.test.ts`（现 7 块）+R3-24..25（2）
- `core/__tests__/streamErrorHandler.test.ts`（55 例）+R3-26（1）
- `core/__tests__/fetchWithTransportRetry.test.ts`（现 10 块）+R3-27..28（2）
- `ide/chat/__tests__/ideToolCallLoopGuard.test.ts`（现 18 例）+R3-29..34（6）
合计 33 例。

净新增：
- `nodeServer/server/ideAsync/__tests__/chatRpcInterruptedSubagentRestore.test.ts`：D4-13 + R3-14..15（3）
- `core/__tests__/signedContentRejection.test.ts`：跨模块组合矩阵（isSignedContentRejection × decideTransportRetry × shouldAutoRetryTurn × shouldTriggerFallback）（3）
- `ide/chat/__tests__/ideToolCallLoopGuardUnresolved.test.ts`：unresolved 4 行表 + 漂移 4 行表（8，可并入上文件）
- `nodeServer/server/ideAsync/__tests__/ideToolCallLoopGuardWiring.test.ts`：逐 step 记录 / unresolved 采集 / 默认豁免 wait+vibe_wait / redirect 注入一次（4）

### 3.2 B 轨明细（压缩链，来源 R3-02）

需扩展：
- `ide/chat/__tests__/modelCompactionThresholdCore.test.ts`（现 27 例）+TC-01..09（9）
- `ide/chat/__tests__/chatContextCore.test.ts`（现 100 例）+TC-45..49/51/54（retained 集成，7）
- `ide/chat/__tests__/snapcompactReaderViewCore.test.ts`（现 9 例）+TC-53（读者视图双线，1）
- `ide/chat/__tests__/snapcompactPersistCore.test.ts`（现 12 例）+TC-52（载荷往返，1）
- `ide/chat/__tests__/compactionAbortCore.test.ts`（现 2 例）+TC-55..58（4；TC-59/60 split 条件落，暂不计）
合计 22–23 例（TC-59/60 视是否引入 split-turn）。

净新增：
- `ide/chat/__tests__/summaryWindowBudgetCore.test.ts`：TC-10..25（16）
- `ide/chat/__tests__/summaryFoldIntegration.test.ts`：TC-26..33（8）
- `ide/chat/__tests__/summaryOneshotRetry.test.ts`：TC-34..36（3，可与 `core/oneshotRetryCore` 互补）
- `ide/chat/__tests__/retainedPromptsCore.test.ts`：TC-37..44（8）

### 3.3 C 轨明细（MCP，来源 R3-03）

需扩展：
- `mcp/host/__tests__/remoteHost.test.ts`（现 3 例）+T3..T7 传输回退/透传（5）
- `ide/plugins/__tests__/pluginIntegrityInstall.test.ts`（现 6 例）/`pluginInstallSources.test.ts`（现 2 例）+P1..P5（5）

净新增：
- `mcp/host/__tests__/remoteHttpSseKeepalive.test.ts`：T1/T2/T8/T9（4）
- `mcp/dataPlane/__tests__/mcpMrtr.test.ts`：M1..M4/M7/M8（6）
- `mcp/host/__tests__/endpointMrtrCache.test.ts`：M13 缓存隔离（2）
- `mcp/__tests__/mcpElicitation.test.ts`：M5/M6/M9..M12（6）
- `mcp/__tests__/mcpMountService.test.ts`：A1..A9（9）
- `mcp/__tests__/mcpOAuthOwnership.test.ts`：A10/A11（2）
- `mcp/__tests__/mcpMediaBlob.test.ts`：G1..G5（5）
- `mcp/__tests__/mcpSessionToolGrants.test.ts`：G6..G8（3，或并入 `mcpSessionToolViewCore`）

### 3.4 D 轨明细（Provider/Infra，来源 R3-04）

需扩展：
- `aiHelper/ai/provider/__tests__/discoveredModelMetadataCore.test.ts`（现 20 例）+R1..R7 reasoning/thinking 解析（7）
- `core/__tests__/retryAfterCore.test.ts`（现 18 例）+T6 缺失的 HTTP-date/asctime/`retry-after-ms`/负值钳制（2）
- `core/__tests__/emptyCompletionRetryCore.test.ts`（现 11 例）+A3 `shouldReportDiscardedAttempt`（1）
- `core/__tests__/usageLimitKindCore.test.ts`（现 5 例）/`errors/__tests__/errors.contextOverflow.test.ts`（5 例）+A4 429/402 不误判 overflow、A5 模型级封锁（2）
- `ide/stats/__tests__/usageJournalCore.test.ts`+A1/A3 aiu 聚合 `null≠0`（1）
合计约 13 例。

净新增：
- `aiHelper/ai/provider/omp/__tests__/secureCompare.test.ts`：O1（1）
- `aiHelper/ai/provider/omp/__tests__/callbackServer.test.ts`：O2..O6/O10（6）
- `aiHelper/ai/provider/omp/__tests__/oauthSignOut.test.ts`：O7..O9（3）
- `aiHelper/ai/provider/omp/__tests__/defaultModel.test.ts`：D1..D5（5）
- `core/__tests__/thinkingLadderCore.test.ts`：R8..R12（5）
- `core/__tests__/relayRetryCore.test.ts`：T5 退避封顶/抖动/clear（1）
- `sqlite3/__tests__/sqliteSchemaGuard.test.ts`：S1..S5（幂等 schema + BUSY 家族 + file identity，5）
- `core/__tests__/asyncSingletonCore.test.ts`：T1（1）
- `core/__tests__/toolApprovalMergeCore.test.ts`：T2（1）

> 注意：`oauthFlow.test.ts` 已含「2xx 缺 access token 报错」，O11 属**已存在**，不计净新增。

---

## 4. 净新增文件清单（25 个 / 118 例）

| 轨道 | 新文件 | 用例数 | 备注 |
|---|---|---|---|
| A | `ideAsync/__tests__/chatRpcInterruptedSubagentRestore.test.ts` | 3 | 启动 hydrate 隐藏通知 + 只声明 continuing ids |
| A | `core/__tests__/signedContentRejection.test.ts` | 3 | 跨模块组合矩阵（P0-04 首个红灯） |
| A | `ide/chat/__tests__/ideToolCallLoopGuardUnresolved.test.ts` | 8 | 可并入 `ideToolCallLoopGuard` |
| A | `ideAsync/__tests__/ideToolCallLoopGuardWiring.test.ts` | 4 | 逐 step 接线 |
| B | `ide/chat/__tests__/summaryWindowBudgetCore.test.ts` | 16 | 输入/输出预算纯函数 |
| B | `ide/chat/__tests__/summaryFoldIntegration.test.ts` | 8 | 注入 completeImpl/countTokens |
| B | `ide/chat/__tests__/summaryOneshotRetry.test.ts` | 3 | 与 `core/oneshotRetryCore` 互补 |
| B | `ide/chat/__tests__/retainedPromptsCore.test.ts` | 8 | 依赖 `attribution` 加字段 |
| C | `mcp/host/__tests__/remoteHttpSseKeepalive.test.ts` | 4 | GET 保活/顺序续传 |
| C | `mcp/dataPlane/__tests__/mcpMrtr.test.ts` | 6 | roots/list 闭环 |
| C | `mcp/host/__tests__/endpointMrtrCache.test.ts` | 2 | capabilities 隔离缓存 |
| C | `mcp/__tests__/mcpElicitation.test.ts` | 6 | 表单 schema/取消语义 |
| C | `mcp/__tests__/mcpMountService.test.ts` | 9 | 运行时 mount |
| C | `mcp/__tests__/mcpOAuthOwnership.test.ts` | 2 | sessionOwned + 显式 scope |
| C | `mcp/__tests__/mcpMediaBlob.test.ts` | 5 | inline/落盘/resource_link |
| C | `mcp/__tests__/mcpSessionToolGrants.test.ts` | 3 | 会话/子代理授权 |
| D | `omp/__tests__/secureCompare.test.ts` | 1 | 恒定时比较 |
| D | `omp/__tests__/callbackServer.test.ts` | 6 | 127.0.0.1 + state + 端口回退 |
| D | `omp/__tests__/oauthSignOut.test.ts` | 3 | 失败仍删凭证 |
| D | `omp/__tests__/defaultModel.test.ts` | 5 | 登录后默认模型采纳 |
| D | `core/__tests__/thinkingLadderCore.test.ts` | 5 | effort clamp/routing |
| D | `core/__tests__/relayRetryCore.test.ts` | 1 | 指数退避 + 抖动 |
| D | `sqlite3/__tests__/sqliteSchemaGuard.test.ts` | 5 | 幂等 schema + BUSY 家族 |
| D | `core/__tests__/asyncSingletonCore.test.ts` | 1 | 并发惰性单例 |
| D | `core/__tests__/toolApprovalMergeCore.test.ts` | 1 | (sessionFile,toolCallId) 合并 |

---

## 5. 测试设施缺口

| 设施 | 用途 | 下游现状 | 需补/替代 |
|---|---|---|---|
| Mock native addon（`better-sqlite3`） | SQLite schema/BUSY 集成测试 | 原生模块；现有 `sqliteConnectionPragmas`/`knexModule` 仅浅测 | 用**真实 better-sqlite3 临时库**（`fs.mkdtemp`），不 mock 内存 shim；错误需同时断言 `code` 与 `errno`（Bun 261/517/773 对应） |
| 临时 git 仓库 | MCP/恢复/工具相关 | ✅ 已有 `aiRuntime/testing/tempGitRepo.ts`（`__tests__/tempGitRepo.test.ts`） | 直接复用，不重复造 |
| 假 MCP 服务器（HTTP/SSE + stdio） | 传输/MRTR/mount 测试 | ❌ 无共享 helper；`vendorServers.smoke` 走真实进程 | 新建 `FakeHost`/`FakeTunnel`（`node:http` 记录 POST 序列、SSE 帧、可断流）+ stdio fixture 子进程；**禁用 `Bun.serve`** |
| Fake Model / 脚本化流 | 恢复/重试/折叠 | ✅ 有 `testing/fakeProviderStream.ts`（SSE + `createScriptedFetch`）；❌ 无 AI SDK MockModel | 纯核心用注入 `completeImpl`/`countTokens`；会话级用 `createScriptedFetch` 或 nodeServer fake |
| Fake timers | oneshot 12s、abort、Retry-After、live sync | Jest `jest.useFakeTimers` 可用 | 需逐用例确认 `ts-jest`+modern fake timers 与 `setImmediate`/`Promise.withResolvers` 兼容；Bun `setSystemTime` 改 `jest.setSystemTime` |
| jsdom / node 环境 | 服务端测试 vs UI 测试 | 默认 `testEnvironment=jest-custom-environment`（含 URL/localhost） | 纯 Node 测试（OAuth callback、SQLite、MCP transport）文件头加 `@jest-environment node`；UI 表单（elicitation）走默认/jsdom |
| Provider OAuth 回调服务器 | callbackServer 6 例 | ❌ 无 provider 级实现/测试（仅 `mcp/oauth/callback.ts` 属 MCP） | 新建 `node:http` 服务器，绑定 `127.0.0.1`（禁 `localhost`），断言 state/超时/端口回退 |
| 表单宿主 fake | elicitation UI 语义 | 下游 ACP 表单链路独立 | 需 fake `declinableFormDialog` + 统一 `McpElicitFormRequest` 扁平结构 |
| Tokenizer 精确计数 | 分窗折叠断言 | 下游 `estimateTextTokens` 近似 | 折叠/预算用例必须**注入 `countTokens` mock**，不依赖近似值 |
| 认证/凭据存储 | signOut/deviceBound | Electron `safeStorage`/本地存储 | 不引入 SQLite 凭据库；`deviceBound` 落为本地存储标记 |

---

## 6. 实施顺序建议

1. **纯函数核心（零 I/O，先红后绿，收益最高）**
   - A：`llmErrorClassifyCore` 签名拒绝夹带文案、`streamErrorFlags` exhausted token、`autoRetryGateCore`、`fallbackChainCore`、`signedContentRejection`。
   - B：`modelCompactionThresholdCore` 690K/capped、`summaryWindowBudgetCore`、`retainedPromptsCore`。
   - D：`secureCompare`、`thinkingLadderCore`、`relayRetryCore`、`retryAfterCore` 补全、`discoveredModelMetadataCore` reasoning 解析、`sqliteSchemaGuard` 纯判定、`toolApprovalMergeCore`、`asyncSingletonCore`。
2. **注入依赖的集成分解（mock `completeImpl`/`countTokens`/`fetch`）**
   - B：`summaryFoldIntegration`、`summaryOneshotRetry`。
   - A：`restoreInterruptedTurnCore`/`retryRecoveryCore`/`subAgentCore` 扩展、`fetchWithTransportRetry` exhausted 标记。
   - D：`emptyCompletionRetryCore`/`usageLimitKindCore` 增量。
3. **接线 / host 测试（先扩接口再接线）**
   - A：`ideToolCallLoopGuard` 扩 `kind/unresolved/noop` 后，`ideToolCallLoopGuardWiring` + `chatRpcResumeWiring`/`chatRpcInterruptedSubagentRestore`。
   - C：`remoteHttpSseKeepalive`/`remoteHost`（传输）→ `mcpMrtr`/`endpointMrtrCache`（MRTR）→ `mcpMountService`/`mcpOAuthOwnership`。
   - D：`callbackServer`/`oauthSignOut`/`defaultModel`、`sqliteSchemaGuard` 集成、`liveVersionThrottle`。
4. **UI / 媒体 / 插件（最易脆弱，最后）**
   - C：`mcpElicitation`、`mcpMediaBlob`、`mcpSessionToolGrants`、`pluginDependencyInstall`（`file:` 本地依赖，禁联网）。
5. **收尾**：每条先在目标分支跑基线确认无既有红灯，再逐条加；`ideToolCallLoopGuardUnresolved` 视接口成本决定是否并入主文件；TC-59/60（split-turn）在未引入扇出前**不写死**。

---

## 7. 风险与注意

1. **计数漂移**：R3 证据的「现有 N 例」已过时，落地前以当前文件为准（本轮已按实际 it 块校正）。
2. **禁止直接搬上游**：`Bun.serve`/`bun:sqlite`/`Bun.spawnSync`/`Promise.withResolvers` 需改写为 Node/Jest 等价物；`@jest-environment node` 与服务端 fake 是前提。
3. **接口扩展前置**：`IdeToolCallLoopGuard`（`kind/unresolvedToolCallIds/noop`）、`IdeChatHistoryItem.attribution`、`CompactionContextEntry.retainedPrompts` 未加字段前，对应用例无法表达，须先改类型再测。
4. **首红选择**：P0-04 的 `fetchWithTransportRetry` exhausted 标记、P0-05 的 unknown-tool 事件形态探针，应作为第一批红灯，避免「字符串存在即以为已实现」。
5. **`ideToolCallLoopGuardUnresolved` 与 `summaryOneshotRetry` 可选合并**到既有主文件，减少文件碎片。
6. **未执行验证**：本文件只读，所有结论来自静态索引；落地时必须先跑目标目录 Jest 基线。
