# 旧 AI 体系退役 import 图基线

> 基线版本：2026-10-28 23:20（+08:00）
> 代码基线：`3a7fa89c` + 工作区未提交的 G1（`runtimes/claudeCode/**` 删除）与 G3a（Edge 旧工具层删除）
> 扫描范围：`src/**/*.{ts,tsx}`，统计 import / export-from / require / 动态 import 引用
> 统计口径：`refs` = 命中该路径的源码文件数（含测试）；`nonTest` = 其中非测试文件数；同一文件多次引用同一目标只计 1 次
> 维护说明：本文件与 `scripts/ai-retirement/importGraphCheck.ts` 生成的报告同结构，但本次为**人工校正版**。`scripts/ai-retirement/keepList.ts` 仅随并行 G3a 移除了 `edgePrepareStep.ts`，其余差异尚未同步；重跑生成器会覆盖本文件。P4-10 落地顺序应为：先按 `p4-retirement-plan.md` 修改 keepList，再重跑生成器，最后与本文件逐项 diff。

## 1. 保留项（P4-10 校验对象）

| id | paths | refs | nonTest | allowZeroRefs | 状态 |
| --- | --- | ---: | ---: | --- | --- |
| codeCli | `src/main/utils/aiRuntime/codeCli`<br>`src/main/utils/nodeServer/server/ai/codeCli` | 72 | 47 | 否 | 保留 |
| gateway | `src/main/utils/aiRuntime/gateway` | 53 | 38 | 否 | 保留 |
| observability | `src/main/utils/aiRuntime/observability`（含内嵌 `runtime/observability/**`） | 45 | 35 | 否 | 保留 |
| mcp | `src/main/utils/aiRuntime/mcp` | 92 | 55 | 否 | 保留 |
| channels | `src/main/utils/nodeServer/server/channels` | 60 | 36 | 否 | 保留 |
| core/session | `src/main/utils/aiRuntime/core/session` | 21 | 11 | 否 | 保留 |
| core/sessionManager.ts | `src/main/utils/aiRuntime/core/sessionManager.ts` | 9 | 3 | 否 | 保留 |
| core/types | `src/main/utils/aiRuntime/core/types` | 77 | 55 | 否 | 保留 |
| core/memory | `src/main/utils/aiRuntime/core/memory` | 8 | 8 | 否 | 保留 |
| skills | `src/main/utils/aiRuntime/skills` | 23 | 11 | 否 | 保留 |
| core/chatStreamAdapter.ts | `src/main/utils/aiRuntime/core/chatStreamAdapter.ts` | 7 | 3 | 否 | 保留（旧 core 聚合项已含，建议单列） |
| core/stream/types.ts | `src/main/utils/aiRuntime/core/stream/types.ts` | 23 | 13 | 是 | 保留（纯类型） |
| core/stream/finalMessageAccumulator.ts | `src/main/utils/aiRuntime/core/stream/finalMessageAccumulator.ts` | 2 | 2 | 否 | 保留（新增登记） |
| core/stream/StreamBuffer.ts | `src/main/utils/aiRuntime/core/stream/StreamBuffer.ts` | 3 | 3 | 否 | 保留（新增登记，`types.ts` 类型依赖） |
| core/stream/lifecycle/StreamLifecycle.ts | `src/main/utils/aiRuntime/core/stream/lifecycle/StreamLifecycle.ts` | 7 | 5 | 否 | 保留（新增登记，`types.ts` 类型依赖） |
| core/agentLifecycle.ts | `src/main/utils/aiRuntime/core/agentLifecycle.ts` | 6 | 5 | 否 | 保留（仅类型） |
| core/promptAssembler.ts | `src/main/utils/aiRuntime/core/promptAssembler.ts` | 1 | 1 | 否 | 保留（新增登记） |
| core/toolAdapter.ts | `src/main/utils/aiRuntime/core/toolAdapter.ts` | 16 | 15 | 否 | 保留（新增登记） |
| core/prepareRuntime.ts | `src/main/utils/aiRuntime/core/prepareRuntime.ts` | 5 | 5 | 否 | 保留（新增登记） |
| core/AiRuntimeCore.ts | `src/main/utils/aiRuntime/core/AiRuntimeCore.ts` | 19 | 17 | 否 | 保留（新增登记） |
| core/tools（保留子集） | 见下方说明 | 76 | 56 | 否 | 保留（需排除 4 个旧链路文件） |
| agents/edge/types.ts | `src/main/utils/aiRuntime/agents/edge/types.ts` | 8 | 5 | 否 | 保留（旧清单已含；`chatStreamAdapter` / `promptAssembler` / `subagentTurnSetup` 依赖） |
| edgeIpc | `src/main/utils/aiRuntime/agents/edge/edgeIpc` | 5 | 5 | 否 | 保留 |
| edgePlaywright 浏览器底座 | 18 文件，见下方清单 | 30 | 18 | 是 | 保留 |
| agents/edge/edgePlaywright/types.ts | `src/main/utils/aiRuntime/agents/edge/edgePlaywright/types.ts` | 18 | 11 | 否 | 保留 |
| agents/shared/baseTools.ts | `src/main/utils/aiRuntime/agents/shared/baseTools.ts` | 2 | 2 | 否 | 保留（新增登记） |
| agents/shared/promptFragments.ts | `src/main/utils/aiRuntime/agents/shared/promptFragments.ts` | 2 | 2 | 否 | 保留 |
| agents/terminal/terminalTools.ts | `src/main/utils/aiRuntime/agents/terminal/terminalTools.ts` | 3 | 1 | 否 | 保留（新增登记） |
| agents/wallpaper/wallpaperTools.ts | `src/main/utils/aiRuntime/agents/wallpaper/wallpaperTools.ts` | 4 | 4 | 否 | 保留 |
| agents/desktop/desktopTools.ts | `src/main/utils/aiRuntime/agents/desktop/desktopTools.ts` | 3 | 3 | 否 | 保留 |
| wallpaper 工具实现 | `src/main/utils/ai/tools/wallpaper` | 5 | 5 | 否 | 保留 |
| wallpaper 非聊天路由 | `src/main/utils/nodeServer/server/wallpaper/ai/{keywords,recommend,styleMatch,skills}.ts` | 1 | 1 | 否 | 保留 |
| desktop 非聊天路由 | `src/main/utils/nodeServer/server/desktop/ai/{classify,organize,wallpaperSuggest,skills}.ts` | 1 | 1 | 否 | 保留 |
| edge/ai 非聊天路由 | `src/main/utils/nodeServer/server/edge/ai/{intent,bookmarkMeta}.ts` | 1 | 1 | 否 | 保留 |
| subagents | `src/main/utils/aiRuntime/agents/subagents` 下 10 个运行文件 | 37 | 29 | 否 | 保留（Mastra 专属文件已不入列） |
| runtimes/dsh | `src/main/utils/aiRuntime/runtimes/dsh` | 13 | 10 | 是 | 保留（部分工具被 CodeCli / IDE 引用） |
| runtimes/types.ts | `src/main/utils/aiRuntime/runtimes/types.ts` | 2 | 2 | 否 | 保留（新增登记） |
| runtimes/registry.ts | `src/main/utils/aiRuntime/runtimes/registry.ts` | 1 | 1 | 否 | 保留（新增登记，见 §6 孤儿提醒） |
| runtimes/shared | `src/main/utils/aiRuntime/runtimes/shared` | 5 | 5 | 否 | 保留（新增登记） |
| scheduledTask store | `src/main/utils/nodeServer/store/ai/scheduledTask.ts` | 0 | 0 | 是 | 保留（新增登记，仅数据保留） |

