# P4-1 引用分层盘点（components/ai/shared）

> 性质：只读分析产物。未修改任何源码、openspec 或其它 docs；未执行 `git add` / `git commit` / `git push`。
> 分支：`vite` ｜ 基线提交：`22fe648f3dce36544d89af0260c7b4be7e1d1393`（B3 已提交）
> 扫描时间：2026-10-27 10:57:44 +08:00（fix round 2 重新冻结）
> 基线数量：**36 个文件**。`git grep -l "components/ai/shared" -- src/renderer/src` 返回 **36 个 tracked**；加 `--untracked` 同为 36（无未跟踪差异）。
> re-review 时快照为「35 tracked + 1 untracked」（`TerminalAiDrawer.test.tsx`）；该文件已随 `12c7cb42`（终端抽屉接入 yuna 面板）入库，当前 HEAD=`22fe648` 下为 tracked，故本轮统一按 **36 tracked** 冻结并逐条列出。
> **路径说明（2026-11-04）**：Edge 相关源码已由 eatures/edge/** 整体并入 eatures/edgeElectron/**；文中旧路径仅用于标识当时的审计/迁移对象，现行实现请按新目录核对。


本轮变化（相对 fix round 1）：

1. **文件身份变化**：`TerminalPanel.test.tsx` 已重写为不再引用 `components/ai/shared`，移出清单；清单第 36 个引用改为 `TerminalAiDrawer/__tests__/TerminalAiDrawer.test.tsx`（第 21、67 行，test-only）。总数仍为 36。
2. `TerminalAiDrawer/index.tsx` 已随终端抽屉 yuna 化提交，shared 引用固定为 2 处（第 4、5 行：`ResizableAiDrawer` / `UseAiChatResult` type）。
3. 保留上一轮已通过的修订：`AiFloatingButton` 四入口专用=**否**；两个会话 hook 保留类型后再删；`point-to-yuna` 行含 `yuna target` 列；引入 design 8.5；新增 composer 能力行。

## 0. 生成方式（可机械复现）

```powershell
# 引用文件全集（36 个 tracked；当前工作区结果，HEAD=22fe648）
git grep -l "components/ai/shared" -- src/renderer/src

# 含未跟踪文件复核（结果同为 36，无差异）
git grep -l --untracked "components/ai/shared" -- src/renderer/src

# 逐文件 import 行号与符号
git grep -n "components/ai/shared" -- src/renderer/src
```

补充事实：

- `src/renderer/src` 之外的仓库范围（含 `src/renderer/packages/ide`，即 yuna）对 `components/ai/shared` 的引用数为 **0**，两套体系无交叉 import。
- 36 个文件中 **4 个为注释命中、无真实 import**（见 §7）。
- `TerminalPanel.test.tsx` 仍存在，但已无 shared 引用，**不计入**本清单；其同目录的 `TerminalAiDrawer.test.tsx` 是本轮第 36 个引用。
- 命中路径同时包含 `../../components/ai/shared`、`components/ai/shared/...` 与 barrel `components/ai/shared`，未发现 `@/` 别名或二次 barrel 转发导致的漏扫。
- 索引状态说明：`git status` 中新增文件的 `A` 标记是控制器为生成 review package 执行 `git add -N`（intent-to-add）所致，**不是本代理操作**；本代理全程只写本文件。

## 1. 分类口径与判定规则

| 分类 | 判定规则（本次执行口径） |
| --- | --- |
| `delete-with-old` | 引用方本身属于旧入口实现/旧组件自身/旧 AI API 胶水层；旧实现退场后该引用随之消失（文件删除或被整体重写） |
| `point-to-yuna` | 引用方是长期保留的页面/宿主/管理页，引用符号必须改指 yuna 面板或 yuna 内核（逐行给出 `yuna target`） |
| `keep-for-management` | 引用方是保留的管理页，或终端/桌面等长期 UI，或仍需保留类型的会话 hook；被引符号需保留/抽取/重写后再删（逐行写清保留符号） |
| `test-only` | 仅测试文件引用/mock，随被测实现迁移或删除 |
| 疑似误判 | 扫描命中但无真实 import（仅注释/路径头），无法归入上述四类 |

> 说明：入口抽屉/侧栏的「重写」按建单口径视为旧实现退场（`delete-with-old`）；但被明确要求复用/保留的容器、类型与触发按钮，相应符号在能力聚合与备注中单列。

## 2. 全量分类总表（36/36）

> 表内按 `git grep -l` 的路径序排列。re-review 指出的第 36 个引用 `TerminalAiDrawer.test.tsx` 落在 **#27**（`__tests__` 目录排在 `hooks`/`index.tsx` 之前）；**#36** 仍为 `videoDesktop/layout/index.tsx`。全表共 36 行，与 §9 清单逐行对应。

| # | 文件（相对仓库根） | import 行号 | 导入符号 | 分类 | yuna target | P4 处置/备注 |
| ---: | --- | --- | --- | --- | --- | --- |
| 1 | `src/renderer/src/apis/aiRuntime/desktop.ts` | 4 | `AiChatSseEvent`（type） | delete-with-old | — | 旧 desktop SSE 解析，仓库内零消费，随旧 API 删除 |
| 2 | `src/renderer/src/apis/aiRuntime/edge.ts` | 28 | `AiChatSseEvent`（type） | delete-with-old | — | 仅被 `shared/V2ChatContent` 与 `EdgeSkillPicker` 消费，随旧 API 删除 |
| 3 | `src/renderer/src/components/ai/shared/Messages/Inputbar/composer/tools/components/__tests__/KnowledgeBaseButton.test.tsx` | 1 | 无（文件路径注释） | 疑似误判 | — | 从引用统计剔除；该测试随 `KnowledgeBaseButton` 在 P4 删除 |
| 4 | `src/renderer/src/components/ai/shared/Messages/Inputbar/composer/tools/definitions/executionModeTool.tsx` | 71 | 无（说明性注释） | 疑似误判 | — | 从引用统计剔除；文件本身按 P4-4 随执行模式渲染层删除 |
| 5 | `src/renderer/src/components/ai/shared/providers/AiSharedThemeProvider.tsx` | 1 | 无（文件头注释） | 疑似误判 | — | 从引用统计剔除；符号级保留需求由 C4「主题 Provider」承接 |
| 6 | `src/renderer/src/features/ai/pages/AgentManager/components/AgentChatContent.tsx` | 12, 13, 14, 15, 16 | `ChatShell`、`V2ChatContentChat`、`AiChatPanelConfig`（type）、`AiSharedThemeProvider`、`XProviderWrapper` | point-to-yuna | `panelEntry.AgentChatPanel` + `AgentChatPanelProps`；壳上下文用 `AppShellProviders` / `I18nProvider`；会话走 yuna thread + `chatRpc` | 与 design 8.5 一致；P3-5 先迁 yuna，P4 才能删 shared |
| 7 | `src/renderer/src/features/ai/pages/AgentManager/components/__tests__/AgentChatContent.test.tsx` | 16, 27, 62, 72 | `jest.mock`：`ChatShell`、`V2ChatContentChat`、`AiSharedThemeProvider`、`XProviderWrapper` | test-only | `panelEntry.AgentChatPanel` mock | 随 `AgentChatContent` 迁移改 mock 目标 |
| 8 | `src/renderer/src/features/ai/pages/CodeCli/components/InstallSettingsDialog.tsx` | 18 | `usePreference` | keep-for-management | — | 保留符号 `usePreference`；抽取到通用 hooks 后再删（仅依赖 `NodeIPCServerUrl` + `useRequest`） |
| 9 | `src/renderer/src/features/ai/pages/McpManager/components/McpServerDetailDrawer.tsx` | 15 | `Markdown` | keep-for-management | — | 保留符号 `Markdown`；抽取（依赖 `CodeBlock`/`Link`，均为 react-markdown + 样式） |
| 10 | `src/renderer/src/features/ai/pages/McpManager/components/__tests__/McpServerDetailDrawer.test.tsx` | 37 | `jest.mock`：`Markdown` | test-only | — | 随 `Markdown` 抽取改 mock 路径 |
| 11 | `src/renderer/src/features/ai/pages/OperatingFloor/hooks/useAppAiPanel.ts` | 3–6, 7, 9, 10, 11 | `useAiChat`、`UseAiChatResult`（type）、`useEnsureActiveSessionSend`、`useConversationSessions`、`ChatMessage`（type）、`FileUIPart`（type） | delete-with-old | — | 随操作台重写删除（改用 yuna thread/`chatRpc`） |
| 12 | `src/renderer/src/features/ai/pages/OperatingFloor/index.tsx` | 10, 11, 12, 13, 14, 15, 22, 23, 25, 26 | `UnifiedAiChatPanel`、`ChatShell`、`ConversationsResourceList`、`RightPanel`、`RightPanelProvider`、`RightPanelContentCard`、`AiSharedThemeProvider`、`XProviderWrapper`、`RightPanelCapability`（type）、`TraceTab` | delete-with-old | — | 随操作台重构删除；trace 由 yuna/ TraceSettings 承接 |
| 13 | `src/renderer/src/features/ai/pages/Translate/index.tsx` | 18 | `useSmoothStream` | keep-for-management | — | 保留符号 `useSmoothStream`；抽取到通用 hooks（仅依赖 react） |
| 14 | `src/renderer/src/features/ai/pages/Translate/components/TranslateOutputPane.tsx` | 6 | `SafeMarkdown` | keep-for-management | — | 保留符号 `SafeMarkdown`（依赖 `AiSharedThemeProvider`，需先解耦主题） |
| 15 | `src/renderer/src/features/edge/components/AiSidebar/EdgeChatPanel.tsx` | 7, 8, 9 | `UnifiedAiChatPanel`、`AiSharedThemeProvider`、`XProviderWrapper` | delete-with-old | — | 随 Edge 侧栏重写删除 |
| 16 | `src/renderer/src/features/edge/components/AiSidebar/components/AiToggleButton.tsx` | 1 | `AiFloatingButton` | keep-for-management | — | 保留符号 `AiFloatingButton`；抽取为通用按钮（纯 antd + styled，无共享状态） |
| 17 | `src/renderer/src/features/edge/components/AiSidebar/components/EdgeContextInfo.tsx` | 4 | `ContextCard` | delete-with-old | — | 随 Edge 侧栏重写删除 |
| 18 | `src/renderer/src/features/edge/components/AiSidebar/components/EdgeSkillPicker.tsx` | 3, 4 | `SkillInfo`（type）、`SkillPicker` | delete-with-old | — | 随 Edge 侧栏重写删除；技能选择由 yuna composer 承接 |
| 19 | `src/renderer/src/features/edge/components/AiSidebar/hooks/useEdgeAiPanel.ts` | 7 | `useUnifiedStreamSendingStore` | delete-with-old | — | 随 Edge 侧栏重写删除 |
| 20 | `src/renderer/src/features/edge/components/AiSidebar/hooks/useEdgeConversationSessions.ts` | 6 | `useConversationSessions` | delete-with-old | — | 随 Edge 侧栏重写删除（无保留类型被外部引用） |
| 21 | `src/renderer/src/features/edge/components/AiSidebar/types.ts` | 26–39 | 12 个 `ChatElement*` 类型（语义属性/状态/关系/页面上下文/意图/动作等） | delete-with-old | — | 元素选择属 Q2 延后；删除前确认 Edge 元素选择入口已下线 |
| 22 | `src/renderer/src/features/edge/layout/Content/index.tsx` | 11 | `AiPanelLayout` | point-to-yuna | `AgentLeftSidebar` + `AgentAgentCenterColumn` / `AgentChatPanel`（`.yuna-scope` 容器） | Edge 布局保留，面板部分改 yuna |
| 23 | `src/renderer/src/features/edgeElectron/index.tsx` | 25, 26–29 | `useUnifiedStreamSendingStore`、`hasUnifiedStreamSender`、`sendViaUnifiedStream` | point-to-yuna | `useYunaPanelProps`；发送改 `chatRpc`（`chat:send`）+ yuna thread store | 删除 `edge-ai-stream:*` 通道（P4-3）后改指 |
| 24 | `src/renderer/src/features/openclaw/stores/chat-compat.ts` | 10 | 无（说明性注释） | 疑似误判 | — | 从引用统计剔除；该 store 属 OpenClaw 兼容层，与本轮清退无关 |
| 25 | `src/renderer/src/features/terminal/components/ToolBar/index.tsx` | 13 | `AiFloatingButton` | keep-for-management | — | 保留符号 `AiFloatingButton`；先抽取，否则降级为 delete-with-old |
| 26 | `src/renderer/src/features/terminal/index.tsx` | 21, 22 | `useAiChat`、`useEnsureActiveSessionSend` | point-to-yuna | `useYunaPanelProps` + `chatRpc`（terminal `featureType`） | 宿主页保留，会话源改 yuna |
| 27 | `src/renderer/src/features/terminal/shared/components/TerminalAiDrawer/__tests__/TerminalAiDrawer.test.tsx` | 21, 67 | `jest.mock`：`ResizableAiDrawer`；`import()` 类型 `UseAiChatResult` | test-only | — | 本轮第 36 个引用（B3 后已入库）；随抽屉 yuna 化；`ResizableAiDrawer` 抽取后改 mock 路径、`UseAiChatResult` 改 `YunaPanelChatSource`。注：同目录 `TerminalPanel.test.tsx` 已无 shared 引用，不在清单内 |
| 28 | `src/renderer/src/features/terminal/shared/components/TerminalAiDrawer/hooks/useTerminalConversationSessions.ts` | 5, 6 | `useConversationSessions`、`UseAiChatResult`（type） | keep-for-management | — | **重写/抽取类型后再删**：保留导出类型 `TerminalConversationSessions`（被 `TerminalAiDrawer/index.tsx:6` 引用）；旧 `useConversationSessions` 运行时实现随 P4 删除 |
| 29 | `src/renderer/src/features/terminal/shared/components/TerminalAiDrawer/index.tsx` | 4, 5 | `ResizableAiDrawer`、`UseAiChatResult`（type） | point-to-yuna | `ResizableAiDrawer` 抽取为通用抽屉壳；`UseAiChatResult` → `YunaPanelChatSource`（`features/ai/yunaPanel/types`）；面板已由 `adapters/TerminalPanel` 挂 `AgentChatPanel` | 已部分完成 yuna 化，P4 前只剩 2 处 shared 依赖 |
| 30 | `src/renderer/src/features/terminalIntegration/components/TerminalIntegrationTitleBar.tsx` | 5 | `AiFloatingButton` | keep-for-management | — | 保留符号 `AiFloatingButton`；先抽取 |
| 31 | `src/renderer/src/features/terminalIntegration/components/TerminalPane.tsx` | 7 | `AiFloatingButton` | keep-for-management | — | 保留符号 `AiFloatingButton`；先抽取 |
| 32 | `src/renderer/src/features/terminalIntegration/index.tsx` | 26–29, 30, 31 | `useAiChat`、`AiChatMessage`（type）、`useEnsureActiveSessionSend`、`FileUIPart`（type） | point-to-yuna | `useYunaPanelProps` + `chatRpc`（terminal `featureType`） | 宿主页保留，会话源改 yuna |
| 33 | `src/renderer/src/features/videoDesktop/components/WallpaperAiDrawer/hooks/useWallpaperConversationSessions.ts` | 5, 6 | `useConversationSessions`、`UseAiChatResult`（type） | keep-for-management | — | **重写/抽取类型后再删**：保留导出类型 `WallpaperConversationSessions`（被 `WallpaperAiDrawer/index.tsx:15` 引用）；旧运行时实现随 P4 删除 |
| 34 | `src/renderer/src/features/videoDesktop/components/WallpaperAiDrawer/index.tsx` | 4–7, 8, 9, 10, 13, 14 | `UnifiedAiChatPanel`、`FeatureSlots`（type）、`PromptGroupConfig`（type）、`ResizableAiDrawer`、`AiSharedThemeProvider`、`UseAiChatResult`（type）、`FileUIPart`（type） | point-to-yuna | `AgentChatPanel` + 4 插槽；`PromptGroupConfig` → yuna `promptGroups`；`ResizableAiDrawer` 抽取；`UseAiChatResult` → `YunaPanelChatSource` | P1-6 重写抽屉内容 |
| 35 | `src/renderer/src/features/videoDesktop/layout/DesktopToolBar.tsx` | 8 | `AiFloatingButton` | keep-for-management | — | 保留符号 `AiFloatingButton`；先抽取 |
| 36 | `src/renderer/src/features/videoDesktop/layout/index.tsx` | 9, 10, 13 | `useAiChat`、`useEnsureActiveSessionSend`、`FileUIPart`（type） | point-to-yuna | `useYunaPanelProps` + `chatRpc`（wallpaper `featureType`） | 宿主页保留，会话源改 yuna |

## 3. 分类汇总

| 分类 | 数量 | 占比 |
| --- | ---: | ---: |
| delete-with-old | 10 | 27.8% |
| point-to-yuna | 8 | 22.2% |
| keep-for-management | 11 | 30.6% |
| test-only | 3 | 8.3% |
| 疑似误判（无真实 import） | 4 | 11.1% |
| **合计** | **36** | 100% |

按目录分布：

| 目录 | 文件数 |
| --- | ---: |
| `features/edge/**`（AiSidebar + edge layout） | 8 |
| `features/terminal/**` + `features/terminalIntegration/**` | 8（含 1 个测试） |
| `features/videoDesktop/**` | 4 |
| `features/ai/pages/OperatingFloor/**` | 2 |
| `features/ai/pages/AgentManager/**` | 2 |
| `features/ai/pages/{McpManager,Translate,CodeCli}/**` | 5 |
| `apis/aiRuntime/**` | 2 |
| `components/ai/shared/**`（自引用/注释） | 3 |
| `features/openclaw/**`（注释） | 1 |
| `features/edgeElectron/**` | 1 |
| **合计** | **36** |

## 4. 按能力聚合

> 同一文件可跨能力重复计数；「四入口专用」指是否仅服务被替换的四个入口。

| # | 能力 | 引用文件数 | 涉及符号 | 是否四入口专用 | P4 处置建议 |
| ---: | --- | ---: | --- | --- | --- |
| C1 | 聊天气泡与面板装配 | 7 | `UnifiedAiChatPanel`、`ChatShell`、`V2ChatContentChat`、`AiChatPanelConfig`、`PromptGroupConfig`、`FeatureSlots`、`ConversationsResourceList`、`ResizableAiDrawer` | 否（含管理页 `AgentChatContent`） | 面板整体随四入口重写删除；`ResizableAiDrawer`（+`ChatShell/useResizeDrag`）先抽取；`AgentChatContent` 先切 yuna |
| C2 | 会话状态与流式 Hook | 12 | `useAiChat`、`UseAiChatResult`、`AiChatMessage`、`AiChatSseEvent`、`useEnsureActiveSessionSend`、`useConversationSessions`、`ChatMessage` | 是（含各入口宿主页与测试） | 整体删除；入口改 yuna thread + `chatRpc`；drawer 内部用 `YunaPanelChatSource` 适配 |
| C3 | 传输层（统一流式发送） | 2 | `useUnifiedStreamSendingStore`、`hasUnifiedStreamSender`、`sendViaUnifiedStream` | 是（Edge 侧栏/Electron 宿主） | 删除；P4-3 的 `edge-ai-stream:*` IPC 通道同步下线 |
| C4 | 主题/Provider 包裹 | 6 | `AiSharedThemeProvider`、`XProviderWrapper` | 否（含管理页） | 由 yuna `.yuna-scope` + 自身主题承接；`AgentChatContent` 迁移后随删 |
| C5 | 消息渲染（Markdown） | 3 | `Markdown`、`SafeMarkdown` | 否（McpManager、Translate） | 抽取 `Markdown`；`SafeMarkdown` 另需解除对 `useAiSharedThemeContext` 的依赖（`SafeMarkdown.tsx:10,164`） |
| C6 | 右栏与追踪面板 | 1 | `RightPanel`、`RightPanelProvider`、`RightPanelContentCard`、`RightPanelCapability`、`TraceTab` | 是（仅 OperatingFloor） | 随操作台重写删除；TraceSettings 页自身保留，trace 展示由 yuna 侧提供 |
| C7 | 入口触发按钮 | 5 | `AiFloatingButton` | **否**（5 处长期 UI：Edge 开关、终端工具栏/标题栏/窗格、桌面工具栏） | 抽取为通用按钮；不抽取则 5 处触发入口随 shared 一并失效 |
| C8 | Edge 上下文卡 / 技能选择 / 面板布局 / 元素语义类型 | 4 | `ContextCard`、`SkillPicker`、`SkillInfo`、`AiPanelLayout`、12 个 `ChatElement*` 类型 | 是（仅 Edge） | 随 Edge 侧栏重写删除；技能选择由 yuna composer 承接；元素选择属 Q2 延后项 |
| C9 | 流式平滑渲染 | 1 | `useSmoothStream` | 否（Translate） | 抽取到通用 hooks（仅依赖 react） |
| C10 | 偏好持久化 | 1 | `usePreference` | 否（CodeCli） | 抽取到通用 hooks（仅依赖 `NodeIPCServerUrl` + `useRequest`） |
| C11 | Composer（`Messages/Inputbar/composer/**`） | 1 | `usePreference` | 否（仅 CodeCli） | 外部直接 import 仅 `usePreference` 一条，**确认无漏项**；composer 其余部分（工具卡/执行模式/知识库按钮等）仅 shared 内部引用，随 P4 整目录删除 |
| C12 | 自引用注释（无 import） | 4 | — | — | 从依赖图剔除，不参与删除决策 |

## 5. 四个入口的直接依赖清单

### 5.1 Edge 入口（AiSidebar，9 个文件）

| 文件 | 行号 | 符号 |
| --- | --- | --- |
| `features/edge/components/AiSidebar/EdgeChatPanel.tsx` | 7 / 8 / 9 | `UnifiedAiChatPanel` / `AiSharedThemeProvider` / `XProviderWrapper` |
| `features/edge/components/AiSidebar/components/AiToggleButton.tsx` | 1 | `AiFloatingButton` |
| `features/edge/components/AiSidebar/components/EdgeContextInfo.tsx` | 4 | `ContextCard` |
| `features/edge/components/AiSidebar/components/EdgeSkillPicker.tsx` | 3 / 4 | `SkillInfo` / `SkillPicker` |
| `features/edge/components/AiSidebar/hooks/useEdgeAiPanel.ts` | 7 | `useUnifiedStreamSendingStore` |
| `features/edge/components/AiSidebar/hooks/useEdgeConversationSessions.ts` | 6 | `useConversationSessions` |
| `features/edge/components/AiSidebar/types.ts` | 26–39 | 12 个 `ChatElement*` 类型 |
| `features/edge/layout/Content/index.tsx` | 11 | `AiPanelLayout` |
| `features/edgeElectron/index.tsx` | 25 / 26–29 | `useUnifiedStreamSendingStore` / `hasUnifiedStreamSender`、`sendViaUnifiedStream` |

> 间接宿主：`features/edge/index.tsx` 组装 `AiSidebar`/`AiToggleButton`/`useEdgeAiPanel`，但自身无 `components/ai/shared` 直接 import，故不在 36 内。

### 5.2 TerminalAiDrawer（终端 AI 抽屉，8 个文件，含 1 个测试）

| 文件 | 行号 | 符号 |
| --- | --- | --- |
| `features/terminal/shared/components/TerminalAiDrawer/index.tsx` | 4 / 5 | `ResizableAiDrawer` / `UseAiChatResult`（type） |
| `features/terminal/shared/components/TerminalAiDrawer/hooks/useTerminalConversationSessions.ts` | 5 / 6 | `useConversationSessions` / `UseAiChatResult`（type） |
| `features/terminal/shared/components/TerminalAiDrawer/__tests__/TerminalAiDrawer.test.tsx` | 21 / 67 | `jest.mock` `ResizableAiDrawer` / `import()` 类型 `UseAiChatResult`（同目录 `TerminalPanel.test.tsx` 已无 shared 引用，不计入） |
| `features/terminal/index.tsx` | 21 / 22 | `useAiChat` / `useEnsureActiveSessionSend` |
| `features/terminal/components/ToolBar/index.tsx` | 13 | `AiFloatingButton` |
| `features/terminalIntegration/index.tsx` | 26–29 / 30 / 31 | `useAiChat`、`AiChatMessage` / `useEnsureActiveSessionSend` / `FileUIPart` |
| `features/terminalIntegration/components/TerminalIntegrationTitleBar.tsx` | 5 | `AiFloatingButton` |
| `features/terminalIntegration/components/TerminalPane.tsx` | 7 | `AiFloatingButton` |

### 5.3 WallpaperAiDrawer（壁纸 AI 抽屉，4 个文件）

| 文件 | 行号 | 符号 |
| --- | --- | --- |
| `features/videoDesktop/components/WallpaperAiDrawer/index.tsx` | 4–7 / 8 / 9 / 10 / 13 / 14 | `UnifiedAiChatPanel`、`FeatureSlots` / `PromptGroupConfig` / `ResizableAiDrawer` / `AiSharedThemeProvider` / `UseAiChatResult` / `FileUIPart` |
| `features/videoDesktop/components/WallpaperAiDrawer/hooks/useWallpaperConversationSessions.ts` | 5 / 6 | `useConversationSessions` / `UseAiChatResult` |
| `features/videoDesktop/layout/index.tsx` | 9 / 10 / 13 | `useAiChat` / `useEnsureActiveSessionSend` / `FileUIPart` |
| `features/videoDesktop/layout/DesktopToolBar.tsx` | 8 | `AiFloatingButton` |

### 5.4 OperatingFloor（操作台，2 个文件）

| 文件 | 行号 | 符号 |
| --- | --- | --- |
| `features/ai/pages/OperatingFloor/index.tsx` | 10 / 11 / 12 / 13 / 14 / 15 / 22 / 23 / 25 / 26 | `UnifiedAiChatPanel` / `ChatShell` / `ConversationsResourceList` / `RightPanel` / `RightPanelProvider` / `RightPanelContentCard` / `AiSharedThemeProvider` / `XProviderWrapper` / `RightPanelCapability` / `TraceTab` |
| `features/ai/pages/OperatingFloor/hooks/useAppAiPanel.ts` | 3–6 / 7 / 9 / 10 / 11 | `useAiChat`、`UseAiChatResult` / `useEnsureActiveSessionSend` / `useConversationSessions` / `ChatMessage` / `FileUIPart` |

## 6. 与 `design.md` 决策 8.2 / 8.5 交叉核对

| 核对项 | 结论 |
| --- | --- |
| 8.2 保留清单是否包含 `components/ai/shared` 任一条目 | 否。8.2 条目本身均为 `src/main` 主进程路径（`aiRuntime/**`、`nodeServer/**`），本清单与「必保项」无直接冲突；但需修正表述：8.2 的保留**理由**关联到渲染层管理页——`aiRuntime/codeCli/**` 服务 CodeCli 设置页、`aiRuntime/observability/**` 服务 TraceSettings 页，因此这两页依赖的主进程底座不受本次删除影响，不代表渲染层 shared 能力也被保留 |
| 8.5 管理页处置口径 | 8.5 明确「管理页不下线，但需按新内核调整数据来源」，并直接点名 **AgentManager 的 `AgentChatContent`（ai/shared 5 处）→ 聊天内容迁 yuna 面板**，与本报告 `point-to-yuna` 判定一致；同时列出 FeatureSettings / TraceSettings / CodeCli / Translate 等 13 页。但 8.5 未展开 CodeCli / Translate 的 shared 依赖（`usePreference`、`Markdown`、`SafeMarkdown`、`useSmoothStream`），这些仍需按 §8 前置抽取 |
| 8.3 / 8.4 是否影响本清单 | 8.3 为降级冻结（主进程耦合），8.4 为浏览器 action 缺口，二者均不直接引用 `components/ai/shared`，无新增冲突 |
| 8.2 保留 `core/stream/types.ts` 是否影响本清单 | 否。渲染侧 `AiChatSseEvent` 定义在待删的 `components/ai/shared/hooks/useAiChat.ts:42`，与主进程 `core/stream/types.ts` 不同源；`apis/aiRuntime/{desktop,edge}.ts` 必须与 shared 同批删除 |
| 与 proposal「13 管理页不下线」的冲突 | **存在 4 处能力缺口**：`Markdown`（McpManager）、`SafeMarkdown` + `useSmoothStream`（Translate）、`usePreference`（CodeCli）。design 8.2/8.5 未覆盖渲染侧共享渲染/hook 能力，直接整目录删除会误删管理页依赖 |
| 与「终端/壁纸抽屉复用容器」的冲突 | **存在 1 处**：`ResizableAiDrawer` 被 `TerminalAiDrawer`/`WallpaperAiDrawer` 复用（任务 P1-5/P1-6 明确），且其自身依赖 `ChatShell/useResizeDrag`，需在 P4 前抽取 |
| 与「入口触发按钮保留」的冲突 | **存在 1 处**：`AiFloatingButton` 被 5 处长期 UI 引用（Edge 开关、终端工具栏/标题栏/窗格、桌面工具栏），design 未列，需先抽取 |

## 7. 疑似误判清单（无真实 import，需人工确认）

| # | 文件 | 行号 | 命中内容 | 判定 | 建议 |
| ---: | --- | --- | --- | --- | --- |
| 1 | `src/renderer/src/components/ai/shared/Messages/Inputbar/composer/tools/components/__tests__/KnowledgeBaseButton.test.tsx` | 1 | 首行文件路径注释 | 注释命中 | 从引用统计剔除；该测试随 `KnowledgeBaseButton` 在 P4 删除 |
| 2 | `src/renderer/src/components/ai/shared/Messages/Inputbar/composer/tools/definitions/executionModeTool.tsx` | 71 | 「优先使用 featureType（components/ai/shared 独立体系的内置 Agent）」说明注释 | 注释命中 | 从引用统计剔除；文件本身按 P4-4 随执行模式渲染层删除 |
| 3 | `src/renderer/src/components/ai/shared/providers/AiSharedThemeProvider.tsx` | 1 | 文件头注释 | 注释命中 | 从引用统计剔除；符号级保留需求由 C4「主题 Provider」承接 |
| 4 | `src/renderer/src/features/openclaw/stores/chat-compat.ts` | 10 | 模块说明注释（OpenClaw composer 兼容层来源说明） | 注释命中 | 从引用统计剔除；该 store 属 OpenClaw 兼容层，与本轮清退无关 |

### 7.1 分类边界项（已归类，但建议 P4 执行前确认）

| 文件 | 当前归类 | 争议点 | 建议 |
| --- | --- | --- | --- |
| `features/edge/components/AiSidebar/components/AiToggleButton.tsx` | keep-for-management | 文件位于将重写的 `AiSidebar` 目录内，但开关按钮本身长期保留 | 若 `AiFloatingButton` 抽取，则本文件改为本地实现；否则随 AiSidebar 重写删除 |
| `features/terminal/components/ToolBar/index.tsx`、`TerminalIntegrationTitleBar.tsx`、`TerminalPane.tsx`、`videoDesktop/layout/DesktopToolBar.tsx` | keep-for-management | 触发按钮非管理页能力，但属长期 UI | 优先抽取 `AiFloatingButton`；不抽取则降级为 `delete-with-old` |
| `TerminalAiDrawer/index.tsx` | point-to-yuna | 已重写为 yuna 适配层，仅剩 `ResizableAiDrawer` + `UseAiChatResult`；若容器不抽取则无法退场 | 先抽取 `ResizableAiDrawer`，再用 `YunaPanelChatSource` 替换 `UseAiChatResult` |
| `WallpaperAiDrawer/index.tsx` | point-to-yuna | 抽屉文件在 P1 被重写，旧实现整体消失，亦可判 `delete-with-old` | 以「文件保留 + 符号改指 yuna」为准；`ResizableAiDrawer` 单独抽取 |
| `useTerminalConversationSessions.ts`、`useWallpaperConversationSessions.ts` | keep-for-management | 文件本身属旧会话实现，但导出类型仍被保留抽屉引用 | 抽取 `TerminalConversationSessions` / `WallpaperConversationSessions` 类型（或重写 hook 为 yuna thread 会话管理）后再删旧实现 |
| `AgentChatContent.tsx` | point-to-yuna | 管理页保留，但聊天区整体替换，也可判 `delete-with-old` 后新建组件 | 需 P3-5 先切 yuna，P4 才能删除其 5 个 shared 依赖 |

## 8. 主要风险与 P4 前置动作

| 优先级 | 风险 | 依据 | 前置动作 |
| --- | --- | --- | --- |
| P0 | `AgentChatContent`（AgentManager 管理页）直接依赖旧聊天引擎 `V2ChatContentChat` + `ChatShell` + 主题 Provider；若先删 shared，Agent 管理页聊天预览不可用 | `AgentChatContent.tsx:12–16`；design 8.5 | P3-5 完成 AgentManager 切 yuna 后再删 |
| P0 | 三张管理页共享能力未在 8.2/8.5 展开：`Markdown`、`SafeMarkdown`（依赖主题上下文）、`useSmoothStream`、`usePreference` | 总表 #8/#9/#13/#14；C5/C9/C10/C11 | P4 前抽取到 `components/common` 或 `hooks`，并解除 `SafeMarkdown` → `AiSharedThemeProvider` 依赖 |
| P1 | 终端/壁纸抽屉复用 `ResizableAiDrawer`，其依赖 `ChatShell/useResizeDrag` | 总表 #27/#29/#34；`ResizableAiDrawer/index.tsx:18` | 与 `useResizeDrag` 一并抽取为独立组件；同步改 `TerminalAiDrawer.test.tsx:21` mock 路径 |
| P1 | 5 处长期 UI 使用 `AiFloatingButton` | 总表 #16/#25/#30/#31/#35 | 抽取为通用按钮组件（当前实现仅 antd + styled，无共享状态） |
| P1 | 抽屉会话 hook 的类型被保留抽屉直接引用，直接删除旧实现会导致 typecheck 失败 | 总表 #28/#33；`TerminalAiDrawer/index.tsx:6`、`WallpaperAiDrawer/index.tsx:15` | 抽取/重写 `TerminalConversationSessions`、`WallpaperConversationSessions` 类型后再删旧实现 |
| P2 | Edge 元素选择类型（12 个 `ChatElement*`）随 `AiSidebar/types.ts` 删除，`edge/layout/Content` 仍 import `CapturedElement` | `edge/layout/Content/index.tsx:12`（间接） | 与 Q2「元素选择延后」保持一致，删除前确认 Edge 元素选择入口已下线 |
| P2 | 操作台右栏 `TraceTab` 删除后，操作台 trace 视图空缺 | 总表 #12 | 由 yuna panel 或 TraceSettings 页承接，P3-1 重写时确认 |

## 9. 附录：36 个引用文件全量清单（对照组）

> 与 `git grep -l "components/ai/shared" -- src/renderer/src` 输出逐行一致（36 tracked / 36）；`--untracked` 复核同为 36（无差异）。

```text
src/renderer/src/apis/aiRuntime/desktop.ts
src/renderer/src/apis/aiRuntime/edge.ts
src/renderer/src/components/ai/shared/Messages/Inputbar/composer/tools/components/__tests__/KnowledgeBaseButton.test.tsx
src/renderer/src/components/ai/shared/Messages/Inputbar/composer/tools/definitions/executionModeTool.tsx
src/renderer/src/components/ai/shared/providers/AiSharedThemeProvider.tsx
src/renderer/src/features/ai/pages/AgentManager/components/AgentChatContent.tsx
src/renderer/src/features/ai/pages/AgentManager/components/__tests__/AgentChatContent.test.tsx
src/renderer/src/features/ai/pages/CodeCli/components/InstallSettingsDialog.tsx
src/renderer/src/features/ai/pages/McpManager/components/McpServerDetailDrawer.tsx
src/renderer/src/features/ai/pages/McpManager/components/__tests__/McpServerDetailDrawer.test.tsx
src/renderer/src/features/ai/pages/OperatingFloor/hooks/useAppAiPanel.ts
src/renderer/src/features/ai/pages/OperatingFloor/index.tsx
src/renderer/src/features/ai/pages/Translate/components/TranslateOutputPane.tsx
src/renderer/src/features/ai/pages/Translate/index.tsx
src/renderer/src/features/edge/components/AiSidebar/EdgeChatPanel.tsx
src/renderer/src/features/edge/components/AiSidebar/components/AiToggleButton.tsx
src/renderer/src/features/edge/components/AiSidebar/components/EdgeContextInfo.tsx
src/renderer/src/features/edge/components/AiSidebar/components/EdgeSkillPicker.tsx
src/renderer/src/features/edge/components/AiSidebar/hooks/useEdgeAiPanel.ts
src/renderer/src/features/edge/components/AiSidebar/hooks/useEdgeConversationSessions.ts
src/renderer/src/features/edge/components/AiSidebar/types.ts
src/renderer/src/features/edge/layout/Content/index.tsx
src/renderer/src/features/edgeElectron/index.tsx
src/renderer/src/features/openclaw/stores/chat-compat.ts
src/renderer/src/features/terminal/components/ToolBar/index.tsx
src/renderer/src/features/terminal/index.tsx
src/renderer/src/features/terminal/shared/components/TerminalAiDrawer/__tests__/TerminalAiDrawer.test.tsx
src/renderer/src/features/terminal/shared/components/TerminalAiDrawer/hooks/useTerminalConversationSessions.ts
src/renderer/src/features/terminal/shared/components/TerminalAiDrawer/index.tsx
src/renderer/src/features/terminalIntegration/components/TerminalIntegrationTitleBar.tsx
src/renderer/src/features/terminalIntegration/components/TerminalPane.tsx
src/renderer/src/features/terminalIntegration/index.tsx
src/renderer/src/features/videoDesktop/components/WallpaperAiDrawer/hooks/useWallpaperConversationSessions.ts
src/renderer/src/features/videoDesktop/components/WallpaperAiDrawer/index.tsx
src/renderer/src/features/videoDesktop/layout/DesktopToolBar.tsx
src/renderer/src/features/videoDesktop/layout/index.tsx
```

## 10. 校验记录

| 项 | 值 |
| --- | --- |
| 生成命令 | `git grep -l "components/ai/shared" -- src/renderer/src`；含未跟踪复核 `git grep -l --untracked ...`（行号取自 `git grep -n` 同命令） |
| 生成时间 | 2026-10-27 10:57:44 +08:00 |
| 生成时分支 / 提交 | `vite` / `22fe648f3dce36544d89af0260c7b4be7e1d1393`（B3 已提交） |
| 命令返回文件数 | 36 tracked；`--untracked` 同为 36（无未跟踪差异） |
| 报告 §2 数据行数 | 36 |
| 报告 §9 清单条数 | 36 |
| 一一对应校验 | 通过（`Compare-Object` 无差异；逐文件行号覆盖校验通过） |
| 分类合计 | 10 + 8 + 11 + 3 + 4 = 36 |
| 与 re-review 快照的差异 | re-review 时 `TerminalAiDrawer.test.tsx` 为 untracked（35 tracked + 1 untracked）；该文件已在 `12c7cb42` 入库，当前为 tracked，故本轮统一按 36 tracked 冻结，文件身份与行号保持一致（21、67） |
| 复核时间 | 2026-10-27 10:59:29 +08:00（tracked 36 / `--untracked` 36，清单未变） |
| git 索引状态 | 仅本报告显示 `A`，系控制器执行 `git add -N` 生成 review package 所致，非本代理操作；本代理未执行 git add/commit/push |

> 注意：扫描期间仍有子代理在改终端抽屉与 wallpaper 域代码。本报告为上述提交与时间点的只读快照；P4 执行前应以同一命令（含 `--untracked`）复核一次。

---

## 11. P4-2 前置审计与零引用清理（2026-10-28）

> 本节保留 §1–§10 的 36 文件历史基线，仅追加 B1 抽取后（`8632aac5`）的最新事实。
> 范围仅限 `src/renderer/src/components/ai/shared`；主进程 `nodeServer/server/ai/shared` 是另一目录，不计入本节。
> 本轮未执行 `git add` / `git commit` / `git push`。

### 11.1 当前引用数（B1 抽取后 + 零引用清理后）

| 指标 | 历史基线（§1–§10，`22fe648`） | 当前（`8632aac5` + 本轮清理） |
| --- | ---: | ---: |
| 引用 `components/ai/shared` 的渲染层文件 | 36 | **3** |
| 真实 import 行 | 32 | **3** |
| `components/ai/shared` 代码文件 | 536 | **471** |
| 其中测试文件 | — | 94 |
| barrel `shared/index.ts` 引用 | 有 | **0（已删除）** |

复核命令：

```powershell
# 渲染层真实 import（排除 shared 目录内自引用与注释）
git grep -n "components/ai/shared" -- src/renderer/src

# AST 复核口径：Node + TypeScript AST，解析 import/export/require/动态 import/jest.mock，
# 以相对路径/@ 别名解析到实际文件后统计入边；临时脚本未入库

# 长期代码旧路径守卫
pnpm exec jest src/renderer/src/components/ai/__tests__/sharedPathGuard.test.ts --runInBand
```

### 11.2 剩余引用表（3 处，全部为 P4-2 blocker）

| # | 引用方（file:line） | 被引 shared 文件 | 符号 | 性质 | `components/ai/base` 是否有替代 |
| ---: | --- | --- | --- | --- | --- |
| 1 | `src/renderer/src/apis/aiRuntime/edge.ts:28` | `components/ai/shared/hooks/useAiChat.ts` | `AiChatSseEvent`（type） | 旧 Edge SSE API 胶水层；该文件仅被 `shared/V2ChatContent/index.tsx:25` 与 `shared/hooks/useV2ChatOverrides.ts:27` 引用 | **无**；但该能力随旧 `V2ChatContent` 退场，不需要迁移到 base |
| 2 | `src/renderer/src/features/edge/components/AiSidebar/hooks/useEdgeAiPanel.ts:7`（使用点 66–67） | `components/ai/shared/stores/unifiedStreamSending.ts` | `useUnifiedStreamSendingStore` | Edge 侧栏判断当前 topic 是否正在发送 | **无**；base 仅有 `transport/unifiedStreamSender`（发送注册点），不含发送态 store；yuna 侧由 `useYunaEmbeddedChat` / `useYunaPanelRuntimeState` 提供流式态 |
| 3 | `src/renderer/src/features/edge/components/AiSidebar/hooks/useEdgeConversationSessions.ts:6` | `components/ai/shared/hooks/useConversationSessions.ts` | `useConversationSessions` | Edge 会话列表/新建/重命名/删除 | **无**；yuna 侧由 `useYunaEmbeddedThreads`（`threads:*`）承接 |

### 11.3 本轮删除清单（66 个零引用文件）

判定口径：以仓库全量 `src` 为扫描范围，AST 解析静态 import、`export ... from`、`require`、动态 `import()`、`jest.mock`；一个文件同时满足以下条件才删除：

1. 没有任何外部（含 `src/main`、测试、其他 shared 文件）导入；
2. 删除其他零引用文件后，仍无存活导入方（迭代不动点）；
3. 不承载任何外部引用（3 个 blocker 文件全部保留）。

按能力分组（逐文件删除，未整目录删除）：

```text
# shared 顶层 barrel / 类型 barrel
src/renderer/src/components/ai/shared/index.ts
src/renderer/src/components/ai/shared/types/index.ts
src/renderer/src/components/ai/shared/types/transport.ts
src/renderer/src/components/ai/shared/hooks/index.ts
src/renderer/src/components/ai/shared/transport/index.ts

# B1 抽取后的零引用过渡壳
src/renderer/src/components/ai/shared/AiPanelLayout/index.tsx
src/renderer/src/components/ai/shared/ResizableAiDrawer/index.tsx
src/renderer/src/components/ai/shared/ResizableAiDrawer/DrawerErrorBoundary.tsx
src/renderer/src/components/ai/shared/Messages/Markdown/index.ts

# 旧面板/列表/右栏/技能选择
src/renderer/src/components/ai/shared/UnifiedAiChatPanel/index.tsx
src/renderer/src/components/ai/shared/UnifiedAiChatPanel/styles.ts
src/renderer/src/components/ai/shared/RightPanel/index.ts
src/renderer/src/components/ai/shared/RightPanel/RightPanel.tsx
src/renderer/src/components/ai/shared/RightPanel/RightPanelContentCard.tsx
src/renderer/src/components/ai/shared/ResourceList/index.ts
src/renderer/src/components/ai/shared/ResourceList/ConversationsResourceList.tsx
src/renderer/src/components/ai/shared/ResourceList/base/ResourceList.tsx
src/renderer/src/components/ai/shared/ResourceList/base/ResourceListContext.ts
src/renderer/src/components/ai/shared/ResourceList/base/ResourceListProvider.tsx
src/renderer/src/components/ai/shared/ResourceList/base/ResourceListUiService.ts
src/renderer/src/components/ai/shared/ResourceList/base/VirtualList.tsx
src/renderer/src/components/ai/shared/SkillPicker/index.tsx
src/renderer/src/components/ai/shared/SkillPicker/SkillCard.tsx
src/renderer/src/components/ai/shared/SkillPicker/styles.ts
src/renderer/src/components/ai/shared/ContextCard/index.tsx
src/renderer/src/components/ai/shared/ContextCard/styles.ts
src/renderer/src/components/ai/shared/ThinkBlock/index.tsx
src/renderer/src/components/ai/shared/ChatShell/index.ts

# 旧 Composer Agent 变体与消息大纲
src/renderer/src/components/ai/shared/Messages/Inputbar/composer/PromptVariableToken.tsx
src/renderer/src/components/ai/shared/Messages/Inputbar/composer/preset.ts
src/renderer/src/components/ai/shared/Messages/Inputbar/composer/quickPanel/bridge.ts
src/renderer/src/components/ai/shared/Messages/Inputbar/composer/tools/registry.ts
src/renderer/src/components/ai/shared/Messages/Inputbar/composer/tools/types.ts
src/renderer/src/components/ai/shared/Messages/Inputbar/composer/useComposerEditor.ts
src/renderer/src/components/ai/shared/Messages/Inputbar/composer/variants/AgentComposer.tsx
src/renderer/src/components/ai/shared/Messages/Inputbar/composer/variants/SelectedModelsTrigger.tsx
src/renderer/src/components/ai/shared/Messages/Inputbar/composer/variants/agentComposerTokens.ts
src/renderer/src/components/ai/shared/Messages/Inputbar/composer/variants/agent/AgentConversationControls.tsx
src/renderer/src/components/ai/shared/Messages/Inputbar/composer/variants/agent/AgentLabel.tsx
src/renderer/src/components/ai/shared/Messages/Inputbar/composer/variants/agent/accessiblePath.ts
src/renderer/src/components/ai/shared/Messages/Inputbar/composer/variants/agent/agentDraftCache.ts
src/renderer/src/components/ai/shared/Messages/Inputbar/composer/variants/agent/useAgentResourceMentionSource.tsx
src/renderer/src/components/ai/shared/Messages/Inputbar/composer/variants/shared/entityReferenceContext.ts
src/renderer/src/components/ai/shared/Messages/components/MessageOutline/MessageOutline.tsx
src/renderer/src/components/ai/shared/Messages/components/MessageOutline/MessageOutline.styles.ts
src/renderer/src/components/ai/shared/Messages/components/MessageOutline/MessageOutline.types.ts
src/renderer/src/components/ai/shared/Messages/utils/messageDeleteAvailability.ts

# 旧 Hooks / 传输 / 同步能力
src/renderer/src/components/ai/shared/hooks/useEnsureActiveSessionSend.ts
src/renderer/src/components/ai/shared/hooks/useFileOcr.ts
src/renderer/src/components/ai/shared/transport/RAFBuffer.ts
src/renderer/src/components/ai/shared/transport/TopicStreamSubscription.ts
src/renderer/src/components/ai/shared/transport/streamDispatchCoordinator.ts
src/renderer/src/components/ai/shared/sync/index.ts
src/renderer/src/components/ai/shared/sync/SyncStatusIndicator.tsx
src/renderer/src/components/ai/shared/sync/useAgentSessionSync.ts
src/renderer/src/components/ai/shared/sync/useCodeCliSync.ts
src/renderer/src/components/ai/shared/sync/useFileUploadHistorySync.ts
src/renderer/src/components/ai/shared/sync/useNotificationSettingsSync.ts
src/renderer/src/components/ai/shared/sync/usePromptSync.ts
src/renderer/src/components/ai/shared/sync/useWebBrowserBookmarkSync.ts
src/renderer/src/components/ai/shared/sync/useWebBrowserCookieSync.ts
src/renderer/src/components/ai/shared/sync/useWebBrowserDownloadSync.ts
src/renderer/src/components/ai/shared/sync/useWebBrowserHistorySync.ts
src/renderer/src/components/ai/shared/sync/useWebBrowserSessionSync.ts
src/renderer/src/components/ai/shared/sync/useWebBrowserSettingsSync.ts
src/renderer/src/components/ai/shared/sync/useWebSearchHistorySync.ts
```

随删除而清空的本地目录（Git 不跟踪空目录）：

```text
shared/AiPanelLayout
shared/ContextCard
shared/ResizableAiDrawer
shared/SkillPicker
shared/ThinkBlock
shared/UnifiedAiChatPanel
shared/Messages/components/MessageOutline
shared/Messages/Inputbar/composer/variants/agent
```

未删除（仍被引用，保持原样）：`hooks/useAiChat.ts`、`hooks/useConversationSessions.ts`、`stores/unifiedStreamSending.ts`。

### 11.4 下一步抽取/退场清单（P4-2 blocker）

| 优先级 | blocker | 消费方 | 建议动作 | 是否已在 `components/ai/base` 有可替代实现 |
| --- | --- | --- | --- | --- |
| P0 | `hooks/useAiChat.ts`（`AiChatSseEvent`） | `apis/aiRuntime/edge.ts:28` | 与旧 `V2ChatContent` 同批删除 `apis/aiRuntime/{desktop,edge}.ts`；不要迁入 base | **否**（base 无 SSE 事件类型，也无需新增） |
| P0 | `stores/unifiedStreamSending.ts` | `useEdgeAiPanel.ts:7` | P4-3 将 Edge 发送态改接 yuna `useYunaEmbeddedChat` / `useYunaPanelRuntimeState` 后删除 store | **否**（base 只有 `transport/unifiedStreamSender` 发送注册点） |
| P0 | `hooks/useConversationSessions.ts` | `useEdgeConversationSessions.ts:6` | P4-3 用 yuna `useYunaEmbeddedThreads`（`threads:*`）替换 Edge 会话 hook，再删除 `use*ConversationSessions` | **否**（base 不含会话管理） |

> 结论：`components/ai/base` 已覆盖 B1 抽取的 9 项基础能力，但**不覆盖**上述 3 项；它们不是「缺抽取」，而是「随旧入口退场」的 P4-3/P4-4 删除对象。完成 3 项后 `components/ai/shared` 的渲染层引用即可归零。

### 11.5 新增 import 守卫

新增 `src/renderer/src/components/ai/__tests__/sharedPathGuard.test.ts`：

- 扫描范围：`features/ai/pages`（含 OperatingFloor 与 13 个管理页）、`features/ai/yunaPanel`、四入口（Edge `AiSidebar`、`TerminalAiDrawer`、`WallpaperAiDrawer`、OperatingFloor 已含）。
- 禁止：解析后落入 `components/ai/shared` 的 import/export/require/动态 import；允许 `components/ai/base`。
- 白名单仅保留 3 项 blocker 中的 2 项 Edge 存量（`useEdgeAiPanel.ts`、`useEdgeConversationSessions.ts`），并额外断言白名单与现存引用一一对应，防止白名单失效或新增旧路径。

### 11.6 本轮校验记录

| 项 | 结果 |
| --- | --- |
| renderer tsc（`tsgo --noEmit -p tsconfig.renderer.json`） | 通过 |
| Jest：`sharedPathGuard.test.ts` | 2 passed |
| Jest：四入口 `legacyKernelDetached` + `traceDecommission` | 5 suites / 10 tests passed |
| ESLint（改动文件） | 通过 |
| `pnpm run rules:check` | 通过 |
| git 提交 | **未提交**（工作区删除 66 文件，未 stage） |

---

## 12. P4-3 Edge 旧链路退场（2026-10-28）

> 范围：Edge / EdgeElectron 入口与 `apis/aiRuntime/edge.ts`；不涉及渠道、AgentManager、主进程 chat 文件（并行改动）。
> 本轮未执行 `git add` / `git commit` / `git push`。

### 12.1 剩余 blocker

| 指标 | P4-2 末（本节前） | P4-3 末（本节后） |
| --- | ---: | ---: |
| `components/ai/shared` 渲染层引用 | 3 | **0** |
| 其中 Edge 相关 | 2 | **0** |
| 其中旧 Edge SSE API | 1 | **0** |
| `sharedPathGuard` 白名单 | 2 | **0** |

结论：P4-2 表列的 3 个 blocker 已全部退出渲染层引用。`components/ai/shared` 目录本身仍在，等待 P4-2 整目录删除批次。

### 12.2 删除清单

| 文件 | 说明 |
| --- | --- |
| `features/edge/components/AiSidebar/hooks/useEdgeAiPanel.ts` | 旧面板状态 + 旧会话 + `unifiedStreamSending` 发送态 + 旧 `sendExtraBody` 组装 |
| `features/edge/components/AiSidebar/hooks/useEdgeConversationSessions.ts` | 旧 `useConversationSessions` Edge 封装 |

同步移除的旧链路：

- `features/edge/index.tsx`、`features/edgeElectron/index.tsx` 不再调用上述 hook；面板展开状态改为本地 `useState`，会话/发送/审批全部由 yuna 嵌入会话持有。
- `EdgeChatPanel` 删除 `conversationSessions`、`sendExtraBody`、`selectedElement`、元素选择与手动截图等旧内核入参。
- `EdgePanel` 删除 `legacySessionId` 兼容入参；诊断探针 `legacySessionId` 改为 `sessionId`（取 yuna 当前线程 id）。
- `apis/aiRuntime/edge.ts` 删除旧 SSE（`fetchEdgeAiStream`）、旧非流式对话、意图/书签/技能与旧会话 CRUD，仅保留仍被 `V2ChatContent` 使用的兄弟分支接口。
- `EdgeChatPanel` / `edgeElectron` 不再把元素选择状态传给侧栏（元素选择触发入口已在 P4 前下线）。

### 12.3 替代接线

| 旧能力 | 新接线 |
| --- | --- |
| 发送 / 停止 / 审批 | `useEdgeYunaChat` → `useEdgeYunaSession` → yuna `chat:send` / `chat:abort` |
| 会话列表 / 新建 / 切换 | `useYunaEmbeddedThreads` → yuna `threads:*` |
| 流式等待态 / 诊断 | `useStreamingChat` + `EdgeYunaProbeSnapshot` |
| 附件 / 截图 | `useEdgeScreenshot` + browser 信封 `screenshotId` |
| 项目上下文 | `useContextProject` → 新建线程 `cwd` |
| 分支重发（V2 仍在使用） | `useEdgeAIMessagesCreateSibling` / `useEdgeAIMessagesSetActiveBranch` |

> `V2ChatContent` 仍被 AgentManager 使用，故未删除；`apis/aiRuntime/edge.ts` 仅保留其兄弟分支接口。

### 12.4 回归测试

| 场景 | 用例 |
| --- | --- |
| 发送 | `useEdgeYunaChat.test.tsx`：browser 信封、当前标签、结构化片段 |
| 停止 | `useEdgeYunaChat.test.tsx`：`stopGeneration` 触发 `chat:abort` |
| 会话切换 | `useEdgeYunaChat.test.tsx`：`threads:select` 后加载目标线程消息并更新活动会话 |
| 错误 / 加载 | `useEdgeYunaChat.test.tsx`：建会失败本地化错误、等待态与 done 释放；`EdgePanel.test.tsx`：失败轮重试 |
| 附件 | `useEdgeYunaChat.test.tsx`：截图一次性附加、结构化图片/文件片段 |
| 项目切换 | `useEdgeYunaChat.test.tsx`：切换 cwd 后新建线程使用新项目根；`EdgeHeader.test.tsx`：项目栏切换 loading |
| 旧 shared 隔离 | 新增 `features/edge/__tests__/sharedDetached.test.ts`：Edge 入口与 Edge AI API 不得引用 `components/ai/shared` |
| 旧内核隔离 | `legacyKernelDetached.test.ts` 移除待退场 skip 文件，全目录扫描 |

### 12.5 校验记录

| 项 | 结果 |
| --- | --- |
| Jest `src/renderer/src/features/edge --runInBand --forceExit` | 16 suites / 79 tests passed |
| Jest `sharedPathGuard` + `e2eDiagnostics` | 2 suites / 4 tests passed |
| renderer tsc（`tsgo --noEmit -p tsconfig.renderer.json`） | 仅剩并行 AgentManager 既有报错；Edge / EdgeElectron 无新增报错 |
| ESLint（改动文件） | 通过 |
| `pnpm run rules:check` | 通过 |
| git 提交 | **未提交** |

---

## 13. P4-2 / P4-4 整目录删除（2026-10-28）

> 分支 `vite`，基线 HEAD `2cca1b7a`。本轮未执行 `git add` / `git commit` / `git push`。
> 范围：渲染层 `src/renderer/src/components/ai/shared` 整目录、旧 plan 渲染层、Edge SSE 渲染侧传输。
> 主进程 `nodeServer/server/ai/shared` 与主进程 `edge-ai-stream` 通道属于另一目录/另一层，本轮不动。

### 13.1 删除规模

| 项 | 数值 |
| --- | ---: |
| 删除文件 | **472** |
| 删除行数 | **66,557** |
| 删除字节 | **2,382,280** |
| 删除目录 | `src/renderer/src/components/ai/shared`（含 40+ 子目录，整目录移除） |

随目录删除的旧 plan 渲染层：

- `shared/Messages/components/ToolRenderers/ExitPlanModeToolRenderer.tsx`
- `shared/Messages/Inputbar/composer/tools/definitions/executionModeTool.tsx`（含测试）
- `shared/Messages/Inputbar/composer/tools/definitions/permissionModeTool.tsx`
- `shared/Messages/Inputbar/composer/components/ClaudePermissionModeSelector.tsx`（含测试）

随目录删除的 Edge 渲染侧传输/流常量：

- `shared/transport/IpcChatTransport.ts`（订阅 `edge-ai-stream:chunk|done|error`）
- `shared/transport/SSEChatTransport.ts`、`shared/transport/EventSourceStream.ts`、`shared/transport/TopicStreamSubscription.ts`、`shared/transport/streamDispatchCoordinator.ts`

### 13.2 删除前置校验（全部满足）

| # | 校验项 | 结果 |
| ---: | --- | --- |
| 1 | `git grep -n "components/ai/shared" -- src` | 渲染层 **0 条真实 import**（命中仅为守卫测试与注释） |
| 2 | AST 口径 import/export/require/动态 import | **0**（含测试与 `src/main`） |
| 3 | `git grep -n "IpcChatTransport\|edge-ai-stream" -- src/renderer` | 仅待删 `shared/**` 自身 + `legacyKernelScan.ts` 禁用名单常量 |
| 4 | 旧 plan 渲染层位置 | 全部位于 `shared/**` 内，无外部引用 |
| 5 | `pnpm exec tsc -p tsconfig.renderer.json --noEmit` | 仅既有 dap 报错，无 shared 悬空 |

### 13.3 零引用证据（可复现）

```powershell
# 删除前：渲染层真实 import 为 0（命中仅为守卫/注释）
git grep -nE "from ['\"][^'\"]*ai/shared|require\(['\"][^'\"]*ai/shared" -- src
git grep -n "components/ai/shared" -- src/renderer/src

# 删除后：无 import，仅守卫/断言/注释文本
git grep -n "components/ai/shared" -- src
git grep -n "IpcChatTransport\|edge-ai-stream" -- src/renderer
```

### 13.4 保留清单

| 位置 | 保留内容 | 说明 |
| --- | --- | --- |
| `components/ai/base`（21 文件） | `CodeBlock` / `Link` / `Markdown` / `SafeMarkdown` / `markdownStyles` / `types`；`AiFloatingButton`；`AiPanelLayout`；`ResizableAiDrawer`；`transport/unifiedStreamSender`；`types/{chatElement,file,parts,partsGuards,partsTypes}`（含测试） | 四入口与管理页的长期唯一依赖 |
| `src/main/utils/nodeServer/server/ai/shared` | `streamChat.ts`、`sseIntegrityStrip.ts` | 主进程共享流，与渲染层组件目录无关 |
| 主进程 `edge-ai-stream` 通道 | `src/main/consts/index.ts`、`aiRuntime/core/stream/listeners/IpcWebContentsListener.ts` | 运行时推送通道保留；渲染侧订阅方已随 shared 删除 |

### 13.5 守卫更新

`src/renderer/src/components/ai/__tests__/sharedPathGuard.test.ts` 重写为「shared 目录已删除（禁止回引）」：

- 旧共享目录不再存在（`statSync` 断言缺失）；
- 长期代码不得引用已删除的 shared 目录（说明符兜底 + 解析路径双判）；
- 允许长期代码引用 `components/ai/base`（并断言存在 base 引用样本，避免空扫描）；
- shared 引用集合为空。

### 13.6 残余引用（仅注释/守卫，无 import）

| 文件 | 行 | 性质 |
| --- | ---: | --- |
| `src/main/utils/nodeServer/consts/__tests__/traceDecommission.test.ts` | 61 | 断言 `TraceTab` 已删除，必须保留 |
| `src/renderer/src/features/edge/__tests__/sharedDetached.test.ts` | 1 / 22 / 124 | Edge 隔离守卫 |
| `src/renderer/src/components/ai/__tests__/sharedPathGuard.test.ts` | 1 / 147–149 / 267 | 本轮守卫自身 |
| `src/renderer/src/features/openclaw/stores/chat-compat.ts` | 10 | 注释中的历史路径，无 import |
| `src/renderer/src/features/__tests__/helpers/legacyKernelScan.ts` | 23 | `IpcChatTransport` 禁用名单（防止回引） |
| `src/main/utils/nodeServer/server/ai/featureAgent/getConfig.ts` | 2 | 主进程注释提及 `executionModeTool`；本轮不改 main |

### 13.7 校验记录

| 项 | 结果 |
| --- | --- |
| renderer tsc（`tsc -p tsconfig.renderer.json --noEmit`） | 仅既有 dap 报错（`dapSessionManager.ts:1297`），无 shared 悬空 |
| Jest：守卫 + edge + videoDesktop + terminal + traceDecommission | 31 suites / 147 tests passed |
| Jest：`features/ai/pages`（含 AgentManager） | 55 suites / 366 tests passed |
| Jest：`features/ai/yunaPanel` | 13 suites / 119 tests passed |
| ESLint（`sharedPathGuard.test.ts`） | 通过 |
| `pnpm run rules:check` | 通过 |
| git | **未提交**（472 删除 + 2 修改，未 stage） |
