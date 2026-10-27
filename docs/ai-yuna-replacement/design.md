---
pulse_change: ai-yuna-replacement
role: technical-design
canonical_spec: openspec
---

# 高层架构决策 — 主应用 AI 面板统一到 yuna

> 基线核对（2026-10-26，HEAD `7156e598`）：规模、文件数与行号锚点已按工作区实测刷新；口径以「全量 yuna 内核 + ide 侧重写域行为」为准（与本文件决策 4、solution.md 硬约束 4 一致）。

## 决策 1：样式隔离 = 复制 CSS + `.yuna-scope` 作用域改写

- **选择**：构建期由 postcss 插件读取 yuna 的 8 个入口级样式文件（`ideEntry.tsx` 第 52-60 行加载清单，另含第 48-51 行 4 个 `@fontsource/inter`），机械改写为 `.yuna-scope` 作用域副本并以虚拟模块注入主应用 `index` 入口，**产物不入库**；面板挂载根加 `yuna-scope` 类。
- **不选原样引入**：实测三个污染源——
  1. `styles/index.css` 含 `* {}` / `html, body {}` / `html[data-theme-switching]` 根级全局重置（`index.css:180-197`）；
  2. 70+ 处 `.ant-*` 引用（`.ant-btn / .ant-modal / .ant-input` 等，`index.css` 53 行、`terminal-window.css` 10 行等）会改写主应用所有 antd 实例外观；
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
  - 面板依赖树（panel/shell/sidebar/hooks/utils）**自 import CSS：0 处**（A5 实测确认）；**模块级副作用：非 0**——A5 实测真实副作用 5 文件 / 16 处（`backendReady` IPC 注册、`setupAxios` axios 实例与拦截器、Monaco loader/环境注册、`I18nContext` globalThis 写入），故 import 面板前必须先做副作用隔离（见决策 9）；
  - 依赖树中会自拖样式的是 `AppMainWorkspace / EditorMainPanel / AppWorkspaceWelcome / EditorLeftSidebar`（自 import `editor-layout.css` 79KB），**四个都不是本方案嵌入目标**，组合组件时避开。
- **代价与接受**：主应用与 ide「完全独立」的边界打开一个受控口子；换取单份维护、yuna 更新自动生效。

## 决策 3：面板插槽 = 给 `AgentChatPanel` 补 4 个通用 ReactNode 插槽

- **选择**：在 `AgentChatPanelProps`（`components/panel/AgentChatPanel.tsx:116`，约 80 个 props，当前全为 yuna 自有特性）上新增可选插槽：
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
  - 旧体系是**双内核维护负担**的根源：`runtimes/claudeCode`（49 文件 ~935KB）+ FeatureAgents 6 域 agent + 旧流式核心 + 旧 subagent 体系与 yuna 的 ACP 通道功能重叠；
  - 旧 claude 内核对 IDE 纯冗余：yuna 的 claude 通道走 **ACP**（`nodeServer/server/ai/codeCliAcp.ts` + `aiRuntime/codeCli/launcher.ts` 起 binary），与 `runtimes/claudeCode`（SDK 风格 driver）是两套独立实现。