### 1.1 core/tools 保留子集

保留：`index.ts`、`types.ts`、`ToolRegistry.ts`、`ToolPolicySnapshot.ts`、`ToolApprovalRegistry.ts`、`approvalSessionMemory.ts`、`approvalWaiter.ts`、`approvalPolicyStore.ts`、`isApprovalGated.ts`、`registerLegacyTools.ts`、`repairToolCall.ts`、`generateImageTool.ts`、`painting.ts`，以及 `builtins/**`、`mcp/**`、`meta/**`、`exposition/**`。

排除（P4-8 G3b 待删除）：`streamConsumer.ts`、`continueConversation.ts`、`approvalCompletionHandler.ts`、`toolExecutor.ts`。

> 注意：`core/tools/index.ts` 目前仍 `export` 上述 4 个旧链路文件，删除文件前必须先摘除 barrel 导出与 `getToolRegistry()` 调用链。

### 1.2 edgePlaywright 浏览器底座（G3a 后 18 文件）

`cssCompressor.ts`、`edgePlaywrightService.ts`、`edgePlaywrightWire.ts`、`edgePreload.ts`、`edgeSession.ts`、`edgeViewCDPTarget.ts`、`edgeViewDebugger.ts`、`edgeViewEmulator.ts`、`edgeViewFrameInspector.ts`、`edgeViewGroup.ts`、`edgeViewGroupService.ts`、`edgeViewInspector.ts`、`edgeViewRegistry.ts`、`electronDebuggerTransport.ts`、`frameIdRewrite.ts`、`networkFilter.ts`、`playwrightTab.ts`、`types.ts`。

