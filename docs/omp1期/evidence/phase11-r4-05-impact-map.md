# R4-05 第十一期 P0/P1 影响面地图（只读）

> 性质：只读代理产出。未运行 build/test，未修改业务代码；仅写本 evidence 文件。
> 输入：[66-第十一期OMP同步清单](../66-第十一期OMP同步清单.md)、[67-第十一期并行搬运计划](../67-第十一期并行搬运计划.md)、[phase11-deep-01..11](./phase11-deep-01-w0-runbook.md)、[R3-06 冲突矩阵](./phase11-r3-06-conflict-merge-plan.md)。
> 下游基线：`D:\code\me\yuan-platform`（Electron + React/TS，分支 `vite`）。
> 口径：**必改**=P0 或已确认必须落地；**可选**=P1/P2、依赖未发版、或产品取舍未定；**无**=明确不移植/不适用。
> 路径前缀：主进程默认 `src/main/utils/`；渲染层默认 `src/renderer/packages/ide/src/features/yuna/`；共享类型默认 `src/shared/`。

---

## 1. 背景

- 66 号登记 13 项 P0（P0-02/P0-11 已降级/延后）与 10 条轨道 P1；67 号给出 11 worktree、W0→W1→W2 波次和 13 个 PR 的合并顺序。
- R3-06 已确认：真正冲突集中在自研 TS 内核（`ideChatService`、`chatContextCore`、`contextEntries`、压缩阈值），worker 升级是独立前置。
- 本文件把每个 P0/P1 映射到七类影响面：主进程源码、渲染层、类型契约、设置/i18n、RPC、持久化/schema、测试、文档，并标注必改/可选/无与改动面。
- 改动面计数：**源码+配置（去重）约 150 个文件**；**测试约 55 个文件**；**文档/证据约 15 个**；含测试与文档合计 **约 220 个文件**。新增文件约 30 个（多为纯核心与适配层）。

---

## 2. 影响面总表（P0）