- **代价（已知并接受）**：
  - terminal / wallpaper 域 prompt 与域工具需在 ide 侧**重写**（非委托）：`agents/terminal/{terminalPrompt,terminalTools(10.3KB),terminalIpcBridge(6.9KB),types}`、`agents/wallpaper/{wallpaperPrompt,wallpaperTools}`、`agents/shared/{promptFragments,baseTools}`、`ai/tools/wallpaper/*`（5 个工具实现）；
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
| `aiRuntime/runtimes/claudeCode/**` | 49 文件 ~935KB（业务 + 测试） | `aiRuntime/ide/**` 零 import；yuna claude 走 ACP。**但 `aiRuntime/agentSession/**` 与之 4 处耦合（types / ToolApprovalRegistry / queryOptions.cleanupSession / sessionFileSweep），必须随本组一并处置（见 8.3 D3）** |
| 旧域 agent **聊天装配层**：`agents/{App,Desktop,Edge,Terminal,Wallpaper,System}AiAgent.ts` + `createFeatureAgent.ts`(49KB) + `featureAgentModelResolution.ts` + `agents/shared/{featureAgent,featureChatParams}` | ~12 文件 | yuna 自带等价能力。**注意：不可整删 `agents/shared` 与 `agents/{wallpaper,desktop}` 域目录**（工具集与非聊天 AI 功能依赖，见 8.2） |
| `agents/edge/edgePlaywright/tools/**`（10 个 page 工具）+ `promptTemplates.ts` + `elementContext.ts` | ~13 文件 ~50KB | AI 工具层，由 yuna `aiRuntime/ide/browser/` 承接（**注意缺口，见 8.4**）。**不可整删 edgePlaywright 目录**（浏览器底座，见 8.2） |
| `nodeServer/server/ai/{featureAgent,subagent,agentSession,agentSessionTurn,sessions,unifiedStreamChat}` 路由 + `nodeServer/server/{edge,terminal,wallpaper,desktop,app}/ai/chat.ts` 聊天路由 + `nodeServer/server/edge/ai/{streamChat,streamInspect}` | ~20 路由文件 | 旧 AI 的 nodeServer 门面，随旧内核退场 |
| `aiRuntime/core/stream/**` **执行链**（StreamManager / ChatContextProvider / AgentChatContextProvider / dispatch / edgeSteerContinuation / listeners / lifecycle / pipeStreamLoop / compactReplay / chunkConverter 等） | 34 文件 ~313KB | 旧聊天流式核心；**保留 `core/stream/types.ts`**（见 8.2） |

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
| `agents/{wallpaper,desktop}/*Tools` + 工具实现 `ai/tools/{wallpaper,desktop}/*`（壁纸 5 个）+ 对应**非聊天 AI 路由**（`nodeServer/server/wallpaper/ai/{keywords,recommend,styleMatch,skills}`、`nodeServer/server/desktop/ai/{classify,organize,wallpaperSuggest,skills}`） | 壁纸分类/推荐/风格匹配、桌面整理/建议等**独立 AI 功能**，只取工具集，不走域 agent 聊天 → 不随聊天下线 |
| `aiRuntime/runtimes/dsh/**` | DeepSeek Harness runtime（CodeCli 管理页 `useDeepSeekHarnessController` 依赖） |

### 8.3 降级冻结（本期不删，需改造或等管理页迁移）

| 对象 | 耦合实证 | 处置 |
|---|---|---|
| `aiRuntime/agentSession/**` | 对 `runtimes/claudeCode` 4 处耦合 import；对 `core/stream` 1 处 | **D3**：随 G1 一并处置（`AgentSessionRuntimeService` 依赖的 claudeCode 能力需先摘除或整体退场） |
| `aiRuntime/agents/subagents/**`（18 文件，其中 Mastra 专属 4 文件） | 消费者：`skills/SkillService.ts`、`mastra/mastraInstance.ts`（`buildAllMastraAgents`）、`core/promptAssembler.ts`（`buildSubagentDispatchPrompt`）、`ai/tools/builtins/SpawnSubagentTool.ts`、`nodeServer/server/ai/subagent/*`（AgentManager 子代管理） | **D4**：仅 Mastra 专属部分（`mastraAgentFactory` / `mastraToolAdapter` / `mastraProviderRegistry` / `mastraModelResolver`）随旧编排退役；注册表本体等 SkillService + AgentManager 迁移后再议 |
| `aiRuntime/mastra/**`（实测仅 `mastraInstance.ts`，旧编排主体已内联进 `agents/subagents`） | 旧 Mastra 编排入口 | **D5**：随旧聊天链路退场，需确认 gateway 不再经 `SystemAiAgent` |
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
| FeatureSettings | 仅 Feature 开关（`disableAll` + `features{name,enabled}`，nodeServer `FeatureListSettings/Update/SetDisableAll/Reset`）；**基线核对：本页无 `executionMode`/`planModelId`/`planSessionId`**。执行模式入口在 composer `executionModeTool`（持久化 `claude_permission_mode`） | 本页无需下线源码，补回归测试锁定；执行模式随 `ai/shared` 在 P4-4 退场 |
| TraceSettings | `observability/core/AiTurnTrace` | 保留底座，指标源切到 ide 轮次 |
| CodeCli | `codeCli/**`（**yuna 共用，不可删**）+ deepSeekHarness | 仅切数据源 |
| Translate / Gateway / Channels / McpManager / PromptManager / SkillManager / LocalModel / FileProcessor / Channels | 弱依赖 | 逐个回归 |

