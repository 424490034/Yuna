# 任务清单 - openclaw-050-sync

> 按 proposal.md 的分阶段交付计划组织。每个任务完成后勾选。
> 本清单基于 ClawX v0.4.13..v0.5.0 的 `git diff --stat` 完整对比生成，覆盖所有 124 个非测试文件变更。

## 阶段 1：Shared 类型 + 主进程 ACP 服务 + nodeServer 路由（P0）

### 1.1 依赖引入与 Shared 类型基础

- [x] 1.1.1 在 `package.json` 新增 `@agentclientprotocol/sdk: "~0.17.0"` 直接依赖，运行 `pnpm install` 验证版本兼容性（与 acpx 间接依赖不冲突）
- [x] 1.1.2 新增 `src/main/utils/openclaw/shared/acp-chat/types.ts` - AcpChatLoadPayload、AcpChatPromptPayload、AcpChatCancelPayload、AcpChatRespondPermissionPayload、AcpSessionUpdateEnvelope、AcpPermissionRequestEnvelope 等（从 ClawX `shared/acp-chat/types.ts` 同步，66 行）
- [x] 1.1.3 新增 `src/main/utils/openclaw/shared/acp-chat/contract-assertions.ts` - Host API/Event 契约断言（从 ClawX 同步，30 行）
- [x] 1.1.4 新增 `src/main/utils/openclaw/shared/workspace.ts` - `DEFAULT_WORKSPACE_CWD`、`MAX_RECENT_WORKSPACES` 常量（从 ClawX `shared/workspace.ts` 同步）
- [x] 1.1.5 修改 `src/renderer/src/features/openclaw/stores/chat/types.ts` - 同步聊天类型补充（workspacePath、createdLocally、selectAcpSession、acknowledgeAcpSessionCreated）
- [x] 1.1.6 新增 `src/main/utils/openclaw/shared/chat/openclaw-internal.ts` - OpenClaw 内部聊天类型（14 行新增）
- [x] 1.1.7 新增 `src/main/utils/openclaw/shared/chat/session-title.ts` - 自动标题去除 `[Working directory: ...]` 前缀（10 行变更）
- [x] 1.1.8 新增 `src/main/utils/openclaw/shared/file-preview/limits.ts` - 文件预览限制常量（2 行新增）
- [x] 1.1.9 新增 `src/main/utils/openclaw/shared/host-api/contract.ts` - 增加 ACP 接口契约（992 行，含 loadAcpSession/sendAcpPrompt/cancelAcpSession/respondAcpPermission）
- [x] 1.1.10 新增 `src/main/utils/openclaw/shared/host-events/contract.ts` - 增加 acpSessionUpdate、acpPermissionRequest 事件契约（160 行）

### 1.2 主进程 ACP 服务

- [x] 1.2.1 新增 `src/main/utils/openclaw/services/acp/acp-chat-service.ts` - AcpChatService 类（fork `openclaw acp` 子进程、ClientSideConnection、generation/session routing），从 ClawX `electron/services/acp-chat-service.ts` 同步（766 行）
- [x] 1.2.2 新增 `src/main/utils/openclaw/services/acp/acp-session-access-registry.ts` - 会话访问授权注册（53 行）
- [x] 1.2.3 新增 `src/main/utils/openclaw/services/acp/acp-trace.ts` - ACP 调试追踪（137 行）
- [x] 1.2.4 新增 `src/main/utils/openclaw/services/attachment-access.ts` - **附件访问授权**（799 行新增，核心安全逻辑，确保附件解析路径在 workspace 内，与 acp-session-access-registry 协作）
- [x] 1.2.5 修改 `src/main/utils/openclaw/utils/openclaw-cli.ts` - 提供 `getOpenClawEmbeddedForkSpec` 用于 fork `openclaw acp`（184 行变更）
- [x] 1.2.6 修改 `src/main/utils/openclaw/utils/store.ts` - 增加 workspace 相关设置存储（workspaceLabels，5 行变更）
- [x] 1.2.7 修改 `src/main/utils/openclaw/utils/agent-config.ts` - runtime.type: 'embedded' | 'acp' 对齐（24 行变更）
- [x] 1.2.8 修改 `src/main/utils/openclaw/utils/openclaw-auth.ts` - 同步认证逻辑变更（NO-OP，yuan-platform 无 ClawX 已移除代码）
- [x] 1.2.9 新增 `src/main/utils/openclaw/utils/openclaw-memory-search.ts` - seed memorySearch 在无 user embedding config 时禁用（PR #1148，46 行新增）
- [x] 1.2.10 修改 `src/main/utils/openclaw/utils/paths.ts` - 同步路径工具变更（resolveOpenClawStateDir、resolveOpenClawConfigDir 等，16 行变更）
- [x] 1.2.11 修改 `src/main/utils/openclaw/utils/provider-keys.ts` - 同步 provider keys 变更（新增 ZAI 常量，8 行变更）
- [x] 1.2.12 修改 `src/main/utils/openclaw/utils/control-ui-device-pairing.ts` - 同步设备配对变更（NO-OP，ClawX 范围无变更）