| ID | 项 | 状态 | 主进程源码（精确落点） | 渲染层 / UI | 类型 / 设置 / RPC / 持久化 | 受影响测试 | 文件数 |
|---|---|---|---|---|---|---|---|
| P0-01 | worker 19.2.1→19.4.0 + catalog 重生成 | 必改·W0 前置 | `build/ide-tool-poc/package.json`、`bun.lock`、`src/main/utils/ai/tools/ide/proxy/ide-tool-catalog.json`、`scripts/lib/worker-staging-core.ts:5`、`scripts/natives-matrix.mjs`、`scripts/bundle-ide-tool.mjs`、`src/main/utils/aiRuntime/ide/chat/commit/piNativesVcs.ts:45` | 无 | 无设置/i18n；catalog 为工具 schema 契约 | `scripts/__tests__/worker-staging-core.test.ts`、`natives-matrix.test.ts`、`engineVersion.test.ts`、`fWorkerRelay.regression.test.ts` | 8 |
| P0-02 | native 单 x64 addon 打包/加载 | 无（仅 19.4.1 未发版，保留双变体） | `build/ide/package.json`、`build/ide/vendor/*`、`scripts/natives-matrix.mjs`、`scripts/bundle-ide-tool.mjs`、`piNativesVcs.ts` | 无 | 无；失败需 fail-loud | `piNativesVcs` 相关 10 文件、`natives-matrix.test.ts` | 0（本轮） |
| P0-03 | 恢复不重放已启动工具 / 子代理不重复 spawn | 必改 | `ide/chat/restoreInterruptedTurnCore.ts:17-30/205-234/279-316`、`ide/chat/turnCheckpointStore.ts:53-100`、`ide/chat/subAgentCore.ts:22-99/685-743`、`nodeServer/server/ideAsync/chatRpc.ts:2439-2487/11562`、`ide/chat/ideChatService.ts:21722/24630` | 聊天恢复提示为隐藏 `<system-notice>`，无独立 UI | 检查点 JSONL 增 `startedToolCallIds/lastToolStep`；`subAgentTasks` 复用；无 nodeServer 新路由 | `chat/__tests__/restoreInterruptedTurnCore.test.ts`、`subAgentCore.test.ts`、`ideAsync/__tests__/chatRpcResumeWiring.test.ts` + 新 `chatRpcInterruptedSubagentRestore.test.ts` | 6 |
| P0-04 | 签名内容拒绝短路 + 传输重试耗尽仍 fallback | 必改 | `core/llmErrorClassifyCore.ts:335-422`、`ide/session/providerRefusalCore.ts:22-219`、`ide/chat/autoRetryGateCore.ts:29-62`、`core/streamErrorFlags.ts:15-171`、`core/streamErrorHandler.ts:678-697`、`core/nativeLanguageModel.ts:199-317`、`core/llmTransportCore.ts:109-141`、`ide/chat/fallbackChainCore.ts:140-151`、`ideChatService.ts:21169-21281/27576-27920` | 无独立 UI；错误横幅沿用现有 `describeStreamError` 文案 | 新增 `isSignedContentRejection`、`TransportRetryDecision.reason='signed-content'`、`ProviderFailureKind`、`StreamErrorFlags`、`AutoRetryGateInput`；无持久化 | `core/__tests__/llmErrorClassifyCore.test.ts`、`streamErrorHandler.test.ts`、`streamErrorFlags.test.ts`、`fetchWithTransportRetry.test.ts`、`ide/session/__tests__/providerRefusalCore.test.ts`、`chat/__tests__/autoRetryGateCore.test.ts`、`fallbackChainCore.test.ts` + 新 `signedContentRejection.test.ts` | 10 |
| P0-05 | 未解析工具连击 + 参数漂移指纹 | 必改 | `ide/chat/ideToolCallLoopGuard.ts:11-192`、`ideChatService.ts:17762-17805/24073/25019-25204/26669-26725` | 重定向文案由 `renderLoopRedirect` 进入聊天流；无新 UI | 新增 `IdeToolCallLoopDetection.kind`、`IdeToolCallLoopTurnOptions`；无设置（默认豁免 `wait/vibe_wait` 可 env 覆盖） | `chat/__tests__/ideToolCallLoopGuard.test.ts` + 新 `ideToolCallLoopGuardUnresolved.test.ts`、`loopCleanseWiring.test.ts` | 3 |
| P0-06 | MCP legacy GET SSE 保活 + 415/422 回退 | 必改 | `mcp/host/remoteHttp.ts:311-326`、`mcp/host/peers.ts:661` | 无 UI | 无设置/持久化；`LEGACY_HTTP_STATUS` 扩 415/422；无新 RPC | `mcp/host/__tests__/remoteHost.test.ts`、`legacyHost.test.ts`、`modernHost.test.ts` + 新 `remoteHttpSseKeepalive.test.ts` | 2 |
| P0-07 | 默认压缩阈值 690K 封顶 | 必改 | `ide/chat/modelCompactionThresholdCore.ts:34-141` | `/models` 预览/上下文计量条（可选诊断位） | 新增常量 `DEFAULT_THRESHOLD_CEILING_TOKENS`、`capped?`；无持久化；调用方 `ideChatService.ts:22705/24176`、`yunaCompactionTriggers.ts:82` | `chat/__tests__/modelCompactionThresholdCore.test.ts`、`yunaCompactionTriggers.test.ts` | 4 |
| P0-08 | OAuth 安全与生命周期（state/取消/超时/signOut） | 必改（工程量最大） | 新建 `aiHelper/ai/provider/omp/secureCompare.ts`、`omp/callbackServer.ts`；改 `omp/oauthFlow.ts`、`omp/oauthPkce.ts`、`omp/deviceCode.ts`、`omp/types.ts`、`nodeServer/server/ai/ompProvider.ts`（`handleLogin/handleLogout`） | 登录/登出 UI：现有模型/Provider 登录面板（`ModelsSettingsPanel` 或 CodeCli 登录区）；需新增 canceled 态与 loading | 类型 `OmpCallbackResult/OmpSignOutHook/OmpSignOutResult`；`AiModelAccount` 路由复用；凭证存储（Electron safeStorage，deviceBound 标记）；i18n 新增登录取消/失败/登出提示键 | `aiHelper/ai/provider/omp/__tests__/oauthFlow.test.ts`、`oauthPkce.test.ts`、`deviceCode.test.ts`、`providerHooks.test.ts`、`credentialGate.test.ts` + 新 `callbackServer.test.ts`、`secureCompare.test.ts`、`ompSignOut.test.ts` | 11 |
| P0-09 | 压缩摘要分窗折叠 + 预算对齐 | 必改 | 新建 `ide/chat/summaryWindowBudgetCore.ts`；改 `ideChatService.ts:2496-2503/3167-3364/4062-4108/4634`、`compactionAbortCore.ts` | 压缩卡/摘要预览沿用现有 `agent.compaction.*`；无新页面 | 设置 `compaction.summaryMaxTokens`（与 04 协同）；`CompactionContextEntry`/`CompactionEntry` 可选 retained 字段由 P1 07 承接；JSONL 压缩条目 | `chat/__tests__/summaryWindowBudgetCore.test.ts`、`modelCompactionThresholdCore.test.ts`、`compactionAbortCore.test.ts`、`compactionPersistCore.test.ts`、`summaryCompletenessCore.test.ts` | 6 |
| P0-10 | provider 身份键 / thinking 阶梯 | 必改（映射层，不照搬枚举） | 新建 `core/providerIdentityKeyCore.ts`、`core/providerPresetRegistry.ts`、`core/thinkingLadderCore.ts`；改 `core/reasoningConstants.ts`、`aiHelper/ai/provider/discoveredModelMetadataCore.ts`、`core/serviceTierRequestCore.ts`、`core/types.ts`、`core/modelCapabilities.ts` | `ModelPickerOptionsPanel.tsx` 按模型可用档位渲染；`renderer/types/codeCli.ts`、`ipcTypes.ts` | 类型 `ThinkingLadderConfig/ProviderIdentityKey`；设置沿用 `agent.modelDelegationTiers`/thinking 全局档位，不新增必改设置；目录缓存可选字段；i18n `thinking.*` 扩展 xhigh/minimal 文案 | `core/__tests__/providerIdentityKeyCore.test.ts`、`thinkingLadderCore.test.ts`、`modelCapabilities.discovered.test.ts`、`serviceTierCore.test.ts`、`ModelPickerOptionsPanel` 相关测试 | 14 |
| P0-11 | 异步 job id `bg_N`→slug 兼容 | 可选（未发版，保持 `bg_` 兼容） | `ide/chat/workerAsyncJobRegistry.ts`、`ide/chat/ideProcUrlCore.ts`、`ide/chat/asyncJobManagerCore.ts` | 异步任务面板 `ideAsyncJobs` 行展示；无强制新 UI | 新增 `isValidAsyncJobId/classifyAsyncJobId`（宽进）；journal 原样 id；catalog 描述去除 `bg_N` | `workerAsyncJobRegistry.test.ts`、`ideProcUrlCore.test.ts`、`ideAsyncJobs.test.ts`、`asyncJobJournalCore.test.ts` | 4 |
| P0-12 | SQLite 幂等 schema + stats 并发 init | 必改 | 新建 `sqlite3/sqliteSchemaCore.ts`、`sqlite3/knexSchemaInit.ts`、`ide/stats/statsSingletonCore.ts`；改 `openclaw/utils/openclaw-auth-sqlite.ts`、stats 服务入口 | 无 | `schema_meta`/`PRAGMA user_version`；BUSY 重试；JSONL stats 无 schema 变更 | `sqlite3/__tests__/sqliteSchemaCore.test.ts`、`sqliteBusyRetry.test.ts`、`ide/stats/__tests__/statsStoreLock.test.ts`、`usageJournalStore.test.ts` | 7 |
| P0-13 | LSP tsserver 退出被误判「无诊断」 | 必改 | `ide/lsp/lspJsonRpcClient.ts`（解析 `window/logMessage` type=1）、`ide/lsp/lspServerProcess.ts`、`ide/lsp/lspServerReloadCore.ts`、`ide/lsp/lspSessionReloadOps.ts` | LSP 诊断结果/重启提示（现有诊断面板） | 无设置/持久化；无新 RPC | `ide/lsp/lspServerProcess.test.ts`、`lspServerReloadCore.test.ts`、`lspJsonRpcClient.test.ts`、`lspSessionDaemon.test.ts` | 4 |

