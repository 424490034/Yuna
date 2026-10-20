# 高层架构决策 — 主应用 AI 面板统一到 yuna

## 决策 1：样式隔离 = 复制 CSS + `.yuna-scope` 作用域改写

- **选择**：把 yuna 的 8 个入口级样式文件（`ideEntry.tsx` 第 48-58 行加载清单）复制到 `src/renderer/src/styles/yuna/`，用 postcss 脚本机械改写后引入；面板挂载根加 `yuna-scope` 类。
- **不选原样引入**：实测三个污染源——
  1. `styles/index.css` 含 `* {}` / `html, body {}` / `html[data-theme-switching]` 根级全局重置；
  2. 30 处 `.ant-btn / .ant-modal / .ant-input` antd 全局覆盖（会改写主应用所有 antd 实例外观）；
  3. 类名全部无前缀且通用（`.active` / `.is-active` / `.bubble` / `.content-box` / `.app-layout`…），与主应用 `index.css`、Tailwind 工具类存在撞名。
- **改写脚本 5 项清单**：
  1. 所有类选择器加 `.yuna-scope` 前缀（`.ant-*` → `.yuna-scope .ant-btn`，恰好保证只修正面板内 antd 实例）；
  2. 剥离 `*` / `html` / `body` 级重置规则；
  3. `:root[data-ui-style='mac-codex']` 等变量选择器改写为 `.yuna-scope[data-ui-style=...]`，data 属性由面板根节点承载（**不触碰主应用 html**）；
  4. 与主应用 `src/renderer/index.css` 做选择器交集比对，残留冲突逐条处理；
  5. `@fontsource/inter` 字体按主应用既有引入对齐（不重复引入）。
- **styled-components 轨道零处理**：yuna 组件的 `.styles.ts` 全部走 styled-components（hash 隔离），且与主应用是同一依赖树下的**同一运行时实例**，无双实例问题。

## 决策 2：组件引入 = 直接 `import packages/ide`（不复制组件树）

- **选择**：主应用以相对路径直接引用 `src/renderer/packages/ide/src/features/yuna/...`。
- **已验证的可行性**：
  - 同一 Vite 工程多入口（`vite.config.ts:521-527`：`index` 与 `ide` 同一 config、同一依赖树、同一 React 19/antd 版本），无版本冲突；
  - `packages/ide` 无独立 package.json，`tsconfig.json` 为 `paths: { "*": ["./*"] }`，源码一律相对路径导入；
  - 面板依赖树（panel/shell/sidebar/hooks/utils）**自 import CSS：0 处、模块级 document/window 副作用：0 处**——import 组件本身不引入任何样式或副作用；
  - 依赖树中会自拖样式的是 `AppMainWorkspace / EditorMainPanel / AppWorkspaceWelcome / EditorLeftSidebar`（自 import `editor-layout.css` 79KB），**四个都不是本方案嵌入目标**，组合组件时避开。
- **代价与接受**：主应用与 ide「完全独立」的边界打开一个受控口子；换取单份维护、yuna 更新自动生效。

## 决策 3：面板插槽 = 给 `AgentChatPanel` 补 4 个通用 ReactNode 插槽

- **选择**：在 `AgentChatPanelProps`（`components/panel/AgentChatPanel.tsx:114`，约 80 个 props，当前全为 yuna 自有特性）上新增可选插槽：
  - `headerExtra?: ReactNode` —— 面板头部扩展（对应旧 `FeatureSlots.headerExtra`）
  - `senderPrefix?: ReactNode` —— 输入框前缀（承载终端三模式 `Select`，对应旧 `senderPrefix`）
  - `aboveMessages?: ReactNode` —— 消息区上方条（对应旧 `FeatureSlots.aboveMessages`）
  - `footer?: ReactNode` —— 输入区下方 footer（对应旧 `senderExtraFooter`）
- **对照结论**：旧 `UnifiedAiChatPanel` 的 `FeatureSlots{headerExtra, aboveSender, aboveMessages, senderPrefix}` + `senderExtraFooter` + `promptGroups` 体系，四个入口的适配器极薄（TerminalAiDrawer 131 行 / WallpaperAiDrawer 162 行），插槽化后可 1:1 迁移。
- **欢迎屏与快捷指令**：yuna panel 目录无 welcome/promptGroups 组件（欢迎屏在 shell 层），将旧 promptGroups 快捷指令组件移植为 `aboveMessages` 或空会话态插槽内容。
- **约束**：插槽只加可选 props，不改 yuna 既有渲染路径，保证 IDE 侧行为不变。

