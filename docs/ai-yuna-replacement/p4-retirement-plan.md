# P4-10 / P4-11 退役计划（保留清单重建与测试迁移）

> 性质：只读审计产出 + 文档重写，不改生产代码。
> 代码基线：`3a7fa89c`（分支 `vite`）+ 工作区未提交的 G1 / G3a 改动。
> 关联文档：`docs/ai-yuna-replacement/tasks.md`（P4-5 ~ P4-11）、`docs/ai-yuna-replacement/design.md`（决策 8）、`docs/ai-yuna-replacement/retirement-baseline.md`（校正后基线）。
> 约束：本文件与基线均**不修改** `scripts/ai-retirement/keepList.ts`，keepList 由后续代码批次统一落地。

## 1. 事实表（写入时工作区快照）

| 批次 | 对象 | 状态 | 证据 |
| --- | --- | --- | --- |
| G1 | `aiRuntime/runtimes/claudeCode/**`（48 文件，含 23 单测） | 已删除（工作区未提交） | `Test-Path` 为 false；`registerDrivers.ts` 仅注册 `DshRuntimeDriver` |
| G2 | 旧域 `*AiAgent.ts`、`createFeatureAgent`、`featureAgentModelResolution`、`agents/shared/{featureAgent,featureChatParams}`、`agents/terminal/types` | 已删除 | commit `3a7fa89c` |
| G2 | `EdgeChatContextProvider` / `edgeSteerContinuation` | 已删除 | `core/stream/context` 仅剩 `ChatContextProvider.ts` / `dispatch.ts` |
| G2 | `unifiedStreamChat` / `unifiedStreamApproval` / `ai/shared/{streamChat,sseIntegrityStrip}` / `router/ai/stream.ts` | 已删除 | `ai/shared` 目录为空；`router/ai` 无 `stream.ts` |
| G2 | `server/edge/ai/{streamChat,streamInspect,skills,sessions,messages}` | 已删除 | 仅剩 `intent.ts` / `bookmarkMeta.ts` |
| G3a | `edgePlaywright/tools/**`（10 工具 + types）、`promptTemplates.ts`、`elementContext.ts`、`edgePrepareStep.ts` | 已删除（工作区未提交） | `git status` 显示 18 个 D；`callerToolResolver.ts` 已摘除 edge 工具池 |
| G3a | `edgeAgentBuildUserMessage.test.ts`、`pageOpenTool.test.ts`、`elementContext.test.ts` | 已删除 | 随工具层退场 |
| G3b | `core/stream` 执行链、`core/tools` 旧链路 | 已删除（工作区未提交） | `core/stream` 仅保留 `types` / `finalMessageAccumulator` / `StreamBuffer` / `lifecycle`；`core/tools` 旧链路 4 文件已删且 barrel 已摘除 |
| G4 | `aiRuntime/mastra/**`、`agents/subagents/mastra*` | 已删除 | 目录不存在 |
| 会话 | `aiRuntime/agentSession/**`、featureAgent 路由 | 已删除 | commit `01d7417a` |
| 渠道 | legacy 单轮链路（`ChannelSessionMapper` / `agentSessionRuntimeService` / 线程模式分叉） | 已删除 | commit `3cb069a9`；`legacyChannelChain.test.ts` 守护 |
| 渠道 | 多轮 `thread` 链路（`ChannelTurnRunner` / `ChannelTurnEventBridge` / `ChannelThreadService`） | 保留 | 默认 `thread`；单测齐全 |
| 保留 | codeCli / gateway / observability / mcp / channels | 保留 | refs 72 / 53 / 45 / 92 / 60 |
| 保留 | edgePlaywright 浏览器底座 18 文件 | 保留 | refs 30（含测试） |
| 保留 | `agents/{wallpaper,desktop}` 工具 + 非聊天路由 | 保留 | 工具 refs 4 / 3；路由各 1 |
| 保留 | `runtimes/dsh` | 保留（部分） | `bunRuntime` / `dshSessionMaintenance` 被 CodeCli / IDE 引用 |
| 孤儿 | `runtimes/registerDrivers.ts` | 零引用待确认 | `refs=0`，`registerRuntimeDrivers()` 无调用方 |
| 孤儿 | `nodeServer/server/ai/sessions.ts` + `router/terminal/sessions.ts` | 待删除候选 | 渲染侧 `useAISessions` 仅自身定义，零消费者 |
| 数据 | `nodeServer/store/ai/scheduledTask.ts` | 保留 | `scheduledTaskDecommission.test.ts` 断言存在 |
| 零引用 | `agents/shared/{fileUtils,singleton}`、`agents/{app,desktop,terminal,wallpaper}/*Prompt`、`agents/app/appTools.ts`、`agents/edge/topic.ts` | 待删除 | 全部 `refs=0` |

