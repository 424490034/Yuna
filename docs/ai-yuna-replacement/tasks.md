# 实施任务草案 — 主应用 AI 面板统一到 yuna

> 说明：本清单是未来开发的参考草案，不是 solution 工作流的 build checklist。执行以 `/idea-build` 生成的正式任务为准。

## Phase 0：技术验证（spike，不写产品代码）

- [x] P0-1 编写 `.yuna-scope` 作用域化脚本（postcss）：类选择器前缀、`html/body/*` 重置剥离、`:root[data-ui-style]` 变量选择器改写、`.ant-*` 前缀化，输出选择器统计报告
- [x] P0-2 冲突检测：改写产物与 `src/renderer/index.css`、Tailwind 工具类做选择器交集比对，产出残留冲突清单并处理
- [x] P0-3 核对字体：主应用 `index.tsx` 的 `@fontsource/inter` 引入情况，决定复用或补引
- [x] P0-4 `AgentChatPanel` 挂载 PoC：在终端抽屉内以 `.yuna-scope` 根 + I18nContext 包装渲染，验证样式完整、无主应用观感污染（含面板内 antd 实例）
- [x] P0-5 盘点 `AgentChatPanel` 实际 import 闭包（`useAgentChatPanelProps` 组装链），确认 shell context（`appShellContexts` 等）依赖点与 props 替代方案
- [x] P0-11 Vite 接入验证：虚拟模块注入作用域 CSS，dev/build 同源、产物不入库，实测 HMR 与首屏构建耗时（插件与单测已落地：scripts/yuna-scope/plugin.ts；真实 dev 注入/HMR 端到端待 P0-4 验证）
- [x] P0-6 `featureType` 契约定稿：`FeatureEnvelope` payload、`chatRpc` 路由规则、流式事件契约（文档落 `docs/ai-yuna-replacement/` 增补）
- [x] P0-7 **旧体系退役面确认清单**（✅ 已产出）：G1 `runtimes/claudeCode` / G2 旧域 agent 聊天装配层 / G3a `edgePlaywright/tools` / G3b `core/stream` 执行链 / G4 `mastra` + subagents 的 Mastra 专属部分；另有降级冻结清单（D3 agentSession、D4 subagent 注册表、D5 gateway、D6 core 共用模块）与保留清单（design.md 决策 8）
- [x] P0-8 **yuna browser 动作缺口确认**（✅ 已对表）：缺 `drag` / `dialog` 两个 action，另 `fill` 与旧逐字 `type` 存在语义差异 → P2 补齐 1~2 天，未补齐不得删 G3a
- [x] P0-9 **OpenClaw 渠道执行链路确认**（✅ 实证无需切换）：`server/openclaw/**` 对 agentSession/claudeCode/runtimeDriver 零引用；渠道统一经 `ChannelTurnRunner` 走线程轮次，旧单轮链路已清理
- [ ] P0-10 门禁评审：四项污染检测全绿 + PoC 面板可用 + 契约确认 + 退役清单签字，**通过后才进 P1**
- [x] P0-12 **副作用隔离（决策 9）**：`setupAxios` 改惰性代理 + `ensureAxios()`；`backendReady` 顶层 IPC 移入 `ensureBackendReady()`；`utils/request.ts` 签名不变（TDD，含「import 面板无 IPC / 无 axios.create」测试）
- [x] P0-13 **入口收敛**：新增 `packages/ide/src/features/yuna/panelEntry.ts`；Monaco loader/环境注册加幂等守卫；深链检查脚本接入 `rules:check`
- [x] P0-14 **副作用基线复跑**：`scanPanelImports` 中 `backendReady` / `setupAxios` 归零，Monaco 与 I18n 标记 `accepted-global`，更新 `panel-import-closure.md`

## Phase 1：组件落位与插槽

### yuna 侧（packages/ide，最小侵入）

