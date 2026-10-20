# 实施任务草案 — 主应用 AI 面板统一到 yuna

> 说明：本清单是未来开发的参考草案，不是 solution 工作流的 build checklist。执行以 `/idea-build` 生成的正式任务为准。

## Phase 0：技术验证（spike，不写产品代码）

- [ ] P0-1 编写 `.yuna-scope` 作用域化脚本（postcss）：类选择器前缀、`html/body/*` 重置剥离、`:root[data-ui-style]` 变量选择器改写、`.ant-*` 前缀化，输出选择器统计报告
- [ ] P0-2 冲突检测：改写产物与 `src/renderer/index.css`、Tailwind 工具类做选择器交集比对，产出残留冲突清单并处理
- [ ] P0-3 核对字体：主应用 `index.tsx` 的 `@fontsource/inter` 引入情况，决定复用或补引
- [ ] P0-4 `AgentChatPanel` 挂载 PoC：在终端抽屉内以 `.yuna-scope` 根 + I18nContext 包装渲染，验证样式完整、无主应用观感污染（含面板内 antd 实例）
- [ ] P0-5 盘点 `AgentChatPanel` 实际 import 闭包（`useAgentChatPanelProps` 组装链），确认 shell context（`appShellContexts` 等）依赖点与 props 替代方案
- [ ] P0-6 `featureType` 契约定稿：`FeatureEnvelope` payload、`chatRpc` 路由规则、流式事件契约（文档落 `docs/ai-yuna-replacement/` 增补）
- [ ] P0-7 **旧体系退役面确认清单**：按 G1-G4 分组列出每个待删对象的全部引用方与删除前置条件（import 图扫描），产出到 `docs/ai-yuna-replacement/retirement.md`
- [ ] P0-8 **yuna browser 动作缺口确认**：对照旧 `edgePlaywright/tools` 10 个工具与 yuna `playwrightTool` action 清单，确认 `drag` / `dialog` 补齐方案（+2~3 天工作量评估）
- [ ] P0-9 **OpenClaw 渠道 claude→ACP 切换路径确认**：`ChannelAdapterListener` → `agentSessionRuntimeService` → `runtimeDriverRegistry` 链路梳理，确认 `nodeServer/server/openclaw/acp/*` 可承接（+2~3 天工作量评估）
- [ ] P0-10 门禁评审：四项污染检测全绿 + PoC 面板可用 + 契约确认 + 退役清单签字，**通过后才进 P1**

## Phase 1：组件落位与插槽

### yuna 侧（packages/ide，最小侵入）

- [ ] P1-1 `AgentChatPanelProps` 新增 4 个可选插槽：`headerExtra` / `senderPrefix` / `aboveMessages` / `footer`，透传链路（含 `SharedComposerProps` → `ChatComposer`）实现
- [ ] P1-2 插槽回归：IDE 侧布局与行为无变化（yuna 既有 169 测试全绿 + 手动核对 editor/agent 两布局）
- [ ] P1-3 插槽渲染断言 Jest 用例（4 插槽注入与缺省不渲染）

### 主应用侧（src/renderer/src）

- [ ] P1-4 落地 `src/renderer/src/styles/yuna/` 作用域副本 + 主应用入口引入 + 面板根 `yuna-scope` 包装组件（含 `data-ui-style` 主题同步）
- [ ] P1-5 终端抽屉改写：`TerminalAiDrawer` 适配器重写为 `AgentChatPanel` 挂载（模式选择器走 `senderPrefix`、终端快捷指令走 `aboveMessages`），保留 `ResizableAiDrawer` 壳与宽度记忆
- [ ] P1-6 壁纸抽屉改写：`WallpaperAiDrawer` 适配器重写（快捷指令 + 标题定制）
- [ ] P1-7 Edge 侧栏改写：`AiSidebar` 摘除元素选择/高亮/截图模块（二期归档），改为 `AgentChatPanel` + 标签上下文占位插槽
- [ ] P1-8 快捷指令欢迎屏组件移植（旧 `promptGroups` → 面板空态/`aboveMessages`）
- [ ] P1-9 四入口 loading 态与错误态核对（后端请求期间按钮/触发元素强制 loading，项目规则）

## Phase 2：域管道 + 域行为重建（主进程 TDD）

