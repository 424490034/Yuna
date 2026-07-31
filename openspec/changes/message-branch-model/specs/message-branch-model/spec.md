## ADDED Requirements

### Requirement: 创建 sibling 分支

系统 SHALL 支持为已有 assistant 消息创建 sibling 分支。

#### Scenario: 创建 assistant 消息的 sibling
- **WHEN** 用户点击 assistant 消息的"重新生成"按钮
- **THEN** 系统调用 `POST /messages/:id/siblings` 创建新 sibling 分支
- **THEN** 系统返回 `reservedMessages` 包含占位符消息
- **THEN** 旧 assistant 消息保留，新 sibling 共享同一 `siblingsGroupId`

#### Scenario: 首次创建 sibling 时分配 groupsId
- **WHEN** 某 assistant 消息尚不存在 sibling 组
- **THEN** 系统自动分配一个新的 `siblingsGroupId`（> 0）
- **THEN** 该值被写入消息的 `siblingsGroupId` 字段

### Requirement: 切换活跃分支

系统 SHALL 支持用户在不同的 sibling 分支之间切换。

#### Scenario: 切换活跃分支
- **WHEN** 用户通过 SiblingNavigator 切换到另一条 sibling 消息
- **THEN** 系统调用 `POST /topics/:topicId/setActiveBranch`
- **THEN** 旧分支消息标记 `isActiveBranch = false`
- **THEN** 新分支消息标记 `isActiveBranch = true`
- **THEN** 消息列表更新为以新分支为 active 的完整路径

### Requirement: 消息列表返回 BranchMessage 格式

消息列表 API 响应 SHALL 包含 sibling 组信息。

#### Scenario: 获取带 sibling 组的消息列表
- **WHEN** 前端请求 `GET /api/ai/messages`
- **THEN** 返回 `BranchMessage[]`，每条消息包含 `siblingsGroup` 数组
- **THEN** `siblingsGroup` 包含同组其他消息的完整内容

### Requirement: SSE 流式请求支持 parentAnchorId

流式对话请求 SHALL 支持 `parentAnchorId` 参数指定父节点。

#### Scenario: 发送 regenerate 请求
- **WHEN** 传输层发送 `AIStreamOpen` 请求，`trigger = 'regenerate-message'`
- **THEN** 请求体包含 `parentAnchorId` 指向父级 user 消息
- **THEN** 响应包含 `reservedMessages` 字段

### Requirement: 前端消息约简

前端 SHALL 在 `uiMessages` 中只保留 active 分支路径上的消息。

#### Scenario: 切换分支后消息约简
- **WHEN** 用户切换到新分支
- **THEN** `uiMessages` 只包含从 root 到 active leaf 路径上的消息
- **THEN** 不活跃分支的消息不在主列表中显示