- [x] P1-1 `AgentChatPanelProps` 新增 4 个可选插槽：`headerExtra` / `senderPrefix` / `aboveMessages` / `footer`，透传链路（含 `SharedComposerProps` → `ChatComposer`）实现
- [ ] P1-2 插槽回归：IDE 侧布局与行为无变化（yuna 既有 185 测试全绿 + 手动核对 editor/agent 两布局）
- [x] P1-3 插槽渲染断言 Jest 用例（4 插槽注入与缺省不渲染）

### 主应用侧（src/renderer/src）

- [x] P1-4 落地 `.yuna-scope` 构建期生成（虚拟模块）+ 面板根 `yuna-scope` 包装组件（固定 `data-ui-style="mac-codex"`，`data-color-scheme` 跟随主应用 `Theme.White/Dark`）
- [x] P1-5 终端抽屉改写：`TerminalAiDrawer` 适配器重写为 `AgentChatPanel` 挂载（模式选择器走 `senderPrefix`、终端快捷指令走 `aboveMessages`），保留 `ResizableAiDrawer` 壳与宽度记忆
- [x] P1-6 壁纸抽屉改写：`WallpaperAiDrawer` 适配器重写（快捷指令 + 标题定制）
- [x] P1-7 Edge 侧栏改写：`AiSidebar` 摘除元素选择/高亮/截图模块（二期归档），改为 `AgentChatPanel` + 当前标签 URL/标题上下文
- [x] P1-8 快捷指令欢迎屏组件移植（旧 `promptGroups` → 面板空态/`aboveMessages`）
- [x] P1-9 四入口 loading 态与错误态核对（后端请求期间按钮/触发元素强制 loading，项目规则）
- [x] P1-10 上下文项目绑定：`useContextProject`（终端 cwd / Edge 标签 / 壁纸目录）+ 面板头部项目切换

## Phase 2：域管道 + 域行为重建（主进程 TDD）

