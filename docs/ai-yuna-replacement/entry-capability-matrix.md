# 四入口 → yuna 面板 能力对表（P2-10/11 对表收尾）

> 只读分析产物。基线：`vite` @ `bdbd59e1`（2026-10-27 工作树，含 P1-14/15/16/17、P2-12a/b/c）。
> **工作树同时含并发任务的未提交改动（`AgentManager`、`VoidSelect` 及其测试）；本表引用的源文件未被本轮并发改动触碰，行号按当前工作树快照。**
> 未启动应用、未改源码；结论均可按 `文件:行` 机械核对。
> 入口口径：终端抽屉（`TerminalAiDrawer`）、壁纸抽屉（`WallpaperAiDrawer`）、Edge 侧栏（`AiSidebar` → `EdgeChatPanel` → `EdgePanel`）、操作台（`OperatingFloor`）。
> 范围排除：管理页 `AgentManager` 的聊天内核切换（P2-12d）正由并发任务处理，本表不纳入结论；`VoidSelect` 属 P1-12b，这里只登记宿主侧弹层作用域缺口。
> 状态图例：**已实现** / **部分** / **缺口** / **伪能力**（控件存在但点击无效果）/ **未迁移**。
> 与旧版差异：旧版的三条 P0（审批断链、主应用无 `window.yunaShell`、模型不可选）已随 P1-14/P1-15/P1-16/P2-12a-c 关闭；本版按当前代码重判，并新增「发送信封丢弃结构化 segments」「平台模型目录未同步」「ACP 被模型门禁拦截」等缺口。
> **路径说明（2026-11-04）**：Edge 相关源码已由 eatures/edge/** 整体并入 eatures/edgeElectron/**；文中旧路径仅用于标识当时的审计/迁移对象，现行实现请按新目录核对。


---

## 0. 结论摘要

1. **三入口已切 yuna 内核**：终端/壁纸/Edge 均通过 `useYunaEmbeddedChat` 直接消费 `threads:*` + `chat:send`，不再叠加旧 `useAiChat`/`useChatWithHistory` 数据源。
   - 终端：`useYunaEmbeddedChat` 调用 `src/renderer/packages/ide/src/features/yuna/panelEntry.ts` 导出的 `useStreamingChat`/`useThreads`（`src/renderer/src/features/ai/yunaPanel/useYunaEmbeddedChat.ts:84-100`）。
   - 壁纸：同一嵌入链路 + 壁纸信封（`src/renderer/src/features/videoDesktop/components/WallpaperAiDrawer/adapters/WallpaperPanel.tsx:84-90`）。
   - Edge：`EdgeChatPanel` 只做容器，实际渲染 `EdgePanel`（`src/renderer/src/features/edge/components/AiSidebar/EdgeChatPanel.tsx:50-56`、`src/renderer/src/features/edge/components/AiSidebar/adapters/EdgePanel.tsx:60`）。
2. **模型桥已接通**：设置快照 → 模型目录 → 面板胶囊/浮层 → 发送 `modelId` 全链路可用（`modelBridgeCore.ts:120-159`、`modelBridgeCatalog.ts:19-59`、`AgentChatPanel.tsx:2674-2690`、`useYunaPanelModelSend.ts:29-35`）。
3. **但发送信封仍只到「文本 + modelId」**：`YunaPanelChatSource.sendMessage(text, modelId?)`（`types.ts:70`），Composer `handleSend` 只把 `segmentsToWireText` 后的文本交给发送（`useYunaComposerProps.ts:121-132`），`useYunaEmbeddedSession.handleSend` 也只透传 modelId（`useYunaEmbeddedSession.ts:210-213`）。**结构化 parts（文件元数据、图片 imageMeta、knowledgeBaseIds/knowledgeItemIds）全部丢失**：`segmentsToWireText` 只把 chip 降级成 `@path` / `@kb:` / `@kbi:` 文本（`composerSegments.ts:332-375`），其中 `@kb:`/`@kbi:` 主进程不解析，`@path` 仅作为正文参与 glob 规则匹配（`agentMessagePrepCore.ts:756-759`）。而 `useStreamingChat.ts:559-563` 明明支持 `segments`，IDE 侧也确实传了（`AppMainWorkspace.tsx:3932-3936`）。
4. **Composer 浮层仍未装配**：`ComposerPlusMenu`、`ComposerAtMenu`、`ComposerSlashMenu`、`ComposerUrlCompletionMenu` 仅挂在 IDE 的 `AppShellOverlays`（`AppShellOverlays.tsx:520-538,593-620`），未随 `panelEntry` 导出；嵌入侧 `setPlusMenuAnchorSlot` 是 NOOP（`useYunaComposerProps.ts:176-179`），模型胶囊可用、模式/加号胶囊是「伪能力」。
5. **审批已 native 化，但交互门仍降级**：工具审批走 `tool_approval_request` → 面板审批卡 → `agent:toolApprovalRespond`（`useYunaEmbeddedSession.ts:98-119`、`useYunaPanelProps.ts:187-189`、`AgentChatPanel.tsx:2830-2857`）；配置写审批/用户输入/错误上限/首包预警命中即终止本轮并提示（`useYunaUnsupportedGates.ts:54-91`、`useYunaEmbeddedSession.ts:121-142`）。
6. **计划模式不可用**：嵌入会话 `composerMode` 固定 `agent`（`useYunaEmbeddedChat.ts:147`、`yunaEmbeddedRuntime.ts:72`），计划 props 全空（`useYunaPanelProps.ts:162-186`），且 `PlanReviewPanel` 只在 `editor-rail` 渲染（`AgentChatPanel.tsx:2807-2823`，默认布局 `agent-center`：`:363`）。
7. **知识库/技能不是“完全不可用”**：主进程常驻 `kb__*` 工具（`ideChatService.ts:4649-4665,5131`）与技能索引/`./slug` 触发（`agentMessagePrepCore.ts:341-398,690-694`）仍在；缺的是**用户选择、chip、随消息注入**。
8. **操作台仍是旧内核/旧 UI**（`OperatingFloor/index.tsx:10-17,43,62,204-217`），属 P3-1；Edge 根还残留旧会话 hook，**仅当打开面板时旧 edge 会话列表为空或拉取失败（`activeSessionId` 为空）才会创建孤儿旧会话**（`useEdgeAiPanel.ts:53,58-62`、`useConversationSessions.ts:300-308`，创建调用在 `:307`）。

---

## 1. 入口现状（当前代码）

| 入口 | 内核 / 数据源 | 发送 | 会话 | 关键证据 |
|---|---|---|---|---|
| 终端抽屉 | yuna threads + `chat:send` | 终端信封 `featureType=terminal` + `mode/cwd/sessionKey/snapshot` | `threads:*`（建会带 cwd） | `TerminalPanel.tsx:105-111`、`terminalFeatureEnvelope.ts:69-91`、`useYunaEmbeddedThreads.ts:54-73` |
| 壁纸抽屉 | yuna threads + `chat:send` | 壁纸信封 `featureType=wallpaper` + `quickActions` | `threads:*`（无 cwd） | `WallpaperPanel.tsx:84-90`、`wallpaperFeatureEnvelope.ts:74-83` |
| Edge 侧栏 | yuna threads + `chat:send` | 浏览器信封 `featureType=browser` + `browserTab` | `threads:*`（无 cwd） | `EdgePanel.tsx:60`、`src/renderer/src/features/edge/components/AiSidebar/utils/browserFeatureEnvelope.ts:59-73`、`useEdgeYunaChat.ts:49-52` |
| 操作台 | 旧 `useAiChat` + `UnifiedAiChatPanel` | 旧 `fetchAppAiStream` + `buildParams` | 旧 `useConversationSessions` | `OperatingFloor/index.tsx:10-17,43`、`useAppAiPanel.ts:62-107` |

> 管理页 `AgentManager` 正在 P2-12d 并发迁移，不在本表口径。

---

## 2. 八维能力对表

### 2.1 模型选择、持久化与会话覆盖

**yuna 原生能力**
- 设置加载：`ensureYunaSettingsLoaded` 经 `/ide/settings/rpc` 读取快照（`modelBridgeCore.ts:120-159`；服务端 `settingsRpc.ts:238-260`）。
- 目录派生：`buildModelPickerItems` / `resolveDefaultModel`（`modelBridgeCatalog.ts:19-59`）。
- 浮层 UI：面板内 `ModelPickerPopover` 挂到 `.yuna-scope`（`AgentChatPanel.tsx:2674-2690,2824`、`ModelPickerPopover.tsx:54-65`）；胶囊点击（`src/renderer/packages/ide/src/features/yuna/components/panel/ChatComposer.tsx:298-315`）。
- 持久化：选择模型写 `settings:set { defaultModel }`（`modelBridge.ts:65-67`、`modelBridgeCore.ts:173-196`）。
- 发送：`sendWithSelectedModel` 注入 `modelId`（`modelBridgeCore.ts:199-205`、`useYunaPanelModelSend.ts:29-35`），最终进 `chat:send` 载荷（`useStreamingChat.ts:739-748`）。

| 入口 | 结论 | 证据 / 说明 |
|---|---|---|
| 终端 | **部分** | 可选/可发/持久化全局默认；但运行态 `currentThreadModelId: ''`（`yunaEmbeddedRuntime.ts:71`），忽略线程级覆盖，选择也不写 `threads:setModelId`。 |
| 壁纸 | **部分** | 同上（共享 `useYunaPanelProps`）。 |
| Edge | **部分** | 同上；Edge 根仍保留旧 `useEdgeModelSelection` 导出（`hooks/useEdgeModelSelection.ts:5`），未参与新面板。 |
| 操作台 | **已实现（旧内核）** | `useModelSelection`（OpenClaw 账户 + Yuna 本地条目，`useModelSelection.tsx:93-157`）→ `modelMenuItems/selectedModelId/onModelChange`（`OperatingFloor/index.tsx:46-51,210-213`），随旧 `buildParams` 的 `modelId` 下发（`useAppAiPanel.ts:73-77`）。 |

**缺口**
- **G-03**：平台（OpenClaw）模型目录只由 IDE 窗口的 `usePlatformModelSync` 合入 yuna 设置（`AppMainWorkspace.tsx:875`、`usePlatformModelSync.ts:39-135`）；嵌入侧 `modelBridge` 只读一次快照（`modelBridgeCore.ts:148-154`），不合并平台目录、也不订阅 `subscribeSettingsChanged`。只在管理页配过模型、或运行中新增模型时，嵌入面板可能为空（发送触发 `app.noModelSelected`）或陈旧（继续使用旧模型）。
- **G-04**：无会话级模型覆盖（嵌入选择只改全局默认；IDE 的 `threads:setModelId` 未被调用）。
- **G-05**：终端 ACP 模式被模型门禁拦截——渲染侧 `useStreamingChatControls.sendMessage` 在组装 `chat:send` 前先校验 `effectiveModelId`（`useStreamingChat.ts:540-546`；载荷在 `:739-748`）。终端 claude/opencode 的 ACP 分流实际在主进程按 `featureContext.mode` 完成（`terminalAcpRouting.ts:59-71`、`chatRpc.ts:5399-5415`），发生在载荷之后，且不使用 `modelId`。因此即使主进程会走 ACP，渲染侧仍要求先配一个 yuna 模型；模型胶囊对 ACP 也无意义。**注：`useStreamingChat.ts:567-573` 是 IDE CodeCli 绑定分支，不是终端 ACP。**

### 2.2 知识库

**yuna 原生能力**
- 列表/多选：`useComposerKnowledgeBases`（`useComposerKnowledgeBases.ts:36-101`）。
- + 菜单子项：`ComposerPlusMenu.tsx:744-780`（仅挂 IDE：`AppShellOverlays.tsx:534-536`）。
- 发送：选中 ids 合并 chip → `knowledgeBaseIds`（`useStreamingChat.ts:601-609,739-748`）；文档项 `knowledgeItemIds`（`:609`）。
- 主进程：解析并注入 system 上下文（`chatRpc.ts:6340-6344`、`ideChatService.ts:11963-11968`）。
- 常驻工具：`kb__list/kb__tree/kb__search/kb__grep/kb__read` 无条件注册（`ideChatService.ts:4649-4665,5131`）。

| 入口 | 结论 | 证据 / 说明 |
|---|---|---|
| 终端 | **部分** | Agent 可自主用 `kb__*` 工具检索；但用户无法在 Composer 选库/选文档，`selectedKnowledgeBaseIds` 也未进嵌入运行时（`yunaEmbeddedRuntime.ts:65-104` 无该字段）。 |
| 壁纸 | **部分** | 同上。 |
| Edge | **部分** | 同上。 |
| 操作台 | **已实现（旧内核）** | 整库多选：`selectedBaseIds/knowledgeBaseOptions`（`OperatingFloor/index.tsx:54-64,214-216`），随旧 `buildParams` 下发（`useAppAiPanel.ts:79-81`）。 |

**缺口**
- **G-06**：知识库用户入口缺失（+ 菜单/`selectedKnowledgeBaseIds` 注入）；另无“清空全部”（`useComposerKnowledgeBases.ts:14-29` 只有 toggle/add/remove）。
- **G-07**：知识库文档项（`knowledgeItemIds`）依赖 @ 菜单/文档搜索（`useComposerAtMention`），嵌入侧 @ 键为 NOOP（`useYunaComposerProps.ts:191-193`），不可达；普通 `@文件` 引用同样不可达。

### 2.3 技能

**yuna 原生能力**
- 设置合并（平台继承 → 插件 → 持久化 → 磁盘）：`useSettings.ts:218-248`；平台技能拉取 `skills:getGlobal`（`:946-966`，平台壳真实转发：`yunaShellMock.ts:1456-1461`）。
- + 菜单技能子项：`ComposerPlusMenu.tsx:783-824`；斜杠菜单：`AppShellOverlays.tsx:616-620`。
- 发送/触发：技能索引块 + `./slug` 前缀触发（`agentMessagePrepCore.ts:341-398,690-694`）；chip 转 wire（`composerSegments.ts:346-353`）。

| 入口 | 结论 | 证据 / 说明 |
|---|---|---|
| 终端 | **部分** | 用户可手输 `./slug` 触发，模型也能看到技能索引；但无选择器/斜杠菜单，`knownSlashCommands: []`（`useYunaPanelProps.ts:141`）、`slashCommandKeyDown: () => false`（`useYunaComposerProps.ts:191`）。 |
| 壁纸 | **部分** | 同上。 |
| Edge | **部分** | 同上；Edge 旧的 `selectedSkills/skillFilter` 仍在 `useEdgeAiPanel` 里（`useEdgeAiPanel.ts:50,135`），但新面板完全未消费。 |
| 操作台 | **未迁移** | 旧 composer 能力未逐项核对，随 P3-1 统一重建。 |

**缺口**
- **G-08**：技能选择器/斜杠补全缺失（需 `ComposerPlusMenu` + `useSettings().skills` + 插入 chip 门面）。

### 2.4 联网（web search / fetch）

**yuna 原生能力**
- 工具常驻：`web_search`/`web_fetch` 无条件加入 ToolSet（`ideChatService.ts:5119-5126`），并在工具加载模式中豁免（`ideToolLoadModeCore.ts:84,146`）。
- **Composer 无按轮开关**：`ComposerPlusMenu` 的 Props/菜单项只有模式、图片、技能、MCP、知识库、CodeCli（`ComposerPlusMenu.tsx:250-299,540-895`），没有联网项。
- `chat:send` 载荷也没有 `webSearch` 字段（`useStreamingChat.ts:739-748`）。

| 入口 | 结论 | 证据 / 说明 |
|---|---|---|
| 终端 | **部分** | 能力常驻、无法关闭；“联网开关”行为回退。 |
| 壁纸 | **部分** | 同上。 |
| Edge | **部分** | 同上。 |
| 操作台 | **部分（旧内核）** | 旧 composer 有 `WebSearchButton`（`WebSearchButton.tsx:15-77`）并按轮下发 `webSearch: true`（`src/renderer/src/components/ai/shared/Messages/Inputbar/composer/variants/ChatComposer.tsx:1889`）；`useAppAiPanel` 会透传 `capabilities.webSearch`（`useAppAiPanel.ts:101-104`）。是否实际渲染该工具栏未回归验证。 |

**缺口**
- **G-09**：按轮联网开关缺失。最小实现需主进程配合：给 `chat:send` 增加 `webSearch`/`disabledTools` 字段，在 `buildIdeToolSet` 按布尔裁剪 `web_search`/`web_fetch`；仅加按钮无法关闭。

### 2.5 附件 / 图片 / 拖拽

**yuna 原生能力**
- 输入区粘贴/拖拽与附件落盘：`src/renderer/packages/ide/src/features/yuna/components/panel/ChatComposer.tsx:250-261`、`AgentChatPanel.tsx:260-261,2613`、`useComposerAttachments.ts:72-139`；图片选择：`useComposerAttachments.ts:195-209`、按钮 `src/renderer/packages/ide/src/features/yuna/components/panel/ChatComposer.tsx:319-332`。
- 平台壳确实能落盘：`workspace:saveAttachment` / `workspace:resolveDroppedFilePath` 透传 `/ide/chat/rpc`（`yunaShellMock.ts:1383-1398`），`workspace:pickComposerImages` 透传窗口选择（`:2160-2170`），`getPathForFile` 桥接（`platformYunaShell.ts:171-181`）。
- 落盘强依赖 workspace（`useComposerAttachments.ts:81-84`）。

| 入口 | 结论 | 证据 / 说明 |
|---|---|---|
| 终端 | **缺口** | `imageUploadSupported: false`、`onPickImages: NOOP`、`persistComposerAttachments` 返回 `[]`（`useYunaComposerProps.ts:15,184-187`）；拖拽 `onChatPanelDropFiles: NOOP_ASYNC`（`useYunaPanelProps.ts:214`）。有 workspace，接上即可用。 |
| 壁纸 | **缺口** | 同上，且 `WallpaperPanel` 不传 workspace（`WallpaperPanel.tsx:160-162`），需要无 workspace 回退。 |
| Edge | **缺口** | 同上；`EdgePanelView` 不传 workspace（`EdgePanelView.tsx:172-174`）。 |
| 操作台 | **部分（旧内核，未回归）** | 旧 composer 有附件工具（`toolbarManifests.tsx:37-46`、`attachmentTool.tsx:11-27`），OperatingFloor 也透传了 `isVisionModel`（`OperatingFloor/index.tsx:49,213`）；但当前 `isVisionModel` 在旧 V2 composer 的消费链未找到，实际图片门控需运行时回归。 |

**缺口**
- **G-10**：图片上传禁用。
- **G-11**：附件/拖拽/粘贴静默丢弃（`persistComposerAttachments` 返回空，无提示）。
- **G-12**：壁纸无 workspace 的附件路径（需 `File → data URL` parts 回退，不能强制 `workspace:saveAttachment`）。

### 2.6 计划 / 审批 / 交互门

**yuna 原生能力**
- 工具审批：事件 `tool_approval_request` → `toolApprovalRequest`（`useYunaEmbeddedSession.ts:62-64` 接收、`:174-175` 注入运行时；原生输出见 `useYunaEmbeddedChat.ts:144-146`）→ 面板卡（`AgentChatPanel.tsx:2830-2857`）→ `agent:toolApprovalRespond`（`useYunaEmbeddedSession.ts:98-119`）。ACP 权限请求也映射到同一审批卡（`terminalAcpBridge.ts:154-156`）。
- cfg 审批/用户输入/错误上限/首包预警：面板都有 UI（`AgentChatPanel.tsx:2731-2733,2774-2805,2858-2862`）。
- 计划：`PlanReviewPanel`、`PlanQuestionDialog`、计划摘要卡（`AgentChatPanel.tsx:2724-2730,2807-2823,2884`）。

| 入口 | 结论 | 证据 / 说明 |
|---|---|---|
| 终端 | **部分** | 工具审批已实现；cfg/用户输入/错误上限/首包预警被降级：提示并 `chat:abort`（`useYunaUnsupportedGates.ts:54-91`、`useYunaEmbeddedSession.ts:121-142,179-182`）。计划模式/PlanReview 不可用（见摘要 6）。 |
| 壁纸 | **部分** | 同上。 |
| Edge | **部分** | 同上（`useEdgeYunaSession.ts:110-131,170-173`）。 |
| 操作台 | **部分（旧内核）** | 旧审批卡/权限模式由旧面板渲染；`showPermissionModeToggle` 未在 OperatingFloor 的 props 中传入（`OperatingFloor/index.tsx:204-217`；`UnifiedAiChatPanel/index.tsx:83` 为可选 prop），权限模式开关默认不显示。 |

**缺口**
- **G-13**：计划模式/PlanReview 在嵌入布局不可用。
- **G-14**：四个交互门降级（本轮被终止），需把 yuna 事件状态映射进 `useYunaPanelProps` 并透传 responder。

### 2.7 终端三模式（resident / claude / opencode）

| 入口 | 结论 | 证据 / 说明 |
|---|---|---|
| 终端 | **已实现** | `TerminalModeSelect`（`TerminalModeSelect.tsx:12-16,64-73`）→ `mode` 进信封（`terminalFeatureEnvelope.ts:69-91`）→ 主进程 `resolveTerminalChatRoute` 分流（`terminalAcpRouting.ts:59-71`、`chatRpc.ts:5399-5415`）：claude/opencode 走 ACP，resident 走 ide 轮次；ACP 工具面/提示词见 `terminalDomain.ts:46-50,119-121`。 |
| 壁纸 | — | 不适用。 |
| Edge | — | 不适用。 |
| 操作台 | — | 不适用。 |

**缺口 / 约束**
- **G-05**：终端 ACP 仍被渲染侧模型门禁拦截（见 2.1；主进程 ACP 分流在 `chat:send` 之后）。
- **G-16**：`terminalTitle` 未进终端信封——`TerminalPanel` 只把标题用于头部（`TerminalPanel.tsx:150`），`TerminalFeatureContextInput` 无该字段（`terminalFeatureEnvelope.ts:10-19`）；主进程虽支持（`terminalDomain.ts:24,74`），实际拿不到。
- 终端 ACP 只承接文本：主进程 `startTerminalAcpChat` 的入参只有 `text/cwd/mode`（`terminalAcpRouting.ts:22-33,88-131`），`chat:send` 的 parts 不会随 ACP 下发（`chatRpc.ts:5406-5415`）。`useStreamingChat.ts:567-573` 的 text-only 拒绝只针对 IDE CodeCli 绑定，不是终端 ACP；因此终端 ACP 下附件会被静默忽略。

### 2.8 快捷指令

| 入口 | 结论 | 证据 / 说明 |
|---|---|---|
| 终端 | **已实现** | 专属分组（`TerminalPanel.tsx:55-65,179-197`），发送期门闩防重（`:48-52,116-144`）。 |
| 壁纸 | **已实现** | 专属分组（`WallpaperPanel.tsx:54-64,139-157`）。 |
| Edge | **部分** | 使用默认分组（`EdgePanelView.tsx:161-165`）；默认分组内容原本等价于旧 `EDGE_QUICK_ACTIONS`（`QuickActions/groups.ts:25-77` vs `src/renderer/src/features/edge/components/AiSidebar/consts/edgePrompts.ts:21-57`），但「整页分析/元素分析」文案仍指向已移除的相机/靶心入口（`EdgePanelView.tsx:1-2`）→ 过期文案，见 G-23。 |
| 操作台 | **缺口** | 未传 `promptGroups`（`OperatingFloor/index.tsx:204-217`），旧面板默认空（`UnifiedAiChatPanel/index.tsx:196`）。 |

**缺口**
- **G-23**：Edge 快捷指令「整页分析/元素分析」文案仍引导用户点击已移除的相机/靶心入口（`QuickActions/groups.ts:57-77`、`EdgePanelView.tsx:1-2`）；需改写为当前可用入口（文本对话/URL 上下文）或删除该组。

---

## 3. 横切能力

### 3.1 发送信封（P0，G-01）

- 契约：`sendMessage(text, modelId?)`（`types.ts:70`），`YunaPanelChatSource` 只有模型扩展。
- Composer：`handleSend` 只发 `segmentsToWireText(segments)`（`useYunaComposerProps.ts:121-132`），`segments` 未传给宿主。
- 宿主：`useYunaEmbeddedSession.handleSend` 只组装 `threadId` + `modelIdOverride`（`:210-213`）。
- yuna 能力：`sendMessage(text, { segments })` 会转 parts 并收集 `knowledgeBaseIds/knowledgeItemIds`（`useStreamingChat.ts:559-563,601-609`），IDE 侧就是这么传的（`AppMainWorkspace.tsx:3932-3936`）。
- 后果：即便 P1-16b 把浮层接回来，知识库 chip 的 `@kb:/@kbi:` 文本主进程不解析；文件 chip 只剩 `@path` 正文、丢失 imageMeta/结构化 part；图片同理。只有纯文本和手输 `./slug` 的行为与 IDE 对齐。
- **最小实现**：把 `sendMessage` 扩展为 `(text, options?: { modelId?, segments? })`，`useYunaComposerProps.handleSend` 在清空 segments 前把当前 segments 透传；`useYunaPanelModelSend` 合并 modelId；`useYunaEmbeddedSession.handleSend` 传给 `useStreamingChatControls.sendMessage` 的 `segments`。一条改动即可同时打通 KB/file/image chip。

### 3.2 会话 / 历史 / 新建（已实现）

- 线程列表/切换/新建：`useYunaEmbeddedThreads.ts:42-122`；三个头部组件均带 loading（`TerminalPanelHeader.tsx:168-173`、`EdgeSessionSelect.tsx:109-136`、`WallpaperPanelHeader.tsx:198-210`）。
- 线程按窗口工作区过滤（`chatRpc.ts:5739-5754`），终端建会会登记 cwd（`:5859-5882`）。
- **G-20（待产品确认）**：线程无 `featureType` 归属，同一工作区内终端/Edge/壁纸/IDE 线程会混列；从 Edge 切到终端线程继续聊时，本轮信封会变成 Edge 的 `browser`（或反之）。

### 3.3 消息保真（已实现）

- 三入口 native 直接渲染 yuna `ChatMessage`（`useYunaPanelProps.ts:65-76`、`useYunaEmbeddedChat.ts:134-162`），工具卡/图片/thinking/token 用量由 P1-14/P1-17 统一投影；旧文本投影仅作 native 缺失时的回落（`useYunaLegacyBridge`）。

### 3.4 设置 / shell / 模型目录并存

- 三入口挂载即安装平台壳（`useYunaEmbeddedChat.ts:47-53`、`platformYunaShell.ts:187-195`）；无 `window.yunaShell` 时 `useYunaShellProviders` 用设置壳承接 settings（`useYunaShellProviders.ts:47-57`、`modelBridgeCore.ts:234-250`）。
- `settings:get/set`、`skills:getGlobal`、附件落盘均有真实平台通道（`yunaShellMock.ts:1456-1461,1496-1533,1383-1398`）。
- **G-03 / G-21**：嵌入侧不订阅 `subscribeSettingsChanged`（IDE 侧有：`AppMainWorkspace.tsx:2546-2562`），模型/技能列表会停留在首次加载；模型保存也无 loading 态（`modelBridge.ts:65-67`）。

### 3.5 弹层作用域 / loading

- yuna 面板内模型浮层已收敛到 `.yuna-scope`（`ModelPickerPopover.tsx:54-65`）。
- **G-19**：宿主自绘的三个 `Select`（终端模式、终端会话、Edge 会话、壁纸会话）都没有 `getPopupContainer`（`TerminalModeSelect.tsx:64-73`、`TerminalSessionSelect.tsx:63-67`、`EdgeSessionSelect.tsx:115-125`、`WallpaperPanelHeader.tsx:199-210`），弹层会 portal 到 body，逃出 `.yuna-scope` 主题作用域；也未导出 `getYunaPopupContainer` 给宿主复用（`panelEntry.ts:1-36`）。
- **G-21**：后端请求的 loading 覆盖不均（会话选择已做；模型保存、知识库刷新未做），与 P1-9 要求不一致。

---

## 4. 缺口优先级（明细见 `entry-capability-gaps.md`）

### Top 5（按阻塞面排序）

1. **G-01 发送信封丢失结构化 segments（P0，建议新增 P2-11a）**：挡住知识库/文档/文件/图片 chip 的最后一公里；必须先改 `sendMessage` 契约。
2. **G-02 Composer 浮层未装配（P0/P1，现有 P1-16b + 建议 P2-11a）**：知识库、技能、@/斜杠/URL、图片、模式切换全部不可达；模式胶囊是死按钮（`src/renderer/packages/ide/src/features/yuna/components/panel/ChatComposer.tsx:268-297` + `setPlusMenuAnchorSlot: NOOP`），且文案 `ask`（`useYunaComposerProps.ts:160`）与真实发送模式 `agent`（`useYunaEmbeddedChat.ts:147`）不一致。
3. **G-03 平台模型目录未同步/不刷新（P1，建议新增 P2-10a）**：只在管理页配过 OpenClaw 模型、或运行中增删模型时，嵌入面板可能空/陈旧；叠加 **G-05 ACP 模型门禁（建议新增 P2-8b）**，终端 claude/opencode 也会被卡。
4. **G-11 附件/图片/拖拽静默丢失（P1，现有 P1-11/P1-16b + 建议 P2-11e）**：能力服务端已通，渲染层完全没接线；壁纸还需无 workspace 回退（G-12）。
5. **G-06/G-08 知识库与技能的用户入口（P1，现有 P1-16b + 建议 P2-11b/P2-11c）**：Agent 能自主用 `kb__*`/`./slug`，但用户无法选择、无法随消息注入；这是“用户可控性”而非“模型能力”缺口。

### P1（其余）

- **G-09** 联网按轮开关（产品决策：接受常驻则可降级为文档说明；建议新增 P2-11d）。
- **G-13/G-14** 计划/交互门（计划 UI 不可用；cfg/用户输入命中即终止本轮；建议新增 P2-11f）。

### P2（体验/一致性）

- **G-04** 会话级模型覆盖（建议并入 P2-10a）；**G-07** 知识库文档项（建议并入 P2-11b）；**G-15** 消息编辑重发（现有 P1-11）；**G-16** terminalTitle 信封（建议新增 P2-11g）；**G-17** Edge screenshotId（现有 P2-9）；**G-18** Edge 旧会话 hook/孤儿会话（建议新增 P2-12c-b + P4-2）；**G-19** 宿主 Select 作用域（现有 P1-12b）；**G-21** loading 覆盖率（现有 P1-9）；**G-23** Edge 过期快捷指令文案（建议新增 P2-12c-c）。

### Phase 3

- **G-22** 操作台未迁移（P3-1/P3-5）。

---

## 5. 待确认 / 风险

1. **产品口径**：联网是否必须保留“按轮开关”（旧行为），还是接受 yuna 常驻工具；这决定 G-09 是 P1 还是“文档说明”。
2. **模型目录权威源**：建议把 OpenClaw 平台目录合入主进程 `settings:get`，统一给 IDE/嵌入/管理页使用；否则“管理页配了模型但面板没有”会持续出现。
3. **线程归属**：当前线程按工作区共享、无 `featureType` 标签；是否需要按入口过滤/分组（G-20）需产品确认。
4. **ACP 模式语义**：claude/opencode 模式下是否应隐藏模型胶囊、放宽模型门禁（G-05），需与 P2-8 的 ACP 约束一起确认。
5. **暂不修但需记录**：旧 `useEdgeAiPanel`/`useEdgeConversationSessions`/`edgeSend`/`panelSource` 等残留文件（`edge/index.tsx:99,245-247`、`useEdgeAiPanel.ts:53`、`utils/edgeSend.ts:1-31`）应在 P4-2 清理；**仅当旧 edge 会话列表为空或拉取失败时**，打开面板才会触发旧 `ensureActiveSession`（`useEdgeAiPanel.ts:58-62` + `useConversationSessions.ts:300-308`，创建在 `:307`），建议提前止损（G-18）。
6. **未运行时验证**：本表为静态阅读；落地后需补四入口 smoke（模型/知识库/技能/联网/附件/计划/审批/三模式/快捷指令）以及“平台模型目录为空”“ACP 无模型”两个异常场景。