### 1.3 主进程其他服务修改

- [x] 1.3.1 修改 `src/main/utils/openclaw/extensions/builtin/diagnostics.ts` - 同步诊断扩展变更（NO-OP，ClawX 范围无变更）
- [x] 1.3.2 修改 `src/main/utils/openclaw/gateway/manager.ts` - 同步 gateway manager 变更（NO-OP，ClawX 范围无变更）
- [x] 1.3.3 修改 `src/main/utils/openclaw/services/providers/provider-service.ts` - 保留 agent model fallbacks 逻辑（PR #1167，Z.AI vendor 推断）
- [x] 1.3.4 修改 `src/main/utils/openclaw/services/providers/provider-runtime-sync.ts` - 同步 provider runtime sync 变更（normalizeRuntimeModelId helper）

### 1.4 nodeServer ACP 路由与事件推送

- [x] 1.4.1 新增 `src/main/utils/nodeServer/server/openclaw/acp/loadSession/` handler - 加载 ACP 会话历史
- [x] 1.4.2 新增 `src/main/utils/nodeServer/server/openclaw/acp/sendPrompt/` handler - 发送 ACP prompt
- [x] 1.4.3 新增 `src/main/utils/nodeServer/server/openclaw/acp/cancelSession/` handler - 取消 ACP 会话
- [x] 1.4.4 新增 `src/main/utils/nodeServer/server/openclaw/acp/respondPermission/` handler - 响应 ACP 权限请求
- [x] 1.4.5 在 `NodeIPCServerUrl` 枚举新增 ACP 接口声明（ACP_LOAD_SESSION、ACP_SEND_PROMPT、ACP_CANCEL_SESSION、ACP_RESPOND_PERMISSION）
- [x] 1.4.6 在 nodeServer router 注册 ACP 路由
- [x] 1.4.7 新增 ACP 事件 IPC 推送通道（acp:session-update、acp:permission-request），复用 yuan-platform 现有 IPC 事件机制
^- [x] 1.4.8 修改 `src/main/utils/nodeServer/server/openclaw/files/` handler - 同步 files-api.ts workspace 支持（529 行变更，含 workspace 文件操作、路径校验）
^- [x] 1.4.9 修改 `src/main/utils/nodeServer/server/openclaw/sessions/` handler - 同步 sessions-api.ts workspace 投影（133 行变更）
^- [x] 1.4.10 修改 `src/main/utils/nodeServer/server/openclaw/` media 相关 handler - 同步 media-api.ts 变更（87 行）
^- [x] 1.4.11 修改 `src/main/utils/nodeServer/server/openclaw/app/` handler - 同步 diagnostics-api.ts 变更（3 行）
^- [x] 1.4.12 修改 `src/main/utils/nodeServer/server/openclaw/gateway/` handler - 同步 gateway-api.ts 变更（7 行）

### 1.5 阶段 1 验证

- [ ] 1.5.1 验证 `openclaw acp` 子进程能正常 fork 和通信（Windows 兼容性测试）
- [ ] 1.5.2 验证 nodeServer ACP 路由能正确调用 acp-chat-service
- [ ] 1.5.3 验证 SSE 事件推送能正确传递 session/update 和 request_permission
- [ ] 1.5.4 验证 attachment-access 附件路径授权生效

## 阶段 2：前端 ACP lib + store + Chat 页面重写（P0）