---

## 3. 影响面总表（P1）

| ID | 项 | 状态 | 主进程源码 | 渲染层 / UI | 类型 / 设置 / RPC / 持久化 | 受影响测试 | 文件数 |
|---|---|---|---|---|---|---|---|
| 01-P1-a | 压缩回退可读性 / 跨 provider 切换先 handoff / 摘要重试归属 | 可选 | `ideChatService.ts`、`compactionMethodOrderCore.ts`、`compactionReplayCore.ts`、`nativeCompaction/*` | 压缩卡/错误提示 | 无新设置；压缩方法链顺序 | `compactionMethodOrderCore.test.ts`、`compactionReplayCore.test.ts`、`nativeCompactionArbitration.test.ts` | 5 |
| 01-P1-b | 空闲投递 1s 窗口 + `takeIdle` | 可选（默认关/灰度） | `ide/chat/asyncYieldQueue.ts`、`ideChatQueue.ts`、`ideChatService.ts`、`chatRpc.ts` | 无 | 设置开关（可选）；队列状态仅内存 | `asyncYieldQueue.test.ts`、`ideChatQueue.test.ts`、`async-job-delivery.test.ts` | 4 |
| 01-P1-c | 上下文笔记 journal 位置 | 可选 | `ide/session/contextNotesCore.ts`、`ideChatService.ts`、`buildContext.ts` | 笔记卡/上下文预览 | 持久化 journal 位置；无新设置 | `contextNotesToolRegistration.test.ts`、`chatContextCore.test.ts` | 3 |
| 01-P1-d | `/schedule` | 可选 | `prompt/slashCommands.ts`、`ideChatService.ts`、调度服务 | 命令面板/Slash 菜单 | i18n 命令描述；无持久化 | `builtinSlashCommands.test.ts`、`agentSlashCommands.test.ts` | 3 |
| 01-P1-e | `summaryMaxTokens` / `handoffTimeoutSeconds` 消费 | 必改（与 04/07 合并） | `prompt/compactionSettings.ts`、`handoffPipelineCore.ts`、`compactionGuardCore.ts`、`ideChatService.ts` | 设置卡/压缩配置 | 设置 id `compaction.summaryMaxTokens`、`compaction.handoffTimeoutSeconds`；i18n 新增 | `handoffPipelineCore.test.ts`、`compactionGuardCore.test.ts`、`defaultSettingsCatalogCore.test.ts` | 5 |
| 01-P1-f | 推理拒绝跨 resume 持久化 | 可选（依赖 P0-04） | `ide/session/providerRefusalCore.ts`、`turnCheckpointStore.ts`、`ideChatService.ts` | 无 | 检查点 JSONL 可选字段 | `providerRefusalCore.test.ts`、`turnCheckpointStore.test.ts`、`providerStopRecoveryCore.test.ts` | 3 |
| 01-P1-g | 失败尾连同合成 tool result 删除 | 可选（随 P0-03） | `restoreInterruptedTurnCore.ts`、`retryRecoveryCore.ts` | 无 | 检查点/失败轮持久化 | `restoreInterruptedTurnCore.test.ts`、`retryRecoveryCore.test.ts` | 2 |
| 02-P1-a | `write` 截断投影拒绝 / glob `limit` 钳 200 / hashline | 可选 | `ide/chat/writeGuardCore.ts`、`ide/chat/ideConflictUriCore.ts`、`ai/tools/openclaw/glob/tool.ts`、`ideNativeTools.ts` | 文件编辑/预览卡 | `globSchema` 上限；无持久化 | `writeGuardCore.test.ts`、`workspaceToolsCoreGlobWindow.test.ts`、`ideNativeTools.test.ts` | 4 |
| 02-P1-b | edit `notice` / `checkoutNotice` 渲染 | 可选 | `ideNativeTools.ts:1523`、`ideToolResultDetails.ts` | `utils/agentChatSegments.ts`、file_edit 卡片、样式 token | 新围栏 `yuna-edit-notice`；无持久化 | `agentChatSegments` 相关测试、`editDiffFenceReplay.test.ts` | 4 |
| 02-P1-c | bash `access` / `changes` 渲染 | 可选 | `ideNativeTools.ts:1548-1562`、`ideToolResultDetails.ts` | `agentChatSegments.ts`、file_edit 卡片 + access 徽标 | 新围栏 `yuna-bash-changes`；无持久化 | `agentChatSegments` 相关测试、`ideNativeTools.test.ts` | 3 |
| 02-P1-d | `timeout` / `tools.maxTimeout` / `notify` 设置面 | 可选 | `ide/settings/defaultSettingsCatalogCore.ts`、工具代理/设置消费 | 工具设置卡 | 新增 `tools.maxTimeout`（number，可选）、catalog 已含 `notify`；i18n 新增 | `defaultSettingsCatalogCore.test.ts`、`ideToolDefCache.test.ts` | 3 |
| 03-P1-a | MRTR / elicitation 闭环 | 必改（P1 高价值） | `mcp/host/protocol.ts`、`store.ts`、`endpoint.ts`、`errors.ts`、`dataPlane/types.ts`、`hostDataPlane.ts`、`hostDataPlaneResources.ts`、新建 `mcp/mcpElicitationBrokerCore.ts`、`mcpElicitationFormCore.ts` | 复用 ACP 表单弹窗；MCP 表单卡片 | `McpElicitRequest/Result/FieldSchema`；无持久化；表单需接 ACP 合并队列 | `mcp/host/__tests__/namingMrtr.test.ts`、`mcp/dataPlane/mcpMrtr.test.ts`、`mcpElicitationBroker.test.ts` | 10 |
| 03-P1-b | 运行时 mount/unmount + OAuth 会话所有权 | 可选（产品取舍） | `McpService.ts`、`McpClientRuntime.ts`、`mcpOAuthSessionCore.ts`、`oauth/stepUpChallengeCore.ts` | MCP 设置面板（现有列表/连接） | 新 RPC `mcp.mount/unmount/mountList/describe`；`McpServerConfig.oauth/origin`；不持久化 mount | `McpClientRuntime.*.test.ts`、`mcpSessionToolViewCore.test.ts`、新 `mcpMountService.test.ts` | 9 |
| 03-P1-c | 媒体 blob/resource_link + scoped 授权 entry/issuer | 可选 | `types.ts`、`hostDataPlane.ts:146-174`、`mcpResultSummaryCore.ts`、`McpToolAdapter.ts`、新建 `mcpMediaBlobCore.ts`、`mcpSessionToolViewTypes/State/CatalogCore.ts`、`ideChatService.ts:8121-8193` | 工具结果卡（媒体/资源链接）；无强制新 UI | `McpContentPart` audio/resource_link；`McpToolGrant{entry,issuer}`；会话 artifacts `.yuna/mcp-artifacts` | `mcpResultSummaryCore.test.ts`、`mcpSessionToolViewCore.test.ts`、`mcpSessionToolViewScopeCore.test.ts`、新 `mcpMediaBlob.test.ts` | 10 |
| 03-P1-d | 市场插件依赖安装 | 可选（需确认方案 A/B） | `ide/plugins/pluginInstall.ts:635-719`、新建 `pluginDependencyInstall.ts`、`pluginIntegrityCore` | 插件安装进度/确认弹窗 | pnpm `--prod --ignore-scripts`；digest 排除 `node_modules`；无 schema | `pluginInstallSources.test.ts`、`pluginIntegrityCore.test.ts`、`pluginIntegrityInstall.test.ts`、新 `pluginDependencyInstall.test.ts` | 5 |
| 04-P1-a | reasoning 梯度对象发现 | 可选 | `aiHelper/ai/provider/discoveredModelMetadataCore.ts`、`listModelsParse.ts`、`omp/discovery.ts` | 模型选择面板（只读展示） | `DiscoveredReasoningLadder`；目录缓存可选字段 | `discoveredModelMetadataCore` 相关测试、`discovery.test.ts`、`modelCapabilities.discovered.test.ts` | 4 |
| 04-P1-b | 登录后默认模型采纳 | 可选 | `nodeServer/server/ai/ompProvider.ts`、`modelFactory.ts`、`modelResolveCore.ts`、`modelContextWindowCore.ts`、新建 `omp/defaultModelCore.ts` | 模型选择器状态/登录反馈 | 会话级采纳不持久化；无新 RPC | `modelResolveCore.test.ts`、`modelFactoryGate.test.ts`、`registry.test.ts` | 5 |
| 04-P1-c | 限流按模型 / overflow 按错误码 | 可选（与 05 合并） | `core/llmErrorClassifyCore.ts`、`core/accountPoolPolicy.ts`、`core/accountPoolCore.ts`、`contextOverflowFallbackCore.ts` | 错误提示 | `RateLimitBlockScope.modelId`；无持久化 | `llmErrorClassifyCore.test.ts`、`accountPoolPolicy.test.ts`、`zeroAllowance429.test.ts`、`contextOverflowFallbackCore.test.ts` | 4 |
| 05-P1-a | Responses/Codex 缓存 usage | 可选 | `core/nativeResponsesSseParser.ts`、`nativeResponsesLanguageModel.ts`、`core/usageObserver.ts`、`core/types.ts` | 用量面板 | `AccumulatedUsage` 可选 `aiuNano` | `nativeResponsesSseParser.test.ts`、`nativeResponsesSseParserTransport.test.ts`、`usageEventClassCore.test.ts` | 4 |
| 05-P1-b | thinking duration（块级） | 可选 | `core/reasoningTiming.ts`、`ide/chat/contextEntries/messageBlocks.ts`、`chatStreamAdapter`/`nativeLanguageModel` | 思考块展示（可选） | `ThinkingContentBlock.duration`；随消息持久化 | `reasoningTiming.test.ts`、`chatStreamAdapter*.test.ts`、`thinkingPersistCore.test.ts` | 4 |
| 05-P1-c | `onDiscardedAttempt` 丢弃重试计费 | 可选 | `core/emptyCompletionRetryCore.ts`、`core/llmTransportCore.ts`、`core/usageObserver.ts` | 无 | 回调类型；用量累加；无持久化 | `emptyCompletionRetryCore.test.ts`、`emptyCompletionRetryModel.test.ts` | 3 |
| 05-P1-d | overflow 按错误码 / 模型级限流 | 可选（与 04 合并） | `core/llmErrorClassifyCore.ts`、`core/accountPoolPolicy.ts` | 错误提示 | `TransportRetryDecision.reason` 扩展 | `llmErrorClassifyCore.test.ts`、`accountPoolPolicy.test.ts` | 2 |
| 05-P1-e | tool 参数增量验证 | 可选 | `core/toolCallHistoryCore.ts`、`core/strictToolValidation.test.ts` 对应实现、工具代理 | 工具错误卡 | 无持久化 | `strictToolValidation.test.ts`、`toolArgumentsCore.test.ts` | 3 |
| 06-P1-a | 价格/context 长上下文分级、serviceTierCost | 可选 | `discoveredModelMetadataCore.ts`、`pricingCatalogCore.ts`、`serviceTierRequestCore.ts`、`costDashboard*` | 成本面板/模型价格 | `DiscoveredLongContextTier/ServiceTierCost`；`CostDashboardPricingRow` 可选；目录缓存 | `pricingCatalogCore.test.ts`、`pricingCatalogDiscovered.test.ts`、`costDashboardCost.test.ts`、`serviceTierCore.test.ts` | 8 |
| 06-P1-b | 能力标志族 | 可选 | `core/types.ts`、`core/modelCapabilities.ts`、新建 `core/capabilityFlagsCore.ts` | 模型能力标签（可选） | `ModelCapabilities` 可选字段；目录缓存 | `modelCapabilities.test.ts`、`modelCapabilities.discovered.test.ts`、新 `capabilityFlagsCore.test.ts` | 5 |
| 07-P1-a | split-turn 兄弟摘要取消 | 无（下游无 split-turn，禁止空实现） | 不新增 `runSummaryPair`；仅 `compactionAbortCore.ts` 折叠取消 | 无 | 无 | `compactionAbortCore.test.ts` | 0（仅随 P0-09） |
| 07-P1-b | snapcompact 文本回退保留用户原文 / retainedPrompts | 可选（retained 需先补 attribution） | 新建 `ide/chat/retainedPromptsCore.ts`；改 `contextEntries/types.ts`、`sessionEntriesCore.ts`、`applyCompaction.ts`、`buildContext.ts`、`chatContextCore.ts:2598-2721`、`snapcompactReaderViewCore.ts`、`ideChatService.ts:3932/4005/4191/4452` | snapcompact 卡片/文本旁注 | `retainedPrompts?: string[]`；`CompactionEntry` 可选；2MB 门禁；旧数据零漂移 | `snapcompactReaderViewCore.test.ts`、`chatContextCore.test.ts`、`snapcompactPersistCore.test.ts`、新 `retainedPromptsCore.test.ts` | 9 |
| 07-P1-c | 记忆回溯预览居中 / 原文保全 | 可选（架构不同） | `ide/memory/*`、`core/memory/*`、`mnemopiBackend.ts` | 记忆回溯预览卡 | 无 schema | `memoryExtractionCore.test.ts` 等 | 3 |
| 08-P1-a | stats 审批 + AI credits 数据面 | 可选 | `ide/stats/usageJournalCore.ts`、`usageJournalAggregate.ts`、`usageRollupStore.ts`、新建 `toolApprovalMergeCore.ts`、`costDashboardTypes.ts`/Core | `SettingsUsageLedgerCard.tsx`、`SettingsApprovalRecordsCard.tsx` | `aiuNano?: number`（NULL≠0）；JSONL 可选字段；无 SQLite | `usageJournalAggregate.test.ts`、`usageJournalCore.test.ts`、`costDashboardCore.test.ts`、新 `toolApprovalMergeCore.test.ts` | 8 |
| 08-P1-b | live 稳健性 / relay 退避 / Retry-After | 可选 | `liveVersionThrottle.ts`、`usageStatsPush.ts`、`statsQueryWorkerClient.ts`、新建 `ide/collab/relayRetryCore.ts`、`relayClientCore.ts`、`core/retryAfterCore.ts` | 状态/同步指示（可选） | 无 schema；退避参数 1s/30s ±25% | `relayClientCore.test.ts`、`retryAfterCore.test.ts`、`liveVersionThrottle` 相关、`usageStatsPush.test.ts` | 7 |
| 09-P1-a | browser relay `pastSessions`/`resume` | 可选（推荐方案 A：不移植，基于 Yuna thread store） | `ide/browser/v2/protocol.ts`、`resources/browser-relay/extension/**`、`panel/**` | 浏览器面板「历史会话」切换器 | 可选协议字段 `PanelPastSession/resume`；无持久化 | `browserRelay*` 相关测试 | 0（A）/5（B） |
| 09-P1-b | 新 native 能力接入 | 可选（依赖 19.4.1） | `piNativesVcs` 或新 loader、`openclaw` 审批/Shell/computer/thinking 适配层 | 审批/终端/computer 面板（可选） | `analyzeBashApproval/ShellDeadline/ShellAccess/TouchSession/MessageCounter/ThinkingReplay` | 新能力探测测试 | 4 |
| 09-P1-c | SDK wire 字段 | 无（仅登记，不接入） | 无 | 无 | 文档登记 `clear_context/aiu/noop/exited/signOutError` | 无 | 0 |
| 10-P1-a | 版本单一来源治理 | 必改（W0 后） | 新建 `scripts/lib/engine-version.mjs`；改 `bundle-ide-tool.mjs`、`natives-matrix.mjs`、`worker-staging-core.ts`、`verify-worker-staging.ts`、`piNativesVcs.ts:45` | 无 | 无设置/持久化；脚本契约 | `worker-staging-core.test.ts`、`natives-matrix.test.ts`、新 `engine-version.test.ts` | 7 |
| 10-P1-b | 13 步冒烟 / 回滚 / token-counting 文档 | 可选 | `scripts/smoke-13/*`、`scripts/run-*`、`docs/**` | 无 | 无 | `fWorkerRelay.regression.test.ts`、e2e fixtures | 5 |
| 11-R1 | Rust diff | 必改（D2 确认） | 新建 `ide/chat/commit/piNativesDiff.ts`；改 `changeLineDeltaCore.ts:9/45`、`selectiveAttributionCore.ts:9/103`；nodeServer handler/router | `acpToolDiff.ts`、`useFileOperations.ts`、`useAgentSidebarFilePreview.ts`、`DiffView.tsx`、`generated-files.ts`、`openclaw-file-activities.ts` | 新 POST `/ai/pi-natives/diff/*`；`DiffChange/DiffRun/PatchHunk`；回退开关 `YUNA_NATIVE_DIFF` | `piNativesDiff.test.ts`、`changeLineDeltaCore` 相关、`agentSnapshotRangeDiff.test.ts`、`formatUnifiedPatch` 单测 | 12 |
| 11-R2 | Rust tokenizer | 必改（D2 确认） | `gptTokenizerCounter.ts`、`tokenizerFacade.ts`、Gateway `messages.ts`、groupChat `orchestration.ts`；nodeServer countTokens | `tokenCounter.ts`（GroupChat） | `DiffEncodingName`；模型→编码映射；无持久化 | `gptTokenizerCounter.test.ts`、`tokenizerFacade.test.ts`、`tokenCounterCore.test.ts` | 6 |
| 11-R3 | Rust grep | 必改（D2 确认） | 新建 `nativeFs/piNativesFs.ts`；改 `ai/tools/openclaw/grep/tool.ts` | 可选 IDE 搜索面板（nodeServer） | 新 POST `NativeGrep`（可选）；`NativeGrepOptions/Result`；无持久化 | `openclaw/grep/__tests__`、`grepMixedTargetChain.test.ts` | 4 |
| 11-R4 | Rust glob | 必改（D2 确认） | `ai/tools/openclaw/glob/tool.ts`；`piNativesFs.ts` | 可选 IDE 搜索面板 | 新 POST `NativeGlob`（可选）；`NativeGlobOptions/Result`；无持久化 | `openclaw/glob/__tests__`、`workspaceToolsCoreGlobTimeout.test.ts`、`workspaceToolsCoreGlobWindow.test.ts` | 4 |
| 11-R0 | 原生加载兜底 | 必改（R1-R4 共用） | 新建 `piNativesDiff.ts`/`piNativesFs.ts` 内 `createRequire(.node)` + 能力探测 | 无 | 失败 fail-loud；回退 jsdiff/旧实现 | 加载失败/缺导出用例 | 2 |