- [x] P2-1 `chatRpc.ts`：`FeatureEnvelope` payload 解析与白名单校验（先写 Jest）
- [x] P2-2 `chatRpc.ts`：`featureType` 路由实现——全部 featureType 走 `runIdeChatTurn`，`featureContext` 进 `turnContext`（先写事件契约测试）
- [x] P2-3 **terminal 域行为重建**：三模式系统提示词（resident/claude/opencode 三个 md）迁 ide 侧 + cwd/terminalTitle 上下文拼接 + `terminalTools`(10.3KB) 接入 ide 工具集 + `terminalIpcBridge`(6.9KB) 快照注入（复用既有 `terminalSnapshot` 管线）
- [x] P2-4 **wallpaper 域行为重建**：系统提示词迁 ide 侧 + 5 个壁纸工具（`ai/tools/wallpaper/*`，实现不删）注册进 ide 工具集
- [x] P2-5 **yuna browser 动作补齐**：`playwrightTool.ts` 新增 `drag`（对照 `pageDragTool`，可复用 `humanizedActions` 的 mouse.down/up 序列）与 `dialog`（对照 `pageHandleDialogTool`，接 `page.on('dialog')`），含行为测试；并验证 `fill` 与旧逐字 `type` 的语义差异可接受
- [x] P2-6 **核心共用模块改造（D6）**：`core/agentLifecycle.ts` / `core/promptAssembler.ts` / `core/tools/toolExecutor.ts` / `core/stream/context/{EdgeChatContextProvider,edgeSteerContinuation}.ts` / `nodeServer/server/ai/shared/streamChat.ts` / `nodeServer/router/terminal/sessions.ts` / `nodeServer/server/ai/sessions.ts` 改指 yuna 或裁剪旧分支
- [x] P2-7 **gateway 摘除旧域 agent 依赖（D5）**：`gateway/proxyStream.ts` 依赖 `agents/SystemAiAgent` → 换 yuna 等价链路或裁剪旧分支
- [x] P2-7a **Gateway 客户端工具透传（P2-7 登记）**：`AiRuntimeCore.streamChat` 在 `rawTools` 非空时按其重建 ToolSet，`params.tools` 中 `converter.toAiSdkTools` 产出的客户端工具被忽略；需合并 `params.tools` 或转 `AnyAgentTool` 透传，并补网关工具调用端到端回归
- [x] P2-7b **core 显式 `clientTools` 参数（P2-7a 评审登记）**：给 `AiRuntimeStreamParams` 增加 `clientTools`，在 core 内与 `buildStreamToolSet` 结果合并（保留名服务端优先），替代 gateway `systemClientTools` 对私有 `this.createToolAdapter` 的代理依赖；合入后删除该代理
- [x] P2-7c **`rawTools` 空值单点风险（P2-7a 评审登记）**：`streamChat` 仅在 `params.rawTools` 非空时重建内置/Registry 工具集，调用方漏传 `rawTools` 会整体丢失内置工具；需在 core 统一兜底或显式断言
- [x] P2-8 终端三模式分流：claude/opencode 走 yuna ACP 原生（`codeCliAcp`），resident 走 ide 轮次
- [x] P2-8a **信封覆盖补齐（R19）**：`cwd`/`terminalTitle`/`sessionKey` 白名单 + `chat:editResend`/`team`/`queue` 承载均已完成
- [x] P2-9 浏览器域接入：rowserTab 已随 P2-12c 接线；screenshotId（yuna 内置浏览器产物）仍待接
- [x] P1-14 **旧内核事件映射（阻断验收）**：pendingApprovals → 审批卡、thinking/toolParts/files/tokenUsage → 面板投影、过滤尾部空 assistant；三入口共用 helper
- [x] P1-17 **thinking 结构化渲染（需改 packages/ide）**：yuna 持久化 `ChatMessage` 增加 `thinking` 字段，`ChatMarkdown`/消息行渲染结构化思考折叠块；完成后移除 P1-14 的引用块临时降级，统一持久化 thinking 与 live streamingStore 渲染
- [x] P1-15 **模型与设置注入**：defaultModel/modelPickerItems/pplyLoadedSettings 在无 window.yunaShell 时的降级与桥接
- [x] P1-16 **模型选择浮层**：四入口宿主接 `modelPickerOpen` + 模型锚点 ref + `onModelChange` + `ModelPickerDropdown`（panelEntry 门面导出）；弹层 `getContainer` 固定到 `.yuna-scope`，避免 portal 逃逸/被其他窗口遮挡
- [x] P1-16b **Composer 其余浮层装配**：从 panelEntry 暴露 +/@/斜杠/知识库/技能/图片/拖拽所需门面
- [x] P1-17b 门审批续跑写 thinking：`persistResumedTurn` / `replayPartsIntoBuilder` 当前丢弃 reasoning（P1-17 登记）
- [x] P2-5b dialog 预注册与队列：page 级监听/队列、全动作让出、fill/navigate/drag 赛跑（hover/scroll 过程弹窗接受风险）
- [x] P1-12 **antd 弹层作用域收敛**：面板内 Select/Dropdown/Modal 设 getPopupContainer 到 .yuna-scope，避免 portal 逃逸作用域
- [x] P1-12b VoidSelect 弹层作用域（PlanReviewPanel，主应用内 portal body 逃逸）
- [x] P1-13 **面板失败态与配色**：生成失败的空 assistant 气泡改为错误提示/重试；浅色面板叠暗色抽屉壳的配色统一
- [x] P1-11 **终端抽屉能力补齐（剩余）**：thinking/toolParts/files/tokenUsage 投影与尾部空 assistant 过滤已由 P1-13/P1-14/P1-17/P2-12a 覆盖（勿重复开发）；剩余见 P1-11a~c
- [x] P2-11a 结构化 segments 发送（知识库/文件元数据）
- [x] P2-11b Composer 浮层装配（+/@/斜杠/URL）
- [x] P2-11c 平台模型同步订阅（嵌入桥不陈旧）
- [x] P2-11d 附件/图片/拖拽
- [x] P2-11e 知识库/技能选择器
- [x] P2-12d-b Agent 其余配置（permissionMode/envVars/maxTurns/planModelRef）
- [x] P0-10a 刷新 `yuna-scope-report.md`（A4 结论与门禁状态回写）
- [x] P1-2a 补跑 yuna 全量测试（207 suites / 1575 tests）并记录 editor/agent 布局回归待人工核对
- [x] P1-9a P1-9 审计剩余：模型保存/线程模型切换 saving、停止生成 loading、审批回写失败提示、MCP 列表刷新 loading/失败态
- [x] P1-11a Shift+Tab 新建会话防重入与输入区 loading
- [x] P1-11b 原生消息投影专项单测（nativeMessages 尾部空白/失败/中止）
- [x] P1-11c 消息编辑重发接线（G-15）
- [x] P2-10a 线程级模型选择回放（G-04；原 P1-11 子项移出）
- [x] P2-12 **四入口发送链路切 yuna chat:send（旧内核退役前置）**：终端/壁纸/Edge/AgentManager 由旧 `useAiChat` / `useChatWithHistory` 切到 yuna `useStreamingChat` + `threads:*`，发送携带 `featureType`/`featureContext`；否则 P2-8/P2-9 路由休眠、P4 无法删除旧内核
- [x] P2-10 模型选择对表：四入口新面板模型/知识库选择读 yuna 设置（`useSettings` / `modelCatalog`），确认与管理页 openclaw 配置并存行为
- [x] P2-11 知识库 / 技能 / 联网开关逐项对表（yuna composer 原生能力核验，缺口清单）