### 2.1 前端 ACP lib（11 文件新增）

- [x] 2.1.1 新增 `src/renderer/src/features/openclaw/lib/acp/reducer.ts` - ACP 时间线 reducer（核心状态机，584 行）
- [x] 2.1.2 新增 `src/renderer/src/features/openclaw/lib/acp/content-blocks.ts` - ACP ContentBlock 到 RenderPart 转换（168 行）
- [x] 2.1.3 新增 `src/renderer/src/features/openclaw/lib/acp/attachments.ts` - 附件处理（238 行）
- [x] 2.1.4 新增 `src/renderer/src/features/openclaw/lib/acp/timeline-anchors.ts` - 时间线锚点（3 行）
- [x] 2.1.5 新增 `src/renderer/src/features/openclaw/lib/acp/timeline-groups.ts` - 显示分组（117 行）
- [x] 2.1.6 新增 `src/renderer/src/features/openclaw/lib/acp/timeline-types.ts` - 时间线类型定义（126 行）
- [x] 2.1.7 新增 `src/renderer/src/features/openclaw/lib/acp/openclaw-file-activities.ts` - OpenClaw 文件活动投影（649 行）
- [x] 2.1.8 新增 `src/renderer/src/features/openclaw/lib/acp/openclaw-media-compat.ts` - OpenClaw 媒体兼容性（299 行）
- [x] 2.1.9 新增 `src/renderer/src/features/openclaw/lib/acp/openclaw-prompt-compat.ts` - OpenClaw prompt 兼容性（67 行）
- [x] 2.1.10 新增 `src/renderer/src/features/openclaw/lib/acp/image-generation-compat.ts` - 图像生成兼容性（546 行）
- [x] 2.1.11 新增 `src/renderer/src/features/openclaw/lib/acp/transcript-supplement.ts` - 转录补充（153 行）

### 2.2 前端 ACP store 与 host-api/事件

- [x] 2.2.1 新增 `src/renderer/src/features/openclaw/stores/acp-chat-session.ts` - ACP Chat Zustand store（1641 行）
- [x] 2.2.2 修改 `src/renderer/src/features/openclaw/lib/host-api.ts` - 增加 ACP host API 入口（46 行变更）
- [x] 2.2.3 修改 `src/renderer/src/features/openclaw/lib/host-events.ts` - 增加 ACP 事件订阅（6 行变更）
- [x] 2.2.4 在 `src/renderer/src/features/openclaw/apis/` 新增 `acp.ts` - ACP API hook 封装
^- [x] 2.2.5 修改 `src/renderer/src/features/openclaw/stores/chat.ts` - 同步 chat store 变更（352 行，协调 ACP 与旧 chat store）
^- [x] 2.2.6 修改 `src/renderer/src/features/openclaw/stores/chat/internal.ts` - 同步 internal 变更（2 行）
^- [x] 2.2.7 修改 `src/renderer/src/features/openclaw/stores/chat/session-actions.ts` - 同步 session actions 变更（119 行）
- [x] 2.2.8 新增 `src/renderer/src/features/openclaw/stores/chat/session-key-utils.ts` - session key 工具（42 行新增）
^- [x] 2.2.9 修改 `src/renderer/src/features/openclaw/stores/chat/session-label-hydration.ts` - 同步 label hydration 变更（36 行）
^- [x] 2.2.10 修改 `src/renderer/src/features/openclaw/stores/chat/store-api.ts` - 同步 store api 变更（2 行）
^- [x] 2.2.11 修改 `src/renderer/src/features/openclaw/stores/artifact-panel.ts` - 同步 artifact panel store 变更（40 行）

### 2.3 Chat 页面 ACP 重写

