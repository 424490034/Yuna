# 对齐修复接线证据

> 口径：`tasks.md` 勾选项必须能在此定位到「生产调用点」与「集成用例」。纯函数单测不计完成。

## Wave 0 · 门禁与测试基建

| 任务 | 生产调用点 | 测试 / 证据 |
| --- | --- | --- |
| W0.1 核心件接线检查 | `scripts/check-core-wiring.ts`；`package.json` `check:wiring` | `scripts/__tests__/check-core-wiring.test.ts`；当前 24 个内核未接线时退出码 1 |
| W0.2 集成测试夹具 | `src/main/utils/aiRuntime/testing/`（假 provider 流、假 DAP 适配器、假 SFTP、临时 git 仓库） | `testing/__tests__/*.test.ts`；假 DAP 走真实 `startDapSession`，假 provider 驱动真实 `executeAnthropicCompaction` |
| W0.3 状态口径门禁 | 本文档 + `tasks.md` 勾选项证据行 | 抽查任一勾选项可在本表定位 |

## Wave 1 · P0 与安全地基

| 任务 | 生产调用点 | 测试 / 证据 |
| --- | --- | --- |
| W1.1 条目结构化 | `contextEntries/types.ts`、`messageBlocks.ts`、`migration.ts`、`buildContext.ts`、`sendPathWiring.ts`、`ompEntries.ts` | `contextEntries/__tests__/structuredEntry.test.ts`（迁移往返 + 五类块投影） |
| W1.2 每 step 账本追加 | `contextEntries/stepLedger.ts` ← `ideChatService.ts`（`prepareStep` 注入登记 / `onStepFinish` 追加） | `contextEntries/__tests__/stepLedger.integration.test.ts`（真实 `streamText` 两步 + 工具调用） |
| W1.3 entry 路径（进行中） | `contextEntries/sendPathWiring.ts`（`buildStepRequestMessages`）← `ideChatService.ts` `finalizeStepMessages` | `contextEntries/__tests__/entryParity.test.ts`；默认仍 legacy，待实机验证后切换 |
| W1.5 脱敏双模式 | `core/secrets/obfuscatorCore.ts`、`placeholderKeyCore.ts` ← `ideChatService.ts` 出站；`chatStreamAdapter.ts` 入站 | `core/secrets/__tests__/*.test.ts`、`core/__tests__/chatStreamAdapter.transform.test.ts` |
| W1.6 脱敏出口 | `memdir.ts`、`chatRpc.ts`（md/json/Office）、`logger.ts`、`debugBundleCore.ts` | `memdir.test.ts`、`anonymizeDocMessages.test.ts`、`utils/__tests__/logger.redaction.test.ts` |
| W1.4 原生压缩契约 | `nativeCompaction/anthropicCompactionClientCore.ts` ← `nativeCompactionArbitration.ts` | `nativeCompaction/__tests__/anthropicCompactionClientCore.test.ts`；`testing/__tests__/fakeProviderStream.test.ts`（429 退避后成功） |
| W1.7 DAP 生命周期 | `ide/dap/dapHost.ts`（`failAll`、启动失败清理、`dispose`）；`main.ts` 退出序调 `dapSessionManager.terminateAll()` | `ide/dap/__tests__/dapHost.test.ts`；`testing/__tests__/fakeDapAdapter.test.ts`（stdio/socket 真实帧） |

## Wave 2 · 运行时门与计量

