## ADDED Requirements

### Requirement: MessageEditingContext 管理编辑态
系统 SHALL 提供 `MessageEditingContext`，管理输入栏的编辑状态，包括被编辑的消息、消息 parts、编辑会话 ID 和锁定模型。

#### Scenario: 进入编辑模式
- **WHEN** Messages 区域点击编辑按钮
- **THEN** `startEditing(message, parts, lockedModels)` 被调用
- **THEN** `editingMessage` 设置为包含消息 ID、topicId、role、parts、editingSessionId 和 lockedMentionedModels 的对象

#### Scenario: 取消编辑
- **WHEN** ChatComposer 调用 `cancelEditing()`
- **THEN** `editingMessage` 设置为 `null`

#### Scenario: 停止编辑
- **WHEN** ChatComposer 调用 `stopEditing()`
- **THEN** `editingMessage` 设置为 `null`

### Requirement: 编辑会话 ID 自增
系统 SHALL 使用全局自增计数器为每次编辑会话生成唯一的 `editingSessionId`。

#### Scenario: 连续编辑产生不同会话 ID
- **WHEN** 连续两次调用 `startEditing`
- **THEN** 两次的 `editingSessionId` 值不同

### Requirement: 编辑态跨组件共享
系统 SHALL 通过 React Context 在 ChatComposerInner 和 Messages 区域之间共享编辑状态。

#### Scenario: Messages 区域触发编辑
- **WHEN** Messages 区域调用 `startEditing`
- **THEN** ChatComposerInner 通过 `useMessageEditing()` 获取到最新的 `editingMessage`