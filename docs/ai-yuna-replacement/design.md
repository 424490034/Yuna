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

## 决策 4：内核统一 = `ideAsync/chatRpc` + `featureType` 委托旧域 agent

- **选择**：四入口全部走 yuna 传输（`axiosInstance` + `NodeIPCServerUrl` → `chatRpc.ts` → `aiRuntime/ide/chat`），请求体新增 `featureType: 'app' | 'terminal' | 'wallpaper' | 'browser'`；`chatRpc` 按 featureType 把域轮次**委托**旧 `aiRuntime/agents/{terminal,wallpaper}` 域 agent 执行。
- **理由**：
  - 旧域 agent（`aiRuntime/agents/*`，主进程共 1,414 文件的 aiRuntime 底座）承载 edge/terminal/wallpaper 的专属系统提示与行为，委托可 **100% 保真**，避免逐条重建+回归；
  - 会话、线程、队列、审批、ACP 等公共能力统一收敛到 `aiRuntime/ide/chat`（200+ core 文件，已有 terminalSnapshot 注入先例：`aiRuntime/ide/chat/__tests__/terminalSnapshotInjection.test.ts`）；
  - 所有入口共享 yuna thread 存储 → 无缝互通。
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
    featureType ∈ {terminal, wallpaper} → 委托 agents/<domain> 域 agent 轮次
    featureType = browser/app           → 走 ide 常规轮次（上下文经 turnContext 注入）
  ```
- **不选「UI 换 yuna、内核不动」**：`YuanMessagePart`（AI SDK parts）与 yuna `ChatMessage`/segments/ACP 事件双模型适配层实测为最难路径。
- **不选「全部 yuna 原生化」**：域 prompt 迁移需逐条行为等价回归，工期 +2~3 周，且丢弃已稳定的域 agent。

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