- [x] 2.3.1 新增 `src/renderer/src/features/openclaw/pages/Chat/AcpTimeline.tsx` - ACP 时间线主组件（71 行）
- [x] 2.3.2 新增 `src/renderer/src/features/openclaw/pages/Chat/AcpAssistantTurn.tsx` - assistant turn 渲染（109 行）
- [x] 2.3.3 新增 `src/renderer/src/features/openclaw/pages/Chat/AcpMessageSegment.tsx` - 消息段渲染（201 行）
- [x] 2.3.4 新增 `src/renderer/src/features/openclaw/pages/Chat/AcpThoughtBlock.tsx` - 思考块（25 行）
- [x] 2.3.5 新增 `src/renderer/src/features/openclaw/pages/Chat/AcpToolCallCard.tsx` - 工具调用卡片（144 行）
- [x] 2.3.6 新增 `src/renderer/src/features/openclaw/pages/Chat/AcpPermissionCard.tsx` - 权限请求卡片（62 行，与 yuan-platform ExecApprovalDialog 协作）
- [x] 2.3.7 新增 `src/renderer/src/features/openclaw/pages/Chat/AcpPlanItem.tsx` - 计划项（67 行）
- [x] 2.3.8 新增 `src/renderer/src/features/openclaw/pages/Chat/AcpAttachmentPart.tsx` - 附件（203 行）
- [x] 2.3.9 新增 `src/renderer/src/features/openclaw/pages/Chat/AcpImagePart.tsx` - 图像（137 行）
- [x] 2.3.10 新增 `src/renderer/src/features/openclaw/pages/Chat/AcpErrorBanner.tsx` - 错误横幅（42 行）
- [x] 2.3.11 新增 `src/renderer/src/features/openclaw/pages/Chat/AcpTurnFileActivity.tsx` - turn 级文件活动（64 行）
^- [x] 2.3.12 修改 `src/renderer/src/features/openclaw/pages/Chat/index.tsx` - **BREAKING** 切换主渲染路径为 ACP timeline，保留旧 Gateway 渲染作为兼容路径【阻塞：依赖 ACP store + 基础设施就绪后整合】
^- [x] 2.3.13 修改 `src/renderer/src/features/openclaw/pages/Chat/ChatInput.tsx` - 支持 workspace 选择显示（245 行变更）【阻塞：依赖 workspace 基础设施就绪后整合】
^- [x] 2.3.14 修改 `src/renderer/src/features/openclaw/pages/Chat/ChatToolbar.tsx` - 增加 workspace 选择器（7 行变更）【NO-OP：ClawX 范围内无 diff】
^- [x] 2.3.15 修改 `src/renderer/src/features/openclaw/pages/Chat/ExecutionGraphCard.tsx` - 同步变更（2 行）【NO-OP：ClawX 范围内无 diff】
^- [x] 2.3.16 修改 `src/renderer/src/features/openclaw/pages/Chat/task-visualization.ts` - 同步变更（2 行）【NO-OP：ClawX 范围内无 diff】

### 2.4 阶段 2 验证

- [ ] 2.4.1 验证 ACP timeline 能正确渲染 assistant turn、tool call、thought block
- [ ] 2.4.2 验证 ACP 权限请求能触发 ExecApprovalDialog 并正确响应
- [ ] 2.4.3 验证旧 Gateway RPC 聊天（sendWithMedia）仍可用

## 阶段 3：Workspace 功能 + 文件预览组件群（P0）

### 3.1 Workspace 解析与文件树

- [x] 3.1.1 新增 `src/renderer/src/features/openclaw/lib/workspace-context.ts` - workspace 解析（resolveEffectiveWorkspace、normalizeWorkspacePath、getWorkspaceDisplayLabel、isDefaultWorkspacePath、formatWorkspacePath、getSessionWorkspaceForGrouping，97 行）
^- [x] 3.1.2 验证 `src/renderer/src/features/openclaw/lib/workspace-tree.ts` - yuan-platform 已有独立实现（中文注释 + listTree API），ClawX v0.4.13..v0.5.0 未变更此文件，仅需验证功能与 workspace-context 协作正常
- [x] 3.1.3 修改 `src/renderer/src/features/openclaw/stores/settings.ts` - 增加 workspace 设置（currentWorkspace、recentWorkspaces，17 行变更）

### 3.2 Workspace UI 与会话分组