> `edgePrepareStep.ts` 已随 G3a 删除，**不再属于底座**。

## 2. 错误保留项校正

| 原记录 | 现事实 | 处置 |
| --- | --- | --- |
| `aiRuntime/mastra/mastraInstance.ts` 作为冻结保留项 | 目录 `aiRuntime/mastra` 已不存在；`agents/subagents/mastra*` 4 文件亦不存在 | 改记为“已删除（G4）”，不得再作为保留项 |
| `core/stream/context/EdgeChatContextProvider.ts` 作为冻结保留项 | 文件不存在 | 改记为“已删除（G2）” |
| `core/stream/context/edgeSteerContinuation.ts` 作为冻结保留项 | 文件不存在 | 改记为“已删除（G2）” |
| `nodeServer/server/ai/sessions.ts` 作为保留项 | 文件仍存在，但渲染侧 `src/renderer/src/apis/ai/sessions.ts` 的 `useAISessions` **零消费者**；仅 `router/ai/basics.ts` 注册 + `sessionsGeneric.test.ts` 单测 | 从必保清单移除，改列“待删除候选（待确认）” |
| `nodeServer/router/terminal/sessions.ts` 作为保留项 | 文件仍存在；`TerminalAISessions*` 路由仅有注册与 `router/terminal/__tests__/sessions.test.ts`，渲染侧零消费者 | 从必保清单移除，改列“待删除候选（待确认）” |
| `core/tools/toolExecutor.ts` 作为保留项 | `refs=1 / nonTest=0`，仅自身单测引用 | 从必保清单移除，改列“待删除” |
| `core/tools` 整目录作为保留项 | 目录内含 4 个依赖 `core/stream` 执行链的旧文件 | 收窄为 §1.1 保留子集 |
| `edgePlaywright/edgePrepareStep.ts` 作为底座保留项 | G3a 已删除（工作区），并行改动已同步从 keepList 移除 | 已修正，保留作为变更记录 |
| `agents/{app,desktop,terminal,wallpaper}/*Prompt` 零引用 | 仍存在但 `refs=0` | 改列“待删除”（P4-8） |
| `agents/shared/{fileUtils,singleton}` 零引用 | 仍存在但 `refs=0` | 改列“待删除”（P4-8） |

## 3. 缺失 / 需单列项补录

