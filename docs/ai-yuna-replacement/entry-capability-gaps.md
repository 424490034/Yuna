# 四入口能力缺口明细（P2-10/11 对表收尾）

> 配套矩阵：`docs/ai-yuna-replacement/entry-capability-matrix.md`（基线 `vite` @ `bdbd59e1`，2026-10-27，只读分析）。
> **基线工作树含并发未提交改动（`AgentManager`、`VoidSelect` 及测试）；本文引用的源文件未被这些并发改动触碰，行号按当前工作树快照。**
> 本文只登记**当前代码仍存在**的缺口；旧版 P0（审批断链 / 无 yunaShell / 模型不可选）已关闭，不再重复登记。
> 优先级口径：**P0** 阻塞主流程 / **P1** 能力回退或用户不可控 / **P2** 体验与一致性 / **P4** 清理项 / **Phase 3** 未迁移入口。
> 任务映射以 `docs/ai-yuna-replacement/tasks.md` 现有编号为准；无现有编号的标注「建议新增」。
> **路径说明（2026-11-04）**：Edge 相关源码已由 eatures/edge/** 整体并入 eatures/edgeElectron/**；文中旧路径仅用于标识当时的审计/迁移对象，现行实现请按新目录核对。


## 0. 缺口总表

> 说明：P2-10/P2-11 本身是「对表」任务（本次交付，已完成）；其落地拆分为 **P2-10a** 与 **P2-11a~g**。下表右列区分**现有实现任务**与**建议新增的落地子任务**，避免把分析任务直接当成实现任务。

| ID | 缺口 | 影响入口 | 优先级 | 现有任务 / 建议任务 |
|---|---|---|---|---|
| G-01 | 发送信封只带文本 + modelId，结构化 segments 丢失 | 终端/壁纸/Edge | P0 | 现有 P1-16b；建议新增 P2-11a |
| G-02 | Composer 浮层未装配；模式胶囊死按钮 + `ask/agent` 文案不一致 | 终端/壁纸/Edge | P0/P1 | 现有 P1-16b；建议新增 P2-11a |
| G-03 | 平台模型目录未同步、设置变更不刷新 | 终端/壁纸/Edge | P1 | 现有 P2-10（对表）；建议新增 P2-10a |
| G-04 线程级模型回放 → P2-10a |
| G-05 | 终端 ACP 模式被渲染侧模型门禁拦截；模型胶囊对 ACP 无效 | 终端 | P1 | 建议新增 P2-8b |
| G-06 | 知识库用户选择/注入缺失，且无“清空全部” | 终端/壁纸/Edge | P1 | 现有 P1-16b；建议新增 P2-11b |
| G-07 | 知识库文档项、@ 文件引用不可达 | 终端/壁纸/Edge | P1 | 现有 P1-16b；建议新增 P2-11b |
| G-08 | 技能选择器/斜杠补全缺失（仅能手输 `./slug`） | 终端/壁纸/Edge | P1 | 现有 P1-16b；建议新增 P2-11c |
| G-09 | 联网无按轮开关（常驻工具） | 终端/壁纸/Edge | P1（产品决策） | 建议新增 P2-11d |
| G-10 | 图片上传禁用 | 终端/壁纸/Edge | P1 | 现有 P1-11/P1-16b；建议新增 P2-11e |
| G-11 | 附件/拖拽/粘贴静默丢弃 | 终端/壁纸/Edge | P1 | 现有 P1-16b；建议新增 P2-11e |
| G-12 | 壁纸无 workspace 附件路径 | 壁纸 | P2 | 现有 P1-16b；建议新增 P2-11e |
| G-13 | 计划模式/PlanReview 不可用 | 终端/壁纸/Edge | P2 | 建议新增 P2-11f |
| G-14 | 四个交互门降级为终止本轮 | 终端/壁纸/Edge | P2 | 建议新增 P2-11f |
| G-15 | 消息编辑重发缺失 | 终端/壁纸/Edge | P2 | 现有 P1-11 |
| G-16 | `terminalTitle` 未进终端信封 | 终端 | P2 | 建议新增 P2-11g |
| G-17 | Edge `screenshotId` 未接 | Edge | P2 | 现有 P2-9 |
| G-18 | Edge 根残留旧会话 hook；旧会话为空/拉取失败时打开面板创建孤儿旧会话 | Edge | P2 | 建议新增 P2-12c-b；P4-2 清理 |
| G-19 | 宿主 `Select` 弹层未限定 `.yuna-scope` | 终端/壁纸/Edge | P2 | 现有 P1-12b |
| G-20 | 线程按工作区混列，无 `featureType` 归属 | 全部 | P2（产品确认） | P2-12 后续（产品确认后定） |
| G-21 | 模型保存/知识库刷新缺 loading | 终端/壁纸/Edge | P2 | 现有 P1-9 |
| G-22 | 操作台未迁移（旧内核/旧 UI，快捷指令缺失） | 操作台 | Phase 3 | 现有 P3-1/P3-5 |
| G-23 | Edge 快捷指令「整页分析/元素分析」文案指向已移除的相机/靶心入口 | Edge | P2 | 建议新增 P2-12c-c |

**ID 图例（缺口 → 落地任务）**

- G-01 + G-02 → P2-11a
- G-03 + G-04 → P2-10a
- G-05 → P2-8b
- G-06 + G-07 → P2-11b
- G-08 → P2-11c
- G-09 → P2-11d
- G-10 + G-11 + G-12 → P2-11d
- G-13 + G-14 → P2-11f
- G-15 → P1-11
- G-16 → P2-11g
- G-17 → P2-9
- G-18 → P2-12c-b（+ P4-2 清理）
- G-19 → P1-12b
- G-20 → P2-12 后续（产品确认）
- G-21 → P1-9
- G-22 → P3-1/P3-5
- G-23 → P2-12c-c

> 其中 P2-10/P2-11 是本次对表任务（已完成）；P2-10a、P2-11a~g、P2-12c-b/c、P2-8b 为建议新增的落地子任务。

---

## G-01 发送信封只带文本 + modelId，结构化 segments 丢失

- **现状**：`YunaPanelChatSource.sendMessage` 只有 `(text, modelId?)`（`src/renderer/src/features/ai/yunaPanel/types.ts:70`）；Composer 发送只传 `segmentsToWireText` 后的文本（`useYunaComposerProps.ts:121-132`）；嵌入会话只组装 `threadId + modelIdOverride`（`useYunaEmbeddedSession.ts:210-213`）。
- **yuna 已有能力**：`sendMessage` 支持 `opts.segments`，会转 parts 并收集知识库/文档 id（`packages/ide/src/features/yuna/hooks/useStreamingChat.ts:559-563,601-609`）；IDE 发送确实传了 `segments`（`AppMainWorkspace.tsx:3932-3936`）。
- **影响**：即使 G-02 把知识库/文件/图片 chip 接回来，结构化语义仍会丢：`segmentsToWireText` 会把 chip 降级为 `@path` / `@kb:` / `@kbi:` 文本（`composerSegments.ts:332-375`），其中 `@kb:/@kbi:` 主进程不解析，`@path` 只参与 glob 规则匹配（`agentMessagePrepCore.ts:756-759`），文件图片元数据/结构化 parts 不会下发。
- **最小实现**：把 `sendMessage` 扩展为 `(text, options?: { modelId?: string; segments?: ComposerSegment[] })`；`useYunaComposerProps.handleSend` 在清空 segments 前透传当前 segments；`useYunaPanelModelSend` 合并 modelId；`useYunaEmbeddedSession.handleSend` 传给 `useStreamingChatControls.sendMessage(..., { segments })`。
- **验收**：知识库 chip / `@文件` chip / 图片 chip 发送后，主进程收到的 `chat:send.parts` 与 `knowledgeBaseIds/knowledgeItemIds` 非空。
- **优先级**：P0。

## G-02 Composer 浮层未装配；模式胶囊死按钮 + 文案不一致

- **现状**：`ComposerPlusMenu`/`ComposerAtMenu`/`ComposerSlashMenu`/`ComposerUrlCompletionMenu` 只挂在 IDE 的 `AppShellOverlays`（`packages/ide/src/features/yuna/components/shell/AppShellOverlays.tsx:520-538,593-620`），`panelEntry` 未导出（`panelEntry.ts:1-36`）。嵌入侧 `setPlusMenuAnchorSlot: NOOP`（`useYunaComposerProps.ts:176-179`），加号/模式胶囊点击只改本地 `plusMenuOpen`（`src/renderer/packages/ide/src/features/yuna/components/panel/ChatComposer.tsx:268-297`），没有浮层渲染 → 伪能力。
- **文案不一致**：`sharedComposerProps.composerMode` 固定 `ask`（`useYunaComposerProps.ts:160`），真实发送模式是 `agent`（`useYunaEmbeddedChat.ts:147`、`yunaEmbeddedRuntime.ts:72`）。
- **影响**：知识库、技能、MCP、CodeCli、模式切换、@/斜杠/URL 补全、图片入口全部不可达。
- **最小实现**：从 `panelEntry` 导出一个「composer 浮层门面」（`ComposerPlusMenu` + 所需 hooks/类型，或新增 `ComposerOverlays` 组件），适配层用 `sharedComposerProps` 的 anchor refs 在 `.yuna-scope` 内渲染；把 `setPlusMenuAnchorSlot` 从 NOOP 改为真实 slot setter（hero/bottom/inline）；`composerMode` 改为由 native/runtime 传入；无浮层时把模式胶囊改为禁用/隐藏，避免死按钮。
- **验收**：三入口 + 菜单能打开并显示知识库/技能/MCP/CodeCli/模式；模式胶囊文案与 `chat:send.mode` 一致。
- **优先级**：P0（与 G-01 同批交付才有意义）。

## G-03 平台模型目录未同步、设置变更不刷新

- **现状**：OpenClaw 平台模型只在 IDE 窗口通过 `usePlatformModelSync` 合入 yuna 设置（`AppMainWorkspace.tsx:875`、`packages/ide/src/features/yuna/hooks/usePlatformModelSync.ts:39-135`，数据源 `/openclaw/providers|models`：`openclawModelBridge.ts:110-116`）。嵌入侧 `modelBridgeCore.ensureYunaSettingsLoaded` 只请求一次 `/ide/settings/rpc {action:'get'}`（`modelBridgeCore.ts:120-159`），不合并平台目录，也不订阅设置变更（IDE 侧有 `subscribeSettingsChanged`：`AppMainWorkspace.tsx:2546-2562`；壳类型 `yunaShell.d.ts:64`）。
- **影响**：只在管理页配置 OpenClaw 模型、或运行中新增/删除模型时，嵌入面板模型列表可能为空（发送触发 `app.noModelSelected`）或陈旧（继续使用旧模型）。
- **最小实现**：把平台目录合并下沉到主进程 `settings:get`（与 `usePlatformModelSync` 同一口径），或让 `modelBridgeCore` 调 `/openclaw/providers|models` 做一次合并；同时让 `useYunaModelBridge`/`useYunaSettingsBootstrap` 订阅 `subscribeSettingsChanged('models')` 并重新应用快照。
- **验收**：仅管理页配模型、不打开 IDE 窗口时，三入口模型胶囊可列全并发送成功；运行中增删模型后 2s 内面板刷新。
- **优先级**：P1。

## G-04 会话级模型覆盖缺失（忽略线程 modelId）

- **现状**：嵌入运行时 `currentThreadModelId: ''`（`yunaEmbeddedRuntime.ts:71`），`onModelChange` 只写全局 `settings.defaultModel`（`modelBridge.ts:65-67`、`modelBridgeCore.ts:173-196`），从不调用 `threads:setModelId`（主进程能力存在：`chatRpc.ts:5905-5919`）。线程行本身带 `modelId`（`threadTypes.ts:9`）。
- **影响**：IDE 里给线程设过模型覆盖的用户，在嵌入面板看到的是全局默认、发送也用全局默认；面板切换模型会影响所有入口的全局默认。
- **最小实现**：模型桥同时暴露 `currentThreadModelId`（从 `useThreads().threads` 当前行读取），发送优先级 `override > 线程 modelId > 全局默认`；`onModelChange` 在有当前线程时调用 `threads:setModelId`，无线程时写全局默认。
- **优先级**：P2。

## G-05 终端 ACP 模式被渲染侧模型门禁拦截；模型胶囊对 ACP 无效

- **现状**：渲染侧 `useStreamingChatControls.sendMessage` 在组装 `chat:send` 载荷前先做 `effectiveModelId` 校验（`useStreamingChat.ts:540-546`；`chat:send` 载荷在 `:739-748`）。终端 claude/opencode 的 ACP 分流实际在主进程按 `featureContext.mode` 完成（`terminalAcpRouting.ts:59-71`、`chatRpc.ts:5399-5415`），发生在载荷之后，且不使用该 `modelId`。**`useStreamingChat.ts:567-573` 是 IDE CodeCli 绑定（`codeCliAcpBindingsRef`）分支，不是终端 ACP，不能作为终端 ACP 的证据。**
- **影响**：只要没配 yuna 模型，终端 claude/opencode 在渲染侧就被拦住，根本到不了主进程 ACP 分流；模型胶囊在 ACP 下仍可点、切换无效果。
- **最小实现**：给 `StreamingSendOptions` 增加显式 `skipModelCheck`（终端模式非 resident 时由 `useYunaEmbeddedChat`/`useYunaEmbeddedSession` 传入），或把“终端非 resident 可跳过模型校验”的判定前置；适配层在 claude/opencode 下隐藏/禁用模型胶囊（需新增 composer 级 `hideModelPicker` 或让 `onModelChange` 可缺省）。
- **验收**：无 yuna 模型时 claude/opencode 仍可发送（主进程 `resolveTerminalChatRoute` 命中 ACP）；切回 resident 时恢复模型门禁与胶囊。
- **优先级**：P1。

## G-06 知识库用户选择/注入缺失，且无“清空全部”

- **现状**：yuna 已有 `useComposerKnowledgeBases`（`packages/ide/src/features/yuna/hooks/useComposerKnowledgeBases.ts:36-101`）与 + 菜单子项（`ComposerPlusMenu.tsx:744-780`），但只挂 IDE（`AppShellOverlays.tsx:534-536`）；嵌入运行时没有 `selectedKnowledgeBaseIds` 字段（`yunaEmbeddedRuntime.ts:65-104`），发送链只能靠 chip parts（而 chip 又被 G-01 丢弃）。`kb__*` 工具常驻（`ideChatService.ts:4649-4665,5131`）。
- **影响**：用户无法指定库/文档，只能指望模型自主调用 `kb__list/kb__search`；与旧面板“整库多选”体验不对等。
- **最小实现**：随 G-02 导出菜单与 hook；在 `YunaEmbeddedRuntimeInput` 增加 `selectedKnowledgeBaseIds`，由适配层 `useComposerKnowledgeBases().selectedIds` 注入；菜单补一个「清空」按钮（在 hook 内新增 `clear()`，内部 `setSelectedIds([])`）。
- **验收**：+ 菜单能勾选/取消库并显示 badge；发送后 `chat:send.knowledgeBaseIds` 与选择一致；清空后不再下发。
- **优先级**：P1。

## G-07 知识库文档项、@ 文件引用不可达

- **现状**：文档项 `knowledgeItemIds` 依赖 @ 菜单/文档搜索（`useComposerAtMention`，仅 `AppShellOverlays.tsx:593` 渲染）；嵌入侧 `atMentionKeyDown: () => false`（`useYunaComposerProps.ts:192`），且 `onChatPanelDropFiles` 也是 NOOP（`useYunaPanelProps.ts:214`）。
- **影响**：无法引用具体文档、具体文件路径；只能整库或手打路径文本。
- **最小实现**：随 G-02 导出 `ComposerAtMenu` 与 `useComposerAtMention`/附件门面，接回 `atMentionKeyDown`/`syncComposerOverlays`；若短期不做，至少在 + 菜单保留整库选择作为降级。
- **优先级**：P1。

## G-08 技能选择器/斜杠补全缺失（仅能手输 `./slug`）

- **现状**：技能列表已由 `useSettings` 合并（`useSettings.ts:218-248`）并从平台拉取（`:946-966`）；+ 菜单技能子项与斜杠菜单只在 IDE（`ComposerPlusMenu.tsx:783-824`、`AppShellOverlays.tsx:616-620`）。嵌入侧 `knownSlashCommands: []`（`useYunaPanelProps.ts:141`）、`slashCommandKeyDown: () => false`（`useYunaComposerProps.ts:191`）。手输 `./slug` 仍可触发（`agentMessagePrepCore.ts:384-398,690-694`）。
- **影响**：用户不知道有哪些技能、也无法插入 chip；只能凭记忆手输 slug。
- **最小实现**：随 G-02 导出菜单；技能数据由 `useYunaShellProviders` 同时暴露 `settings`（或新增 composer 能力 hook，避免适配层再起一份 `useSettings` 请求），复用 IDE 的 `composerPlusSkills` 派生口径（`AppMainWorkspace.tsx:6011-6068`）；`onInsertSkill` 走 `setComposerSegments` 插入 `{ kind:'skill', slug, name }`；斜杠菜单可按 P2 再接。
- **优先级**：P1。

## G-09 联网无按轮开关（常驻工具）

- **现状**：`web_search`/`web_fetch` 无条件加入 ToolSet（`ideChatService.ts:5119-5126`），工具加载豁免（`ideToolLoadModeCore.ts:84,146`）；yuna Composer 没有联网项（`ComposerPlusMenu.tsx:250-299`），`chat:send` 也没有 `webSearch` 字段（`useStreamingChat.ts:739-748`）。旧面板有 `WebSearchButton`（`WebSearchButton.tsx:15-77`）与按轮 `webSearch`（`src/renderer/src/components/ai/shared/Messages/Inputbar/composer/variants/ChatComposer.tsx:1889`）。
- **影响**：联网行为从“按轮可控”变为“常驻开启”，涉及成本、隐私与结果稳定性。
- **最小实现**：若必须保留旧体验：`chat:send` 增加 `webSearch?: boolean`（或 `disabledTools: string[]`），主进程在 `buildIdeToolSet` 按值裁剪 `web_search`/`web_fetch`；+ 菜单增加开关并随发送透传。若产品接受常驻，则把本条降级为文档说明并关闭。
- **优先级**：P1（产品决策）。

## G-10 图片上传禁用

- **现状**：嵌入输入区 `imageUploadSupported: false`、`onPickImages: NOOP`（`useYunaComposerProps.ts:184-187`），按钮被 `disabled`（`src/renderer/packages/ide/src/features/yuna/components/panel/ChatComposer.tsx:319-332`）。平台侧图片选择/保存能力已通（`yunaShellMock.ts:2160-2170`、`useComposerAttachments.ts:195-209`）。
- **影响**：终端/壁纸/Edge 无法上传图片；视觉模型能力不可用。
- **最小实现**：`buildModelPickerItems` 保留 `supportsVision`（当前被丢弃：`modelBridgeCatalog.ts:38-48`），由所选模型派生 `imageUploadSupported`；接 `onPickImages` → `workspace:pickComposerImages`；配合 G-01 传 parts。
- **优先级**：P1。

## G-11 附件/拖拽/粘贴静默丢弃

- **现状**：`persistComposerAttachments` 直接返回 `[]`（`useYunaComposerProps.ts:15,187`），`onChatPanelDropFiles: NOOP_ASYNC`（`useYunaPanelProps.ts:214`）；`ChatComposer` 的拖拽/粘贴都挂在 `persistComposerAttachments` 上（`src/renderer/packages/ide/src/features/yuna/components/panel/ChatComposer.tsx:250-261`、`AgentChatPanel.tsx:260-261,2613`）。服务端落盘已通（`yunaShellMock.ts:1383-1398`），但依赖 workspace（`useComposerAttachments.ts:81-84`）。
- **影响**：用户拖入/粘贴文件后无任何提示地丢失，属于静默失败。
- **最小实现**：从 `panelEntry` 导出一个附件门面（或导出 `useComposerAttachments` 所需的最小子集），适配层传入 `persistComposerAttachments`/`onChatPanelDropFiles`；透传 workspacePath（终端已有，Edge/壁纸见 G-12）。失败时用 `flashComposerAttachErr` 给出可见提示，不能静默。
- **优先级**：P1。

## G-12 壁纸无 workspace 附件路径

- **现状**：`WallpaperPanel` 调 `useYunaShellProviders({ theme })`，不传 workspace（`WallpaperPanel.tsx:160-162`）；`useYunaPanelProps` 的 `workspace` 因此为 `null`（`:139`）；而附件落盘强依赖 workspace（`useComposerAttachments.ts:81-84`）。
- **影响**：即使 G-11 接上，壁纸入口仍无法保存附件。
- **最小实现**：壁纸走 `File → data URL` 的 parts 回退（不落盘、直接随消息），或从 `useWorkspaceManager` 取窗口工作区；产品需确认壁纸是否允许写项目目录。
- **优先级**：P2。

## G-13 计划模式/PlanReview 不可用

- **现状**：嵌入 `composerMode` 固定 `agent`（`useYunaEmbeddedChat.ts:147`、`yunaEmbeddedRuntime.ts:72`）；计划 props 全空（`useYunaPanelProps.ts:162-186,207`）；`PlanReviewPanel` 仅 `editor-rail` 渲染（`AgentChatPanel.tsx:2807-2823`），嵌入默认 `agent-center`（`:363`）。
- **影响**：无法切换到 Plan、无法看计划评审/Todo、无法“按计划构建”。
- **最小实现**：随 G-02 接模式切换并把 `composerMode` 变成运行时状态；布局侧二选一：宿主提供 `agentPlanSummaryCard`（agent 布局出口）或嵌入切到 `editor-rail`；同时把 `threads:getPlan`/`plan:*` 相关状态接入 `useYunaPanelProps`。
- **优先级**：P2。

## G-14 四个交互门降级为终止本轮

- **现状**：cfg 写审批、用户输入、错误上限、首包预警命中即 `notify + chat:abort`（`useYunaUnsupportedGates.ts:54-91`、`useYunaEmbeddedSession.ts:121-142,179-182`、`useEdgeYunaSession.ts:110-131,170-173`）。面板本身已有对应 UI（`AgentChatPanel.tsx:2731-2733,2774-2805,2858-2862`）。
- **影响**：遇到这些交互时本轮直接失败，只能去 IDE 继续；与旧面板行为不对等。
- **最小实现**：把 `cfgApprovalRequest/userInputRequest/mistakeLimitRequest/firstChunkGateRequest` 加入 `YunaPanelNativeRuntime` 与 `useYunaPanelProps`，直接透传 responder（`agent:cfgApprovalRespond`/`agent:userInputRespond`/`agent:mistakeLimitRespond`/`agent:firstChunkGateRespond`，通道已注册：`yunaShellMock.ts:115-119`）；保留当前降级作为兜底。
- **优先级**：P2。

## G-15 消息编辑重发缺失

- **现状**：嵌入侧 `canSendInlineResend: false`、`onStartInlineResend: NOOP`（`useYunaPanelProps.ts:150-152`），`resendFromUserIndex` 永远为 `null`（由 `useYunaComposerProps` 初始 state 决定，无触发点）；目前只有“失败轮重试”（`useYunaEmbeddedSession.ts:224-240`）。
- **影响**：无法编辑已发用户消息重发、无法从某条消息重新生成（旧面板支持 anchor regenerate：`UnifiedAiChatPanel/index.tsx:338-341`）。
- **最小实现**：接回 `resendFromUserIndex`/`setInlineResendSegments`，`onStartInlineResend` 设置锚点；发送时走 `chat:editResend`（`useStreamingChat.ts:695-736`）；或先提供“从该消息重试”入口复用 `onRetryFailedAssistant`。
- **优先级**：P2。

## G-16 `terminalTitle` 未进终端信封

- **现状**：`TerminalPanel` 只把 `terminalTitle` 用于头部（`TerminalPanel.tsx:150`），`useYunaEmbeddedChat` 参数与 `TerminalFeatureContextInput` 均无该字段（`useYunaEmbeddedChat.ts:17-32`、`terminalFeatureEnvelope.ts:10-19`）；主进程已支持 `terminalTitle`（`terminalDomain.ts:24,74`、`featureEnvelope.ts:16-19`）。
- **影响**：终端上下文块缺少标签名，模型无法按终端标签寻址/描述。
- **最小实现**：`TerminalFeatureContextInput` 增加 `terminalTitle?`，信封组装写入；`TerminalPanel` 把已有 `terminalTitle` 传入 `useYunaEmbeddedChat`（主进程白名单已支持，无需改协议）。
- **优先级**：P2。

## G-17 Edge `screenshotId` 未接

- **现状**：主进程信封白名单已支持 `screenshotId`（`featureEnvelope.ts:15,60,69`），但 Edge 信封只写 `browserTab`（`src/renderer/src/features/edge/components/AiSidebar/utils/browserFeatureEnvelope.ts:59-73`）；渲染层元素选择/截图入口已移除（`EdgePanelView.tsx:1-2`），手动截图 hook 仍在但未挂 UI（`useEdgeAiPanel.ts:145-187`）；P2-9 明确“screenshotId 仍待接”。
- **影响**：整页分析/截图问答不可用（属 P2-9 范围）。
- **最小实现**：在 Edge 工具栏恢复“整页分析”入口（或 Q2-1 的 `ElementSummaryCard`），截图后落盘得到 id，写入 browser 信封 `featureContext.screenshotId`；主进程已有消费白名单。
- **优先级**：P2。

## G-18 Edge 根残留旧会话 hook；旧会话为空/拉取失败时打开面板创建孤儿旧会话

- **现状**：Edge 页面根仍调用 `useEdgeAiPanel`（`features/edge/index.tsx:99`、`features/edgeElectron/index.tsx:227`），其内部实例化旧 `useEdgeConversationSessions`（`useEdgeAiPanel.ts:53`）。面板打开时只在 `isPanelOpen && !sessionsLoading && !activeSessionId` 才调用 `ensureActiveSession()`（`:58-62`）——即旧 edge 会话列表为空，或列表拉取失败导致 `activeSessionId` 为空；`ensureActiveSession` 在无当前会话时才走旧 `apiCreateSession` 后端（`useConversationSessions.ts:300-308`，创建调用在 `:307`）。新面板 `EdgePanel` 完全不消费这些旧会话（`EdgeChatPanel.tsx:15-17` 仅签名兼容）。
- **影响**：旧 edge 会话列表为空或拉取失败时，打开 Edge AI 面板会创建一个永远不会被新面板使用的旧会话；同时多拉一份旧会话列表，属伪接线残留。列表已有会话时不会创建。
- **最小实现**：把 `useEdgeAiPanel` 的会话/技能/`edgeParams` 部分摘除或改为按需惰性（只保留面板开合、元素选择控制等仍被 UI 使用的字段）；随 P4-2 删除 `useEdgeConversationSessions`。
- **验收**：旧 edge 会话为空/拉取失败时，打开/关闭 Edge 面板不再新增旧 `edge` 会话记录。
- **优先级**：P2。

## G-19 宿主 `Select` 弹层未限定 `.yuna-scope`

- **现状**：终端模式/终端会话/Edge 会话/壁纸会话四个 `Select` 都未设 `getPopupContainer`（`TerminalModeSelect.tsx:64-73`、`TerminalSessionSelect.tsx:63-67`、`EdgeSessionSelect.tsx:115-125`、`WallpaperPanelHeader.tsx:199-210`）；yuna 内部已用 `getYunaPopupContainer` 收敛（`ModelPickerPopover.tsx:54-65`），但未从 `panelEntry` 导出（`panelEntry.ts:1-36`）。
- **影响**：下拉弹层 portal 到 body，逃出 `.yuna-scope` 主题/字号/暗色作用域，可能出现配色错乱或被其他窗口遮挡；与 P1-12 的收敛目标不一致。
- **最小实现**：从 `panelEntry` 导出 `getYunaPopupContainer`，四个宿主 `Select` 统一 `getPopupContainer={getYunaPopupContainer}`；或各自用 `closest('.yuna-scope')` 兜底。`VoidSelect` 属 P1-12b，另行处理。
- **优先级**：P2。

## G-20 线程按工作区混列，无 `featureType` 归属

- **现状**：`threads:listLight/listDetails` 按窗口工作区根过滤（`chatRpc.ts:5739-5754`），`threads:create` 只写 `workspaceRoot`（`:5859-5882`），不记录 `featureType`；`featureType` 只在每轮 `chat:send` 里携带（`featureRouting.ts:48-66`）。
- **影响**：同一工作区内终端/壁纸/Edge/IDE 的线程会混列；用户从 Edge 切到终端创建的线程继续聊时，本轮信封会变成 browser（或反之），模型上下文可能突变。终端 cwd 变化还会重新登记窗口根，导致列表范围变化。
- **最小实现**：`threads:create` 接收并持久化 `featureType`（或首次发送时回写），列表按入口过滤/分组；或在 UI 上明确“共享项目线程”的产品口径。需产品确认。
- **优先级**：P2（产品确认）。

## G-21 模型保存/知识库刷新缺 loading

- **现状**：模型选择直接乐观更新并异步 `settings:set`（`modelBridge.ts:65-67`、`modelBridgeCore.ts:173-196`），浮层无保存中状态；知识库列表刷新也没有显式 loading 展示（`useComposerKnowledgeBases.ts:54-64`）。
- **影响**：违反项目「后端请求期间必须有 loading」的规则；保存失败只回滚 `error` 文案，用户可能重复点击。
- **最小实现**：模型桥增加 `saving` 状态并在浮层/胶囊展示 loading、保存期间禁用重复选择；知识库子菜单用 `loading` 展示刷新态。
- **优先级**：P2（P1-9）。

## G-22 操作台未迁移（旧内核/旧 UI）

- **现状**：`OperatingFloor` 仍使用 `UnifiedAiChatPanel` + `useAppAiPanel`（旧 `useAiChat`）：`OperatingFloor/index.tsx:10-17,43,204-217`、`useAppAiPanel.ts:62-107`；未接 yuna 面板/`chat:send`，也未传 `promptGroups`（快捷指令为空，`UnifiedAiChatPanel/index.tsx:196`）。
- **影响**：与三入口能力/观感不一致；P3-5 的 AgentManager 切源也无法复用同一套面板。
- **最小实现**：按 P3-1 用 `AgentLeftSidebar` + `AgentAgentCenterColumn` + yuna 面板重建两列；模型/知识库改读 yuna 设置（复用 G-03 的目录）；快捷指令补默认分组；权限模式/审批按旧行为对齐。
- **优先级**：Phase 3（P3-1/P3-5）。

## G-23 Edge 快捷指令「整页分析/元素分析」文案指向已移除的相机/靶心入口

- **现状**：Edge 使用 `QuickActions` 默认分组（`EdgePanelView.tsx:161-165`），其中「整页分析」文案为“点击工具栏的相机图标…”、“元素分析”文案为“点击工具栏的靶心图标…”（`QuickActions/groups.ts:57-77`）；但元素选择/高亮/截图入口已从渲染层移除（`EdgePanelView.tsx:1-2`），手动截图 hook 也未挂 UI（`useEdgeAiPanel.ts:145-187`）。旧 `src/renderer/src/features/edge/components/AiSidebar/consts/edgePrompts.ts:1,60-82` 是同一批文案，且已标注无引用。
- **影响**：用户点击快捷指令后会被引导去点击不存在的按钮，属于过期文案/误导性引导。
- **最小实现**：把这两条改写为当前可用入口（如“请基于当前标签页上下文总结页面内容”），或先隐藏「功能指南」分组；待 G-17 恢复截图/元素入口后再补回对应文案。
- **优先级**：P2。

---

## P3-5 批次 3：保留宿主源管理页登记

> 本节为 P4 删除前必读：以下 6 页仍以宿主 `nodeServer` 路由为唯一数据源，**不接 yuna、不删除对应主进程路由/服务**。本批次仅补回归测试与登记，未调整视觉与交互。

| 页面 | 渲染入口 | 保留的宿主路由（`NodeIPCServerUrl`） | 主进程注册 | 保留理由 |
| --- | --- | --- | --- | --- |
| PromptManager | `features/ai/pages/PromptManager/index.tsx` | `PromptList` / `PromptCreate` / `PromptUpdate` / `PromptDelete` | `router/ai/prompt.ts` | Prompt 库的增删改查与排序由宿主 SQLite/nodeServer 管理；yuna 无等价的管理页数据源 |
| KnowledgeBase | `features/ai/pages/KnowledgeBase/index.tsx` | `AIKnowledgeList/Create/Edit/Del`、`AIKnowledgeItem*`、`AIKnowledgeGroup*`、`AIKnowledgeVectorModel*`、`AIKnowledgeProgress/ItemProgress`、`AIKnowledgeSearch/ChunkList/Reindex/Ocr/Health` | `router/ai/basics.ts` | 知识库/RAG/向量模型/索引任务/OCR 是宿主完整生命周期；yuna 仅消费知识库 ID，不提供管理 API |
| FileProcessor | `features/ai/pages/FileProcessor/**`（嵌入 TraceSettings「文档处理」Tab） | `FileProcessorGetAvailableProcessors`、`FileProcessorGetOverrides`、`FileProcessorSetDefault`、`FileProcessorUpdateApiKeys`、`FileProcessorUpdateCapabilityOverride`、`FileProcessorUpdateOptions`、`FileProcessorGetMergedConfig`、`FileProcessorStartJob/GetJobStatus/CancelJob/ListJobs` | `router/ai/basics.ts` | 处理器可用性、API Key、能力覆盖与作业测试均为宿主能力；yuna 无文件处理管理面 |
| LocalModel | `features/ai/pages/LocalModel/index.tsx` | `LocalModelStatus` / `LocalModelDownload` / `LocalModelCancel` / `LocalModelRemove`（进度经 `LocalModelDownloadProgress` IPC 推送） | `router/ai/basics.ts` + 主进程下载服务 | 本地 Embedding/OCR 模型下载、取消、删除与磁盘状态由主进程管理；yuna 无等价管理能力 |
| Gateway | `features/ai/pages/Gateway/index.tsx` | `GatewayApiKeyList/Create/Revoke`、`GatewayModelAliasList/Upsert/Delete`、`GatewayUsageQuery` | `router/ai/gateway.ts`（GET 白名单见 `router/index.ts`） | API Key、模型别名与用量统计服务于宿主网关；yuna 无等价管理入口 |
| Translate | `features/ai/pages/Translate/index.tsx` | `AppAITranslate`（SSE）、`TranslateHistoryList/Add/Delete/Clear`、`TranslateExport` | `router/app/ai.ts`、`router/translate/history.ts` | 独立翻译 SSE、历史与导出为宿主翻译服务；yuna 聊天面板不承担翻译管理职责 |

**P3-5 完成状态核对（批次 3）**

- [x] AgentManager：P3-5a 已完成，聊天内容走 yuna 面板，agent 配置以 yuna `settings.agent.subagents` 为唯一源。
- [x] FeatureSettings：执行模式旧字段回归护栏已完成，页面只调用 4 个 Feature 配置接口。
- [x] TraceSettings：旧 Trace 页签已下线；「文档处理」Tab 仍复用 FileProcessor 宿主源（见上表）。
- [x] McpManager：P3-5b 已完成，核心列表/状态/保存/启停/重启/删除走 yuna `mcp:*`，高级能力保留宿主源。
- [x] SkillManager：P3-5c 已完成，市场搜索/安装走 yuna `skills:*`，已安装列表保留宿主源。
- [x] Channels：P3-5d 已完成，列表/状态/绑定以 `settings.bots.integrations` + `settings:botChannelStatus` 为唯一源，启停/绑定走 `settings:syncBotChannels`；日志/二维码/表单/宿主连接管道保留。存量非 bot 手工渠道按唯一源决策不再展示（配置未删除，登记为人工迁移边界）。
- [x] 本批次 6 页：PromptManager、KnowledgeBase、FileProcessor、LocalModel、Gateway、Translate 保留宿主源并补齐回归测试。
- [ ] CodeCli：由并行任务处理，本批次不触碰。
- [ ] P3-5 整体未关闭；P4 清理前需确认上述 6 页不进入「随旧实现删除」清单，除非先提供等价管理能力。

---

## 附：建议的执行顺序

1. **G-01 + G-02** 同批（先扩发送信封，再接浮层），否则浮层接回来也无法发送结构化能力。
2. **G-03 + G-05** 同批（模型目录与门禁），保证“能选到模型、ACP 不被误拦”。
3. **G-10 + G-11 + G-12** 同批（附件/图片/拖拽），依赖 G-01 的 segments。
4. **G-06 + G-07 + G-08** 同批（知识库/技能用户入口），依赖 G-02。
5. **G-09** 单独决策（涉及主进程工具裁剪）。
6. **G-13 + G-14 + G-15** 计划/交互门/重发，按产品优先级排。
7. **G-16 ~ G-21 + G-23** 一致性收尾；**G-18** 建议提前止损（避免旧会话为空/拉取失败时创建孤儿会话）。
8. **G-22** 按 Phase 3 计划执行。
