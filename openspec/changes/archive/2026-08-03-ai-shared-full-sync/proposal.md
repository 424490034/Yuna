## Why

`d:\code\me\yuan-platform\src\renderer\src\components\ai\shared` 与 Cherry Studio 基线对比，当前完成率仅 52%（51/99 功能），剩余 48 项功能未同步。核心差距集中在：

1. **Composer 工具运行时系统**（架构级缺失）：`ComposerToolRuntimeProvider`、`ComposerToolLauncherController`、`ComposerTokenReconcile`、`ComposerSurface` 等核心组件完全缺失
2. **Composer 工具栏系统**：`ComposerToolbarShortcuts`、`ComposerToolMenuControls`、`useComposerToolbarPinnedTools` 缺失
3. **输入增强功能**：输入历史导航、消息排队/Followup、草稿持久化、消息编辑系统、速度控制
4. **消息渲染增强**：MessageFrame、MessageTokens、CitationsList、MessageGroup 等组件缺失
5. **Agent 工具渲染**：AskUserQuestionCard、AgentToolCallCard、AgentToolDisclosure、ReportArtifacts 等 10 个组件缺失
6. **后端支撑**：草稿缓存、输入历史、消息编辑、工具栏配置等端点缺失

## What Changes

### 前端（ai/shared 目录）

- **新增** Composer 工具运行时系统（`ComposerToolRuntimeProvider`、`ComposerToolRuntimeHost`、`ComposerToolDerivedStateProvider`、`ComposerToolLauncherController`、`ComposerTokenReconcile`）
- **新增** `ComposerSurface` 统一表面组件 + `ComposerCore` 覆盖层管理
- **新增** 工具栏系统（`ComposerToolbarShortcuts`、`ComposerToolMenuControls`、`ComposerBelowControls`）
- **新增** 内置工具（`quickPhrasesTool`、`slashCommandsTool`、`ComposerToolProvider`）
- **新增** 输入历史导航（`useInputHistory`）
- **新增** 消息排队系统（`useFollowupQueue`、`QueuedFollowupsDock`）
- **新增** 草稿持久化（`chatDraftCache`）
- **新增** 消息编辑系统（`MessageEditingContext`）
- **新增** 速度控制（`ComposerSpeedControl`）
- **新增** 消息渲染增强（`MessageFrame`、`MessageTokens`、`CitationsList`、`MessageGroup`）
- **新增** Agent 工具渲染增强（`AskUserQuestionCard`、`AgentToolCallCard`、`AgentToolDisclosure`、`AgentFileDiffRenderer`、`ReportArtifacts`、`WorkflowTool`、`StructuredAgentTool`、`GenericTools`、`MessageMetaTool`）
- **新增** 引用插入（`useComposerQuoteInsertion`）
- **新增** 对话控制（`ChatConversationControls`）
- **新增** 文件能力检测（`useComposerFileCapabilities`）
- **新增** 知识库作用域（`useComposerKnowledgeBaseScope`）

### 后端（server/ 目录）

- **新增** 草稿缓存端点（`POST /ai/draft/save`、`GET /ai/draft/load`）
- **新增** 输入历史端点（`GET /ai/messages/history`）
- **新增** 消息编辑端点（`POST /ai/messages/edit`、`POST /ai/messages/fork`）
- **新增** 工具栏配置端点（`POST /ai/toolbar/config`、`GET /ai/toolbar/config`）
- **新增** 快捷短语 CRUD 端点（`POST /ai/quick-phrases`、`GET /ai/quick-phrases`）

## Capabilities

### New Capabilities

- `composer-tool-runtime`: 工具运行时系统，管理工具状态、分发、启动器、token 同步
- `composer-toolbar`: 工具栏系统，可固定快捷方式、溢出菜单、自定义排序
- `composer-input-history`: 输入历史导航，上下箭头浏览已发送消息
- `composer-followup-queue`: 流式输出期间消息排队和 Steer 模式
- `composer-draft-cache`: 全局草稿持久化和恢复
- `composer-message-editing`: 消息编辑上下文管理、编辑保存、Fork 重发
- `composer-speed-control`: 推理力度和快速模式控制
- `message-rendering-enhance`: MessageFrame、MessageTokens、CitationsList、MessageGroup
- `agent-tool-rendering`: 10 个 Agent 工具渲染增强组件
- `backend-draft-cache`: 草稿缓存后端读写
- `backend-input-history`: 输入历史查询
- `backend-message-edit`: 消息编辑和 Fork 保存
- `backend-toolbar-config`: 工具栏配置持久化
- `backend-quick-phrases`: 快捷短语 CRUD

## Impact

- **前端**：`src/renderer/src/components/ai/shared/Messages/Inputbar/composer/` 下新增 `toolRuntime/`、`toolbar/`、`plugins/` 等模块
- **前端**：`src/renderer/src/components/ai/shared/Messages/components/` 下新增 `MessageFrame/`、`MessageTokens/`、`CitationsList/` 等组件
- **前端**：`src/renderer/src/components/ai/shared/Messages/components/ToolRenderers/` 下新增 10 个 Agent 工具渲染器
- **后端**：`src/main/utils/nodeServer/server/ai/` 下新增 `draftCache.ts`、`inputHistory.ts`、`messageEdit.ts`、`toolbarConfig.ts`、`quickPhrases.ts`
- **依赖**：无新增 npm 依赖