## 2. keepList 重建建议（本批次不修改代码）

### 2.1 新增 / 单列条目

| id 建议 | paths | allowZeroRefs | 理由 |
| --- | --- | --- | --- |
| core/stream/finalMessageAccumulator.ts | `src/main/utils/aiRuntime/core/stream/finalMessageAccumulator.ts` | 否 | `chatStreamAdapter` 依赖 |
| core/stream/StreamBuffer.ts | `src/main/utils/aiRuntime/core/stream/StreamBuffer.ts` | 否 | `core/stream/types.ts` 类型依赖 |
| core/stream/lifecycle/StreamLifecycle.ts | `src/main/utils/aiRuntime/core/stream/lifecycle/StreamLifecycle.ts` | 否 | `core/stream/types.ts` 类型依赖 |
| runtimes/core | `src/main/utils/aiRuntime/runtimes/types.ts`<br>`src/main/utils/aiRuntime/runtimes/registry.ts`<br>`src/main/utils/aiRuntime/runtimes/shared` | 否 | DSH 驱动抽象与注册表 |
| agents/shared/baseTools.ts | `src/main/utils/aiRuntime/agents/shared/baseTools.ts` | 否 | 子代理工具池基础 |
| agents/terminal/terminalTools.ts | `src/main/utils/aiRuntime/agents/terminal/terminalTools.ts` | 否 | `callerToolResolver` 依赖 |
| scheduledTask store | `src/main/utils/nodeServer/store/ai/scheduledTask.ts` | **是** | 仅数据保留，零引用属预期 |
| core/toolAdapter.ts | `src/main/utils/aiRuntime/core/toolAdapter.ts` | 否 | `core/tools` 与 `subagents` 共用 |
| core/prepareRuntime.ts | `src/main/utils/aiRuntime/core/prepareRuntime.ts` | 否 | 非聊天 AI 路由共用 |
| core/AiRuntimeCore.ts | `src/main/utils/aiRuntime/core/AiRuntimeCore.ts` | 否 | `subagents` / `gateway` / `translate` 依赖 |

> 说明：`core/chatStreamAdapter.ts` 与 `agents/edge/types.ts` 已被旧 `core` / `agents/edge/types.ts` 条目覆盖，但建议在 P4-10 中拆为独立条目，便于方向守卫与零引用定位；上表只列旧清单未覆盖项。

### 2.2 删除条目

| 原条目 | 原因 |
| --- | --- |
| `core/tools/toolExecutor.ts` | `refs=1 / nonTest=0`，仅自身测试 |
| `nodeServer/server/ai/sessions.ts` | 渲染侧零消费者，改列待删除候选 |
| `nodeServer/router/terminal/sessions.ts` | 渲染侧零消费者，改列待删除候选 |

### 2.3 收窄 / 替换条目

| 原条目 | 建议 |
| --- | --- |
| `core` 中的 `${RUNTIME}/core/tools` | 替换为 §2.4 保留子集；不要整目录保留 |
| `edgePlaywright` 文件清单 | `edgePrepareStep.ts` 已随并行改动移除；确认保留 18 文件，或改为“目录保留 + 独立删除清单” |
| `core` 中的 `${RUNTIME}/core/stream/types.ts` | 保留，并新增 §2.1 两个类型传递依赖 |
| `agents/edge/types.ts` | 保留（baseline 已列，P4-10 校验范围需显式纳入） |

### 2.4 core/tools 保留子集（供 keepList 使用）

保留：
`index.ts`、`types.ts`、`ToolRegistry.ts`、`ToolPolicySnapshot.ts`、`ToolApprovalRegistry.ts`、`approvalSessionMemory.ts`、`approvalWaiter.ts`、`approvalPolicyStore.ts`、`isApprovalGated.ts`、`registerLegacyTools.ts`、`repairToolCall.ts`、`generateImageTool.ts`、`painting.ts`、`builtins/**`、`mcp/**`、`meta/**`、`exposition/**`。

不保留：
`streamConsumer.ts`、`continueConversation.ts`、`approvalCompletionHandler.ts`、`toolExecutor.ts`。

## 3. P4-10 校验规则建议

