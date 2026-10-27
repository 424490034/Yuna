# 四入口 → yuna 面板 能力对表（C6 / P2-11）

> 只读分析产物。扫描基线：`vite` 分支工作树（2026-10-27），未启动应用、未改源码。
> **分析期间 Edge 侧栏迁移落地**（`edge/components/AiSidebar/EdgeChatPanel.tsx`、`adapters/**` 由实现代理新增/改写），本表 Edge 行以最终快照为准。
> 证据格式：`文件:行`（相对仓库根）。结论图例：**等价** / **缺口** / **仅旧实现** / **增强**。
> 入口口径：终端抽屉（`terminal/shared/components/TerminalAiDrawer`）、Edge 侧栏（`edge/components/AiSidebar`）、壁纸抽屉（`videoDesktop/components/WallpaperAiDrawer`）、操作台（`ai/pages/OperatingFloor`）。
> 注意：终端/壁纸/Edge 在当前 HEAD 已完成面板壳迁移，其“旧 UI”已不在工作树；本表以仍存的旧通用能力实现（`components/ai/shared/**`）与 Git 历史作为旧能力基线。操作台仍是旧 UI。

---

## 0. 结论摘要（先看这里）

1. 当前嵌入态不是“少几个开关”，而是**只装配了消息区 + 纯文本输入框**。
   - 能力浮层（+ 菜单、模型下拉、@/斜杠/URL 补全、知识库/技能子菜单）全部挂在 IDE 的 `AppShellOverlays` 上：`packages/ide/src/features/yuna/components/AppMainWorkspace.tsx:8932`、`components/shell/AppShellOverlays.tsx:517-538`、`AppShellOverlays.tsx:546-554`。
   - 四入口适配层只渲染 `AgentChatPanel`：`terminal/.../adapters/TerminalPanel.tsx:186-196`、`videoDesktop/.../adapters/WallpaperPanel.tsx:151-157`、`edge/.../adapters/EdgePanel.tsx:153-159`；操作台仍旧 UI（`OperatingFloor/index.tsx:233-250`）。
2. 受“主应用仅允许从 `panelEntry` 引入”的硬约束，上述浮层不可深链引入：
   - 门面仅导出 `AgentChatPanel` / 侧栏 / Provider 等：`packages/ide/src/features/yuna/panelEntry.ts:4-16`；
   - 深链检查拦截：`scripts/check-rules.mjs:150`、`scripts/check-rules.mjs:231-236`、`scripts/check-yuna-deep-import.ts:12`。
3. 更关键的是**发送信封丢失**：`YunaPanelChatSource.sendMessage` 只接受文本（`ai/yunaPanel/types.ts:26-45`），适配层也按单参数调用（`useYunaComposerProps.ts:95-102`）。即使把 UI 接回来，知识库/技能/联网/附件/计划/权限也无法随消息下发。
4. 旧传输的**审批应答**没有映射进 yuna 面板：旧面板用 `pendingApprovals` 渲染审批（`UnifiedAiChatPanel/index.tsx:132-145,173-180`），新适配层把审批 props 全置空（`useYunaPanelProps.ts:174-178`），存在“审批弹不出、回合挂住”的风险。
5. 主应用窗口**没有安装 `window.yunaShell`**：仅 IDE 入口安装（`YunaWorkspace.tsx:6-11`、`platformYunaShell.ts:187-195`；主应用 `src/renderer/src` 无 `installPlatformYunaShell` 引用）。嵌入态下模型/技能/设置/附件能力因此静默为空或不可用。

---

## 1. 能力矩阵（16 条）

> “yuna 原生”指 IDE 侧 `AgentChatPanel` + `AppMainWorkspace`/`AppShellOverlays` 闭包中的真实实现；“旧实现”指四入口旧 UI / 旧通用 composer；“当前嵌入态”指四入口适配层现状。