## 决策 4：内核统一 = 全量 yuna 内核（**不委托旧域 agent**）

- **选择**：四入口全部走 yuna 传输（`axiosInstance` + `NodeIPCServerUrl` → `chatRpc.ts` → `aiRuntime/ide/chat`），请求体新增 `featureType: 'app' | 'terminal' | 'wallpaper' | 'browser'` 与 `featureContext` 域上下文字段；**terminal / wallpaper 的域行为在 `aiRuntime/ide` 侧重建**，不再委托旧 `aiRuntime/agents/*`。
- **理由**：
  - **yuna 内核自包含**（已验证）：`aiRuntime/ide/**` 对 `aiRuntime/agents`、`aiRuntime/agentSession`、`aiRuntime/runtimes` **零 import**；仅依赖 `core/streamCollector` + `core/streamErrorHandler` 两个叶子模块（非 `core/stream/` 子目录）→ 旧体系可整体退役而不伤 IDE；
  - 旧体系是**双内核维护负担**的根源：`runtimes/claudeCode`（39 文件 ~900KB）+ FeatureAgents 6 域 agent + 旧流式核心 + 旧 subagent 体系与 yuna 的 ACP 通道功能重叠；
  - 旧 claude 内核对 IDE 纯冗余：yuna 的 claude 通道走 **ACP**（`nodeServer/server/ai/codeCliAcp.ts` + `aiRuntime/codeCli/launcher.ts` 起 binary），与 `runtimes/claudeCode`（SDK 风格 driver）是两套独立实现。
- **代价（已知并接受）**：
  - terminal / wallpaper 域 prompt 与域工具需在 ide 侧**重写**（非委托）：`agents/terminal/{terminalPrompt,terminalTools(10.5KB),terminalIpcBridge(7KB),types}`、`agents/wallpaper/{wallpaperPrompt,wallpaperTools}`、`agents/shared/promptFragments`、`agents/shared/baseTools`；
  - 域行为的**保真度从 100% 降为"逐条对表后重建"**，P0 需产出 terminal/wallpaper 域行为对表清单。
- **接口草案**（P0 spike 定稿）：
  ```
  chat:send payload 新增：
    featureType: 'app' | 'terminal' | 'wallpaper' | 'browser'
    featureContext?: {                    // 域上下文白名单字段
      terminalSnapshot?; mode?;           // 终端：快照 + 三模式
      quickActions?;                      // 壁纸/桌面：快捷指令
      browserTab?; screenshotId?;         // 浏览器：标签上下文 + 截图
    }
  chatRpc 路由：
    全部 featureType → runIdeChatTurn（featureContext 经 turnContext 组装进轮次）
    terminal 的 claude/opencode 模式 → 走 yuna ACP（codeCliAcp）
  ```
- **不选「委托旧域 agent」**：与决策 8 的旧体系退役目标互斥（委托即依赖 `createFeatureAgent` → `runtimes/claudeCode`）。
- **不选「UI 换 yuna、内核不动」**：`YuanMessagePart`（AI SDK parts）与 yuna `ChatMessage`/segments/ACP 事件双模型适配层实测为最难路径。

## 决策 5：域上下文明细 —— 按入口分而治之

| 入口 | 上下文来源 | 落地方式 | 成本 |
|---|---|---|---|
| 终端 | 三模式切换 + 终端快照 | 模式选择器走 `senderPrefix` 插槽；快照 yuna **原生支持**；resident/Claude/OpenCode 由 yuna ACP 原生驱动 | ≈0 |
| 壁纸 | 快捷指令 + 壁纸状态 | `promptGroups` 组件移植走 `aboveMessages`；状态字段进 `featureContext.quickActions` | 低 |
| 浏览器（替代 Edge 侧栏） | 截图 + 标签上下文 | yuna 内置浏览器现成通道：`screenshotPage` / `capturePage` + `aiRuntime/ide/browser/captureAnalysis.ts`；标签 URL/标题进 `featureContext.browserTab` | 中（≈原 edge 管道，且更强） |
| Edge 点选元素 | 页内 `elementSelectionScript` / `highlightScript` / `ElementSummaryCard` | **二期**：移植进 `AgentBrowserWindowSurface`；本期以截图替代 | 本期 0 |
| 操作台 | workspace 感知 | yuna 原生（`workspaceContextCore` / `gitContextBlock`） | ≈0 |

