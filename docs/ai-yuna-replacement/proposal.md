# 主应用 AI 面板统一到 yuna（操作台 + AI 侧边栏替换）

## Why（问题与目标）

当前仓库内并存**两套完整 AI 对话体系**：

| 体系 | 位置 | 规模 | 内核 |
|---|---|---|---|
| 旧版 | `src/renderer/src/components/ai/shared` + 各 feature 适配层 | 548 文件 / 91,708 行（含 98 个测试） | `aiRuntime/agents/{app,desktop,edge,terminal,wallpaper}` + IPC 流 |
| 新版 yuna | `src/renderer/packages/ide/src/features/yuna` | 907 文件 / 198,147 行 TS+TSX + 46,644 行 CSS（含 185 个测试） | `aiRuntime/ide/*` + `ideAsync/chatRpc` + ACP |

问题：

1. **双份维护**：Composer、消息渲染、工具卡、传输层等能力两套并行开发，功能与修复要做两遍。
2. **体验割裂**：主应用操作台（OperatingFloor）与 IDE yuna 的「项目 + 对话」模型是两套交互，用户心智无法复用。
3. **会话孤岛**：操作台、Edge 侧栏、终端抽屉、壁纸抽屉各自维护会话，互不相通。

**目标**：

1. 主应用**操作台**改为 yuna agent 页面的「项目列表 + 对话框」设计与操作模型。
2. 各 **AI 侧边栏/抽屉**（Edge / 终端 / 壁纸）直接沿用 editor 右侧对话框（`AgentChatPanel`）。
3. 内核统一走 yuna 的 `ideAsync/chatRpc`，按 `featureType` 分流；terminal / wallpaper 域行为在 `aiRuntime/ide` 侧**重建**（不委托旧域 agent）。
4. 所有入口共享同一批 yuna thread，**用户无缝切换**。

## What Changes（变更范围）

- **替换 4 个入口**：
  - `src/renderer/src/features/edgeElectron/components/AiSidebar`（Edge AI 侧栏）
  - `src/renderer/src/features/terminal/shared/components/TerminalAiDrawer`（终端 AI 抽屉）
  - `src/renderer/src/features/videoDesktop/components/WallpaperAiDrawer`（壁纸 AI 抽屉）
  - `src/renderer/src/features/ai/pages/OperatingFloor`（操作台，改用「项目 + 对话框」设计）
- **样式层**：构建期从 yuna 源 CSS（8 个入口级文件 / 37,168 行）生成 `.yuna-scope` 作用域副本，产物不入库；面板根固定 `data-ui-style="mac-codex"`，`data-color-scheme` 跟随主应用明暗。
- **组件层**：直接 `import` `packages/ide` 的 `AgentChatPanel`、`AgentLeftSidebar`、`AgentAgentCenterColumn`（单份维护，不复制组件树）。
- **面板插槽**：为 `AgentChatPanel` 增加 4 个通用插槽（`headerExtra` / `senderPrefix` / `aboveMessages` / `footer`），承载终端模式选择器、快捷指令等入口定制。
- **内核层**：**全量 yuna 内核**——`chatRpc` 增加 `featureType` 与域上下文字段；terminal / wallpaper 域行为在 `aiRuntime/ide` 侧重建（域与 plan 模式零耦合，重建量 +3~5 天）。
- **旧 AI 体系整体退役**（本方案核心增量）：
  - 删除 `aiRuntime/runtimes/claudeCode/**`（49 文件 ~935KB）
  - 删除旧 FeatureAgents 6 域 agent + `createFeatureAgent` + `agents/shared/*`（~14 文件）
  - 删除 `agents/edge/edgePlaywright/tools/**` 浏览器 AI 工具栈（13 文件 ~50KB），由 yuna `aiRuntime/ide/browser/` 承接（先补 `drag` / `dialog` 两个 action）
  - 删除旧 Mastra 专属部分（`agents/subagents/{mastraAgentFactory,mastraToolAdapter,mastraProviderRegistry,mastraModelResolver}`）、旧流式核心 `core/stream/**`（34 文件）、旧 nodeServer AI 路由（~20 路由）
  - 旧 plan 模式渲染层随 `ai/shared` 清退；主进程 plan 契约随 FeatureAgents 退场
  - **保留清单**：`codeCli/**`（yuna 共用）、`gateway/**`、`observability/**`、`mcp/**`、`channels/**`（OpenClaw 渠道）、`edge/edgeIpc/**`（Edge 浏览器本体）、`runtimes/dsh/**`