| # | 能力 | yuna 原生（证据） | 旧实现（证据） | 当前嵌入态结论 | 缺口最小实现建议（不写代码） |
|---|---|---|---|---|---|
| 1 | 模型列表与选择 | 列表派生：`hooks/useSettings.ts:360-375`；下拉浮层：`AppShellOverlays.tsx:546-554`；模型胶囊点击：`ChatComposer.tsx:298-315` | 旧 Edge/壁纸/操作台统一走 `openclaw/hooks/useModelSelection.tsx:49-157`；操作台在线接线：`OperatingFloor/index.tsx:46-51,210-213`（Edge/壁纸旧 UI 已迁移，旧接线仅存 Git 历史） | **缺口**：适配层 `defaultModel: ''`、`modelPickerItems: []`（`useYunaPanelProps.ts:168-169`），胶囊文案写死（`useYunaComposerProps.ts:136`），且无下拉浮层（未挂 `AppShellOverlays`）；Edge 迁移后同样无模型入口（`EdgePanel.tsx:149-156`） | 在 `panelEntry.ts` 导出 `ModelPickerDropdown`（或新增 composer 门面）；适配层透传 `defaultModel`/`modelPickerItems`/`thinkingByModelId` 等；补 settings bootstrap（见 #2、#15） |
| 2 | 模型持久化（默认模型 / 会话覆盖） | 全局默认写 `settings:set {defaultModel}`：`useSettings.ts:409-417`；会话覆盖写 `threads:setModelId`：`AppMainWorkspace.tsx:819-848`；选择器按会话显示：`AppMainWorkspace.tsx:9006-9009`；平台模型并入：`usePlatformModelSync.ts:49-77` | 旧 `useModelSelection` 仅本地 `useState`，切换不落盘：`useModelSelection.tsx:80,160-165` | **仅旧实现（本地态）**，yuna 原生未接入；嵌入态无模型可切 | 与 #1 同批接线；会话级覆盖需宿主提供 threadId（`YunaPanelChatSource.activeSessionId` 已有，`types.ts:36`），或改为 yuna thread 后直接复用 `handleSelectThreadModel` |
| 3 | 知识库多选（knowledgeBaseIds） | 多选状态/列表：`hooks/useComposerKnowledgeBases.ts:36-101`；+ 菜单子项：`ComposerPlusMenu.tsx:725-763`；@ 菜单整库：`hooks/useComposerAtMention.ts:108-134`；发送合并 chip：`hooks/useStreamingChat.ts:601-609`；主进程注入：`ideChatService.ts:11449-11454` | 操作台多选状态（整库）+ 选项：`OperatingFloor/index.tsx:54-64,214-216`；旧通用 composer 知识库工具：`composer/tools/definitions/knowledgeBaseTool.tsx:13-30`、`toolbarManifests.tsx:73-82`；旧 Edge（Git 历史）由 parts 派生：`V2ChatContent/index.tsx:681-698` | **缺口**：适配层无知识库 props；`YunaPanelChatSource` 无 `knowledgeBaseIds` 字段（`types.ts:26-45`）；Edge/终端/壁纸迁移后均无知识库入口 | 扩展 `YunaPanelChatSource.sendMessage(text, capabilities)` 增加 `knowledgeBaseIds`；在适配层组装 `useComposerKnowledgeBases`（该 hook 走 axios/nodeServer，不依赖 `yunaShell`：`apis/knowledgeBase.ts:44-52`）；宿主 send 需把字段透传到旧 `buildParams` 或改走 yuna `chat:send` |
| 4 | 知识库文档项（knowledgeItemIds）与清空 | 文档搜索子视图：`useComposerAtMention.ts:136-165`；发送收集：`useStreamingChat.ts:609`；主进程接收：`chatRpc.ts:1081-1093`；文档段注入：`ideChatService.ts:11454` | 旧通用 composer 仅到“整库”粒度：`knowledgeBaseTool.tsx:13-30`；操作台仅整库：`OperatingFloor/index.tsx:214-216`；旧有 `clearSelection`：`hooks/useChatKnowledgeBaseScope.ts:52-55` | **增强（yuna）但未接入**；清空方面 yuna 仅能逐项 toggle / 删 chip，无“清空全部”（`ComposerPlusMenu.tsx:731-762` 只有开关） | 随 #3 一并接入；知识库子菜单补“清空”按钮（调用 `useComposerKnowledgeBases` 提供 `clear()` 或 `setSelectedIds([])`）；文档项沿用 @ 菜单即可 |
| 5 | 技能选择（skills / SkillService） | 合并来源（平台继承→插件→持久化→磁盘）：`useSettings.ts:217-257`；平台技能拉取 `skills:getGlobal`：`useSettings.ts:946-966`；+ 菜单技能子项：`ComposerPlusMenu.tsx:764-803`；斜杠菜单：`AppMainWorkspace.tsx:6058-6068`；插入技能 chip：`hooks/useComposerAttachments.ts:211-248`；服务端：`main/utils/aiRuntime/skills/SkillService.ts:216` | 旧 Edge 技能选择器 `useEdgeAISkills`：`EdgeSkillPicker.tsx:32-49,87-96`；随请求下发 `skillFilter`：`useEdgeAiPanel.ts:135`（Edge 迁移后 UI 入口已移除，旧能力仅存 Git 历史）；旧后端按 agent 取技能：`nodeServer/server/edge/ai/skills.ts:26-34`（壁纸/桌面同构：`wallpaper/ai/skills.ts:16-22`、`desktop/ai/skills.ts:15-22`） | **缺口**：适配层 `skills` 相关只有 NOOP（`useYunaComposerProps.ts:148-152`、`useYunaPanelProps.ts:157-159`），无列表来源；且 `useSettings` 依赖 `yunaShell`（`useSettings.ts:948-951`） | 在 composer 门面导出技能选择所需的 `useSettings` 合并结果 + `ComposerPlusMenu`；给 `useSettings` 补首启加载（见 #15）；发送信封增加 `skillSlugs`（或复用 yuna skill segment 的 parts） |
| 6 | 联网（web search / fetch） | 工具常驻挂载：`ideChatService.ts:4766-4770`；工具定义：`core/tools/builtins/WebSearchTool.ts:294-310`；顶层豁免：`ideToolLoadModeCore.ts:84,146`；渲染文案：`agentChatSegments.ts:966-970,1157-1165`；**composer 无开关**：`ComposerPlusMenu.tsx:578-640` 只有图片/技能/MCP/知识库 | 旧 composer 有联网按钮：`tools/components/WebSearchButton.tsx:15-77`；工具清单：`toolbarManifests.tsx:53-63`；按轮下发：`ChatComposer.tsx:1889`；各入口透传：`useAppAiPanel.ts:101-104`、`terminal/index.tsx:133-134`、`videoDesktop/layout/index.tsx:55-56` | **缺口**：yuna 原生无“按轮开关”，旧入口的按轮开关在嵌入态不可用；且 `chat:send` 无 `webSearch` 字段（主进程 `chatRpc.ts` 无该参数） | UI 层在 + 菜单加“联网”开关；发送层给 yuna `chat:send` 增加 `webSearch` 布尔，并在 `ideChatService.ts:4766` 按布尔决定是否挂载 `web_search`/`web_fetch`（当前是常驻，需主进程配合）。若沿用旧传输，则扩展宿主 `sendMessage` 透传 `webSearch` |
| 7 | 图片上传（多模态） | 入口按钮：`ChatComposer.tsx:319-332`；视觉门控：`AppMainWorkspace.tsx:2440`、`useSettings.ts:385-399`；选择图片：`AppMainWorkspace.tsx:2444-2458`；落盘：`hooks/useComposerAttachments.ts:195-209`；发送 parts：`useComposerAttachments.ts:151-182`、`useStreamingChat.ts:560-563` | 旧通用附件按钮按 `isVisionModel` 控制：`UnifiedAiChatPanel/index.tsx:56-60,205-206`；附件工具：`toolbarManifests.tsx:37-51`；附件按钮：`AttachmentButton.tsx:14,93`；操作台未传 `isVisionModel`（默认 true）：`OperatingFloor/index.tsx:204-217`；旧壁纸/终端接线仅存 Git 历史 | **缺口**：`imageUploadSupported: false`、`onPickImages: NOOP`、`persistComposerAttachments` 返回空（`useYunaComposerProps.ts:148-151,14-15`）；Edge 迁移后同样无图片入口（`EdgePanel.tsx:149-156`） | 让适配层透传 `imageUploadSupported`/`onPickImages`/`persistComposerAttachments`；附件持久化需 `yunaShell` + workspace（`useComposerAttachments.ts:74-84`）；壁纸无 workspace 时需新增“无 workspace 附件”路径（见 #8） |
| 8 | 附件上传与拖拽 | 输入区粘贴/拖拽：`ComposerRichInput.tsx:102,180-203,272-282,324-366`；面板级拖拽：`AgentChatPanel.tsx:257,2571-2583`；落盘策略（优先真实路径，回退保存）：`useComposerAttachments.ts:72-139` | 旧 composer 支持本地路径/剪贴板回退 base64：`composer/adapter/fileUtils.ts:2,59-100,130`；不要求 workspace | **缺口**：适配层 `onChatPanelDropFiles: NOOP_ASYNC`（`useYunaPanelProps.ts:200`）、`persistComposerAttachments` 空实现；壁纸入口无 workspace 传入（`WallpaperPanel.tsx:147`） | 与 #7 同批；给 `YunaPanelChatSource` 增加 `attachments`/`parts` 能力；壁纸/无 workspace 场景改用 `File → data URL` 的 parts 回退（对齐旧 `fileUtils.ts:84-100`），不要强制 `workspace:saveAttachment` |
| 9 | 计划模式（composerMode=plan） | 模式集合：`ComposerPlusMenu.tsx:8,34`；按会话持久化：`useComposer.ts:13,67-82`；计划系统：`AppMainWorkspace.tsx:1088-1105`；计划评审面板：`AgentChatPanel.tsx:2756-2772`；计划摘要卡（agent 布局）：`AppMainWorkspace.tsx:6900-6968`；plan/team 发送：`useStreamingChat.ts:1343-1345` | 旧 composer “问答/Plan”切换：`ChatComposer.tsx:1733-1750`；按轮下发 `permissionMode` + `planModelId`/`smallModelId`：`ChatComposer.tsx:1890-1897`；入口透传：`useAppAiPanel.ts:85-96`、`terminal/index.tsx:127`、`videoDesktop/layout/index.tsx:49-51` | **缺口**：适配层 `composerMode: 'ask'`（`useYunaPanelProps.ts:127`、`useYunaComposerProps.ts:130`），计划 props 全空（`useYunaPanelProps.ts:164-173`）；且 `PlanReviewPanel` 仅在 `layout==='editor-rail'` 渲染（`AgentChatPanel.tsx:2756`），适配层默认 `agent-center`（`AgentChatPanel.tsx:126,360`） | 适配层透传真实 `composerMode` 与计划 props；要么宿主提供 `agentPlanSummaryCard`（agent 布局出口），要么把适配层 layout 设为 `editor-rail`；发送侧需把 plan 意图映射到旧 `permissionMode: 'plan'` 或改用 yuna `chat:send mode:'plan'` |
| 10 | 审批/权限（工具 / cfg / write） | 审批卡渲染：`AgentChatPanel.tsx:2778-2812`；ACP 权限卡：`AgentChatPanel.tsx:2611`；审批应答：`AppMainWorkspace.tsx:1684-1708`；cfg 三态：`AppMainWorkspace.tsx:1715-1746`；“始终允许”写规则：`AppMainWorkspace.tsx:1747-1773`；权限设置（shell/写确认/工具规则）：`SettingsAgentBehaviorPanel.tsx:355-370,392-406,736-841` | 旧面板审批评审：`UnifiedAiChatPanel/index.tsx:132-145,173-180`；审批输入区：`PermissionRequestComposer.tsx:92-159`；旧权限模式（5 档）：`executionModeTool.tsx:31-57`、`permissionModeTool.tsx:30-64` | **缺口（P0）**：适配层把 `toolApprovalRequest`/`cfgApprovalRequest` 置空（`useYunaPanelProps.ts:174-178`），但旧传输仍可能产生审批：`useAiChat`（`hooks/useAiChat.ts:141-146,929-931`）与 Edge 的 `useChatWithHistory`（`useChatWithHistory.ts:194-198,321-356`）；当前没有任何 UI/应答通道，审批型工具调用可能挂起 | 在适配层把宿主 `pendingApprovals` 映射为 `ToolApprovalPayload`（或直接在 `footer` 插槽渲染 `PermissionRequestComposer`），应答回写宿主 `approveApproval/denyApproval`；同时补“始终允许”到宿主规则/设置。**不要**等 yuna 事件链路（嵌入态未订阅） |
| 11 | 终端三模式（resident / claude / opencode） | yuna 原生为 ACP 线程级接管：+ 菜单“智能体+”`ComposerPlusMenu.tsx:266-273,534-555,667-724`；发送分流：`useStreamingChat.ts:565-599` | 终端模式选择器（宿主插槽）：`TerminalModeSelect.tsx:9-16,35-75`；装配：`TerminalPanel.tsx:94-107,154-158`；状态与请求 `mode`：`terminal/index.tsx:62,123-135,251-261` | **等价（宿主插槽保留）**，但不是 yuna 原生；模式仍随旧传输 `fetchTerminalAiStream` 下发，未走 yuna `chat:send` | 短期保持现状（senderPrefix 插槽已够用）；若要统一到 yuna，需把 resident/claude/opencode 映射为 ACP cliId/线程绑定，并把 `codeCliItems`/`onSelectCodeCli` 接入（需从 `panelEntry` 导出相关菜单） |
| 12 | 快捷指令（QuickActions） | 组件：`features/ai/components/QuickActions/index.tsx:21-84`；终端已用专属分组：`TerminalPanel.tsx:52-63,160-179`；壁纸已用专属分组：`WallpaperPanel.tsx:50-61,125-144` | Edge 旧 `promptGroups` 已移除（Git 历史）；Edge 专属指令仍存在但未接入：`consts/edgePrompts.ts:21-24`；操作台未传 promptGroups：`OperatingFloor/index.tsx:204-217`（旧 `UnifiedAiChatPanel` 默认空：`UnifiedAiChatPanel/index.tsx:196`） | **部分等价/内容回退**：终端/壁纸用专属指令；Edge 迁移后改用默认分组（`EdgePanel.tsx:128-146`），Edge 专属指令丢失；操作台无快捷指令 | Edge 把 `EDGE_QUICK_ACTIONS` 包成 `QuickActionGroup[]` 传给 `aboveMessages`（对齐 `TerminalPanel.tsx:52-63`）；操作台补默认 `QuickActions` 或保持旧 welcome，需产品确认 |
| 13 | 发送能力信封（横切） | yuna 原生按轮携带：`useStreamingChat.ts:601-609`（知识库/文档）、`:560-563`（parts）、`:1343-1345`（模式）；入队同口径：`:618-626`；主进程解析：`chatRpc.ts:1081-1093,5274-5284` | 旧 `buildParams` 支持 files/knowledge/web/permission：`terminal/index.tsx:123-135`、`videoDesktop/layout/index.tsx:42-57`、`useAppAiPanel.ts:67-106` | **缺口（P0）**：`YunaPanelChatSource.sendMessage(text)` 单参数（`types.ts:26-45`），适配层 `handleSend` 仅传文本（`useYunaComposerProps.ts:95-102`）；Edge 内部虽已支持 capabilities 透传（`EdgeChatPanel.tsx:151-169`），但投影到面板时又收窄为纯文本（`EdgeChatPanel.tsx:194-199`） | 优先改适配层契约：`sendMessage(text, capabilities)`，capabilities 至少含 `knowledgeBaseIds/knowledgeItemIds/skillSlugs/webSearch/permissionMode/files/modelId`；宿主按旧 `buildParams` 透传。中期按 design 决策切到 yuna `chat:send`（`chatRpc.ts:6144-6150`） |
| 14 | 会话 / 历史 / 新建切换 | yuna thread：`AppMainWorkspace.tsx:790-848`、`useAgentChatPanelProps` 组装（`hooks/useAgentChatPanelProps.ts:49-73`） | 各入口旧会话 hook：`useTerminalConversationSessions` / `useEdgeConversationSessions` / `useWallpaperConversationSessions`；适配层已接：`TerminalPanel.tsx:129-152`、`WallpaperPanel.tsx:102-123` | **等价（宿主会话源）**：新建/切换/加载中均有透传（`types.ts:36-44`） | 保持；若按 design “四入口共用 yuna thread”，需替换会话源（不属本任务） |
| 15 | `window.yunaShell` 依赖与降级 | 壳安装：`platformYunaShell.ts:187-195`；仅 IDE 入口调用：`YunaWorkspace.tsx:6-11`；嵌入层解析：`useYunaShellProviders.ts:31-36`；settings 首启实际在 IDE 壳初始化：`desktopShellInit.ts:113-120,179` | 旧入口不依赖 yunaShell（走 axios/nodeServer + `window.electron`）：`useAppAiPanel.ts:62-107`、`useChatWithHistory.ts:334-343`（审批走 IPC） | **缺口**：主应用窗口未安装 shell；`useSettings` 空壳只回落默认值（`useSettings.ts:801-806,833-839,908-912,946-951`）；模型/技能/附件能力静默不可用（`useComposerAttachments.ts:74-77`） | 主应用启动时调用 `installPlatformYunaShell()`（其平台通道走 nodeServer `/ide/settings/rpc` 等）；并补 `settings:get → applyLoadedSettings` 首启（可复用 `desktopShellInit` 的子集）。缺失 shell 时 UI 应显式禁用并给出提示，避免“可点但无反应” |
| 16 | 消息保真（parts / 工具 / 图片） | 原生保留结构化 parts：`useStreamingChat.ts:560-563`；主进程落库 parts：`chatRpc.ts:523-530,5274-5284`；图片元数据：`utils/messageParts.ts:145-153` | 旧入口消息含 thinking/tool/file parts（`useAiChat` / V2 消息模型）；旧 Edge 独立模式（Git 历史）由 `V2ChatContentChat` 内部管理（通用实现：`UnifiedAiChatPanel/index.tsx:84-94`） | **缺口**：适配层只映射 `id/role/content`（`useYunaPanelProps.ts:62-70`）；Edge 历史/内存消息同样只投影文本（`EdgeChatPanel.tsx:56-77,125-144`），旧历史里的工具卡/图片/thinking 在 yuna 面板不可见 | 扩展 `YunaPanelChatMessage` 增加 `parts`/`thinking`，直接透传宿主消息 parts；若短期不做，需在验收口径中明确“只读文本历史”为已知限制 |

