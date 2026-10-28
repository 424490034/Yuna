# 旧 AI 体系退役 import 图基线

> 覆盖范围：design 8.2 必保项 + 8.3 降级冻结项。
> 扫描范围：`src/**/*.{ts,tsx}`，统计 import / export-from / require / 动态 import 引用。

## 保留项

| id | paths | 引用文件数 | allowZeroRefs | 状态 |
| --- | --- | ---: | --- | --- |
| channels | src/main/utils/nodeServer/server/channels | 36 | 否 | ok |
| codeCli | src/main/utils/aiRuntime/codeCli<br>src/main/utils/nodeServer/server/ai/codeCli | 72 | 否 | ok |
| core | src/main/utils/aiRuntime/core/session<br>src/main/utils/aiRuntime/core/sessionManager.ts<br>src/main/utils/aiRuntime/core/tools<br>src/main/utils/aiRuntime/core/types<br>src/main/utils/aiRuntime/core/chatStreamAdapter.ts<br>src/main/utils/aiRuntime/core/memory<br>src/main/utils/aiRuntime/skills | 182 | 否 | ok |
| core/agentLifecycle.ts | src/main/utils/aiRuntime/core/agentLifecycle.ts | 6 | 否 | ok |
| core/promptAssembler.ts | src/main/utils/aiRuntime/core/promptAssembler.ts | 2 | 否 | ok |
| core/stream/context/EdgeChatContextProvider.ts | src/main/utils/aiRuntime/core/stream/context/EdgeChatContextProvider.ts | 6 | 否 | ok |
| core/stream/context/edgeSteerContinuation.ts | src/main/utils/aiRuntime/core/stream/context/edgeSteerContinuation.ts | 3 | 否 | ok |
| core/stream/types.ts | src/main/utils/aiRuntime/core/stream/types.ts | 34 | 是 | ok |
| core/tools/toolExecutor.ts | src/main/utils/aiRuntime/core/tools/toolExecutor.ts | 4 | 否 | ok |
| desktop | src/main/utils/aiRuntime/agents/desktop/desktopTools.ts<br>src/main/utils/nodeServer/server/desktop/ai/classify.ts<br>src/main/utils/nodeServer/server/desktop/ai/organize.ts<br>src/main/utils/nodeServer/server/desktop/ai/wallpaperSuggest.ts<br>src/main/utils/nodeServer/server/desktop/ai/skills.ts | 6 | 否 | ok |
| edgeIpc | src/main/utils/aiRuntime/agents/edge/edgeIpc | 5 | 否 | ok |
| edgePlaywright | src/main/utils/aiRuntime/agents/edge/edgePlaywright/cssCompressor.ts<br>src/main/utils/aiRuntime/agents/edge/edgePlaywright/edgePlaywrightService.ts<br>src/main/utils/aiRuntime/agents/edge/edgePlaywright/edgePlaywrightWire.ts<br>src/main/utils/aiRuntime/agents/edge/edgePlaywright/edgePreload.ts<br>src/main/utils/aiRuntime/agents/edge/edgePlaywright/edgePrepareStep.ts<br>src/main/utils/aiRuntime/agents/edge/edgePlaywright/edgeSession.ts<br>src/main/utils/aiRuntime/agents/edge/edgePlaywright/edgeViewCDPTarget.ts<br>src/main/utils/aiRuntime/agents/edge/edgePlaywright/edgeViewDebugger.ts<br>src/main/utils/aiRuntime/agents/edge/edgePlaywright/edgeViewEmulator.ts<br>src/main/utils/aiRuntime/agents/edge/edgePlaywright/edgeViewFrameInspector.ts<br>src/main/utils/aiRuntime/agents/edge/edgePlaywright/edgeViewGroup.ts<br>src/main/utils/aiRuntime/agents/edge/edgePlaywright/edgeViewGroupService.ts<br>src/main/utils/aiRuntime/agents/edge/edgePlaywright/edgeViewInspector.ts<br>src/main/utils/aiRuntime/agents/edge/edgePlaywright/edgeViewRegistry.ts<br>src/main/utils/aiRuntime/agents/edge/edgePlaywright/electronDebuggerTransport.ts<br>src/main/utils/aiRuntime/agents/edge/edgePlaywright/frameIdRewrite.ts<br>src/main/utils/aiRuntime/agents/edge/edgePlaywright/networkFilter.ts<br>src/main/utils/aiRuntime/agents/edge/edgePlaywright/playwrightTab.ts<br>src/main/utils/aiRuntime/agents/edge/edgePlaywright/types.ts | 41 | 是 | ok |
| gateway | src/main/utils/aiRuntime/gateway | 47 | 否 | ok |
| mastra/mastraInstance.ts | src/main/utils/aiRuntime/mastra/mastraInstance.ts | 8 | 否 | ok |
| mcp | src/main/utils/aiRuntime/mcp | 85 | 否 | ok |
| nodeServer/ai/sessions.ts | src/main/utils/nodeServer/server/ai/sessions.ts | 1 | 否 | ok |
| nodeServer/ai/shared/streamChat.ts | src/main/utils/nodeServer/server/ai/shared/streamChat.ts | 5 | 否 | ok |
| nodeServer/router/terminal/sessions.ts | src/main/utils/nodeServer/router/terminal/sessions.ts | 1 | 否 | ok |
| observability | src/main/utils/aiRuntime/observability | 51 | 否 | ok |
| runtimes/dsh | src/main/utils/aiRuntime/runtimes/dsh | 13 | 是 | ok |
| subagents | src/main/utils/aiRuntime/agents/subagents/SubagentRegistry.ts<br>src/main/utils/aiRuntime/agents/subagents/subagentRunner.ts<br>src/main/utils/aiRuntime/agents/subagents/subagentPersistence.ts<br>src/main/utils/aiRuntime/agents/subagents/subagentPrompt.ts<br>src/main/utils/aiRuntime/agents/subagents/subagentToolInjector.ts<br>src/main/utils/aiRuntime/agents/subagents/callerToolResolver.ts<br>src/main/utils/aiRuntime/agents/subagents/builtinOverride.ts<br>src/main/utils/aiRuntime/agents/subagents/builtinRegistry.ts<br>src/main/utils/aiRuntime/agents/subagents/types.ts | 46 | 否 | ok |
| wallpaper | src/main/utils/aiRuntime/agents/wallpaper/wallpaperTools.ts<br>src/main/utils/ai/tools/wallpaper<br>src/main/utils/nodeServer/server/wallpaper/ai/keywords.ts<br>src/main/utils/nodeServer/server/wallpaper/ai/recommend.ts<br>src/main/utils/nodeServer/server/wallpaper/ai/styleMatch.ts<br>src/main/utils/nodeServer/server/wallpaper/ai/skills.ts | 11 | 否 | ok |

## 违规清单

无。

## 已退役（G2 外围批次）

| 对象 | 处置 |
| --- | --- |
| `src/main/utils/aiRuntime/agentSession/**` | 已删除；`core/stream` 仅移除 agent-session provider/分支引用，其余流式主体保留 |
| `src/main/utils/nodeServer/server/ai/{agentSession,agentSessionTurn}.ts` | 已删除，路由注册同步移除 |
| `src/main/utils/nodeServer/server/ai/featureAgent/**` | 已删除，`FeatureAgentList/UpdateConfig/GetConfig` 路由与前端 hook 同步移除 |
| `src/main/utils/nodeServer/server/{edge,terminal,wallpaper,desktop,app}/ai/chat.ts` | 已删除，对应路由条目同步移除 |
| AgentManager「主 Agent」Tab | 已删除，页面仅保留用户/内置 Agent（yuna 源） |

## 结论

可作为 G1-G4 删除前基线（覆盖 design 8.2 + 8.3）：全部保留项存在，且除允许零引用项外均有源码引用。