## Phase 3：操作台重建与管理页切源

- [x] P2-13 Composer `+` 菜单模式切换（嵌入面板模式行当前仅关闭）
- [ ] P0-10b P0-10 门禁签字（报告已回写 A4 结论，待 Sir 确认后签署）
- [x] P3-1a OperatingFloor 三栏布局、项目/线程完整展示、快捷指令（数据层已具备，待 UI 组装）
- [x] P3-1b 知识库跨轮持久多选 + 按轮联网开关（含 queue 透传）
- [x] P3-1c 下线旧 Trace：移除 OperatingFloor Trace 页签与 TraceSettings Trace Tab（保留 AIKK/联网/文档页签），清理对应渲染 API
- [ ] P3-1 `OperatingFloor` 重构为两列：`AgentLeftSidebar` + `AgentAgentCenterColumn`（`yuna-scope` 包装 + I18n），按 250 行/文件规则拆组件
- [x] P3-2 项目/线程操作：新建、切换、重命名、删除；空态欢迎
- [ ] P3-3 与 IDE 操作一致性核对（同一 thread 在操作台与 yuna IDE 双侧可见可续聊）
- [x] P3-4 旧 OperatingFloor 对 `ai/shared` 的 10 处引用摘除
- [x] P3-5b McpManager 核心切源（列表/状态/保存/启停/重启/删除走 yuna `mcp:*`；高级能力保留旧源）
- [x] P3-5c SkillManager 市场切源（搜索/安装走 yuna `skills:*`；已安装列表保留旧源）
- [x] P4-2a 清理 shared 内 66 个零引用文件；剩余 3 处引用由 P4-3 处理（Edge 旧 SSE/发送态/会话）
- [x] P4-14a1 渠道 thread 绑定存储与线程服务（Phase 1，未接线主链路）
- [x] P3-5a AgentManager 配置迁 yuna `settings.agent.subagents`（唯一源；generate/available-tools 保留旧路由并标注）
- [x] P4-14a2 渠道多轮 Phase 2：runner/事件桥/附件摄取/统一 ingress/命令（旧 legacy 链路已清理）
- [x] P4-3a Edge 旧 SSE/会话/发送态链移除，shared 对 Edge 引用归零
- [x] P3-5d Channels 管理页切源（bots.integrations 边界决策；日志/二维码/表单仍宿主源）
- [x] P4-14a3 渠道默认切 `thread` + 存量 legacy 迁移 + 真实渠道 smoke（附件/审批/超时）
- [x] P3-5e CodeCli 切 yuna 设置源（provider/model 列表；安装/版本/启动仍共用路由）
- [x] P3-5f 6 个保留宿主源管理页回归与登记（Prompt/Knowledge/FileProcessor/LocalModel/Gateway/Translate）
- [x] P3-5 **13 管理页全量切数据源**：AgentManager（聊天内容已切 yuna 面板；agent 配置仍待迁）、FeatureSettings（基线核对：本页无 `executionMode`/`planModelId`/`planSessionId`，回归护栏已完成）、TraceSettings（**阻塞**：ide 无 OTel/trace 等价物，见 trace-source-gap.md）、CodeCli（仅切数据源，实现共用不可删）、其余 9 页逐个切源与回归
- [x] P3-6 切源分批：先 AgentManager / FeatureSettings（回归护栏）/ TraceSettings 三页通过，再推进其余 10 页

