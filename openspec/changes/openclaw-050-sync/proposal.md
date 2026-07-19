## Why

yuan-platform 的 openclaw 模块从 ClawX v0.4.13 之前的版本 fork 而来，目前停留在旧版 Gateway RPC Chat 架构。ClawX 在 v0.4.13 -> v0.5.0 期间完成了以 **ACP（Agent Client Protocol）** 为核心的架构级重构（PR #1158），引入 workspace 工作区、provider 更新和大量 UI 修复。为避免 yuan-platform 的 openclaw 模块与上游持续分叉、功能滞后，需要完整同步 v0.5.0 的全部改动，并适配 yuan-platform 的 nodeServer（Express API）IPC 架构（ClawX 使用 Electron IPC handlers）。

**核心目标**：完整同步 ClawX 0.5.0 的 ACP 运行时、workspace 功能、provider 更新和 UI 修复，确保功能 1:1 对齐，不留死功能，保留 yuan-platform 独有功能（approval、gateway-watchdog、GroupChat、ControlPanel 等）。

## What Changes

### 一、ACP 全套迁移（架构级，**BREAKING** Chat 渲染路径）

**主进程（src/main/utils/openclaw/services/acp/）**：

- 新增 `acp-chat-service.ts` - ACP Chat 服务核心（fork `openclaw acp` 子进程、`ClientSideConnection`、generation/session routing）
- 新增 `acp-session-access-registry.ts` - 会话访问授权注册（附件解析路径必须在 workspace 内）
- 新增 `acp-trace.ts` - ACP 调试追踪（500 条上限、敏感信息脱敏）

**nodeServer 路由（src/main/utils/nodeServer/server/openclaw/acp/）**：

- 新增 ACP 路由 handlers（loadAcpSession / sendAcpPrompt / cancelAcpSession / respondAcpPermission），替代 ClawX 的 Electron IPC handlers
- 在 `NodeIPCServerUrl` 枚举中新增 ACP 接口声明

**Shared 类型（src/main/utils/openclaw/shared/acp-chat/）**：

- 新增 `types.ts` - AcpChatLoadPayload、AcpChatPromptPayload、AcpChatCancelPayload、AcpChatRespondPermissionPayload、AcpSessionUpdateEnvelope、AcpPermissionRequestEnvelope 等
- 新增 `contract-assertions.ts` - Host API/Event 契约断言

**前端 lib（src/renderer/src/features/openclaw/lib/acp/）**：

- 新增 `reducer.ts` - ACP 时间线 reducer（核心状态机）
- 新增 `content-blocks.ts` - ACP ContentBlock 到 RenderPart 转换
- 新增 `attachments.ts` - 附件处理
- 新增 `timeline-anchors.ts` / `timeline-groups.ts` / `timeline-types.ts` - 时间线锚点/分组/类型
- 新增 `openclaw-file-activities.ts` / `openclaw-media-compat.ts` / `openclaw-prompt-compat.ts` / `image-generation-compat.ts` - OpenClaw 兼容层
- 新增 `transcript-supplement.ts` - 转录补充

**前端 store**：

- 新增 `stores/acp-chat-session.ts` - ACP Chat Zustand store

**前端 Chat 页面重写（src/renderer/src/features/openclaw/pages/Chat/）**：

- **BREAKING** Chat 渲染路径从 Gateway RPC execution graph 改为 ACP-native timeline
- 新增 `AcpTimeline.tsx` - ACP 时间线主组件
- 新增 `AcpAssistantTurn.tsx` / `AcpMessageSegment.tsx` / `AcpThoughtBlock.tsx` - assistant turn 渲染
- 新增 `AcpToolCallCard.tsx` / `AcpPermissionCard.tsx` / `AcpPlanItem.tsx` - 工具调用/权限/计划卡片
- 新增 `AcpAttachmentPart.tsx` / `AcpImagePart.tsx` - 附件/图像
- 新增 `AcpErrorBanner.tsx` / `AcpTurnFileActivity.tsx` - 错误横幅/turn 级文件活动
- 修改 `ChatInput.tsx` / `ChatToolbar.tsx` - 支持 workspace 选择

**host-api / host-events 契约**：

- 修改 `lib/host-api.ts` - 增加 ACP host API 入口
- 修改 `lib/host-events.ts` - 增加 ACP 事件订阅（acpSessionUpdate、acpPermissionRequest）

**依赖**：

- 新增 `@agentclientprotocol/sdk` 作为直接依赖（目前仅作为 acpx 间接依赖）

### 二、Workspace 功能

**Shared 常量**：

- 新增 `shared/workspace.ts` - `DEFAULT_WORKSPACE_CWD = '~/.openclaw/workspace'`、`MAX_RECENT_WORKSPACES = 10`

**前端 lib**：

- 新增 `lib/workspace-context.ts` - workspace 解析（resolveEffectiveWorkspace、normalizeWorkspacePath、getWorkspaceDisplayLabel、isDefaultWorkspacePath、formatWorkspacePath、getSessionWorkspaceForGrouping）
- 新增 `lib/workspace-tree.ts` - workspace 文件树加载（loadWorkspaceTree、WorkspaceTreeNode）