## 关键约束汇

| 约束 | 来源 |
|---|---|
| 样式必须走 `.yuna-scope` 作用域副本，禁原样引入 | 实测三类污染源（html/body 重置、70+ 处 .ant- 引用、通用类名） |
| CSS 变量选择器改写到面板根，不改主应用 html | `tokens.css` 变量绑在 `:root[data-ui-style=...]` |
| 嵌入组合禁用自 import CSS 的四个壳组件 | `AppMainWorkspace` 等自拖 77KB `editor-layout.css` |
| 域行为在 `aiRuntime/ide` 侧重写，禁止委托旧域 agent | 旧体系整体退役目标（决策 4 + solution.md 硬约束 4） |
| 插槽只加可选 props，不改 yuna 既有渲染路径 | IDE 侧行为不回退 |
| yuna 组件内部请求沿用其自身 axios 封装（`packages/ide/src/config/setupAxios`），不强制迁移 `useRequest` | 跨包引用例外（组件属 packages/ide 域） |
| 新增/改动的主进程逻辑 TDD + Jest | 项目规则 |
| 渲染层新文件 ≤250 行、中文注释、styled-components、无 any | 项目规则 |
| 历史会话不迁移 | 用户决策 |

## 9. 技术设计（design 阶段确认，2026-10-26）

> 本节是 Design Doc 的技术实现层，需求与验收以 `specs/ai-panel-unification/spec.md` 为准，本节只描述「怎么实现」。

### 9.1 实施顺序与边界

P0 技术验证（门禁）→ P1 组件落位 → P2 域管道与域行为重建 → P3 操作台与管理页切源 → P4 清退与回归。非 P0 全部通过不得进入 P1；G1-G4 任一组删除前必须跑 import 图校验与全量测试。

### 9.2 样式构建期管线

- 新增 postcss 插件（`scripts/yuna-scope/`）：读取 `packages/ide/src/features/yuna/styles/` 的 8 个入口级 CSS，按决策 1 的 5 项清单改写，并输出选择器统计报告。
- 接入方式：Vite 侧以虚拟模块（如 `virtual:yuna-scope.css`）注入 `index` 入口，dev 与 build 同源；产物不落盘、不入库。
- 面板根：`<YunaScope data-ui-style="mac-codex" data-color-scheme={light|dark}>`，明暗值由 `useUserThemeContext`（`Theme.White/Dark`）映射；`data-ui-style` 固定为 `mac-codex`。
- 冲突校验：构建期对改写产物与 `src/renderer/index.css`、Tailwind 工具类做选择器交集比对，命中即告警并阻断 P0 门禁。
- 字体：复用主应用既有 `@fontsource/inter` 引入，不重复引入。
- 已知风险：`color-mix()` / `backdrop-filter` 在 Electron 目标版本的表现需在 PoC 阶段实测。

### 9.3 面板 Provider 闭包

- 必需：`I18nContext`（`AgentChatPanelProps.t` 来源）；`streamingStore` 为模块单例，无需 Provider。
- 若 import 闭包触发 `appShellContexts` 依赖：在适配层以 props / 默认值补位，不修改 `packages/ide` 内部实现。
- PoC 验收：在终端抽屉内挂载面板，无 shell 运行时报错、无主应用样式回流、面板内 antd 实例外观正确。