建议在 `scripts/ai-retirement/` 下新增 `deletedList.ts` 与 `zeroRefList.ts`，复用 `importGraphCheck.ts` 的 AST 扫描能力；方向守卫与删除面守卫继续放在 `src/main/utils/aiRuntime/__tests__/importDirectionGuard.test.ts`，保证 `pnpm test` 即生效。

### R1 存在性守卫

对 keepList 每个 path 断言存在且非空目录；缺失即失败。现状：`keepList` 中 `edgePrepareStep.ts` 已删，必须修复后才能通过。

### R2 引用非零守卫

除 `allowZeroRefs` 条目外，`refs > 0`。零引用保留项需写明理由并显式标记，防止“僵尸保留”。

### R3 import 方向守卫

保留模块不得 import 已删除目标：

- `aiRuntime/runtimes/claudeCode/**`（含 `claudeCode/types`）
- 旧域 `agents/*AiAgent.ts`、`createFeatureAgent`、`featureAgentModelResolution`、`agents/shared/{featureAgent,featureChatParams}`、`agents/terminal/types`
- `core/stream/context/{EdgeChatContextProvider,edgeSteerContinuation}`
- `nodeServer/server/ai/{unifiedStreamChat,unifiedStreamApproval}`、`ai/shared/{streamChat,sseIntegrityStrip}`
- `nodeServer/server/edge/ai/{streamChat,streamInspect,skills,sessions,messages}`
- `edgePlaywright/{tools,promptTemplates,elementContext,edgePrepareStep}`
- `aiRuntime/agentSession/**`、`aiRuntime/mastra/**`
- 渠道 legacy：`ChannelSessionMapper`、`agentSessionRuntimeService`、线程模式分叉标识

### R4 删除面回流守卫

`DELETED_MODULE_PATHS` 中每个路径必须不存在。现有 `importDirectionGuard.test.ts` 已覆盖 G1/G2/G3a；G3b 完成后把 §4.1 的路径加入同一列表。

### R5 零引用断言

`ZERO_REF_LIST` 中的路径 `refs === 0`，用于证明“可安全删除”。删除完成后，路径从零引用清单迁移到删除面清单，形成闭环。

首批零引用对象：
`agents/shared/fileUtils.ts`、`agents/shared/singleton.ts`、`agents/app/{appTools,appPrompt}.ts`、`agents/{desktop,terminal,wallpaper}/*Prompt`、`agents/edge/topic.ts`、`core/stream/{AsyncQueue,chunkConverter}.ts`、`runtimes/registerDrivers.ts`（待确认）。

### R6 保留项 smoke

对保留入口做最小导入/导出 smoke，避免“文件存在但装配断裂”。建议只覆盖可脱离 Electron 的纯入口，含 Electron / better-sqlite3 的入口用 jest mock。

| 保留入口 | smoke 断言 |
| --- | --- |
| `core/chatStreamAdapter.ts` | `adaptChatStream` 为 function |
| `agents/edge/types.ts` | `filterSkillsByFeature` 可调用，返回数组 |
| `runtimes/registry.ts` | `runtimeDriverRegistry.register/get/list` 可调用 |
| `core/tools/index.ts` | `getToolRegistry()` 返回含 `builtins` 的注册表（mock `ipcRenderer/aiToolApproval`） |
| `nodeServer/server/edge/ai/{intent,bookmarkMeta}.ts` | handler 导出为 function |
| `nodeServer/server/{wallpaper,desktop}/ai/*.ts` | handler 导出为 function |
| `codeCli` / `gateway` / `observability` / `mcp` | 入口文件可 import，不触发顶层 I/O |
| `scheduledTask store` | 文件存在；路由常量中无 `/ai/scheduled-task` |

### R7 数据保留守卫

`scheduledTask` 沿用现有 `scheduledTaskDecommission.test.ts`：路由常量、handler、执行链路文件必须不存在；`store/ai/scheduledTask.ts` 必须存在。P4-10 只需把 store 纳入 keepList 基线。

### R8 基线一致性守卫

CI 中执行 `tsx scripts/ai-retirement/importGraphCheck.ts`，将生成结果与 `retirement-baseline.md` 做 diff；差异非空即失败。落地顺序：先改 keepList，再重跑生成器，最后提交基线。

### R9 旧标识符守卫

保留模块不得出现 `FeatureChatParams` / `EdgeChatParams`；已由 `importDirectionGuard.test.ts` 覆盖，可扩展到 `AgentSessionRuntimeService`、`SystemAiAgent`、`ChannelSessionMapper` 等字符串。

### 建议命令与门禁