| 条目 | 必须保留的原因 | refs |
| --- | --- | ---: |
| `core/chatStreamAdapter.ts` | 旧 core 聚合项已含，需单列；IDE 聊天与 `core/tools` 共用；`EdgeChatSseEvent` 转换入口 | 7 |
| `core/stream/finalMessageAccumulator.ts` | `chatStreamAdapter` 的终态累积类型/实现依赖 | 2 |
| `core/stream/StreamBuffer.ts` | `core/stream/types.ts` 的 `StreamExecution.buffer` 类型依赖 | 3 |
| `core/stream/lifecycle/StreamLifecycle.ts` | `core/stream/types.ts` 的 `ActiveStream.lifecycle` 类型依赖 | 7 |
| `runtimes/types.ts` | DSH 驱动与 registry 的抽象接口 | 2 |
| `runtimes/registry.ts` | 驱动注册表（见 §6 孤儿提醒） | 1 |
| `runtimes/shared` | DSH 驱动事件与用户输入类型 | 5 |
| `agents/edge/types.ts` | 旧清单已含；`chatStreamAdapter` / `promptAssembler` / `subagentTurnSetup` 依赖 `EdgeChatSseEvent`、`filterSkillsByFeature` | 8 |
| `agents/edge/edgePlaywright/types.ts` | 底座 18 文件共享类型 | 18 |
| `agents/shared/baseTools.ts` | `callerToolResolver` / `terminalTools` 的工具池基础 | 2 |
| `agents/terminal/terminalTools.ts` | `callerToolResolver` 的 terminal 工具池 | 3 |
| `nodeServer/store/ai/scheduledTask.ts` | 定时任务下线后的历史数据保留（不迁移、不删除） | 0 |
| `core/toolAdapter.ts`、`core/prepareRuntime.ts`、`core/AiRuntimeCore.ts` | 保留子集与 `subagents` / `gateway` / `translate` 的运行依赖 | 16 / 5 / 19 |

## 4. 已删除（截至写入时）

| 对象 | 依据 / 批次 |
| --- | --- |
| `aiRuntime/runtimes/claudeCode/**`（48 文件，含 23 单测） | G1，工作区未提交删除；`registerDrivers.ts` 已不再注册该 driver |
| `runtimes/claudeCode` 相关 `registerDrivers` 注册项 | 现仅注册 `DshRuntimeDriver` |
| `aiRuntime/agents/{App,Desktop,Edge,Terminal,Wallpaper}AiAgent.ts` | G2（`3a7fa89c`） |
| `agents/{createFeatureAgent,featureAgentModelResolution}.ts` | G2 |
| `agents/shared/{featureAgent,featureChatParams}.ts` | G2 |
| `agents/terminal/types.ts` | G2 |
| `core/stream/context/{EdgeChatContextProvider,edgeSteerContinuation}.ts` | G2 |
| `nodeServer/server/ai/{unifiedStreamChat,unifiedStreamApproval}.ts` | G2 |
| `nodeServer/server/ai/shared/{streamChat,sseIntegrityStrip}.ts` | G2（目录现为空） |
| `nodeServer/router/ai/stream.ts` 与 `AIStreamOpen/Abort/Approval` 枚举 | G2 |
| `nodeServer/server/edge/ai/{streamChat,streamInspect,skills,sessions,messages}.ts` | G2；仅保留 `intent` / `bookmarkMeta` |
| `renderer/apis/aiRuntime/edge.ts` | G2 |
| `aiRuntime/agentSession/**` 与 `featureAgent` 路由、`startAgentSessionRun` | `01d7417a` |
| 渠道 legacy 单轮链路（`ChannelSessionMapper`、`agentSessionRuntimeService`、线程模式分叉） | `3cb069a9` |
| `aiRuntime/mastra/**` 与 `agents/subagents/mastra*` 4 文件 | G4 |
| `edgePlaywright/tools/**`（10 工具 + `types.ts`）、`promptTemplates.ts`、`elementContext.ts`、`edgePrepareStep.ts` | G3a，工作区未提交删除 |
| `agents/edge/__tests__/edgeAgentBuildUserMessage.test.ts`、`edgePlaywright/tools/pageOpenTool.test.ts`、`elementContext.test.ts` | G3a，随工具层删除 |

## 5. 待删除