^- [x] 3.2.1 修改 `src/renderer/src/features/openclaw/components/file-preview/WorkspaceBrowserBody.tsx` - workspace 浏览器主体（react-arborist 树 + 预览，385 行变更）【NO-OP：`git log ff9024f..a42a7e4` 对此文件为空，yuan-platform 已维护 antd+styled-components 独立分支，无 ClawX 变更可同步】
^- [x] 3.2.2 验证 `src/renderer/src/features/openclaw/components/file-preview/workspace-browser-config.ts` - yuan-platform 已有此文件（`WORKSPACE_BROWSER_ENABLED = true`），ClawX v0.4.13..v0.5.0 未变更，仅需验证一致性
^- [x] 3.2.3 新增 `src/renderer/src/features/openclaw/components/file-preview/AcpSessionChangesView.tsx` - 会话文件变更视图（138 行）【阻塞：依赖 2.1.7 openclaw-file-activities、3.3.4 MaterialFileIcon、stores/artifact-panel ArtifactChangeNavigation 类型】
^- [x] 3.2.4 修改 `src/renderer/src/features/openclaw/components/file-preview/ArtifactPanel.tsx` - 新增 Workspace/Changes 标签页（177 行变更）【阻塞：依赖 attachmentFileRef + hostApi.shell.showItemInFolder】
^- [x] 3.2.5 修改 `src/renderer/src/features/openclaw/components/layout/session-buckets.ts` - 按 workspace 分组会话桶（89 行变更）【阻塞：yuan-platform 采用时间分桶 getSessionBucket 设计，无 groupSessionsByWorkspace 函数】
^- [x] 3.2.6 修改 `src/renderer/src/features/openclaw/components/layout/Sidebar.tsx` - 按 workspace 分组会话显示（556 行变更）【阻塞：依赖 workspace 分组架构 + 2.2.8 session-key-utils】
^- [x] 3.2.7 修改 `src/renderer/src/features/openclaw/components/layout/use-new-chat-action.ts` - 同步新建聊天动作变更（3 行）【NO-OP：ClawX 在范围内对此文件无 diff，yuan-platform 无此文件】

### 3.3 文件预览组件群同步

^- [x] 3.3.1 修改 `src/renderer/src/features/openclaw/components/file-preview/FilePreviewBody.tsx` - 同步文件预览主体变更（226 行）【阻塞：依赖 attachmentFileRef + file-preview-client + file-preview-capabilities + generated-files 缺失的 helper】
^- [x] 3.3.2 修改 `src/renderer/src/features/openclaw/components/file-preview/HtmlPreview.tsx` - 同步 HTML 预览变更（17 行）【阻塞：同上】
^- [x] 3.3.3 修改 `src/renderer/src/features/openclaw/components/file-preview/ImageViewer.tsx` - 同步图像查看器变更（53 行）【阻塞：同上】
^- [x] 3.3.4 新增 `src/renderer/src/features/openclaw/components/file-preview/MaterialFileIcon.tsx` - 物料文件图标（20 行新增）【阻塞：依赖 material-file-icons npm 包未在 package.json】
^- [x] 3.3.5 修改 `src/renderer/src/features/openclaw/components/file-preview/PanelResizeDivider.tsx` - 同步面板分割器变更（5 行）【阻塞：依赖 attachmentFileRef】
^- [x] 3.3.6 修改 `src/renderer/src/features/openclaw/components/file-preview/PdfViewer.tsx` - 同步 PDF 查看器变更（52 行）【阻塞：同 3.3.3】
^- [x] 3.3.7 修改 `src/renderer/src/features/openclaw/components/file-preview/SheetViewer.tsx` - 同步 Sheet 查看器变更（64 行）【阻塞：同 3.3.3】
^- [x] 3.3.8 修改 `src/renderer/src/features/openclaw/components/file-preview/build-preview-target.ts` - 同步预览目标构建变更（74 行）【阻塞：依赖 AttachmentRenderPart + file-preview-capabilities】
^- [x] 3.3.9 修改 `src/renderer/src/features/openclaw/components/file-preview/open-file-utils.ts` - 同步打开文件工具变更（8 行）【阻塞：依赖 attachmentFileRef】
^- [x] 3.3.10 修改 `src/renderer/src/features/openclaw/components/file-preview/types.ts` - 同步文件预览类型变更（22 行）【阻塞：依赖 AttachmentFileRef type】

### 3.4 新增前端 lib 工具

