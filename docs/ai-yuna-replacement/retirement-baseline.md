# 旧 AI 体系退役 import 图基线

> 覆盖范围：design 8.2 必保项 + 8.3 降级冻结项。
> 扫描范围：`src/**/*.{ts,tsx}`，统计 import / export-from / require / 动态 import 引用。

## 保留项

| id | paths | 引用文件数 | allowZeroRefs | 状态 |
| --- | --- | ---: | --- | --- |
| agents/edge/types.ts | src/main/utils/aiRuntime/agents/edge/types.ts | 8 | 否 | ok |
| agents/shared/promptFragments.ts | src/main/utils/aiRuntime/agents/shared/promptFragments.ts | 2 | 否 | ok |
| channels | src/main/utils/nodeServer/server/channels | 60 | 否 | ok |
| codeCli | src/main/utils/aiRuntime/codeCli<br>src/main/utils/nodeServer/server/ai/codeCli | 72 | 否 | ok |
| core | src/main/utils/aiRuntime/core/session<br>src/main/utils/aiRuntime/core/sessionManager.ts<br>src/main/utils/aiRuntime/core/tools<br>src/main/utils/aiRuntime/core/types<br>src/main/utils/aiRuntime/core/chatStreamAdapter.ts<br>src/main/utils/aiRuntime/core/memory<br>src/main/utils/aiRuntime/skills | 192 | 否 | ok |
| core/agentLifecycle.ts | src/main/utils/aiRuntime/core/agentLifecycle.ts | 6 | 否 | ok |
| core/promptAssembler.ts | src/main/utils/aiRuntime/core/promptAssembler.ts | 1 | 否 | ok |
| core/stream/types.ts | src/main/utils/aiRuntime/core/stream/types.ts | 23 | 是 | ok |
| core/tools/toolExecutor.ts | src/main/utils/aiRuntime/core/tools/toolExecutor.ts | 1 | 否 | ok |
| desktop | src/main/utils/aiRuntime/agents/desktop/desktopTools.ts<br>src/main/utils/nodeServer/server/desktop/ai/classify.ts<br>src/main/utils/nodeServer/server/desktop/ai/organize.ts<br>src/main/utils/nodeServer/server/desktop/ai/wallpaperSuggest.ts<br>src/main/utils/nodeServer/server/desktop/ai/skills.ts | 4 | 否 | ok |
| edge/ai 非聊天路由 | src/main/utils/nodeServer/server/edge/ai/intent.ts<br>src/main/utils/nodeServer/server/edge/ai/bookmarkMeta.ts | 1 | 否 | ok |
| edgeIpc | src/main/utils/aiRuntime/agents/edge/edgeIpc | 5 | 否 | ok |
| edgePlaywright | src/main/utils/aiRuntime/agents/edge/edgePlaywright/cssCompressor.ts<br>src/main/utils/aiRuntime/agents/edge/edgePlaywright/edgePlaywrightService.ts<br>src/main/utils/aiRuntime/agents/edge/edgePlaywright/edgePlaywrightWire.ts<br>src/main/utils/aiRuntime/agents/edge/edgePlaywright/edgePreload.ts<br>src/main/utils/aiRuntime/agents/edge/edgePlaywright/edgePrepareStep.ts<br>src/main/utils/aiRuntime/agents/edge/edgePlaywright/edgeSession.ts<br>src/main/utils/aiRuntime/agents/edge/edgePlaywright/edgeViewCDPTarget.ts<br>src/main/utils/aiRuntime/agents/edge/edgePlaywright/edgeViewDebugger.ts<br>src/main/utils/aiRuntime/agents/edge/edgePlaywright/edgeViewEmulator.ts<br>src/main/utils/aiRuntime/agents/edge/edgePlaywright/edgeViewFrameInspector.ts<br>src/main/utils/aiRuntime/agents/edge/edgePlaywright/edgeViewGroup.ts<br>src/main/utils/aiRuntime/agents/edge/edgePlaywright/edgeViewGroupService.ts<br>src/main/utils/aiRuntime/agents/edge/edgePlaywright/edgeViewInspector.ts<br>src/main/utils/aiRuntime/agents/edge/edgePlaywright/edgeViewRegistry.ts<br>src/main/utils/aiRuntime/agents/edge/edgePlaywright/electronDebuggerTransport.ts<br>src/main/utils/aiRuntime/agents/edge/edgePlaywright/frameIdRewrite.ts<br>src/main/utils/aiRuntime/agents/edge/edgePlaywright/networkFilter.ts<br>src/main/utils/aiRuntime/agents/edge/edgePlaywright/playwrightTab.ts<br>src/main/utils/aiRuntime/agents/edge/edgePlaywright/types.ts | 38 | 是 | ok |
| gateway | src/main/utils/aiRuntime/gateway | 54 | 否 | ok |
| mcp | src/main/utils/aiRuntime/mcp | 94 | 否 | ok |
| nodeServer/ai/sessions.ts | src/main/utils/nodeServer/server/ai/sessions.ts | 2 | 否 | ok |
| nodeServer/router/terminal/sessions.ts | src/main/utils/nodeServer/router/terminal/sessions.ts | 2 | 否 | ok |
| observability | src/main/utils/aiRuntime/observability | 45 | 否 | ok |
| runtimes/dsh | src/main/utils/aiRuntime/runtimes/dsh | 13 | 是 | ok |
| subagents | src/main/utils/aiRuntime/agents/subagents/SubagentRegistry.ts<br>src/main/utils/aiRuntime/agents/subagents/subagentTurn.ts<br>src/main/utils/aiRuntime/agents/subagents/subagentTurnSetup.ts<br>src/main/utils/aiRuntime/agents/subagents/subagentPersistence.ts<br>src/main/utils/aiRuntime/agents/subagents/subagentPrompt.ts<br>src/main/utils/aiRuntime/agents/subagents/subagentToolInjector.ts<br>src/main/utils/aiRuntime/agents/subagents/callerToolResolver.ts<br>src/main/utils/aiRuntime/agents/subagents/builtinOverride.ts<br>src/main/utils/aiRuntime/agents/subagents/builtinRegistry.ts<br>src/main/utils/aiRuntime/agents/subagents/types.ts | 37 | 否 | ok |
| wallpaper | src/main/utils/aiRuntime/agents/wallpaper/wallpaperTools.ts<br>src/main/utils/ai/tools/wallpaper<br>src/main/utils/nodeServer/server/wallpaper/ai/keywords.ts<br>src/main/utils/nodeServer/server/wallpaper/ai/recommend.ts<br>src/main/utils/nodeServer/server/wallpaper/ai/styleMatch.ts<br>src/main/utils/nodeServer/server/wallpaper/ai/skills.ts | 10 | 否 | ok |

