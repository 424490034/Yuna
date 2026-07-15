## Why

当前 `src/renderer/src/components/ai/shared` 下的 AI 对话 UI 组件基于自定义实现，缺乏统一的交互范式和组件抽象。消息渲染、思维链展示、工具调用展示、输入框等核心模块各为独立实现，维护成本高、扩展性差。

通过引入 `@ant-design/x` 组件库（基于 RICH 交互范式），仿照 Cherry Studio 的前端展示逻辑进行重构，可以获得：
- 统一的对话 UI 组件体系（Bubble、Sender、ThoughtChain 等）
- 更好的流式消息展示和打字机效果
- 标准化的思维链/工具调用/引用来源展示
- 多模型并排对比布局和消息分支树导航
- 降低维护成本，提升扩展性

## What Changes

- **消息列表重构**：移植 Cherry Studio 的 `MessageVirtualList` + `chatVirtualizerRuntime`（虚拟化+智能滚动引擎）替换现有 `Messages.tsx`，Bubble 作为 renderItem 回调渲染单条消息（**不使用** Bubble.List，因其无虚拟化/智能滚动/流式平滑能力）
- **滚动虚拟化引擎移植**：移植 Cherry Studio `list/` 目录 9 个自包含文件（scrollGeometry/atBottomStateMachine/useScrollAnchor/useAutoStickToBottom/chatVirtualizerRuntime 等）+ `useSmoothStream`（流式平滑），引入 `virtua` 依赖
- **消息气泡重构**：使用 `Bubble` 替换现有 `BubbleContent.tsx`，支持 header/footer 插槽、变体样式、内容自定义渲染
- **输入框重构**：使用 `Sender` + `Attachments` + TipTap 富文本编辑器替换现有 `Inputbar.tsx`，统一发送/暂停/附件交互
- **思维链重构**：使用 `Think` + `ThoughtChain` 替换现有 `ThinkBlock` + `messageThoughtChain.tsx`，支持折叠推理和工具调用链展示
- **工具调用/MCP/Skills 展示增强**：工具渲染器注册表（30+ 种工具类型专属渲染器）、MCP 工具卡片、ANSI 高亮、Diff 视图、流式参数解析、引用/Citation 展示
- **消息操作栏**：使用 `Actions` 替换现有消息底部操作按钮，保留外部自定义操作项注入能力
- **多模型并排对比**：实现多模型同问回复的并排/网格布局对比
- **消息分支树导航**：实现消息分支的树形导航和兄弟消息切换
- **代码块增强**：使用 `CodeHighlighter` + `Mermaid` 增强现有 `CodeBlock.tsx` 和 `MermaidBlock.tsx`
- **错误处理系统**：专用 ErrorBlock part + ErrorBoundary + 错误分类（网络/超时/模型/配额/审核/中断）
- **占位与加载状态**：XPlaceholderBlock 四种状态（thinking/connecting/waiting/searching）+ 计时器 + shimmer 动画
- **历史数据持久化修复（CRITICAL）**：修复 parts 持久化脱节（8 种 vs 2 种）、PersistenceListener 丢弃富 parts、getSession 返回简化结构、统一消息抽象（YuanUIMessage 为唯一权威源）、数据迁移机制
- **分支树/多模型持久化落地**：修复 parentId/siblingsGroupId 写入，使分支树历史回溯可用
- **transport/hooks 优化**：评估并重写 transport 层和 hooks 逻辑以获得更优体验（如参考 Cherry Studio 的 overlay→DB 交接机制）
- **辅助交互增强（P1）**：内联翻译、Token 完整指标（TTFT/tokens/s/缓存/价格）、选中右键菜单、图片预览缩放、a11y、消息压缩块
- **定制功能保留**：保留 Cherry Studio 没有的定制功能（对话模型选择器、外部自定义操作项、MCP 连接徽章、OCR 预处理、技能选择器等）
- **旧代码清理**：重构完成后直接移除被替代的旧版组件/模块（Messages.tsx/BubbleContent.tsx/Inputbar.tsx/ThinkBlock/ToolExecIndicator/SubagentBlock/旧 types.ts 等），不保留兼容层（仅 compat.ts 保留历史数据降级映射）

## Capabilities

### New Capabilities
- `ai-chat-virtual-list`: 基于 virtua + Cherry Studio 引擎的虚拟化消息列表能力，包含动态高度虚拟化、智能滚动锚定、流式跟随、跨会话位置记忆
- `ai-chat-bubble`: 基于 @ant-design/x Bubble 的消息气泡渲染能力，包含用户消息和助手消息的统一展示、多模型并排对比布局
- `ai-chat-sender`: 基于 @ant-design/x Sender + TipTap 的聊天输入能力，包含富文本输入、附件管理、发送/暂停控制
- `ai-chat-thought-chain`: 基于 @ant-design/x Think/ThoughtChain 的思维链和工具调用展示能力
- `ai-chat-tool-renderers`: 工具渲染器注册表，30+ 种工具类型专属渲染（Bash/Read/Write/Edit/Grep/MCP/WebSearch/KnowledgeSearch/Skills）
- `ai-chat-navigation`: 消息分支树导航和兄弟消息切换能力
- `ai-chat-error-handling`: 错误分类 + ErrorBlock 展示 + ErrorBoundary 降级能力
- `ai-chat-placeholder`: 占位与加载状态（thinking/connecting/waiting/searching）
- `ai-chat-smooth-stream`: 自适应抖动缓冲的流式打字平滑能力
- `ai-message-persistence`: 完整 parts 持久化与历史回显能力（8 种 part 类型落库 + 数据迁移）

### Modified Capabilities
（无现有 spec 需要修改，此次为全新能力定义）

## Impact

- **依赖新增**：`@ant-design/x`（及其依赖 `@ant-design/x-sdk`、`@ant-design/x-markdown`）、`virtua`（虚拟列表库）
- **影响代码**：
  - `src/renderer/src/components/ai/shared/` 下全部组件
    - `Messages/` — 消息列表和内容渲染
    - `UnifiedAiChatPanel/` — 聊天面板容器
    - `V2ChatContent/` — V2 聊天内容
    - `context/` — 相关 Context Provider
    - `hooks/` — 相关 hooks（可能重写以优化体验）
    - `transport/` — 传输层（可能重写以优化体验）
    - `types/` — 类型定义
  - `src/main/utils/aiRuntime/core/session/` — 持久化层（CRITICAL 修复：parts 类型扩展、PersistenceListener、SqliteBackend）
  - `src/main/utils/nodeServer/server/ai/sessions.ts` — getSession 返回完整结构
  - `src/main/utils/aiRuntime/core/sessionManager.ts` — 分支树元数据写入
- **定制功能保留**：以下定制功能不受重构影响，保持现有实现：
  - 对话模型选择器（ConversationToolbar）
  - 外部自定义操作项注入
  - MCP 连接状态徽章（McpConnectionBadge）
  - OCR 图片预处理（useOcrPreprocess）
  - 技能选择器（SkillPicker）
  - AiFloatingButton / AiDisplayToggle
  - AskUserQuestionCard
- **样式方案**：需适配 antd 主题系统，与现有 styled-components 共存
- **兼容性**：重构期间保持现有功能不变，逐步替换组件
