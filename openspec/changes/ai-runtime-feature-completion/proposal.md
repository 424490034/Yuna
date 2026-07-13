## Why

aiRuntime 模块大量逻辑参考 cherry-studio 实现，但存在多处功能缺口。本变更为**第一批高优先级补全**，聚焦：RAG 知识库搜索工具未接入 aiRuntime、上下文压缩仅有 token 裁剪无摘要压缩、Channels 渠道系统架构搭建完成但全链路断路。后续 Steer、Slash 命令、本地推理 Worker、Agent 自治工具将在独立 change 中实施。

## What Changes

### 1. RAG 知识库工具接入 aiRuntime

- 将已有的 `EmbeddingService` / `ReindexService` / `searchKnowledge` 接入 aiRuntime 内置工具系统
- 新增 `kb__search`（语义搜索）、`kb__read`（分页读取文档）、`kb__manage`（增删刷新知识库）三个内置工具
- 补全知识库创建/编辑表单中的 Embedding 模型选择 UI（当前 `KnowledgeOperateForm.tsx` 缺少 `embeddingModelId` / `dimensions` / `rerankModelId` 的 Form.Item）

### 2. 上下文压缩 compact

- 在 `contextCompressor.ts` 实现 compact 摘要压缩：token 超阈值时调用模型对旧消息生成摘要，用 summary 消息替代被裁剪的历史消息
- 扩展 `CompressionDecision` 增加 `shouldCompact` / `compactRange` 字段
- 发射 compact 事件（start/complete/error）供 StreamManager 和 UI 感知

### 3. Channels 全链路打通

- 注册四个渠道适配器工厂（Discord/Telegram/Feishu/WeChat）到 `ChannelAdapterRegistry`
- 连接 webhook 入口 → `ChannelMessageHandler.handleIncoming` → AI Runtime 对话流
- 设置入站消息处理器，对接 aiRuntime streamChat
- 接通 `OutboundChunkCollector` 使 AI 流式输出到达渠道
- 补全 Agent 绑定下拉框（从后端拉取可用 Agent 列表）
- 添加连接/断开控制和健康检查 UI

## Capabilities

### New Capabilities

- `ai-runtime-rag`: RAG 知识库搜索工具接入 aiRuntime（语义搜索、文档读取、知识库管理、embedding 模型选择 UI）
- `context-compaction`: 上下文摘要压缩（模型生成摘要替代旧消息、compact 事件链）
- `channels-pipeline`: 渠道全链路打通（适配器注册、消息处理、AI Runtime 对接、OutboundChunkCollector）

### Modified Capabilities

（无现有 specs 需要修改）

## Impact

- **aiRuntime 核心模块**：`core/contextCompressor.ts`（compact 实现）、`core/tools/builtins/`（新增 RAG 工具）
- **Channels 系统**：`src/main/utils/nodeServer/server/channels/`（适配器注册、消息处理接线、AI 对接）
- **知识库系统**：`src/main/utils/ai/tools/repository/`（工具接入）、`src/renderer/.../KnowledgeBase/`（UI 补全）
- **渲染端**：知识库 embedding 选择 UI、Channels UI 补全
- **后续 change**：Steer、Slash 命令、本地推理 Worker、Agent 自治工具