## 违规清单

无。

## 已退役（G2 旧域 Agent + Edge 旧流执行链）

| 对象 | 处置 |
| --- | --- |
| `aiRuntime/agents/{App,Desktop,Edge,Terminal,Wallpaper}AiAgent.ts` | 已删除；旧域 Agent 聊天装配层退场 |
| `aiRuntime/agents/{createFeatureAgent,featureAgentModelResolution}.ts` | 已删除；配置化装配与模型解析退场 |
| `aiRuntime/agents/shared/{featureAgent,featureChatParams}.ts` | 已删除；`promptFragments` 保留 |
| `aiRuntime/agents/terminal/types.ts` | 已删除；随 `FeatureChatParams` 退场 |
| `aiRuntime/core/stream/context/{EdgeChatContextProvider,edgeSteerContinuation}.ts` | 已删除；`core/stream` 主体（StreamManager/main.ts）保留至 G3b |
| `nodeServer/server/ai/{unifiedStreamChat,unifiedStreamApproval}.ts` 与 `ai/shared/{streamChat,sseIntegrityStrip}.ts` | 已删除；旧统一流入口与共享 SSE 装配退场 |
| `nodeServer/router/ai/stream.ts` 与 `AIStreamOpen/Abort/Approval` 枚举 | 已删除；渲染层无消费者 |
| `nodeServer/server/edge/ai/{streamChat,streamInspect,skills,sessions,messages}.ts` | 已删除；Edge 旧对话/会话/技能/消息路由退场，仅保留 `intent`/`bookmarkMeta` |
| `renderer/apis/aiRuntime/edge.ts` | 已删除；旧 V2 分支 hook 无消费者 |
| `agents/edge/types.ts` | 保留 `EdgeChatSseEvent`/`filterSkillsByFeature`/`EdgeIntentResult`/`BookmarkMetaResult` 等；删除 `FeatureChatParams`/`EdgeChatParams` |

### G3b 剩余引用

`StreamManager.ts`、`main.ts`、`core/tools`、`ChatContextProvider.ts`/`dispatch.ts`（当前 Provider 注册为空）留待 G3b；`chatStreamAdapter.withIdleTimeout`、`agents/shared/{fileUtils,singleton}`、`agents/{app,desktop,terminal,wallpaper}/*Prompt` 等已零引用，本批未扩大删除。

## 结论

可作为 G1-G4 删除前基线（覆盖 design 8.2 + 8.3）：全部保留项存在，且除允许零引用项外均有源码引用。
