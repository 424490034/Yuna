## ADDED Requirements

### Requirement: SiblingNavigator 导航器

系统 SHALL 在用户消息旁提供 `<i/N>` 导航器，用于切换同组 sibling 消息。

#### Scenario: 显示 sibling 导航器
- **WHEN** 用户消息存在 `siblingsGroupId` 且同组有 >= 2 条消息
- **THEN** 在该消息旁显示 `<i/N>` 导航器，含左箭头/右箭头
- **THEN** 显示当前索引和总数（如 `2/3`）

#### Scenario: 切换 sibling
- **WHEN** 用户点击左箭头或右箭头
- **THEN** 系统切换到前一条/后一条 sibling 消息
- **THEN** 调用的 `setActiveBranch` 更新后端活跃分支
- **THEN** 消息列表刷新为对应分支的完整路径

### Requirement: MessageGroup 多模型气泡组

系统 SHALL 支持在同一位置展示多个模型的回复。

#### Scenario: 多模型回复展示
- **WHEN** 同一用户消息触发了多个模型回复
- **THEN** 这些回复以 `MessageGroup` 形式展示
- **THEN** 默认 `fold` 模式：一次只显示一个，通过模型选择器切换
- **THEN** 支持 `vertical` 模式：垂直排列多个回复

#### Scenario: 模型选择器切换
- **WHEN** 用户点击 `MessageGroupModelList` 中的模型标签
- **THEN** 切换到对应模型的回复
- **THEN** 调用 `setActiveBranch` 同步后端状态

### Requirement: 重新生成按钮行为

系统 SHALL 在 assistant 消息上提供"重新生成"按钮，点击后创建 sibling 而非删除旧消息。

#### Scenario: 点击重新生成
- **WHEN** 用户点击 assistant 消息的"重新生成"按钮
- **THEN** 创建新 sibling 消息（不删除当前消息）
- **THEN** 新消息的 `siblingsGroupId` 与当前消息相同
- **THEN** 新消息开始流式生成
- **THEN** 用户可通过 SiblingNavigator 在旧回复和新回复间切换