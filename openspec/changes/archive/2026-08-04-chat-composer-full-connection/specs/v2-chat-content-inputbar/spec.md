## MODIFIED Requirements

### Requirement: V2ChatContent 输入栏使用 ChatHomeComposer
V2ChatContent SHALL 将输入栏从 ChatComposerAdapter 替换为 ChatHomeComposer + ChatWriteProvider，使附件上传、联网搜索、MCP 状态、知识库选择、思考模式、/@# 快捷面板、底部工具栏、消息编辑、跟进队列、上下文清除等功能全部可用。

#### Scenario: 输入栏渲染 ChatHomeComposer
- **WHEN** V2ChatContent 渲染输入栏区域
- **THEN** 渲染 ChatHomeComposer 组件而非 ChatComposerAdapter
- **THEN** ChatHomeComposer 被 ChatWriteProvider 包裹

#### Scenario: 发送消息
- **WHEN** 用户在 ChatHomeComposer 中输入文本并点击发送
- **THEN** `onSend(text, options)` 被调用
- **THEN** 消息被发送到 `useChatStore`

#### Scenario: 附件上传
- **WHEN** 用户点击附件按钮选择文件
- **THEN** 文件以 token 形式显示在输入栏中
- **THEN** 发送消息时文件内容被包含在 payload 中

#### Scenario: 联网搜索
- **WHEN** 用户切换联网搜索按钮
- **THEN** 发送消息时附带联网搜索标记

#### Scenario: 知识库选择
- **WHEN** 用户选择知识库
- **THEN** 知识库以 token 形式显示在输入栏中
- **THEN** 发送消息时附带 `knowledgeBaseIds`

#### Scenario: 思考模式
- **WHEN** 用户切换推理强度
- **THEN** 发送消息时附带 `reasoning_effort` 参数

#### Scenario: 底部工具栏
- **WHEN** 输入栏渲染
- **THEN** 底部显示模型选择器、字符计数、发送按钮

#### Scenario: 上下文清除
- **WHEN** 用户点击清除上下文
- **THEN** `chatWrite.startNewContext()` 被调用
- **THEN** 创建新会话

### Requirement: V2ChatContent 回调签名变更
V2ChatContent 的 `handleSendMessage` 回调签名 SHALL 从 `(payload: SendMessagePayload) => void` 变更为 `(text: string, options?) => void | Promise<void>`，以匹配 ChatHomeComposer 的 `onSend` 接口。

#### Scenario: 新回调签名
- **WHEN** ChatHomeComposer 调用 `onSend`
- **THEN** 第一个参数为纯文本字符串
- **THEN** 第二个参数为可选配置对象（含 `mentionedModels`、`userMessageParts`、`reasoningEffort`、`fastMode`）

### Requirement: 新增回调
V2ChatContent SHALL 新增 `handleNewTopic`、`handleCreateEmptyTopic`、`handleDraftAssistantChange` 回调以支持 ChatHomeComposer 的完整功能。

#### Scenario: 创建新话题
- **WHEN** ChatHomeComposer 触发 `onNewTopic`
- **THEN** V2ChatContent 创建新话题

### Requirement: ChatComposerAdapter 清理
ChatComposerAdapter.tsx SHALL 在确认无引用后删除。

#### Scenario: 删除前确认
- **WHEN** grep 搜索确认 ChatComposerAdapter 无引用
- **THEN** 删除 ChatComposerAdapter.tsx 文件