- **浏览器入口**：页面理解由 yuna 内置浏览器主导，Edge 侧栏只传当前标签 URL/标题作为上下文。
- **数据层**：**历史会话直接丢弃**；四入口统一持久化到 yuna thread；侧边栏入口按当前上下文（终端 cwd / Edge 标签 / 壁纸目录）自动绑定 project root，可在面板头部切换。
- **管理页**：13 个 AI 管理页数据源全量切换至 yuna；**基线核对：FeatureSettings 本无执行模式配置**（入口在 composer `executionModeTool`，随 `ai/shared` 在 P4-4 退场），页面侧只补回归测试。
- **清退**：删除 `components/ai/shared` 及四个入口的旧 AI 实现与其失效引用。

## Non-Goals（非范围）

- **不下线** `features/ai` 下其余 13 个管理页（AgentManager、KnowledgeBase、Translate、Gateway、Channels、McpManager、PromptManager、SkillManager、LocalModel、CodeCli、FeatureSettings、FileProcessor、TraceSettings）——但需切数据源到 yuna 内核。
- **不做**历史会话迁移/兼容（直接丢弃）。
- **不做** Edge「用户点选页面元素 → 高亮 → 摘要卡 → 提问」交互（二期，本期用截图 + 标签上下文替代）。
- **不迁移**旧 `ai/shared` 中的云同步（`sync/`）、AIMedia 多媒体生成、引用（citations）、翻译浮层等能力。
- **不重构** `packages/ide` 的内部实现（仅按需加插槽与 browser action，不动其业务逻辑）。
- **不改**主应用 13 个管理页所依赖的 openclaw 模型/Agent 配置体系。
- **不删** `codeCli` / `gateway` / `observability` / `mcp` / `channels`（OpenClaw 渠道）/ `edgeIpc`（Edge 浏览器本体）/ `runtimes/dsh` 等与旧体系共用的底座。

## Success Criteria（验收标准）

1. 四个入口均渲染 yuna `AgentChatPanel` 视觉与操作模型；操作台呈现「项目列表 + 对话框」结构。
2. 操作台、Edge、终端、壁纸入口与 IDE yuna **共享同一批 thread**（一处新建会话，另一处可见）；侧边栏会话默认绑定当前上下文项目。
3. 终端三模式（resident / Claude / OpenCode）+ 终端快照注入可用；壁纸快捷指令可用；知识库 / 技能 / 联网开关可用。
4. 页面理解由 yuna 内置浏览器承担，Edge 侧栏传递当前标签 URL/标题；**拖拽与原生弹窗处理不弱于旧实现**（yuna `playwrightTool` 补 `drag` / `dialog`）。
5. **样式零污染**：主应用 `html/body` 重置、antd 全局外观、类名交集、CSS 变量四项检测全部通过；面板明暗随主应用切换。
6. 旧 `components/ai/shared`（91,708 行）与四个入口旧实现清退；`runtimes/claudeCode`（49 文件 ~935KB）、旧 FeatureAgents、旧 edgePlaywright AI 工具栈、旧 subagent Mastra 部分、旧流式核心与旧 nodeServer AI 路由按 G1-G4 顺序退场，**保留清单零误删**。
7. 主进程新增域路由、域行为重建与退役逻辑具备 Jest 测试（TDD）；13 个管理页切源后无失效入口，OpenClaw 渠道收发端到端可用（实证无需 ACP 切换）。