**矩阵条数：16 条（9 个主维度 + 7 个横切/入口差异行）。**

---

## 2. 依赖 `window.yunaShell` 的能力清单与降级行为

| 能力 | 依赖点 | 无 shell 时现状 | 说明 |
|---|---|---|---|
| 模型列表 / 默认模型 | `useSettings` 首启 + `settings:get`（`useSettings.ts:689-701`）；安装入口 `YunaWorkspace.tsx:11` | 列表空、`defaultModel=''`；胶囊显示“选择模型” | 主应用未安装 shell，且无人调用 `applyLoadedSettings`（仅 IDE `desktopShellInit.ts:179`） |
| 技能列表 | `skills:getGlobal`（`useSettings.ts:946-966`） | 空列表 | 平台通道经 `yunaShellMock.ts:1456-1462` 转发 |
| 权限/工具规则/写确认 | `settings:get` + `settings:set`（`SettingsAgentBehaviorPanel.tsx:95-155`） | 无法读取/保存 | 行为档位卡在无 shell 时不渲染（同文件 `:61-62`） |
| 附件落盘 | `workspace:saveAttachment` / `workspace:pickComposerImages`（`useComposerAttachments.ts:112-124,195-209`） | 返回空数组，无报错（`:74-77`） | 还需 workspace；壁纸无 workspace |
| 拖拽真实路径 | `shell.getPathForFile`（`useComposerAttachments.ts:87-100`） | 回退 base64 保存，仍失败于无 workspace | 旧 composer 用 `window.electron.utils.onQueryFilePath`（`platformYunaShell.ts:171-181`） |
| 审批 / 计划 / 会话事件 | IDE 内 `shell.subscribe*` / `agent:*` 事件；嵌入态未订阅 | 无审批卡、无计划卡 | 旧传输事件仍在宿主 `useAiChat`，需单独映射（见 #10） |
| 知识库列表 | **不依赖** shell，走 axios `useKnowledgeBaseList`（`apis/knowledgeBase.ts:44-52`） | 可正常拉取 | 唯一“无 shell 也可用”的能力数据源 |