**前端组件**：

- 新增 `components/file-preview/WorkspaceBrowserBody.tsx` - workspace 浏览器主体（react-arborist 树 + 预览）
- 新增 `components/file-preview/workspace-browser-config.ts` - 特性开关 `WORKSPACE_BROWSER_ENABLED = true`
- 新增 `components/file-preview/AcpSessionChangesView.tsx` - 会话文件变更视图
- 新增 `components/layout/session-buckets.ts` - 按 workspace 分组会话桶
- 修改 `components/file-preview/ArtifactPanel.tsx` - 新增 Workspace/Changes 标签页
- 修改 `components/layout/Sidebar.tsx` - 按 workspace 分组会话显示

**设置与存储**：

- 修改 `stores/settings.ts` - 增加 workspace 设置（最近 workspace 列表、当前 workspace）
- 修改主进程 `utils/store.ts` - 增加 workspace 相关设置存储

**会话标题**：

- 修改 `shared/chat/session-title.ts` - 自动标题去除 `[Working directory: ...]` 前缀

### 三、Provider 更新（v0.4.13 -> v0.5.0）

- 新增 Z.AI CN/Global provider，支持 Coding Plan（PR #1167）
- 更新 OpenRouter 默认模型为 `openai/gpt-5.6-sol`（PR #1168）
- 更新 Anthropic 默认模型为 `Claude Opus 4.8`（PR #1166）
- 修复切换模型时保留 agent model fallbacks（PR #1160）
- 从聊天选择器移除过期 OAuth 模型（PR #1161）
- 为自定义 providers 添加 contextWindow 默认值和 compaction safeguard（PR #1146）
- 修改 `shared/providers/registry.ts` / `shared/providers/types.ts` / `shared/providers/model-capabilities.ts`

### 四、UI 修复与配置默认值

- 支持重命名导入的 workspaces（PR #1179）
- 防止模型重载中断 ACP 启动（PR #1178）
- 修复 chat follow-up 自动滚动（PR #1177）
- 修复 markdown 代码高亮（PR #1176）
- 隐藏禁用 workspace 选择器边框（PR #1174）
- Revert LLM idle timeout 240s（PR #1172 revert #1170）
- 修复附件不可用、缓冲未完成流、显示文件路径（PR #1171）
- AcpToolCallCard 样式更新（PR #1169）
- 修复迁移到 ACP 后的一批问题（PR #1165）
- Revert deny subagent tools（PR #1164 revert #1147）
- 隐藏空新聊天直到第一条消息（PR #1162）
- 设置默认 compaction reserveTokensFloor 为 50000（PR #1154）
- 移除未使用的预安装 skills（PR #1150）
- seed memorySearch 在无 user embedding config 时禁用（PR #1148）

### 五、保留 yuan-platform 独有功能（不在同步范围）

- `approval/` 执行审批系统（ExecApprovalManager）
- `gateway/gateway-watchdog.ts` 网关看门狗
- `pages/GroupChat/` 完整群聊功能
- `pages/ControlPanel/` 控制面板
- `pages/SubagentsMonitor/` 子智能体监控
- `pages/Bindings/` 消息路由绑定
- `WelcomeGuide*` 引导页系统
- `openclaw-workspace.ts` 中的 YuanX 上下文合并逻辑（`YUANX_BEGIN/YUANX_END`）
- `utils/gemini-cli-oauth.ts` / `utils/qwen-oauth.ts` / `utils/openclaw-device.ts` 独有 OAuth 和设备管理
- `cli-terminal.ts` CLI 终端模块

## Capabilities

### New Capabilities

- `acp-chat-runtime`: ACP（Agent Client Protocol）聊天运行时 - 通过 `@agentclientprotocol/sdk` 与 `openclaw acp` 子进程通信，替代 Gateway RPC Chat 流式协议；包含 session/load、session/prompt、session/cancel、session/update、session/request_permission 等操作；Main 进程管理子进程生命周期、SDK 连接、stdio 流、路由信封、权限响应；Renderer 拥有 ACP 语义归约（reducer）和 timeline 呈现
- `chat-workspace`: Chat 工作区 - workspace 概念（`~/.openclaw/workspace` 为默认）、workspace 解析（已绑定会话 cwd > 全局 workspace > 默认）、文件树浏览、会话按 workspace 分组、composer 显示当前 workspace、ArtifactPanel Workspace/Changes 标签页、workspace 权威性规则（ACP cwd 为已绑定会话权威）
- `openclaw-provider-registry-v050`: Provider 注册表 v0.5.0 - Z.AI CN/Global with Coding Plan、OpenRouter gpt-5.6-sol 默认、Anthropic Claude Opus 4.8 默认、agent model fallbacks 保留、过期 OAuth 模型清理、自定义 provider contextWindow/compaction safeguard
- `openclaw-chat-ui-parity`: Chat UI 对齐 - markdown 代码高亮、follow-up 自动滚动、附件可用性/文件路径显示、AcpToolCallCard 样式、空新聊天隐藏、compaction reserveTokensFloor=50000、memorySearch 禁用兜底、ACP 启动不被模型重载中断