- `pnpm exec tsx scripts/ai-retirement/importGraphCheck.ts`（生成基线）
- `pnpm test -- importDirectionGuard`（方向/删除面）
- `pnpm test -- scheduledTaskDecommission`
- `pnpm run typecheck`
- P4-12 全量门禁前，上述命令必须全绿

## 4. P4-11 测试迁移清单

### 4.1 随代码删除一并删除

| 批次 | 测试文件 | 数量 | 说明 |
| --- | --- | ---: | --- |
| G1（已删） | `runtimes/claudeCode/__tests__/*.test.ts` | 23 | 随驱动目录删除 |
| G3a（已删） | `edgePlaywright/tools/pageOpenTool.test.ts`、`edgePlaywright/elementContext.test.ts`、`agents/edge/__tests__/edgeAgentBuildUserMessage.test.ts` | 3 | 随工具层删除 |
| G3b（已删） | `core/stream/__tests__/StreamManager.{test,lifecycle,steer,p2,approvalIdle}.test.ts` | 5 | 随 StreamManager 删除 |
| G3b（已删） | `core/stream/__tests__/{turnSpanAttributes,compactReplay}.test.ts` | 2 | 随执行链 / compactReplay 删除 |
| G3b（已删） | `core/stream/context/__tests__/ChatContextProvider.advancedFields.test.ts` | 1 | 随 Provider 删除 |
| G3b（已删） | `core/stream/listeners/__tests__/{IpcWebContentsListener,TraceFlushListener}.test.ts` | 2 | 随监听器删除 |
| G3b（已删） | `core/tools/__tests__/{approvalCompletionHandler,toolExecutor}.test.ts` | 2 | 随旧链路删除 |

合计：已删 38，待删 0。

### 4.2 需改造后保留

| 测试文件 | 改造点 |
| --- | --- |
| `agents/subagents/__tests__/callerToolResolver.test.ts` | 已随 G3a 更新：移除 edge 工具池期望，edge 回退为 base 工具 |
| `core/__tests__/chatStreamAdapter*.test.ts`（4 个） | 保留；断言 `EdgeChatSseEvent`、终态累积、keepalive 行为不退化 |
| `core/session/__tests__/PersistenceListener.test.ts` | 保留；`core/stream/types.ts` 纯类型引用不变 |
| `core/__tests__/agentLifecycle.test.ts` | 保留；`FeatureAgentType` 仍被子代理使用 |
| `edgePlaywright/*.test.ts`（12 个底座测试） | 保留；确认不再引用已删工具层 |
| `nodeServer/consts/__tests__/traceDecommission.test.ts` | 保留；确认 `observability` 底座与 TraceSettings 页签仍在 |
| `importDirectionGuard.test.ts` | 扩展 §3 的 R3/R4/R5/R9 |

### 4.3 迁移到 yuna 等价套件

| 旧测试 | yuna 等价覆盖 | 迁移动作 |
| --- | --- | --- |
| `StreamManager.steer.test.ts` | `ideAsync/__tests__/chatPauseRpc.test.ts`、`chatGateResumeThinking.test.ts` | 先核对暂停/续跑/steer 语义覆盖，再删旧套件 |
| `StreamManager.approvalIdle.test.ts` | `ideAsync/__tests__/chatGateResumeThinking.test.ts`、`CfgApprovalCard` 相关渲染测试 | 补审批空闲超时断言后删除 |
| `StreamManager.lifecycle.test.ts` | `ideAsync` 线程生命周期与 `threads:*` 测试 | 迁移广播/回收语义 |
| `StreamManager.p2.test.ts` / `turnSpanAttributes.test.ts` | `observability/**/AiTurnTrace.test.ts`、`NodeTraceService.test.ts` | 保留 trace 断言于 observability |
| `compactReplay.test.ts` | `chatThinkingPersist.test.ts`、native messages 投影测试 | 核对历史回放/思考块后删除 |
| `ChatContextProvider.advancedFields.test.ts` | `settingsActionsRpc.*` 与 composer 参数测试 | 核对字段透传后删除 |
| `TraceFlushListener.test.ts` | `TraceStorageService.test.ts`、`TraceSpanStore.test.ts` | trace 持久化能力已由 observability 承接 |
| `pageOpenTool.test.ts`（已删） | `ide/browser/__tests__/playwrightTool.*.test.ts` | browser action 对表 |

### 4.4 需新增测试