**降级原则建议**：无 shell 时不要把可点击控件渲染成“死按钮”。当前 `ChatComposer` 的 + 胶囊/模型胶囊仍可点（`useYunaComposerProps.ts:140-143` 为 NOOP），但浮层不渲染，属于静默失败。

---

## 3. 缺口优先级

### P0（不修则功能回退/卡死）

1. **审批应答断链**（#10）：旧传输 `pendingApprovals` 未映射到 yuna 审批卡，终端/壁纸/Edge/操作台的写文件、命令审批无法应答。
2. **发送信封只有文本**（#13）：知识库、技能、联网、附件、计划、模型都无法随消息下发；这是所有 composer 能力的前置阻塞。
3. **嵌入态模型不可用**（#1/#2/#15）：`defaultModel=''`、`modelPickerItems=[]`，且没有 shell 安装与 settings 首启；用户无法选模型。

### P1（能力缺失，影响日常使用）

4. **Composer 浮层闭包未装配**（#3/#5/#7/#8）：+ 菜单、知识库/技能子菜单、图片、拖拽全部缺位；受 `panelEntry` 深链禁令约束，需扩门面而不是从适配层深链。
5. **联网无可控开关**（#6）：yuna 原生是常驻工具，旧入口是按轮开关；要恢复旧行为必须改主进程 `chat:send` 契约，不只是加按钮。