## Phase 4：清退与回归

### 渲染层

- [x] P4-1 引用分层盘点：36 个引用文件逐一归类（随旧删除 / 改指 yuna / 保留给管理页）
- [x] P4-0a 渲染层孤儿清理（旧 chat source/旧 conversationSessions/旧 api）+ legacy import 守卫
- [x] P4-0b 主进程共享零件抽取（claudeCode 类型、网关解析、edgePlaywright 类型、skills 路由）
- [x] P4-14a 渠道执行入口迁出 `SystemAiAgent`：直接清理旧单轮链路，统一走 `ChannelTurnRunner`（不迁 chatRpc）
- [x] P4-14b **待确认**：定时 Agent 任务下线（当前生产链路不执行；如保留需 headless 重建）
- [x] P4-14c **待确认**：子智能体去 Mastra（保留注册表/AgentManager，重写或移除 `spawn_subagent`）
- [ ] P3-1d 操作台人工回归：IDE 双端同 thread、主题/宽度拖拽、跨项目切换、空态与错误态
- [x] P4-0c 渲染层共享件抽取（types/unifiedStreamSender/ResizableAiDrawer/AiFloatingButton/AiPanelLayout/Markdown/SafeMarkdown/useSmoothStream/usePreference）
- [x] P4-2 删除 `src/renderer/src/components/ai/shared`（548 文件 / 91,708 行）与四入口旧实现（AiSidebar 旧组件、TerminalAiDrawer 旧 hooks、WallpaperAiDrawer 旧会话 hooks）
- [x] P4-3 传输层清退：`edge-ai-stream:*` IPC 通道、`IpcChatTransport`、四入口 `use*ConversationSessions`；被管理页引用的子集保留并验证
- [x] P4-4 旧 plan 渲染层确认退场：`ExitPlanModeToolRenderer` / `executionModeTool` / `permissionModeTool` / `ClaudePermissionModeSelector`

### 主进程（G1-G4 分组，按依赖顺序，每组删除前跑 import 图校验 + 全量测试）