### Modified Capabilities

（无现有 spec 需要修改--yuan-platform 的 openclaw 模块尚未建立 OpenSpec capability，本次为首批 capability 建立）

## Impact

### 受影响代码

**主进程（src/main/utils/openclaw/）**：

- `services/acp/` - 新增目录（acp-chat-service.ts、acp-session-access-registry.ts、acp-trace.ts）
- `shared/acp-chat/` - 新增目录（types.ts、contract-assertions.ts）
- `shared/workspace.ts` - 新增文件
- `shared/providers/` - 修改（registry.ts、types.ts、model-capabilities.ts）
- `shared/chat/session-title.ts` - 修改
- `utils/store.ts` - 修改（workspace 设置存储）
- `utils/openclaw-cli.ts` - 修改（提供 getOpenClawEmbeddedForkSpec）

**nodeServer（src/main/utils/nodeServer/server/openclaw/）**：

- `acp/` - 新增目录（loadSession、sendPrompt、cancelSession、respondPermission handlers）
- 修改 `NodeIPCServerUrl` 枚举（新增 ACP 接口声明）
- 修改 router 注册

**前端（src/renderer/src/features/openclaw/）**：

- `lib/acp/` - 新增目录（11 文件）
- `lib/workspace-context.ts` / `lib/workspace-tree.ts` - 新增文件
- `lib/host-api.ts` / `lib/host-events.ts` - 修改
- `stores/acp-chat-session.ts` - 新增文件
- `stores/settings.ts` - 修改（workspace 设置）
- `pages/Chat/` - 重写（Acp*.tsx 11 组件 + 修改 index.tsx/ChatInput.tsx/ChatToolbar.tsx）
- `components/file-preview/` - 新增 WorkspaceBrowserBody.tsx、workspace-browser-config.ts、AcpSessionChangesView.tsx；修改 ArtifactPanel.tsx
- `components/layout/` - 新增 session-buckets.ts；修改 Sidebar.tsx
- `types/agent.ts` - 修改（AgentRuntimeConfig 已有 acp 类型声明，需对齐）

**依赖**：

- `package.json` - 新增 `@agentclientprotocol/sdk` 直接依赖

### 数据迁移

- ACP 会话与现有 Gateway RPC 会话并存，旧会话继续使用 Gateway RPC 路径（sendWithMedia 兼容）
- workspace 设置首次引入，默认 `~/.openclaw/workspace`
- provider 默认模型变更（OpenRouter、Anthropic）

### 分阶段交付（避免大爆炸式发布）

| 阶段 | 内容 | 优先级 | 范围 |
|------|------|--------|------|
| 1 | Shared 类型 + 主进程 ACP 服务 + nodeServer 路由 | P0 | ACP 基础设施 |
| 2 | 前端 ACP lib + store + Chat 页面重写 | P0 | ACP 渲染层 |
| 3 | Workspace 功能（context/tree/browser/session-buckets） | P0 | 工作区 |
| 4 | Provider 更新（Z.AI/OpenRouter/Anthropic/fallback） | P1 | Provider 对齐 |
| 5 | UI 修复与配置默认值 | P1 | 体验对齐 |
| 6 | 依赖引入 + 类型对齐 + 集成验证 | P1 | 收尾 |

### 不在本次范围

- ClawX 的 `electron/main/` 窗口/托盘/菜单管理（yuan-platform 用 YuanX 平台窗口管理替代）
- ClawX 的 `electron/preload/`（yuan-platform 用 nodeServer 替代）
- ClawX 的 `tests/` 和 `harness/` 测试规范（yuan-platform 有自己的测试体系，本次不同步）
- ClawX 的 `shared/i18n/` 多语言资源（yuan-platform 有自己的 i18n 体系）
- Steer（中途打断）、Trace 面板（OpenTelemetry）、Classic Layout 等 ClawX 未完成或标记为后续的特性

### 风险

1. **ACP 子进程管理**：`openclaw acp` 子进程需要 `@agentclientprotocol/sdk` 正确 fork，首次引入需验证 Windows 兼容性
2. **nodeServer 适配**：ClawX 的 Electron IPC handlers 需要改写为 Express 路由，事件推送（session/update、request_permission）需要从 ipcRenderer.on 改为 SSE 或 WebSocket
3. **Chat 渲染路径切换**：从 Gateway RPC execution graph 切换到 ACP timeline，需要保留旧路径兼容（sendWithMedia）
4. **workspace 权威性**：ACP cwd 与 yuan-platform 现有 `YUANX_BEGIN/YUANX_END` 上下文注入的交互需要验证
5. **依赖冲突**：`@agentclientprotocol/sdk` 与现有 `acpx` 间接依赖的版本兼容性