### 9.4 chatRpc 契约与路由

- `FeatureEnvelope`：`featureType: 'app' | 'terminal' | 'wallpaper' | 'browser'` + `featureContext` 白名单字段（`mode` / `terminalSnapshot` / `quickActions` / `browserTab` / `screenshotId`）。
- 解析器 `parseFeatureEnvelope` 按 `parseKnowledgeBaseIds` 既有模式实现（先写 Jest）：非法 `featureType`、越界字段、类型不符一律拒绝并返回可区分错误码。
- 路由：全部 `featureType` 进入 `runIdeChatTurn`，`featureContext` 经 `turnContext` 组装；terminal 的 claude/opencode 模式转 `codeCliAcp`。
- 事件契约：复用 ide 轮次既有流式事件，不新增 IPC 通道。

### 9.5 域行为重建落点

| 域 | 落点 | 复用 |
|---|---|---|
| terminal | `aiRuntime/ide/chat/` 下新增域提示词拼装与模式分流；工具注册进 `buildIdeToolSet()` | `agents/terminal/prompts/*.md`、`terminalTools`、`terminalIpcBridge`、既有 `terminalSnapshot` 管线 |
| wallpaper | ide 侧系统提示词片段 + 5 工具注册 | `agents/wallpaper/prompts/system_prompt.md`、`ai/tools/wallpaper/*` |
| browser | `aiRuntime/ide/browser/playwrightTool.ts` 新增 `drag` / `dialog` action | `humanizedActions` 的鼠标序列、`page.on('dialog')` |

`fill` 与旧逐字 `type` 的语义差异：P2 用依赖 keydown 序列的真实站点验证；不可接受时以 `press_key` 组合补齐，不保留旧工具。

### 9.6 会话与项目绑定

- 侧边栏入口：`useContextProject` 基于 cwd（终端）/ 标签（Edge）/ 壁纸目录（壁纸）计算默认 project root，会话头部提供切换入口。
- 操作台：`AgentLeftSidebar` 提供项目与线程列表，`AgentAgentCenterColumn` 提供对话区；thread 列表与 IDE 同源（`useThreads` / `useThreadActions`）。
- 旧 `use*ConversationSessions` 与 `edge-ai-stream:*` 通道随 P4 删除；历史会话不迁移。

### 9.7 错误处理与可观测

- chatRpc 错误码区分：envelope 非法 / 域上下文缺失 / 轮次执行失败 / ACP 启动失败。
- 渲染层：面板错误边界 + 可重试；所有触发后端的交互强制 loading（项目规则）。
- 退役窗口期保留 `observability` 埋点，P4 后再切指标源。

### 9.8 测试与验收映射

| 需求 | 测试 |
|---|---|
| 四入口统一渲染 / 插槽 | 渲染层 smoke + 插槽注入/缺省 Jest |
| 共享 thread / 上下文绑定 | `useThreads` 集成用例 + 人工双侧核对 |
| 样式隔离与主题跟随 | postcss 产物快照 + 选择器交集脚本 + 人工四检 |
| 内核分流与域行为 | chatRpc 契约 Jest、域提示词组装 Jest、工具注册 Jest |
| 终端三模式 | 模式分流 Jest + 端到端人工 |
| Edge 标签上下文 | 请求 payload 断言 |
| 浏览器动作对等 | `drag` / `dialog` 行为测试 |
| 旧体系退役 | import 图校验脚本 + 全量 Jest |
| 管理页切源 | 13 页逐页回归清单 + 关键页 Jest |

### 9.9 新增风险登记

