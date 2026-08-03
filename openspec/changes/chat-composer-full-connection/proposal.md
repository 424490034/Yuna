## Why

V2ChatContent 当前使用 ChatComposerAdapter（120 行最小壳）作为输入栏，仅传递 5 个 props（`onSubmit/onStop/isGenerating/disabled/placeholder`），发送 payload 只含 `{ text, tokens }`。完整版 ChatComposer.tsx（2045 行）已从 cherry-studio 同步，但依赖 30 个本地 stub 实现且未在任何页面引用。

这导致 V2ChatContent 的输入栏缺失以下核心功能：附件上传、联网搜索、内置 MCP 状态、知识库选择、思考模式（reasoning_effort）、/@# 快捷面板、底部工具栏（模型选择器、字符计数）、消息编辑、跟进队列、上下文清除。这些功能在 cherry-studio 对应输入栏中全部可用，且 yuan-platform 后端已有对应的 hooks/API（useAiChat、useChatStore、useFeatureAgentConfig、useModelsCatalog、useAIKnowledgeList 等），仅缺少适配层将其连接到 ChatComposer。

## What Changes

- **新建 adapter 层**：在 `composer/adapter/` 下创建 26 个适配模块，将 yuan-platform 真实 hooks 包装为 ChatComposer 期望的接口
- **新建 ChatWriteContext**：提供 `pause/startNewContext/editMessage/forkAndResend` 接口，绑定到 useChatStore/useAiChat
- **新建 MessageEditingContext**：管理消息编辑态，支持 Messages 区域编辑按钮触发输入栏编辑
- **替换 ChatComposer.tsx stub**：删除 L87-L415 的 48 个本地 stub 定义，替换为 adapter 导入
- **V2ChatContent 改用 ChatHomeComposer**：将 ChatComposerAdapter 替换为 ChatHomeComposer + ChatWriteProvider
- **清理 ChatComposerAdapter**：确认无引用后删除

## Non-goals

- 不改动 AgentChatContent 使用的旧 Inputbar 组件（旧消费者不受影响）
- 不改动 `composer/toolRuntime/` 和 `composer/variants/shared/` 已有模块
- 不改动 `useAiChat` 核心逻辑（SSE 流式、工具审批、消息管理）
- 不改动 `useChatStore` 核心逻辑（会话管理、消息持久化）
- 不引入新的后端 API 或数据库 schema
- 不改动 `V2ChatContent` 的消息列表、会话管理、流式渲染等已有功能

## Capabilities

### New Capabilities
- `composer-adapter-layer`: 适配层模块，将 yuan-platform hooks 包装为 ChatComposer 接口，支持模型列表、Provider 列表、知识库列表、助手上下文、缓存、偏好设置、快捷键、事件、消息提示、流状态、审批状态、话题变更、模型工具函数、文件工具函数等
- `chat-write-context`: 聊天写入上下文，提供暂停生成、创建新上下文、编辑消息、派生重发等写入操作
- `message-editing-context`: 消息编辑上下文，管理编辑态，支持从 Messages 区域触发输入栏编辑

### Modified Capabilities
- `V2ChatContent`: 输入栏从 ChatComposerAdapter 升级为 ChatHomeComposer，新增附件上传、联网搜索、MCP 状态、知识库选择、思考模式、/@# 快捷面板、底部工具栏、消息编辑、跟进队列、上下文清除等完整功能

## Impact

- **新增 26 个文件**：`composer/adapter/` 目录下的适配模块
- **修改 3 个文件**：`ChatComposer.tsx`（删除 stub，替换导入）、`V2ChatContent/index.tsx`（替换输入栏）、`V2ChatContentChat.tsx`（传递 props）
- **删除 1 个文件**：`ChatComposerAdapter.tsx`（确认无引用后）
- **无新增依赖**：全部使用现有 hooks（useAiChat、useChatStore、useFeatureAgentConfig、useModelsCatalog、useAIKnowledgeList 等）
- **无后端改动**：纯前端适配层，后端 API 无变化
- **无需数据库迁移**：无 schema 变更