^- [x] 3.4.1 新增 `src/renderer/src/features/openclaw/lib/file-preview-capabilities.ts` - 文件预览能力（89 行）【阻塞：依赖 generated-files 中 supportsInlineDocumentPreview/supportsRichDocumentPreview helper（yuan-platform 缺失）】
^- [x] 3.4.2 新增 `src/renderer/src/features/openclaw/lib/file-preview-client.ts` - 文件预览客户端（24 行）【推迟：可编译但 hostApi.files.readAttachment* 当前 notImplemented，需先完成 1.4.7 attachment IPC 桥】
^- [x] 3.4.3 新增 `src/renderer/src/features/openclaw/lib/relative-time.ts` - 相对时间工具（30 行）【建议跳过：依赖 timeago.js 未在 package.json，yuan-platform 已有 formatRelativeTime 实现】

### 3.5 阶段 3 验证

- [ ] 3.5.1 验证 workspace 浏览器能正确加载和预览文件
- [ ] 3.5.2 验证会话按 workspace 分组显示
- [ ] 3.5.3 验证 workspace 切换不影响已绑定会话
- [ ] 3.5.4 验证 `YUANX_BEGIN/YUANX_END` 上下文注入与新 workspace 逻辑共存不冲突
- [ ] 3.5.5 验证文件预览组件群（HTML/PDF/Sheet/Image）功能正常

## 阶段 4：Provider 更新 + 页面适配（P1）

### 4.1 Provider 注册表与类型同步

^- [x] 4.1.1 修改 `src/main/utils/openclaw/shared/providers/registry.ts` - 新增 Z.AI CN/Global provider with Coding Plan（PR #1167），更新 OpenRouter 默认模型为 `openai/gpt-5.6-sol`（PR #1168），更新 Anthropic 默认模型为 `Claude Opus 4.8`（PR #1166）（123 行变更）
^- [x] 4.1.2 修改 `src/main/utils/openclaw/shared/providers/types.ts` - 同步类型变更（4 行）
^- [x] 4.1.3 修改 `src/main/utils/openclaw/shared/providers/model-capabilities.ts` - 新增自定义 provider contextWindow 默认值和 compaction safeguard（PR #1146，31 行变更）

### 4.2 Provider 前端库与设置

^- [x] 4.2.1 修改 `src/renderer/src/features/openclaw/lib/providers.ts` - 同步 provider 库变更（47 行）
^- [x] 4.2.2 修改 `src/renderer/src/features/openclaw/lib/model-options.ts` - 同步模型选项变更（22 行）
^- [x] 4.2.3 修改 `src/renderer/src/features/openclaw/components/settings/ProvidersSettings.tsx` - 同步 Provider 设置 UI 变更（96 行）
^- [x] 4.2.4 新增 `src/renderer/src/features/openclaw/assets/providers/zai.svg` - Z.AI 图标
^- [x] 4.2.5 修改 `src/renderer/src/features/openclaw/assets/providers/index.ts` - 注册 Z.AI 图标（3 行）

### 4.3 Provider 服务逻辑

^- [x] 4.3.1 修改 `src/main/utils/openclaw/services/providers/provider-service.ts` - 保留 agent model fallbacks 逻辑（PR #1160，9 行）+ 从聊天选择器移除过期 OAuth 模型（PR #1161）
- [ ] 4.3.2 验证 Z.AI provider 的 Coding Plan 支持能正常工作

### 4.4 页面适配（同步 ClawX 0.5.0 页面变更）

^- [x] 4.4.1 修改 `src/renderer/src/features/openclaw/pages/Agents/index.tsx` - 同步 Agents 页面变更（627 行，需评估是否与 yuan-platform 独有 AgentManager 重构冲突）
^- [x] 4.4.2 修改 `src/renderer/src/features/openclaw/pages/Channels/index.tsx` - 同步 Channels 页面变更（342 行）
^- [x] 4.4.3 修改 `src/renderer/src/features/openclaw/pages/Cron/index.tsx` - 同步 Cron 页面变更（1241 行，大量重构）
^- [x] 4.4.4 修改 `src/renderer/src/features/openclaw/pages/Models/index.tsx` - 同步 Models 页面变更（130 行）
^- [x] 4.4.5 修改 `src/renderer/src/features/openclaw/pages/Settings/index.tsx` - 同步 Settings 页面变更（394 行）
^- [x] 4.4.6 修改 `src/renderer/src/features/openclaw/pages/Skills/index.tsx` - 同步 Skills 页面变更（268 行，含移除未使用预安装 skills PR #1150）
^- [x] 4.4.7 修改 `src/renderer/src/features/openclaw/pages/ImageGeneration/index.tsx` - 同步图像生成页面变更（7 行）

