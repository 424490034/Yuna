## Context

V2ChatContent 当前使用 ChatComposerAdapter（120 行最小壳）作为输入栏，仅传递 5 个 props（`onSubmit/onStop/isGenerating/disabled/placeholder`），发送 payload 只含 `{ text, tokens }`。完整版 ChatComposer.tsx（2045 行）已从 cherry-studio 同步，但依赖 30 个本地 stub 实现且未在任何页面引用。

yuan-platform 后端已有完整的数据层支持：useAiChat（SSE 流式对话）、useChatStore（Zustand 会话管理）、useFeatureAgentConfig（助手配置）、useModelsCatalog（模型列表）、useAIKnowledgeList（知识库列表）、useProviderList（Provider 列表）、useElectronStoreValue（持久化存储）等。仅缺少适配层将这些 hooks 连接到 ChatComposer。

## Goals / Non-Goals

**Goals:**
- 将 V2ChatContent 的输入栏从 ChatComposerAdapter 升级为完整 ChatHomeComposer
- 使附件上传、联网搜索、内置 MCP 状态、知识库选择、思考模式、/@# 快捷面板、底部工具栏、消息编辑、跟进队列、上下文清除等功能全部可用
- 保持 ChatComposer.tsx 核心逻辑零修改（适配层模式）
- 全部使用现有 hooks/API，不引入新依赖

**Non-Goals:**
- 不改动 AgentChatContent 的旧 Inputbar 组件
- 不改动 `composer/toolRuntime/` 和 `composer/variants/shared/` 已有模块
- 不改动 `useAiChat` 核心逻辑
- 不改动 `useChatStore` 核心逻辑
- 不引入新的后端 API 或数据库 schema

## Decisions

### Decision 1: 适配层模式 vs 直接修改 ChatComposer.tsx

**选择**：适配层模式。

**方案**：在 `composer/adapter/` 下新建适配模块，将 yuan-platform 真实 hooks 包装为 ChatComposer 期望的接口。ChatComposer.tsx 仅修改 import 部分，核心逻辑零修改。

**理由**：
- ChatComposer.tsx 从 cherry-studio 同步而来，适配层隔离后后续增量同步只需重新同步 ChatComposer.tsx
- 适配层可独立测试，类型转换集中处理
- 适配层可被多个 Composer 变体重用

**替代方案**：直接修改 ChatComposer.tsx 替换 stub 实现。被拒绝因为会导致后续 Cherry Studio 同步时每次都需要手动合并。

### Decision 2: Context 范围

**选择**：新建 ChatWriteContext 和 MessageEditingContext 两个独立 Provider。

**方案**：ChatWriteContext 提供 `pause/startNewContext/editMessage/forkAndResend` 接口，绑定到 useChatStore/useAiChat。MessageEditingContext 管理编辑态，支持 Messages 区域编辑按钮触发输入栏编辑。

**理由**：
- ChatWriteContext 的生命周期与聊天会话绑定，不属于单一组件内部状态
- MessageEditingContext 状态需要在多个组件间共享（ChatComposerInner + Messages 区域）
- 与 cherry-studio 架构对齐

**替代方案**：将所有状态内联到 V2ChatContent。被拒绝因为会导致组件过于臃肿，且编辑态无法在 Messages 区域共享。

### Decision 3: V2ChatContent 使用 ChatHomeComposer

**选择**：使用 `ChatHomeComposer` 变体。

**方案**：V2ChatContent 的 `ConversationComposerSlot.fallback` 从 ChatComposerAdapter 替换为 ChatHomeComposer + ChatWriteProvider。

**理由**：
- V2ChatContent 在 feature 模块中属于"首页"场景
- ChatHomeComposer 内置了底部工具栏、上下文控件等，与 V2ChatContent 现有布局更匹配
- 可通过 `externalContextControls` 控制未来切换到对话详情页模式

**替代方案**：使用 ChatComposer 基础组件。被拒绝因为需要手动实现更多 UI 元素。

### Decision 4: 类型转换位置

**选择**：所有类型转换在适配层集中处理。

**方案**：在 `adapter/types.ts` 中定义转换函数（`toModel/toProvider/toKnowledgeBase`），适配层导出的是 ChatComposer 期望的类型。

**理由**：
- 适配层是唯一知晓两个系统类型差异的地方
- 类型转换（`number↔string`、接口形状差异）集中处理，便于审计和测试
- ChatComposer.tsx 使用 adapter 导出的类型，无需关心原始类型

### Decision 5: 模型工具函数不引入 cherry-studio 依赖

**选择**：直接实现为 yuan-platform 版本。

**方案**：`modelUtils.ts` 中的函数（`canModelUseAssistantWebSearch`、`isGPT5SeriesReasoningModel` 等）基于模型名称/Provider 做字符串匹配或简单逻辑判断。

**理由**：
- 不依赖复杂的 AI SDK 类型
- 避免引入不必要的跨项目依赖
- 功能后续可根据需要逐步丰富

## Risks / Trade-offs