> 说明：P0-02 与 09-P1-a/09-P1-c/07-P1-a 为「无」或「可选」，不计入必改文件数；上表文件数为该卡直接触及的主进程+渲染+类型+设置+RPC 文件，不含跨卡的共享接线文件（见 §5）。

---

## 4. 各轨道实施 checklist

### W0 / 10-delivery
- [ ] 改 `build/ide-tool-poc/package.json` 至 19.4.0，重生成 `bun.lock`
- [ ] `build/ide-tool-poc` 内 `bun dump-tools.ts`，覆盖 `ide-tool-catalog.json`
- [ ] 同步 `worker-staging-core.ts`、`natives-matrix.mjs`、`bundle-ide-tool.mjs`、`piNativesVcs.ts` 版本常量
- [ ] `natives-matrix --check` + `verify:worker-staging --version 19.4.0` + 13 步冒烟
- [ ] 新增 `scripts/lib/engine-version.mjs`，收敛版本真源
- [ ] LSP tsserver 退出解析（P0-13）与 reload→restart
- [ ] 文档：回滚演练、token-counting 方法论、未移植项登记

### 01-agent-core
- [ ] P0-03 检查点字段 + 恢复核心 + `subAgentCore` 纯函数
- [ ] P0-03 `chatRpc` 启动恢复：`restored-subagents` 隐藏通知、不自动 dispatch
- [ ] P0-04 核心：`llmErrorClassifyCore`/`providerRefusalCore`/`autoRetryGateCore`/`fallbackChainCore`/`streamErrorFlags`/`streamErrorHandler`/`nativeLanguageModel`/`llmTransportCore`
- [ ] P0-04 接线：`ideChatService` inline/outer gate + 溢出/回退短路
- [ ] P0-05 `ideToolCallLoopGuard` 纯核心（unresolved + 漂移指纹 + kind）
- [ ] P0-05 接线：逐 step 记录、unresolved 采集、默认豁免
- [ ] P1：B-12 失败尾裁剪 → B-11 推理拒绝持久化 → B-1/B-2/B-3 压缩回退 → B-5/B-6 笔记/空闲
- [ ] P1：`/schedule`、`summaryMaxTokens` 消费（与 04/07 串行）