| # | 风险 | 等级 | 缓解 |
|---|---|---|---|
| R15 | 13 页全量切源与四入口替换同期推进，回归面过大 | 高 | P3 内部分批（先 AgentManager / FeatureSettings / TraceSettings，再其余 10 页），每批独立回归与提交 |
| R16 | 构建期 CSS 插件影响 HMR 与首屏构建耗时 | 中 | 虚拟模块 + 缓存；P0 实测 dev 启动与热更 |
| R17 | ACP 模式在非 IDE 窗口的会话/审批交互缺失 | 中 | P2 与终端抽屉联调，审批闸门沿用既有实现 |
| R18 | `drag` / `dialog` 在真实站点兼容性不足 | 中 | P2 行为测试 + 真实站点抽样；未通过不得删 G3a |

## 决策 9：面板副作用隔离（A5 实测定稿）

> 依据：`docs/ai-yuna-replacement/panel-import-closure.md`（227 文件闭包；CSS 0 处；真实副作用 5 文件 / 16 处）。原「import 面板无副作用」的假设被证伪。

- **必须切断（I/O 与可冲突注册）**：
  1. `packages/ide/src/config/setupAxios.ts`：`axiosInstance` 改为**惰性代理**（首次属性访问时创建实例并安装拦截器），新增 `ensureAxios()` 幂等入口；模块加载不再 `axios.create`。
  2. `packages/ide/src/utils/backendReady.ts`：顶层 `ipcRenderer.once('backend:ready')` 与 `invokeMessage` 移入 `ensureBackendReady()`，由 `ensureAxios()` 首调时触发；模块加载零 IPC。
  3. `utils/request.ts` 的 `export const request = axiosInstance` 保持签名不变（代理对象），调用方无感。
- **幂等守卫（保留 eager，登记为已接受）**：
  1. `monacoSetup.ts` 的 `loader.config({ monaco })` 与 `monacoEnvironment.ts` 的 `installMonacoEnvironment()` 加 `globalThis` 单次守卫；重复 import 不产生第二次注册。
  2. `I18nContext.tsx` 的 `globalThis.__yunaI18nContext` 写入是 Fast Refresh 安全模式，非 I/O，保留。
- **入口收敛**：新增 `packages/ide/src/features/yuna/panelEntry.ts`，主应用仅从此入口 import 面板/侧栏/中心列与必要类型，禁止深链引用 `features/yuna/**`；由检查脚本在 `rules:check` 中拦截深链。
- **验收**：
  1. 新增 Jest：`import '../panelEntry'` 后断言无 `window.electron.ipcRenderer.once/invokeMessage` 调用、无 `axios.create` 调用、Monaco 配置最多一次。
  2. `scanPanelImports` 真实副作用基线中，`backendReady` / `setupAxios` 两类归零；Monaco 与 I18n 标记为 `accepted-global`。
  3. IDE 侧既有行为不回退（185 测试全绿）。
- **不选「独立窗口/进程承载」**：thread 共享与交互成本高，且当前副作用可在模块层收敛。
- **不选「主应用侧幂等兜底」单独使用**：会保留隐式耦合，且双 axios 实例在主应用已有 `setupAxios` 的前提下难以保证拦截器顺序。

## 决策 10：featureContext 持久化策略（C1 确认）

- **选择**：**保留持久化与回放**——`featureContext` 注入块随 `modelContent` 落盘，后续轮次按既有机制回放。
- **理由**：延续既有 `turnContext` 行为，终端快照/标签上下文对后续追问有价值，避免"只对首轮生效"的割裂体验。
- **接受风险**：终端快照可能含敏感输出并被长期留存（R20）；后续如需脱敏，单独评估出站与回放链路，不阻塞本期。
- **已知未覆盖路径**：`chat:editResend`、`chat:send` 的 `mode='team'` 分支、`queue:enqueue` 当前不承载信封，属静默回落 `app` → 统一登记到 P2-8 补齐，禁止在渲染层接线前保持现状。
- **新增风险**：
  - R19：信封旁路（editResend / team / queue）导致域上下文丢失或校验绕过 | 高 | P2-8 补齐三类入口，接入后补端到端用例。
  - R20：`featureContext`（终端快照/URL）随消息持久化与回放 | 中 | 用户已确认保留；在隐私策略中登记，必要时后续加脱敏。