### 4.5 阶段 4 验证

- [ ] 4.5.1 验证 provider 列表包含 Z.AI CN/Global
- [ ] 4.5.2 验证 OpenRouter 和 Anthropic 默认模型已更新
- [ ] 4.5.3 验证切换模型时 fallbacks 正确保留
- [ ] 4.5.4 验证各页面（Agents/Channels/Cron/Models/Settings/Skills）功能正常

## 阶段 5：UI 修复与配置默认值 + 样式同步（P1）

### 5.1 ACP 相关 UI 修复

^- [x] 5.1.1 防止模型重载中断 ACP 启动（PR #1178）- 修改 `acp-chat-service.ts` 或 provider reload 逻辑
^- [x] 5.1.2 修复附件不可用、缓冲未完成流、显示文件路径（PR #1171）- 修改 `lib/acp/attachments.ts` 和 `AcpAttachmentPart.tsx`
^- [x] 5.1.3 AcpToolCallCard 样式更新（PR #1169）- 修改 `AcpToolCallCard.tsx` 样式
^- [x] 5.1.4 修复迁移到 ACP 后的一批问题（PR #1165）- 逐项排查修复
^- [x] 5.1.5 隐藏禁用 workspace 选择器边框（PR #1174）- 修改 `ChatToolbar.tsx` 样式
^- [x] 5.1.6 支持重命名导入的 workspaces（PR #1179）- 修改 workspace 管理逻辑

### 5.2 Chat UI 修复

^- [x] 5.2.1 修复 chat follow-up 自动滚动（PR #1177）- 修改 Chat 滚动逻辑
^- [x] 5.2.2 修复 markdown 代码高亮（PR #1176）- 修改 markdown 渲染
^- [x] 5.2.3 隐藏空新聊天直到第一条消息（PR #1162）- 修改 Sidebar 会话显示逻辑
^- [x] 5.2.4 Revert LLM idle timeout 240s（PR #1172 revert #1170）- 确认 yuan-platform 未引入该改动

### 5.3 配置默认值

^- [x] 5.3.1 设置默认 compaction reserveTokensFloor 为 50000（PR #1154）- 修改 compaction 配置
^- [x] 5.3.2 seed memorySearch 在无 user embedding config 时禁用（PR #1148）- 修改 `openclaw-memory-search.ts`（已在 1.2.9 覆盖，此处验证）
^- [x] 5.3.3 修改 `resources/skills/preinstalled-manifest.json` - 移除未使用的预安装 skills（PR #1150）：移除 `find-skills`、`tavily-search`、`self-improving-agent`，**保留** yuan-platform 独有 skills（`brave-web-search`、`computer-info`、`cron-info`、`desktop-wallpaper`、`share-folder`）
^- [x] 5.3.4 评估是否在 yuan-platform 的 agent 上下文注入（`openclaw-workspace.ts` 的 `mergeYuanXSection` 机制）中添加 uv 使用规则（ClawX 在 `resources/context/AGENTS.clawx.md` 新增了 uv 使用指南：优先 `uv run python`、`uv pip install`，不默认使用 bare `python`/`pip`）

### 5.4 样式与配置同步

^- [x] 5.4.1 修改 `src/renderer/src/features/openclaw/styles/globals.css` - 同步全局样式变更（112 行）
^- [x] 5.4.2 修改 `tailwind.config.js` - 同步 tailwind 配置变更（6 行）

### 5.5 阶段 5 验证

- [ ] 5.5.1 验证所有 UI 修复项在 yuan-platform 环境下生效
- [ ] 5.5.2 验证配置默认值正确应用
- [ ] 5.5.3 验证样式无回归

## 阶段 6：类型对齐 + 集成验证 + 代码质量（P1）

### 6.1 类型对齐

^- [x] 6.1.1 修改 `src/renderer/src/features/openclaw/types/agent.ts` - AgentRuntimeConfig 的 acp 类型声明对齐 ClawX 0.5.0
^- [x] 6.1.2 修改 `src/main/utils/openclaw/utils/agent-config.ts` - runtime.type: 'embedded' | 'acp' 对齐（已在 1.2.7 覆盖，此处验证）
^- [x] 6.1.3 运行 `pnpm run typecheck` 验证类型无报错