### P2（体验/一致性）

6. **计划模式与计划评审**（#9）：嵌入布局默认 `agent-center`，`PlanReviewPanel` 不渲染；需宿主提供计划卡或切换布局。
7. **历史消息保真**（#16）：只映射纯文本，旧工具卡/图片/thinking 丢失。
8. **快捷指令覆盖不均**（#12）：Edge 迁移后改用默认分组、丢失 Edge 专属指令；操作台当前没有欢迎快捷指令。
9. **知识库清空与壁纸附件**：无批量清空；壁纸无 workspace，yuna 原生附件落盘路径不可用（#4/#8）。

---

## 4. Concerns / 待确认

1. **并发改动已落地**：Edge 侧栏在本分析期间完成迁移（工作树 `src/renderer/src/features/edge/components/AiSidebar/**` 新增 `adapters/EdgePanel.tsx`、`adapters/EdgeHeader.tsx`，`EdgeChatPanel.tsx` 重写）。本表已按最终快照更新；若实现代理继续改动，Edge 行号需再复核。
2. **旧实现证据的时效性**：终端/壁纸/Edge 旧适配器已不在工作树；本表引用的是仍存的 `components/ai/shared/**` 能力实现与 Git 历史。`components/ai/shared` 在 P4 会删除，届时这些证据锚点会消失，建议把本节作为“迁移前基线快照”归档。
3. **第四入口口径**：本表按 `OperatingFloor`（操作台）作为第四入口；若实际为其他入口（如 home/桌面助手），需 Sir 确认后替换第 12/14 行证据。
4. **传输路线未定**：当前终端/壁纸仍走旧 `fetch*AiStream`（`terminal/index.tsx:122`、`videoDesktop/layout/index.tsx:64`），而 design 决策要求四入口统一 yuna `chat:send`。本表按“先补能力对等、后切传输”排序；若确定直接切传输，P0 的 #13 实现方式需整体改判。
5. **联网开关涉及主进程**：yuna 的 `web_search`/`web_fetch` 常驻且顶层豁免（`ideChatService.ts:4766-4770`、`ideToolLoadModeCore.ts:84,146`），仅靠渲染层无法关闭；需要主进程 `chat:send` 增加开关字段，工期与风险需单列。
6. **无运行时验证**：未启动应用，结论均为静态阅读；落地后需补四入口 smoke（模型/知识库/技能/联网/附件/计划/审批/三模式/快捷指令）与主应用无 shell 场景的降级验证。
7. **无 workspace 的壁纸入口**：yuna 附件落盘强依赖 workspace（`useComposerAttachments.ts:81-84`），旧壁纸面板不依赖；这是行为差异，不是单纯 UI 缺口。
8. **`panelEntry` 门面扩展方式需评审**：新增导出会扩大 IDE 包对主应用的耦合面；建议单独设计“composer 能力门面”（只导出 hook/类型/浮层组件），避免把整个 `AppMainWorkspace` 暴露出去。
9. **Edge 元素选择/截图入口已从渲染层移除**（超出 C6 九维，但属同批迁移）：`EdgePanel.tsx:2` 注明“已从渲染层移除”，`EdgeChatPanel.tsx:102-107` 只消费标签上下文，不再渲染元素选择/截图。需确认是否为既定取舍（design 中元素选择曾标注“延后”）。