| 优先级 | 建议文件 | 覆盖点 |
| --- | --- | --- |
| P0 | `src/main/utils/aiRuntime/__tests__/retentionSmoke.test.ts` | §3 R6 保留入口 smoke |
| P0 | `scripts/ai-retirement/__tests__/retentionBaseline.test.ts` | R1/R2/R5/R8：keepList 存在性、非零引用、零引用断言、基线一致性 |
| P0 | `src/main/utils/aiRuntime/__tests__/importDirectionGuard.test.ts`（扩展） | R3/R4/R9：G3b 删除面、旧标识符 |
| P1 | `src/main/utils/nodeServer/server/edge/ai/__tests__/intent.test.ts` | Edge 非聊天意图识别 |
| P1 | `src/main/utils/nodeServer/server/edge/ai/__tests__/bookmarkMeta.test.ts` | 书签元数据生成 |
| P1 | `src/main/utils/nodeServer/server/wallpaper/ai/__tests__/*.test.ts` | 壁纸分类 / 推荐 / 风格匹配 / 技能过滤 |
| P1 | `src/main/utils/nodeServer/server/desktop/ai/__tests__/*.test.ts` | 桌面整理 / 建议 / 分类 |
| P1 | `src/renderer/packages/ide/src/features/yuna/components/panel/__tests__/agentChatPanelSlots.test.tsx`（扩展） | 四入口插槽：headerExtra / aboveMessages / senderPrefix / footer 在终端、壁纸、Edge、AgentManager 的挂载一致性 |
| P1 | `src/main/utils/nodeServer/server/channels/__tests__/ChannelTurnEventBridge.test.ts`（扩展） | 事件契约：delta / done / error / 超时 / 自动拒绝已覆盖，补附件与审批链路 |
| P2 | `src/main/utils/aiRuntime/ide/browser/__tests__/playwrightTool.typeFillParity.test.ts` | `page_type_in_page` → `fill` 的语义差异与 `press_key` 近似路径 |
| P2 | `src/main/utils/aiRuntime/ide/browser/__tests__/playwrightTool.assertActions.test.ts` | 16 action 契约与缺失 action 回归 |

> 已确认现有覆盖：`agentChatPanelSlots.test.tsx`、`ChannelTurnEventBridge.test.ts`、`ChannelTurnRunner.test.ts`、`legacyChannelChain.test.ts`、`playwrightTool.dragDialog.test.ts` 均存在，新增测试以扩展为主，避免重复。

## 5. 执行顺序

1. **P4-8（G3b）**：先改 `core/tools/index.ts` barrel，摘除 4 个旧链路导出；再删 `core/stream` 执行链与 `core/tools` 旧链路；同步删除 §4.1 的 12 个测试。
2. **保留项解耦**：确认 `core/stream/types.ts` 的 `StreamBuffer` / `StreamLifecycle` 依赖（保留文件或内联类型）。
3. **P4-10**：按 §2 修改 keepList，新增 `deletedList.ts` / `zeroRefList.ts`，重跑生成器并与 `retirement-baseline.md` diff。
4. **P4-11**：完成 §4.2 改造、§4.3 迁移核对、§4.4 新增测试。
5. **P4-12**：`typecheck` / `lint` / Jest 全绿后进入全量验收。
6. **待确认**：`runtimes/registerDrivers.ts` 孤儿入口、两个 sessions 路由，需 Sir 决策后再删。

## 6. 未提交确认

写入时 `git status`：

- 71 个文件变更（G1 + G3a），其中 `runtimes/claudeCode/**` 48 个删除、G3a 17 个删除/修改，另含 `importDirectionGuard.test.ts`、`callerToolResolver.ts` 及其测试。
- 本次文档改动：`docs/ai-yuna-replacement/retirement-baseline.md`（重写）、`docs/ai-yuna-replacement/p4-retirement-plan.md`（新增）。
- 未修改：`scripts/ai-retirement/keepList.ts` 及任何生产代码。
- 风险提示：工作区仍在并行变化（G1/G3a），本文件的 refs 数字为写入时快照；提交前应以最终工作区重跑一次统计。

## 7. 结论

- 当前事实已支持 P4-10：G2 / agentSession / 渠道 legacy / Edge 旧流 / G4 已删除，G1 / G3a 已删除待提交，G3b 与零引用处置是最后一批。
- 现有 keepList 不能直接作为 P4-10 基线：缺 12 项、多 3 项、2 个会话路由定位错误、`core/tools` 粒度过宽。
- 建议以 `retirement-baseline.md` 的校正表为准，先改 keepList，再启用 R1~R9 守卫；测试侧按 §4 随删除/迁移/新增三分类执行。