- **浏览器能力对照已验证**：yuna 内置浏览器 = Agent 浏览器（`AgentBrowserWindowSurface.tsx` 282KB + `aiRuntime/ide/browser/` 11 模块：playwrightTool/playwrightBridge/captureAnalysis/humanCursor/humanizedActions/browserMitmProxy/browserConfigCore/browserControl），是 edge 侧栏（截图/页面理解）的**能力超集**；唯一缺口是"点选元素提问"交互（二期）。

## 决策 6：数据模型 = 丢弃历史会话，统一 yuna thread

- **选择**：四入口旧会话（topic/session + `useConversationSessions` 各分支）**直接丢弃**，不做迁移；新会话全部落 `ideAsync` thread 持久化（`threadListSummary` / `chatPersistCore`）。
- **收益**：删除 R4（数据转换器）风险项；操作台/侧边栏/IDE 共享同一批 thread，"无缝操作"成立。
- **连带清理**：四入口的 `use*ConversationSessions` hooks、旧 IPC 流通道（`edge-ai-stream:*`）随旧实现一并清退。

## 决策 7：操作台 UX = `AgentLeftSidebar + AgentAgentCenterColumn` 组合

- **选择**：`features/ai/pages/OperatingFloor` 重建为两列布局：左 `AgentLeftSidebar`（项目/线程列表）+ 右 `AgentAgentCenterColumn`（内含 `AgentChatPanel`）。
- **已验证零 shell 耦合**：三者 import 全部收口 yuna 内部（react / i18n 类型 / ThreadInfo 类型 / icons / workspaceLaunchers），无 AppContext、无 menubar/布局依赖，可独立挂载。
- **挂载包装**：需包 yuna `I18nContext`（`AgentChatPanelProps.t` 由其提供）+ 主题/Provider 层，P1 验证项。

## 决策 8：旧 AI 体系整体退役（删除清单 / 保留清单 / 降级冻结清单）

> 本节已按 **P0 三项实证调研**（OpenClaw 渠道执行链路、yuna 浏览器动作对表、G1-G4 引用方精确扫描）修正，删除面较初版**收窄**。

### 8.1 可删除（yuna 零依赖已验证）

| 删除对象 | 规模 | 依据 |
|---|---|---|
| `aiRuntime/runtimes/claudeCode/**` | 39 文件（26 业务 ~411KB + 13 测试 ~500KB） | `aiRuntime/ide/**` 零 import；yuna claude 走 ACP。**但 `aiRuntime/agentSession/**` 与之 4 处耦合（types / ToolApprovalRegistry / queryOptions.cleanupSession / sessionFileSweep），必须随本组一并处置（见 8.3 D3）** |
| 旧域 agent **聊天装配层**：`agents/{App,Desktop,Edge,Terminal,Wallpaper,System}AiAgent.ts` + `createFeatureAgent.ts`(49KB) + `featureAgentModelResolution.ts` + `agents/shared/{featureAgent,featureChatParams}` | ~12 文件 | yuna 自带等价能力。**注意：不可整删 `agents/shared` 与 `agents/{wallpaper,desktop}` 域目录**（工具集与非聊天 AI 功能依赖，见 8.2） |
| `agents/edge/edgePlaywright/tools/**`（10 个 page 工具）+ `promptTemplates.ts` + `elementContext.ts` | ~13 文件 ~50KB | AI 工具层，由 yuna `aiRuntime/ide/browser/` 承接（**注意缺口，见 8.4**）。**不可整删 edgePlaywright 目录**（浏览器底座，见 8.2） |
| `nodeServer/server/ai/{featureAgent,subagent,agentSession,agentSessionTurn,sessions,unifiedStreamChat}` 路由 + `nodeServer/server/{edge,terminal,wallpaper,desktop,app}/ai/chat.ts` 聊天路由 + `nodeServer/server/edge/ai/{streamChat,streamInspect}` | ~20 路由文件 | 旧 AI 的 nodeServer 门面，随旧内核退场 |
| `aiRuntime/core/stream/**` **执行链**（StreamManager / ChatContextProvider / AgentChatContextProvider / dispatch / edgeSteerContinuation / listeners / lifecycle / pipeStreamLoop / compactReplay / chunkConverter 等） | ~30 文件 | 旧聊天流式核心；**保留 `core/stream/types.ts`**（见 8.2） |

### 8.2 必须保留（不得随旧体系一起删）