- [x] P4-5 **G1**（已完成）：删除 `aiRuntime/runtimes/claudeCode/**`（实测 48 文件：25 生产 + 23 测试）+ 专属测试；`registerDrivers` 仅保留 DSH；`runtimes/types.ts` 等已无 claudeCode 类型/注释引用（共享类型在 `runtimes/shared/types`）；移除 `@anthropic-ai/claude-agent-sdk` 依赖、8 个平台 optionalDependencies、asarUnpack 与 `before-pack.cjs` 平台包白名单；`shared/ai` 两个 SDK 类型别名文件（无消费者）同步退场；`importDirectionGuard` 增加 `runtimes/claudeCode` 与 SDK 反向引用守卫。**前置**：`aiRuntime/agentSession/**` 已整体退场（D3）
- [x] P4-6 **G2**（已完成）：删除旧域 agent 聊天装配层（5 个现存 `*AiAgent.ts` + `createFeatureAgent.ts` + `featureAgentModelResolution.ts` + `agents/shared/{featureAgent,featureChatParams}` + `agents/terminal/types.ts`）与 Edge 旧流执行链（`EdgeChatContextProvider` / `edgeSteerContinuation` / `AIStreamOpen` 路由与枚举 / `unifiedStreamChat` / `unifiedStreamApproval` / `ai/shared/{streamChat,sseIntegrityStrip}` / `server/edge/ai/{streamChat,streamInspect,skills,sessions,messages}` / `renderer/apis/aiRuntime/edge.ts`）；`agents/edge/types.ts` 仅保留 `EdgeChatSseEvent`/`filterSkillsByFeature`/`EdgeIntentResult`/`BookmarkMetaResult` 等，`FeatureChatParams`/`EdgeChatParams` 已删除；**保留** `agents/{wallpaper,desktop}/*Tools`、`agents/edge/ai/{intent,bookmarkMeta}` 与非聊天 AI 路由；G3b 剩余项见 P4-8
- [x] P4-7 **G3a**（已完成）：删除 `agents/edge/edgePlaywright/tools/**`（10 个 page 工具 + index + 工具专属类型）、`promptTemplates.ts`、`elementContext.ts` 及专属测试；连带删除仅服务旧工具链的 `edgePrepareStep.ts` 与 `edgeAgentBuildUserMessage.test.ts`。`callerToolResolver` 移除 edge 浏览器工具分支（edge 与 app/desktop 一样回落 base 工具集）。`drag`/`dialog` 已由 yuna `ide/browser/playwrightTool` 覆盖（`playwrightTool.dragDialog.test.ts` / `playwrightTool.dialogQueue.test.ts`），未重复实现。**保留** edgePlaywright 浏览器底座（`edgeViewRegistry`（`main.ts:39` import）/ `edgePlaywrightWire`（`main.ts:907` + `edge/settings.ts`）/ `edgeSession` / `edgeViewGroup` / inspector / debugger / networkFilter 等）；`core/stream/KeyedMutex` 留待 G3b（P4-8）处置
- [ ] P4-8 **G3b（剩余）**：G2 已删除 `EdgeChatContextProvider` / `edgeSteerContinuation` / 统一流入口，`dispatch.ts` 当前 Provider 注册为空；剩余清退 `StreamManager.ts`、`main.ts` 装配、`core/tools` 旧链路与 `ChatContextProvider.ts`/`dispatch.ts` 接口本体；**保留** `core/stream/types.ts`（`ai/utils/interaction.ts`、`channels/ChannelAdapterListener.ts` 等纯类型引用）；零引用待处置：`chatStreamAdapter.withIdleTimeout`、`agents/shared/{fileUtils,singleton}`、`agents/{app,desktop,terminal,wallpaper}/*Prompt`
- [ ] P4-9 **G4**：`aiRuntime/mastra/**`（实测仅 `mastraInstance.ts`）+ `agents/subagents` 的 Mastra 专属部分（`mastraAgentFactory` / `mastraToolAdapter` / `mastraProviderRegistry` / `mastraModelResolver`，共 5 文件）；**前置**：P2-7 gateway 已摘除 `SystemAiAgent` 依赖；**保留** subagent 注册表本体（`SkillService` + AgentManager 依赖）
- [x] P4-10 **保留清单校验**：按 import 图自动校验 `codeCli` / `gateway` / `observability` / `mcp` / `channels` / `core/stream/types` / `edgeIpc` / `edgePlaywright` 浏览器底座 / `agents/{wallpaper,desktop}/*Tools` + `ai/tools/{wallpaper,desktop}/*` / `runtimes/dsh` / `core/{session,sessionManager,tools,types}` / `agents/subagents` 注册表 零误删

### 回归

- [x] P4-11 失效测试迁移/删除；新增测试补齐（插槽、事件契约、域行为、browser action）
- [ ] P4-12 全量验收：`pnpm run typecheck` / `pnpm run lint` / Jest 全绿；Success Criteria 1-7 逐项人工验收
- [ ] P4-13 打包验证：`pnpm run package` 产物中样式副本、字体、多入口（index/ide）均正常

## 二期（本方案外）

- [ ] Q2-1 Edge 点选元素交互移植：`elementSelectionScript` / `highlightScript` / `ElementSummaryCard` 移入 `AgentBrowserWindowSurface`
- [ ] Q2-2 旧会话数据如需回捞，另行评估导出/转换方案













- [x] P2-12a-pre 主窗口/terminalIntegration 登记为 yuna 窗口（方案 A，事件投递前置）