| 风险等级 | 风险描述 | 缓解措施 |
|---------|---------|---------|
| CRITICAL | `useAssistant` 适配层需要 AgentConfig 有 name/modelId/enableWebSearch/reasoning_effort/knowledgeBaseIds 字段，但当前 useFeatureAgentConfig 只返回 permissionMode/claudePermissionMode | 扩展 useFeatureAgentConfig 返回更多字段，或新建 useAgentDetail hook 通过 NodeIPCServerUrl 获取完整配置 |
| HIGH | ChatWriteContext 的 editMessage/forkAndResend 需要 useChatStore 支持消息编辑，但当前无直接 API | 通过 useAiChat 的 replaceMessages 实现消息替换，或扩展 useChatStore.sendMessage 支持编辑模式 |
| HIGH | useTopicMutations 的 updateTopic 需要修改 topic 的 assistantId，但 useChatStore 无直接 API | 使用 switchSession 切换会话，或通过 newSession 创建新会话 |
| MEDIUM | usePreference/useCache 使用 useElectronStoreValue，key 是 StorageKey 枚举，但 ChatComposer 使用字符串 key | 直接使用 useElectronStoreContext 的 getStore/setStore 绕过枚举 |
| MEDIUM | useCommandHandler 需要命令名到快捷键的映射，但 yuan-platform 无统一命令注册系统 | 在适配层中维护 CommandShortcutMap，或使用 window.addEventListener 直接监听 |
| LOW | 其余风险（toast 模块级调用、pendingApprovals 非 React 状态、knowledgeBases 分页） | 在对应适配模块中实现简化版本

## Business Logic Integration Check

### 检查范围

本变更涉及多层业务逻辑对接，需要在实现完成后逐层验证接口契约的正确性：

```
┌─────────────────────────────────────────────────────┐
│                   V2ChatContent                      │
│  ┌───────────────────────────────────────────────┐  │
│  │           ChatHomeComposer (onSend)            │  │
│  └──────────────┬────────────────────────────────┘  │
│                 │ 回调签名匹配                       │
│  ┌──────────────▼────────────────────────────────┐  │
│  │         handleSendMessage (新签名)              │  │
│  │  text: string, options?: {                    │  │
│  │    mentionedModels?, userMessageParts?,       │  │
│  │    reasoningEffort?, fastMode?                │  │
│  │  }                                            │  │
│  └──────────────┬────────────────────────────────┘  │
│                 │ payload 完整性                     │
│  ┌──────────────▼────────────────────────────────┐  │
│  │         useChatStore.sendMessage               │  │
│  │  { text, attachments, webSearch,              │  │
│  │    knowledgeBaseIds, reasoningEffort, ... }    │  │
│  └───────────────────────────────────────────────┘  │
│                                                     │
│  ┌───────────────────────────────────────────────┐  │
│  │         ChatWriteContext                       │  │
│  │  pause → abortRun()                           │  │
│  │  startNewContext → newSession()               │  │
│  │  editMessage → replaceMessages()              │  │
│  │  forkAndResend → sendMessage()                │  │
│  └───────────────────────────────────────────────┘  │
│                                                     │
│  ┌───────────────────────────────────────────────┐  │
│  │      MessageEditingContext                     │  │
│  │  Messages 区域 → startEditing()               │  │
│  │  ChatComposer → editingMessage (消费)          │  │
│  └───────────────────────────────────────────────┘  │
└─────────────────────────────────────────────────────┘
```

### 检查清单

#### 1. Adapter 层接口契约检查
- 每个 adapter hook 的返回值类型必须与 ChatComposer 期望的接口完全一致
- 特别关注 `useAssistant` 的 `AssistantContext` 形状（assistant、model、setModel、updateAssistantSettings 等字段）
- 关注 `useTopicStreamStatus` 的 `{ isPending, isFulfilled, markSeen }` 生命周期

#### 2. 类型转换正确性检查
- `toKnowledgeBase`：`number → string` 转换必须在所有使用路径上正确
- `toModel`：`supportsVision` 等可选字段的默认值处理
- 空值/undefined 边界：`data?.result ?? []` 等防御性处理

#### 3. ChatWriteContext 绑定检查
- `pause` 是否确实调用 `useChatStore.abortRun()` 并停止流式输出
- `startNewContext` 是否创建新会话并重置输入栏
- `editMessage` 和 `forkAndResend` 的 messages 操作是否与 V2ChatContent 的消息管理一致

#### 4. MessageEditingContext 通信检查
- Messages 区域编辑按钮 -> `startEditing()` 调用链是否完整
- 编辑态取消后 ChatComposer 是否恢复到正常输入模式
- `editingSessionId` 自增是否防止编辑态冲突

#### 5. V2ChatContent 回调签名匹配检查
- `handleSendMessage` 新签名是否与 `ChatHomeComposer.onSend` 类型兼容
- `options.userMessageParts` 中的 parts 是否能正确转换为 `SendMessagePayload` 的 fields
- 新增回调 `handleNewTopic`、`handleCreateEmptyTopic`、`handleDraftAssistantChange` 是否被正确触发

#### 6. 发送 payload 完整性检查
- 附件上传 → `attachments` 字段正确传递
- 联网搜索 → `webSearch` 标记正确传递
- 知识库选择 → `knowledgeBaseIds` 正确传递
- 思考模式 → `reasoningEffort` 正确传递
- 多参数组合发送时所有字段不丢失

#### 7. 回归检查
- AgentChatContent 的旧 Inputbar 未受影响
- V2ChatContent 的消息列表、会话管理、流式渲染不受影响
- 旧 ChatComposerAdapter 确认无引用后删除