### 02-tools
- [ ] W0 配合 catalog 比对（不二次生成）
- [ ] P0-11 保持 `bg_` 兼容；可选宽进 `isValidAsyncJobId/classifyAsyncJobId`
- [ ] edit `notice/checkoutNotice` 围栏 + `agentChatSegments` 解析
- [ ] bash `access/changes` 围栏 + file_edit 卡片/徽标
- [ ] `write` 截断投影、glob `limit` 钳 200、`tools.maxTimeout` 设置
- [ ] 明暗双主题实机：notice 非错误色、无重复卡、无文字粘连

### 03-ext-mcp
- [ ] P0-06 `remoteHttp` GET SSE 只丢监听器 + `peers` 415/422
- [ ] 先补 `remoteHttp/peers/hostDataPlane` 直接用例（当前仅间接覆盖）
- [ ] MRTR/elicitation：protocol/store/endpoint/errors + broker 与 ACP 合并队列
- [ ] mount/unmount/list/describe + OAuth 显式 scope
- [ ] 媒体 blob/resource_link + scoped grant entry/issuer
- [ ] 插件依赖安装（pnpm `--prod --ignore-scripts`，digest 排除 node_modules）

### 04-provider
- [ ] P0-08 `secureCompare` + `callbackServer` + `parseOmpCallbackInput`
- [ ] P0-08 `ompProvider.handleLogin` 分派 browser/device/paste；`handleLogout` signOut 失败仍移除
- [ ] P0-08 登录 UI canceled/timeout/loading + i18n
- [ ] 设置注册 `compaction.summaryMaxTokens`、`compaction.handoffTimeoutSeconds`（PR-06）
- [ ] reasoning 梯度发现 + 登录后默认模型采纳
- [ ] 限流按模型/overflow 按码（与 05 合并）