| 保留对象 | 原因（实证） |
|---|---|
| `aiRuntime/codeCli/**` + `nodeServer/server/ai/codeCli/**` | **yuna 的 CodeCli 设置页共用**；精确扫描确认其**不依赖** `runtimes/claudeCode`（初版文档误记 deepSeekHarness 依赖，已修正） |
| `aiRuntime/gateway/**` | OpenClaw 网关（对外能力）；**但 `gateway/proxyStream.ts` 依赖 `agents/SystemAiAgent` → 需摘除该依赖**（见 8.3 D5） |
| `aiRuntime/observability/**` | TraceSettings 管理页 + `AiTurnTrace` |
| `aiRuntime/mcp/**`、`aiRuntime/core/{session,sessionManager,tools,types,chatStreamAdapter,memory,skills}` | 多链路共用底座 |
| `nodeServer/server/channels/**` | OpenClaw 渠道。**实证：只 import `core/stream/types`（纯类型）** + `services/agentSessionRuntimeService`（空闲 TTL 会话登记：registerSession / touchSession / closeSession + AbortController，**不执行任何模型或工具**）→ **渠道不经过 claudeCode driver，无需 ACP 切换** |
| `aiRuntime/core/stream/types.ts` | 被 3 处**纯类型**引用：`ai/utils/interaction.ts`、`channels/ChannelAdapterListener.ts`、`nodeServer/server/edge/ai/streamInspect.ts` |
| `agents/edge/edgeIpc/**`（`edgeWebViewHost` 92KB）+ `agents/edge/edgePlaywright` **浏览器底座**（`edgeViewRegistry`（**`src/main/main.ts:39` 启动 import**）、`edgePlaywrightWire`（`main.ts:907` 动态 import + `edge/settings.ts`）、`edgeSession` / `edgeViewGroup` / `edgeViewInspector` / `edgeViewDebugger` / `edgeViewEmulator` / `edgeViewFrameInspector` / `edgeViewCDPTarget` / `electronDebuggerTransport` / `networkFilter` / `frameIdRewrite` / `cssCompressor` / `edgePrepareStep` / `edgePreload` / `playwrightTab` / `edgePlaywrightService`，~20 文件） | Edge 浏览器**本体**能力（多 view 编排 / 网络过滤 / CDP 调试 / CDP target），与 AI 工具层无关 |
| `agents/{wallpaper,desktop}/*Tools` + 对应**非聊天 AI 路由**（`nodeServer/server/wallpaper/ai/{keywords,recommend,styleMatch,skills}`、`nodeServer/server/desktop/ai/{classify,organize,wallpaperSuggest,skills}`） | 壁纸分类/推荐/风格匹配、桌面整理/建议等**独立 AI 功能**，只取工具集，不走域 agent 聊天 → 不随聊天下线 |
| `aiRuntime/runtimes/dsh/**` | DeepSeek Harness runtime（CodeCli 管理页 `useDeepSeekHarnessController` 依赖） |

### 8.3 降级冻结（本期不删，需改造或等管理页迁移）

| 对象 | 耦合实证 | 处置 |
|---|---|---|
| `aiRuntime/agentSession/**` | 对 `runtimes/claudeCode` 4 处耦合 import；对 `core/stream` 1 处 | **D3**：随 G1 一并处置（`AgentSessionRuntimeService` 依赖的 claudeCode 能力需先摘除或整体退场） |
| `aiRuntime/agents/subagents/**`（旧 Mastra subagent ~14 文件） | 消费者：`skills/SkillService.ts`、`mastra/mastraInstance.ts`（`buildAllMastraAgents`）、`core/promptAssembler.ts`（`buildSubagentDispatchPrompt`）、`ai/tools/builtins/SpawnSubagentTool.ts`、`nodeServer/server/ai/subagent/*`（AgentManager 子代管理） | **D4**：仅 Mastra 专属部分（`mastraAgentFactory` / `mastraToolAdapter` / `mastraProviderRegistry` / `mastraModelResolver`）随旧编排退役；注册表本体等 SkillService + AgentManager 迁移后再议 |
| `aiRuntime/mastra/**` | 旧 Mastra 编排层 | **D5**：随旧聊天链路退场，需确认 gateway 不再经 `SystemAiAgent` |
| `core/agentLifecycle.ts` / `core/promptAssembler.ts` / `core/tools/toolExecutor.ts` / `core/stream/context/EdgeChatContextProvider.ts` / `core/stream/context/edgeSteerContinuation.ts` | 引用 6 域 agent 与 `agents/shared` | **D6**：随 G2 改造（改指 yuna 或裁剪旧分支） |
| `nodeServer/server/ai/shared/streamChat.ts`、`nodeServer/router/terminal/sessions.ts`、`nodeServer/server/ai/sessions.ts` | 引用域 agent / FeatureChatParams | **D6**：同上 |

