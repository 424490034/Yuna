## ADDED Requirements

### Requirement: Adapter 层接口契约检查
系统 SHALL 验证每个 adapter hook 的返回值类型与 ChatComposer 期望的接口完全一致，确保接口契约正确。

#### Scenario: useAssistant 返回完整 AssistantContext
- **WHEN** `useAssistant(assistantId)` 被调用
- **THEN** 返回对象包含 `assistant`、`isLoading`、`model`、`isModelPending`、`isModelMissing`、`setModel`、`updateAssistantSettings` 字段
- **THEN** `assistant` 包含 `id`、`name`、`modelId`、`settings` 字段
- **THEN** `settings` 包含 `enableWebSearch`、`reasoning_effort`、`knowledgeBaseIds` 字段

#### Scenario: useTopicStreamStatus 返回完整接口
- **WHEN** `useTopicStreamStatus(scopeKey)` 被调用
- **THEN** 返回对象包含 `isPending`、`isFulfilled`、`markSeen` 字段
- **THEN** `markSeen` 是函数类型

### Requirement: 类型转换正确性检查
系统 SHALL 验证所有类型转换函数正确处理边界情况，包括空值、undefined 和类型转换。

#### Scenario: 知识库 id 类型转换
- **WHEN** `toKnowledgeBase({ id: 123, name: 'test' })` 被调用
- **THEN** 返回的 `id` 为字符串 `'123'`

#### Scenario: 空知识库列表
- **WHEN** `useAIKnowledgeList` 返回 `{ data: null, loading: false }`
- **THEN** `useKnowledgeBases()` 返回 `{ bases: [], isLoading: false }`

#### Scenario: 模型 supportsVision 默认值
- **WHEN** 模型不包含 `supportsImage` 字段
- **THEN** `toModel` 返回的 `supportsVision` 为 `false`

### Requirement: ChatWriteContext 绑定检查
系统 SHALL 验证 ChatWriteContext 的每个方法正确绑定到对应的 useChatStore/useAiChat 操作。

#### Scenario: pause 绑定 abortRun
- **WHEN** `chatWrite.pause()` 被调用
- **THEN** `useChatStore.abortRun()` 被触发
- **THEN** 当前流式输出停止

#### Scenario: startNewContext 创建新会话
- **WHEN** `await chatWrite.startNewContext()` 被调用
- **THEN** `useChatStore.newSession()` 被触发
- **THEN** 输入栏被重置

### Requirement: MessageEditingContext 通信检查
系统 SHALL 验证 Messages 区域能正确触发编辑模式，编辑态能正确在组件间共享。

#### Scenario: Messages 区域触发编辑
- **WHEN** Messages 区域的编辑按钮被点击
- **THEN** `startEditing(message, parts, lockedModels)` 被调用
- **THEN** ChatComposer 通过 `useMessageEditing()` 获取到 `editingMessage`

#### Scenario: 编辑态取消恢复
- **WHEN** 用户取消编辑
- **THEN** `editingMessage` 为 `null`
- **THEN** ChatComposer 恢复到正常输入模式

### Requirement: V2ChatContent 回调签名匹配检查
系统 SHALL 验证 `handleSendMessage` 的新签名与 `ChatHomeComposer.onSend` 类型兼容。

#### Scenario: 新回调签名匹配
- **WHEN** ChatHomeComposer 调用 `onSend(text, options)`
- **THEN** `text` 为字符串类型
- **THEN** `options` 为可选对象，包含 `mentionedModels`、`userMessageParts`、`reasoningEffort`、`fastMode`

### Requirement: 发送 payload 完整性检查
系统 SHALL 验证附件、联网搜索、知识库、思考模式等参数在发送时被正确传递到 `useChatStore.sendMessage`。

#### Scenario: 附件发送
- **WHEN** 用户上传文件后发送消息
- **THEN** `useChatStore.sendMessage` 的 payload 包含 `attachments` 字段
- **THEN** `attachments` 内容与上传的文件一致

#### Scenario: 联网搜索发送
- **WHEN** 用户开启联网搜索后发送消息
- **THEN** `useChatStore.sendMessage` 的 payload 包含 `webSearch: true`

#### Scenario: 知识库发送
- **WHEN** 用户选择知识库后发送消息
- **THEN** `useChatStore.sendMessage` 的 payload 包含 `knowledgeBaseIds` 字段
- **THEN** `knowledgeBaseIds` 值与用户选择一致

#### Scenario: 思考模式发送
- **WHEN** 用户选择推理强度后发送消息
- **THEN** `useChatStore.sendMessage` 的 payload 包含 `reasoningEffort` 字段

#### Scenario: 多参数组合发送
- **WHEN** 用户同时开启附件、联网搜索、知识库、思考模式后发送消息
- **THEN** payload 同时包含 `attachments`、`webSearch`、`knowledgeBaseIds`、`reasoningEffort` 字段
- **THEN** 所有字段值正确，无丢失

### Requirement: 回归检查
系统 SHALL 验证旧组件不受影响，确保变更无副作用。

#### Scenario: AgentChatContent 输入栏不受影响
- **WHEN** AgentChatContent 渲染输入栏
- **THEN** 仍使用旧 Inputbar 组件
- **THEN** 功能与变更前一致

#### Scenario: V2ChatContent 消息列表不受影响
- **WHEN** V2ChatContent 渲染消息列表
- **THEN** 消息列表、会话管理、流式渲染功能与变更前一致

#### Scenario: ChatComposerAdapter 确认无引用后删除
- **WHEN** grep 搜索 `ChatComposerAdapter` 无引用
- **THEN** 删除 ChatComposerAdapter.tsx 文件