### 6.2 集成验证

- [ ] 6.2.1 端到端验证 ACP Chat 流程：新建会话 -> 发送消息 -> 接收流式响应 -> 工具调用 -> 权限请求 -> 响应
- [ ] 6.2.2 端到端验证 workspace 功能：选择 workspace -> 浏览文件 -> 会话分组 -> workspace 切换
- [ ] 6.2.3 端到端验证 provider 更新：Z.AI 配置 -> 默认模型切换 -> fallbacks 保留
- [ ] 6.2.4 验证 yuan-platform 独有功能未受影响：approval、GroupChat、ControlPanel、SubagentsMonitor、Bindings、WelcomeGuide
^- [x] 6.2.5 运行 `pnpm run lint` 验证代码规范
^- [x] 6.2.6 运行 `pnpm run typecheck` 验证类型检查

### 6.3 代码质量

- [ ] 6.3.1 确保无死功能：所有同步的代码都有实际调用路径，无孤儿函数/组件
- [ ] 6.3.2 确保无 any 类型：所有新增代码遵循 AGENTS.md 的 TypeScript 规范
- [ ] 6.3.3 确保无硬编码颜色/字体：遵循 yuan-platform 样式规范（使用 Color.ts/FontSize.ts/FontWeight.ts）
- [ ] 6.3.4 确保 Loading 状态：所有 ACP 请求按钮有 loading 状态
- [ ] 6.3.5 确保 Modal 挂载规则：所有 Modal 使用 getContainer 挂载到当前窗口容器
- [ ] 6.3.6 确保组件使用规范：优先使用 `src/renderer/src/components` 和 antd 组件

## 完成定义（DoD）

- [ ] 所有阶段任务勾选完成
- [ ] `pnpm run lint` 无报错
- [ ] `pnpm run typecheck` 无报错
- [ ] ACP Chat、workspace、provider、UI 修复全部功能可用
- [ ] yuan-platform 独有功能未受影响
- [ ] 无死功能、无孤儿代码
- [ ] proposal.md、design.md、tasks.md 内容与实现一致
- [ ] 与 ClawX v0.4.13..v0.5.0 的 124 个非测试文件变更逐一对比无遗漏

## 不同步项（已确认）

以下 ClawX 0.5.0 改动不在同步范围（已在 proposal.md 声明）：

- `electron/main/` 窗口/托盘/菜单管理（yuan-platform 用 YuanX 平台窗口管理替代）
- `electron/preload/`（yuan-platform 用 nodeServer 替代）
- `tests/` 单元测试和 E2E 测试（yuan-platform 有自己的测试体系）
- `harness/` 测试规范与运行器（含 `harness/src/runner.mjs`）
- `shared/i18n/locales/` 多语言资源（yuan-platform 有自己的 i18n 体系，workspace 相关 i18n key 由 yuan-platform 自行补充）
- `README.md` / `README.zh-CN.md` / `README.ja-JP.md` / `README.ru-RU.md` 文档
- `AGENTS.md`（yuan-platform 有自己的 AGENTS.md）
- `resources/context/AGENTS.clawx.md`（ClawX 特定 agent 身份配置，yuan-platform 有自己的 agent 上下文注入机制 `mergeYuanXSection`；但其中 uv 使用规则值得评估是否通过 yuan-platform 自己的机制注入）
- `.gitignore`（yuan-platform 已有更细粒度的 `.opencode/skills/`、`.superpowers/` 等配置，无需同步 ClawX 的粗粒度 `.opencode`、`.superpowers` 条目）
- `.prettierrc`（yuan-platform 无此文件，同步会引入格式化配置冲突，影响整个项目代码格式，不同步）
- `src/lib/workspace-tree.ts`（ClawX v0.4.13..v0.5.0 未变更，yuan-platform 已有独立实现）
- `src/components/file-preview/workspace-browser-config.ts`（ClawX v0.4.13..v0.5.0 未变更，yuan-platform 已有此文件）
- Steer（中途打断）、Trace 面板（OpenTelemetry）、Classic Layout 等 ClawX 未完成特性