### 8.4 必须先补的浏览器动作缺口（P0 已对表确认）

yuna `aiRuntime/ide/browser/playwrightTool.ts` 现支持 16 个 action：
`click` / `hover` / `fill` / `press_key` / `scroll` / `wait_for` / `evaluate` / `snapshot` / `screenshot` / `assert` / `visible` / `hidden` / `has_text` / `has_value` / `has_count` / `url_matches`（+ `navigate` / `status`）。

与旧 10 个 page 工具逐项对表：

| 旧工具 | yuna 对应 | 判定 |
|---|---|---|
| `page_click_element` | `click` | ✅ 覆盖 |
| `page_hover_element` | `hover` | ✅ 覆盖 |
| `page_navigate_page` / `page_open_page` | `navigate` / `status` | ✅ 覆盖 |
| `page_read_page` | `snapshot` | ✅ 覆盖 |
| `page_run_playwright_code` | `evaluate` | ✅ 覆盖 |
| `page_screenshot_page` | `screenshot` | ✅ 覆盖 |
| `page_type_in_page`（逐字 keydown） | `fill`（一次性填充） | ⚠️ **语义差异**：依赖 keydown 序列的站点行为不同（可用 `press_key` 组合近似，需 P2 验证） |
| `page_drag_element` | — | ❌ **缺 1**：需在 `playwrightTool.ts` 补 `drag` action（可复用 `humanizedActions.ts` 的 mouse.down/up 序列能力，0.5~1 天含测试） |
| `page_handle_dialog` | — | ❌ **缺 2**：需补 `dialog` action（accept/dismiss，需接 `page.on('dialog')`，0.5~1 天含测试） |

> **G3 删除前置**：上述 2 个 action 未补齐前，**不得删除** `agents/edge/edgePlaywright/tools/**`。

### 8.5 13 管理页的处置口径

管理页**不下线**，但需按新内核调整数据来源：

| 管理页 | 依赖旧体系的部分 | 处置 |
|---|---|---|
| AgentManager | `agents/{featureAgent,shared}` 配置 + `AgentChatContent`（ai/shared 5 处） | agent 配置迁 yuna 设置；聊天内容迁 yuna 面板 |
| FeatureSettings | `featureChatParams` 的 `executionMode`（default/plan/auto/explore/ask）+ planModelId/planSessionId | 迁 yuna 执行模式（`executionModeTool` 等价物），plan 契约随旧体系退场 |
| TraceSettings | `observability/core/AiTurnTrace` | 保留底座，指标源切到 ide 轮次 |
| CodeCli | `codeCli/**`（**yuna 共用，不可删**）+ deepSeekHarness | 仅切数据源 |
| Translate / Gateway / Channels / McpManager / PromptManager / SkillManager / LocalModel / FileProcessor / Channels | 弱依赖 | 逐个回归 |

## 关键约束汇

| 约束 | 来源 |
|---|---|
| 样式必须走 `.yuna-scope` 作用域副本，禁原样引入 | 实测三类污染源（html/body 重置、30 处 .ant- 覆盖、通用类名） |
| CSS 变量选择器改写到面板根，不改主应用 html | `tokens.css` 变量绑在 `:root[data-ui-style=...]` |
| 嵌入组合禁用自 import CSS 的四个壳组件 | `AppMainWorkspace` 等自拖 79KB `editor-layout.css` |
| 委托域 agent，禁止本期重写域 prompt | 保真度 + 工期（决策 4） |
| 插槽只加可选 props，不改 yuna 既有渲染路径 | IDE 侧行为不回退 |
| yuna 组件内部请求沿用其自身 axios 封装（`packages/ide/src/config/setupAxios`），不强制迁移 `useRequest` | 跨包引用例外（组件属 packages/ide 域） |
| 新增/改动的主进程逻辑 TDD + Jest | 项目规则 |
| 渲染层新文件 ≤250 行、中文注释、styled-components、无 any | 项目规则 |
| 历史会话不迁移 | 用户决策 |