### 05-ai
- [ ] Responses/Codex 缓存 usage 归属（先锁 `AccumulatedUsage` 契约）
- [ ] 块级 thinking duration + 持久化读取
- [ ] `onDiscardedAttempt` + 丢弃计费
- [ ] overflow 按码、模型级限流
- [ ] tool 参数增量验证

### 06-catalog
- [ ] `providerIdentityKeyCore` + `providerPresetRegistry`
- [ ] `thinkingLadderCore` clamp/routing/map + 全局档位桥接
- [ ] `discoveredModelMetadataCore` 扩展（longContext/serviceTierCost/flags/thinking）
- [ ] `serviceTierCostMultiplierWithSource` + `capabilityFlagsCore`
- [ ] `ModelPickerOptionsPanel` 按可用档位渲染；明暗双主题核对

### 07-agent-memory
- [ ] P0-07 690K 纯核心 + 单测（与 04 预览同源）
- [ ] P0-09 `summaryWindowBudgetCore` + 首次/增量折叠接线
- [ ] retainedPrompts schema/投影（需先补 `attribution`）
- [ ] `compactionAbortCore` 折叠取消守卫
- [ ] split-turn 不新增空实现；记忆预览按产品取舍

### 08-infra
- [ ] `sqliteSchemaCore` + `knexSchemaInit`（幂等/零写快路径/BUSY 重试）
- [ ] `statsSingletonCore` 并发初始化
- [ ] `toolApprovalMergeCore` + `aiuNano` NULL≠0
- [ ] `liveVersionThrottle` maxWait/syncing 降频
- [ ] `RelayRetry` 1s→30s ±25% + `retryAfterCore` HTTP-date/body