| 对象 | refs | nonTest | 说明 |
| --- | ---: | ---: | --- |
| `core/stream/StreamManager.ts` | 8 | 2 | G3b 执行链核心 |
| `core/stream/index.ts` | 5 | 4 | G3b 导出面 |
| `core/stream/context/{ChatContextProvider,dispatch}.ts` | 5 | 2 | G3b 接口本体 |
| `core/stream/listeners/{IpcWebContentsListener,TraceFlushListener}.ts` | 4 | 2 | 随 StreamManager 退场 |
| `core/stream/compactReplay.ts` | 3 | 2 | 随执行链退场 |
| `core/stream/KeyedMutex.ts` | 2 | 2 | 仅 StreamManager 与已删 `edgePlaywright/tools/index.ts` 使用 |
| `core/stream/AsyncQueue.ts` | 0 | 0 | 零引用 |
| `core/stream/chunkConverter.ts` | 0 | 0 | 零引用 |
| `core/tools/streamConsumer.ts` | 2 | 2 | 依赖 `core/stream/index` |
| `core/tools/continueConversation.ts` | 2 | 2 | 依赖 `core/stream/index` |
| `core/tools/approvalCompletionHandler.ts` | 3 | 2 | 依赖 `core/stream/index` |
| `core/tools/toolExecutor.ts` | 1 | 0 | 仅自身单测 |
| `agents/shared/fileUtils.ts` | 0 | 0 | 零引用 |
| `agents/shared/singleton.ts` | 0 | 0 | 零引用 |
| `agents/app/{appTools,appPrompt}.ts` | 0 | 0 | 零引用 |
| `agents/desktop/desktopPrompt.ts` | 0 | 0 | 零引用 |
| `agents/terminal/terminalPrompt.ts` | 0 | 0 | 零引用 |
| `agents/wallpaper/wallpaperPrompt.ts` | 0 | 0 | 零引用 |
| `agents/edge/topic.ts` | 0 | 0 | 零引用 |
| `nodeServer/server/ai/sessions.ts` | 2 | 1 | 渲染侧零消费者，待确认后删除 |
| `nodeServer/router/terminal/sessions.ts` | 2 | 1 | 渲染侧零消费者，待确认后删除 |

## 6. 待确认项（不计入 P4-10 必保）

| 对象 | 现象 | 建议 |
| --- | --- | --- |
| `runtimes/registerDrivers.ts` | `refs=0`；`registerRuntimeDrivers()` 无调用方 | 随 `agentSession` 退场后成为孤儿入口。需确认是否由后续 runtime 接线复用；否则删除 |
| `runtimes/registry.ts` | `refs=1`，仅被 `registerDrivers.ts` 引用 | 与上项同组处置 |
| `core/sessionNamingService.ts` | `refs=2`，仅 `ai/sessions.ts` 与 `router/terminal/sessions.ts` | 若会话路由删除则降为 0，需同步处置 |
| `core/stream/types.ts` 的传递依赖 | `types.ts` 以 `import type` 依赖 `StreamBuffer` / `StreamLifecycle` | G3b 若删除这两个文件，必须先把类型内联或裁剪，否则 typecheck 失败 |
| `core/tools/index.ts` barrel | 仍导出 4 个旧链路文件 | G3b 删除前先改 barrel，避免模块加载失败 |

## 7. 违规清单（相对重建后的清单）

无。除显式 `allowZeroRefs` 项（`core/stream/types.ts`、`edgePlaywright` 底座、`runtimes/dsh`、`scheduledTask store`）外，保留项均存在且有源码引用；待删除项均已在 §5 单列。

## 8. 结论

本基线可作为 P4-10 的对照基线，但**不能直接由现有 `keepList.ts` 生成**：现有清单缺 12 个必保留条目、包含 3 个应删除条目、并把 `core/tools` 整目录与两个会话路由列为保留。P4-10 应先按 `p4-retirement-plan.md` §2 同步 keepList，再重跑生成器并与本文件 diff；差异应为 0。