- [ ] P2-1 `chatRpc.ts`：`FeatureEnvelope` payload 解析与白名单校验（先写 Jest）
- [ ] P2-2 `chatRpc.ts`：`featureType` 路由实现——全部 featureType 走 `runIdeChatTurn`，`featureContext` 进 `turnContext`（先写事件契约测试）
- [ ] P2-3 **terminal 域行为重建**：三模式系统提示词（resident/claude/opencode 三个 md）迁 ide 侧 + cwd/terminalTitle 上下文拼接 + `terminalTools`(10.5KB) 接入 ide 工具集 + `terminalIpcBridge`(7KB) 快照注入（复用既有 `terminalSnapshot` 管线）
- [ ] P2-4 **wallpaper 域行为重建**：系统提示词迁 ide 侧 + 5 个壁纸工具（`ai/tools/wallpaper/*`，实现不删）注册进 ide 工具集
- [ ] P2-5 **yuna browser 动作补齐**：`playwrightTool.ts` 新增 `drag`（对照 `pageDragTool`）与 `dialog`（对照 `pageHandleDialogTool`），含行为测试
- [ ] P2-6 **OpenClaw 渠道 ACP 切换**：渠道 agent 执行从 `claudeCode` driver 切到 ACP 通道，扩展 `ChannelAdapterListener` 端到端用例
- [ ] P2-7 终端三模式分流：claude/opencode 走 yuna ACP 原生（`codeCliAcp`），resident 走 ide 轮次
- [ ] P2-8 浏览器域接入：`screenshotPage`/`capturePage` 产物注册为 `screenshotId` + `featureContext.browserTab{url,title}` 进轮次
- [ ] P2-9 模型选择对表：四入口新面板模型/知识库选择读 yuna 设置（`useSettings` / `modelCatalog`），确认与管理页 openclaw 配置并存行为
- [ ] P2-10 知识库 / 技能 / 联网开关逐项对表（yuna composer 原生能力核验，缺口清单）

## Phase 3：操作台重建与管理页切源

- [ ] P3-1 `OperatingFloor` 重构为两列：`AgentLeftSidebar` + `AgentAgentCenterColumn`（`yuna-scope` 包装 + I18n），按 250 行/文件规则拆组件
- [ ] P3-2 项目/线程操作：新建、切换、重命名、删除；空态欢迎
- [ ] P3-3 与 IDE 操作一致性核对（同一 thread 在操作台与 yuna IDE 双侧可见可续聊）
- [ ] P3-4 旧 OperatingFloor 对 `ai/shared` 的 10 处引用摘除
- [ ] P3-5 **13 管理页切数据源**：AgentManager（agent 配置迁 yuna 设置 + 聊天内容迁 yuna 面板）、FeatureSettings（`executionMode` 下拉改映射 yuna 计划流程或下线该项）、TraceSettings（指标源切 ide 轮次）、CodeCli（仅切数据源，实现共用不可删）、其余页逐个回归

## Phase 4：清退与回归

### 渲染层

- [ ] P4-1 引用分层盘点：31 个引用文件逐一归类（随旧删除 / 改指 yuna / 保留给管理页）
- [ ] P4-2 删除 `src/renderer/src/components/ai/shared`（548 文件 / 87,051 行）与四入口旧实现（AiSidebar 旧组件、TerminalAiDrawer 旧 hooks、WallpaperAiDrawer 旧会话 hooks）
- [ ] P4-3 传输层清退：`edge-ai-stream:*` IPC 通道、`IpcChatTransport`、四入口 `use*ConversationSessions`；被管理页引用的子集保留并验证
- [ ] P4-4 旧 plan 渲染层确认退场：`ExitPlanModeToolRenderer` / `executionModeTool` / `permissionModeTool` / `ClaudePermissionModeSelector`

### 主进程（G1-G4 分组，按依赖顺序，每组删除后跑全量测试）

- [ ] P4-5 **G1**：`aiRuntime/runtimes/claudeCode/**`（39 文件 ~900KB）+ `registerDrivers` 移除该 driver（前置：P2-6 OpenClaw 已切 ACP）
- [ ] P4-6 **G2**：`agents/{App,Desktop,Edge,Terminal,Wallpaper,System}AiAgent.ts` + `createFeatureAgent.ts` + `featureAgentModelResolution.ts` + `agents/shared/*` + `agents/{app,desktop,terminal,wallpaper}/`（前置：P2-3/P2-4 域行为已重建验收）
- [ ] P4-7 **G3**：`agents/edge/edgePlaywright/**`（~35 文件 ~400KB）+ `agents/subagents/**`（旧 Mastra subagent）+ `agents/builtin/**`（前置：P2-5 `drag`/`dialog` 已补齐）
- [ ] P4-8 **G4**：`core/stream/**`（旧流式核心）+ `nodeServer/server/ai/{featureAgent,subagent,agentSession*,sessions,unifiedStreamChat}` + `nodeServer/server/edge/ai/*`（前置：`gateway`/`observability`/`mcp`/`channels` 共用方已摘净）
- [ ] P4-9 **保留清单校验**：按 import 图自动校验 `codeCli` / `gateway` / `observability` / `mcp` / `channels` / `edgeIpc` / `runtimes/dsh` / `core/{session,sessionManager,tools,types}` 零误删

### 回归

- [ ] P4-10 失效测试迁移/删除；新增测试补齐（插槽、事件契约、域行为、browser action）
- [ ] P4-11 全量验收：`pnpm run typecheck` / `pnpm run lint` / Jest 全绿；Success Criteria 1-7 逐项人工验收
- [ ] P4-12 打包验证：`pnpm run package` 产物中样式副本、字体、多入口（index/ide）均正常

## 二期（本方案外）

- [ ] Q2-1 Edge 点选元素交互移植：`elementSelectionScript` / `highlightScript` / `ElementSummaryCard` 移入 `AgentBrowserWindowSurface`
- [ ] Q2-2 旧会话数据如需回捞，另行评估导出/转换方案