### 09-peripheral
- [ ] W0 主导 19.4.0 vendor 升级；P0-02 单 addon 延后
- [ ] native 加载复验（junction/哨兵/清理宽限）
- [ ] browser relay 方案 A（不移植）或 B（协议+扩展+面板）
- [ ] 新 native 能力接入（等 19.4.1）
- [ ] SDK wire 仅登记

### 11-rust
- [ ] R0 loader：ESM loader → `createRequire(.node)` → fail-loud
- [ ] R1 diff：主进程 `changeLineDeltaCore`/`selectiveAttributionCore` 同步直调；渲染侧 `useUnifiedDiff` + 回退
- [ ] R2 tokenizer：`gptTokenizerCounter` 后端替换；渲染 3 处经 nodeServer
- [ ] R3 grep：`openclaw/grep/tool.ts` 直调，保留 `invertMatch` 旧分支
- [ ] R4 glob：路径/排序/limit/total 适配，`ignore/maxDepth` JS 后置
- [ ] 金样对拍：diff/token 全等；grep/glob 结果集一致；缺导出 fail-loud

---

## 5. 跨项共享文件（与 R3-06 对齐）

| 共享文件 | 涉及项 | 独占认领 | 冲突类型 | 说明 |
|---|---|---|---|---|
| `ide/chat/ideChatService.ts` | P0-03/04/05、P0-07/09、01-P1、03-P1-c、07-P1-b | PR-05→PR-07→PR-08 | **S** | 42 个测试文件引用，全仓最高热点；严格串行 |
| `core/llmErrorClassifyCore.ts` | P0-04、04-P1-c、05-P1-d、08-P1-b | PR-02 定骨架 | **S/Z** | 四轨叠加（签名拒绝/overflow/限流/传输耗尽），只允许顺序追加 |
| `ide/settings/defaultSettingsCatalogCore.ts` | 02-P1-d、04-P1-e、06-P1、P0-07/09 | PR-06 先注册 | **S** | 设置字段名/默认值先冻结；其余只追加 |
| `ide/chat/contextEntries/types.ts` + `chatContextCore.ts` | P0-03、P0-09、07-P1-b、01-P1-c | PR-07 | **S** | 投影顺序：摘要→retained→笔记→kept；类型面影响 5/17/25 组测试 |
| `ide/chat/modelCompactionThresholdCore.ts` | P0-07、04-P1-e、07-P1-b | PR-07 | **S** | 690K 与 summaryMaxTokens 同区；04 只读预览 |
| `ide/chat/commit/piNativesVcs.ts` | W0、09、10、11-R0 | PR-00 改值；PR-12 新建 loader | **S/Z** | 直接扩展会牵动 10 个测试文件；Rust 轨禁止改此文件 |
| `renderer/utils/agentChatSegments.ts` | 02-P1-b/c | PR-09 | **S** | 02 独占；14 个测试文件引用 |
| `mcp/host/{remoteHttp,peers}.ts` + `hostDataPlane.ts` | P0-06、03-P1-a/c | PR-08 | **S** | 当前无直接测试，需先补直接用例 |
| `mcp/mcpSessionToolView*` | 03-P1-b/c、ideChatService.closeSession | PR-08 | **S** | `closeSession` 返回值变化需产品确认 |
| `nodeServer/router/index.ts` + `consts/router.ts` | 03-P1-b、11-R1/R2/R3/R4 | 各 PR 末尾追加 | Z | 禁止改既有 handler；同区域插入需重基 |
| `scripts/natives-matrix.mjs` + `bundle-ide-tool.mjs` | W0、09、10、11-R0 | PR-00/PR-11 | **S** | 版本常量与 bundle 首尾相接；PR-11 才做单一来源 |
| `ide/lsp/lspServerProcess.ts` + `lspServerReloadCore.ts` | P0-13、10-P1-a | PR-11 | Z | 10-delivery 独占；与版本治理同批 |
| `openclaw/{grep,glob}/tool.ts` | 11-R3/R4、02-P1-a | PR-12 | **S** | Rust 轨独占；02 不改其实现 |
| `ide/chat/retainedPrompts*` / `snapcompactReaderViewCore.ts` | 07-P1-b、01-P1-c | PR-07 | **S** | retained 与笔记同改 `buildContext` |

