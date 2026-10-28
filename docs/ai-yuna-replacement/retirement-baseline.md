# 旧 AI 体系退役 import 图基线

> 覆盖范围：design 8.2 必保项 + 8.3 降级冻结项。
> 退役阶段：G1-G4 已完成，G3b（旧 core/stream 执行链与 core/tools 旧链路）已退役。
> 扫描范围：`src/**/*.{ts,tsx}`，统计 import / export-from / require / 动态 import 引用。

## 保留项

| id | paths | 引用文件数 | allowZeroRefs | 状态 |
| --- | --- | ---: | --- | --- |
| agents/edge/types.ts | src/main/utils/aiRuntime/agents/edge/types.ts | 8 | 否 | ok |
| agents/shared/baseTools.ts | src/main/utils/aiRuntime/agents/shared/baseTools.ts | 2 | 否 | ok |
| agents/shared/promptFragments.ts | src/main/utils/aiRuntime/agents/shared/promptFragments.ts | 2 | 否 | ok |
| agents/terminal/terminalTools.ts | src/main/utils/aiRuntime/agents/terminal/terminalTools.ts | 3 | 否 | ok |
| channels | src/main/utils/nodeServer/server/channels | 60 | 否 | ok |
| codeCli | src/main/utils/aiRuntime/codeCli<br>src/main/utils/nodeServer/server/ai/codeCli | 72 | 否 | ok |
| core | src/main/utils/aiRuntime/core/session<br>src/main/utils/aiRuntime/core/sessionManager.ts<br>src/main/utils/aiRuntime/core/types<br>src/main/utils/aiRuntime/core/toolAdapter.ts<br>src/main/utils/aiRuntime/core/prepareRuntime.ts<br>src/main/utils/aiRuntime/core/AiRuntimeCore.ts<br>src/main/utils/aiRuntime/core/memory<br>src/main/utils/aiRuntime/skills | 132 | 否 | ok |
| core/agentLifecycle.ts | src/main/utils/aiRuntime/core/agentLifecycle.ts | 6 | 否 | ok |
| core/chatStreamAdapter.ts | src/main/utils/aiRuntime/core/chatStreamAdapter.ts | 6 | 否 | ok |
| core/promptAssembler.ts | src/main/utils/aiRuntime/core/promptAssembler.ts | 1 | 否 | ok |
| core/stream 类型传递依赖 | src/main/utils/aiRuntime/core/stream/finalMessageAccumulator.ts<br>src/main/utils/aiRuntime/core/stream/StreamBuffer.ts<br>src/main/utils/aiRuntime/core/stream/lifecycle/StreamLifecycle.ts | 2 | 否 | ok |
| core/stream/types.ts | src/main/utils/aiRuntime/core/stream/types.ts | 5 | 否 | ok |
| core/tools 保留子集 | src/main/utils/aiRuntime/core/tools/index.ts<br>src/main/utils/aiRuntime/core/tools/types.ts<br>src/main/utils/aiRuntime/core/tools/ToolRegistry.ts<br>src/main/utils/aiRuntime/core/tools/ToolPolicySnapshot.ts<br>src/main/utils/aiRuntime/core/tools/ToolApprovalRegistry.ts<br>src/main/utils/aiRuntime/core/tools/approvalSessionMemory.ts<br>src/main/utils/aiRuntime/core/tools/approvalWaiter.ts<br>src/main/utils/aiRuntime/core/tools/approvalPolicyStore.ts<br>src/main/utils/aiRuntime/core/tools/isApprovalGated.ts<br>src/main/utils/aiRuntime/core/tools/registerLegacyTools.ts<br>src/main/utils/aiRuntime/core/tools/repairToolCall.ts<br>src/main/utils/aiRuntime/core/tools/generateImageTool.ts<br>src/main/utils/aiRuntime/core/tools/painting.ts<br>src/main/utils/aiRuntime/core/tools/builtins<br>src/main/utils/aiRuntime/core/tools/mcp<br>src/main/utils/aiRuntime/core/tools/meta<br>src/main/utils/aiRuntime/core/tools/exposition | 69 | 否 | ok |
| desktop | src/main/utils/aiRuntime/agents/desktop/desktopTools.ts<br>src/main/utils/nodeServer/server/desktop/ai/classify.ts<br>src/main/utils/nodeServer/server/desktop/ai/organize.ts<br>src/main/utils/nodeServer/server/desktop/ai/wallpaperSuggest.ts<br>src/main/utils/nodeServer/server/desktop/ai/skills.ts | 4 | 否 | ok |
| edge/ai 非聊天路由 | src/main/utils/nodeServer/server/edge/ai/intent.ts<br>src/main/utils/nodeServer/server/edge/ai/bookmarkMeta.ts | 1 | 否 | ok |
| edgeIpc | src/main/utils/aiRuntime/agents/edge/edgeIpc | 5 | 否 | ok |
| edgePlaywright | src/main/utils/aiRuntime/agents/edge/edgePlaywright/cssCompressor.ts<br>src/main/utils/aiRuntime/agents/edge/edgePlaywright/edgePlaywrightService.ts<br>src/main/utils/aiRuntime/agents/edge/edgePlaywright/edgePlaywrightWire.ts<br>src/main/utils/aiRuntime/agents/edge/edgePlaywright/edgePreload.ts<br>src/main/utils/aiRuntime/agents/edge/edgePlaywright/edgeSession.ts<br>src/main/utils/aiRuntime/agents/edge/edgePlaywright/edgeViewCDPTarget.ts<br>src/main/utils/aiRuntime/agents/edge/edgePlaywright/edgeViewDebugger.ts<br>src/main/utils/aiRuntime/agents/edge/edgePlaywright/edgeViewEmulator.ts<br>src/main/utils/aiRuntime/agents/edge/edgePlaywright/edgeViewFrameInspector.ts<br>src/main/utils/aiRuntime/agents/edge/edgePlaywright/edgeViewGroup.ts<br>src/main/utils/aiRuntime/agents/edge/edgePlaywright/edgeViewGroupService.ts<br>src/main/utils/aiRuntime/agents/edge/edgePlaywright/edgeViewInspector.ts<br>src/main/utils/aiRuntime/agents/edge/edgePlaywright/edgeViewRegistry.ts<br>src/main/utils/aiRuntime/agents/edge/edgePlaywright/electronDebuggerTransport.ts<br>src/main/utils/aiRuntime/agents/edge/edgePlaywright/frameIdRewrite.ts<br>src/main/utils/aiRuntime/agents/edge/edgePlaywright/networkFilter.ts<br>src/main/utils/aiRuntime/agents/edge/edgePlaywright/playwrightTab.ts<br>src/main/utils/aiRuntime/agents/edge/edgePlaywright/types.ts | 30 | 是 | ok |
| gateway | src/main/utils/aiRuntime/gateway | 53 | 否 | ok |
| mcp | src/main/utils/aiRuntime/mcp | 92 | 否 | ok |
| nodeServer/ai/sessions.ts | src/main/utils/nodeServer/server/ai/sessions.ts | 2 | 否 | ok |
| nodeServer/router/terminal/sessions.ts | src/main/utils/nodeServer/router/terminal/sessions.ts | 2 | 否 | ok |
| observability | src/main/utils/aiRuntime/observability | 42 | 否 | ok |
| runtimes/core | src/main/utils/aiRuntime/runtimes/types.ts<br>src/main/utils/aiRuntime/runtimes/registry.ts<br>src/main/utils/aiRuntime/runtimes/shared | 7 | 否 | ok |
| runtimes/dsh | src/main/utils/aiRuntime/runtimes/dsh | 13 | 是 | ok |
| scheduledTask store | src/main/utils/nodeServer/store/ai/scheduledTask.ts | 0 | 是 | ok |
| subagents | src/main/utils/aiRuntime/agents/subagents/SubagentRegistry.ts<br>src/main/utils/aiRuntime/agents/subagents/subagentTurn.ts<br>src/main/utils/aiRuntime/agents/subagents/subagentTurnSetup.ts<br>src/main/utils/aiRuntime/agents/subagents/subagentPersistence.ts<br>src/main/utils/aiRuntime/agents/subagents/subagentPrompt.ts<br>src/main/utils/aiRuntime/agents/subagents/subagentToolInjector.ts<br>src/main/utils/aiRuntime/agents/subagents/callerToolResolver.ts<br>src/main/utils/aiRuntime/agents/subagents/builtinOverride.ts<br>src/main/utils/aiRuntime/agents/subagents/builtinRegistry.ts<br>src/main/utils/aiRuntime/agents/subagents/types.ts | 37 | 否 | ok |
| wallpaper | src/main/utils/aiRuntime/agents/wallpaper/wallpaperTools.ts<br>src/main/utils/ai/tools/wallpaper<br>src/main/utils/nodeServer/server/wallpaper/ai/keywords.ts<br>src/main/utils/nodeServer/server/wallpaper/ai/recommend.ts<br>src/main/utils/nodeServer/server/wallpaper/ai/styleMatch.ts<br>src/main/utils/nodeServer/server/wallpaper/ai/skills.ts | 10 | 否 | ok |

## 违规清单

无。

## 结论

可作为 P4 退役基线（覆盖 design 8.2 + 8.3）：全部保留项存在，且除允许零引用项外均有源码引用。