| 任务 | 生产调用点 | 测试 / 证据 |
| --- | --- | --- |
| W2.1 暂停全链路 | `core/pause/pauseBoundary.ts` ← `ide/chat/ideChatService.ts`、`ide/chat/advisorRunner.ts`、`ide/team/ideTeamOrchestrator.ts` | `ide/chat/__tests__/advisorRunner.pause.test.ts`；暂停期间 provider 调用为 0 |
| W2.2 暂停入口 | `builtinSlashCommands.ts`（/pause /resume）、`chatRpc.ts`（持有者 + `agent_pause_state`）、`yunaAppWindow.ts`（销毁释放） | `__tests__/chatPauseRpc.test.ts` |
| W2.3 模型目录优先 | `tokenizerCatalog.ts` `MODEL_CATALOG`、`resolveFamilyWithSource` | `__tests__/tokenizerCatalog.test.ts` |
| W2.4 词表分发 | `scripts/after-pack.cjs`、`tokenizerTableCore.ts`（resources 优先） | `__tests__/tokenizerTableDistribution.test.ts` |
| W2.5 计量同源 | `ideChatService.ts` 压缩门/计量共用 `tokenContext`；`chatRpc.ts` `/context` 同源 | 同一 history 同刻度 |
| W2.6 输出预算 | `outputBudgetWiring.ts`（锚点/能力位）、`ideChatService.ts` usage 回流 | `__tests__/outputBudgetWiring.test.ts` |
| W2.7 count_tokens | `ideChatService.ts` 端点注入 + 临界复核；请求含 system/tools | `__tests__/anthropicCountTokensRequest.test.ts` |
| W2.8 /context 归因 | `contextAttributionStore.ts`（轮内快照）、`chatRpc.ts` 分解输出 | `__tests__/contextAttributionStore.test.ts` |
| W2.9 steer 收口 | 删除 `streamingSteer/` 死模块；生产队列 accepted/deferred | `__tests__/ideAsyncJobsSteer.test.ts` |
| W3.1~W3.8 | 见 `tasks.md` 勾选项证据行 | 见对应 `__tests__` |
| W6.8 生态/钩子 | `ide/ecosystem/ecosystemDiscoveryService.ts` ← `ecosystemRpc.ts`（`/ide/ecosystem/rpc`）+ 设置页「生态」；`ide/hooks/hooksService.ts` + `toolHooksCore.ts` ← `ideChatService.ts`（工具集出口包装、轮次收尾） | `ecosystem/__tests__/ecosystemDiscovery.test.ts`；`hooks/__tests__/*`（含真实子进程 `hooksRunner.integration.test.ts`） |
| W5.5 子代理冷恢复 | `ide/chat/subagentInitStore.ts` ← `ideChatService.ts`（创建/终态写 init）；`subagentReviveService.ts` ← `resumeSubagentFromInit` ← `chatRpc.ts` `restoreSubagentsFromDisk` | `__tests__/subagentInitCore.test.ts`、`__tests__/subagentReviveService.test.ts` |
| W6.7 鉴权/视觉 | `core/authRetryPolicyCore.ts` ← `mcp/McpClientRuntime.ts`、`aiAudio/gptAudio.ts`；视觉守卫 `core/visionGuardCore.ts` ← `core/nativeRequestBody.ts` | `core/__tests__/authRetryPolicyCore.test.ts`、`core/nativeRequestBody.test.ts` |
| W6.1 方言内联工具 | `core/dialect/{decoder,leakGuard,streamTransformCore}.ts` ← `ideChatService.ts`（`supportsTools=false` 注入目录 + `wrapModelWithInlineTools` 主轮/子代理） | `core/dialect/__tests__/dialect.test.ts`、`dialectStream.integration.test.ts`（真实 `streamText` 两步工具循环） |
| W5.8 会话生命周期 | `ide/chat/btwTurnService.ts` + `sideTurnCore.ts` ← `chatRpc.ts` `/btw` → `agent_ui_hint`；`sessionJsonlCore.appendEntries`（体积基线重试）+ `writeGuardCore.ts`；`session/autoResetCore.ts` ← `ideChatService.ts` 轮末建议 | `__tests__/btwTurn.test.ts`、`session/__tests__/sessionWriteGuardWiring.test.ts`、`__tests__/writeGuardCore.test.ts` |
| W7.1 矩阵回填 | docs/omp1期/27-对照审计-逐项矩阵.md（按整改后复核重写） | 57 项统计：等价 2 / 对齐 47 / 对齐超出 2 / 部分 6；未接线与缺失 0 |