---

## 6. 冲突与合并顺序

1. **W0 → 全部**：worker/native/catalog 未定版前，02/09/10/11 不得动版本常量。
2. **01-core → 05**：`llmErrorClassifyCore`/`streamErrorFlags`/`llmTransportCore` 同文件；01 先定 `kind` 契约。
3. **01-wiring → 07 → 03-wiring**：`ideChatService` 三处接线严格串行（恢复/重试/循环 → 摘要折叠/snapcompact → closeSession grants）。
4. **04 → 07**：`summaryMaxTokens` 注册先于消费；`modelCompactionThresholdCore` 由 07 独占。
5. **06 → 04**：`discoveredModelMetadataCore` schema 由 06 独占，04 只读消费。
6. **09 → 10 → 11**：native vendor → 版本单一来源 → Rust loader；Rust 轨新建 `piNativesDiff/Fs.ts`，不改 `piNativesVcs`。
7. **03-MCP 传输卡可并行先行**：`mcp/host/*` 与 agent 主干无交集；但 `closeSession` 接线需等 07 完成。
8. **02-renderer 可并行**：`agentChatSegments` 仅 02 独占；但 `ide-tool-catalog.json` 已由 W0 定稿，02 只消费。
9. **nodeServer 路由追加**：03/11 各自在 `router/index.ts` 末尾追加，避免改既有 handler。

推荐 PR 序列（R3-06）：`W0 → 08 → 01-core → 05 → 06-core → 01-wiring → 04 → 07 → 03 → 02 → 09 → 10 → 11`，共 13 个 PR（PR-00..PR-12）。

---

## 7. 风险

1. **`ideChatService` 单点风险（最高）**：42 个测试文件引用，PR-05/07/08 串行；任一冲突需后续全体重基。
2. **`llmErrorClassifyCore` 四轨叠加**：01/04/05/08 都改，语义易互相覆盖；必须以 PR-02 的统一 `kind` 为唯一契约。
3. **设置目录三轨**：`defaultSettingsCatalogCore.ts` 由 02/04/06 触及；`summaryMaxTokens` 字段名/默认值必须先冻结。
4. **`piNativesVcs` 共用 10 测试**：Rust 轨直接扩展会连带 native 版本哨兵回归；强制新建 loader。
5. **MCP 测试盲区**：`remoteHttp.ts`/`peers.ts`/`hostDataPlane.ts` 无直接单测；PR-08 必须先补直接用例。
6. **W0 版本偏斜**：19.4.1 未发布、darwin leaf 缺口；W0 只能到 19.4.0，PR-10/12 的 native 依赖必须 fail-loud。
7. **OAuth 自研**：只能移植安全语义，不能 cherry-pick；`access_denied` 必须同时校验 state，signOut 失败仍移除。
8. **P0-03 保守判定**：下游无 `tool_execution_start`，只能以「tool 块存在但 result 为空」近似「已开始」；通知文案需用「可能已执行」。
9. **P0-05 信号可用性**：若 AI SDK 对未知工具直接抛 `NoSuchToolError`，unresolved 连击可能无法形成；落地前必须写失败复现用例。
10. **retainedPrompts 硬阻塞**：`IdeChatHistoryItem` 缺 `attribution`，仅靠 `role==='user'` 会把异步结果/摘要回注误当用户原文；必须先补来源位。
11. **690K 双语义**：04 的「比例模型」与 07 的「封顶」并存；阈值预览与实际计算必须同源。
12. **Rust 同步→异步**：渲染侧 6 处当前同步；`DiffView`/统计在 `useMemo`/渲染路径，需 UI loading 重构，先做主进程 #8/#9。
13. **aiu NULL≠0**：聚合层任何 `?? 0` 会破坏口径；需在 `usageJournalAggregate`/`usageRollupCore`/`costDashboardCore` 三处统一。
14. **验证缺口**：本文件只读、未跑 build/jest；上述回归面为静态统计，落地前以目标分支失败用例复现为准。

---

## 8. 结论摘要

- **总改动文件数估算**：源码+配置约 **150**；测试约 **55**；文档/证据约 **15**；合计约 **220**（新增约 30）。
- **Top 共享文件**：`ideChatService.ts`、`llmErrorClassifyCore.ts`、`defaultSettingsCatalogCore.ts`、`contextEntries/types.ts`+`chatContextCore.ts`、`piNativesVcs.ts`、`agentChatSegments.ts`、`mcpSessionToolView*`、`nodeServer/router`。
- **必改主线**：P0-01/03/04/05/06/07/08/09/10/12/13 + P1 03-P1-a/10-P1-a + Rust R1-R4。
- **可选/延后**：P0-02（单 addon 未发版）、P0-11（slug 未发版）、browser relay 方案 A、SDK wire 仅登记、split-turn 无同构。
- **实施前提**：按 R3-06 顺序串行；先补 MCP/retained/OAuth 的失败用例，再动共享接线文件。
