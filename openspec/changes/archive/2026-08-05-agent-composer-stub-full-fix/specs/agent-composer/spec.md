## Requirements

### Requirement: Agent 会话加载
系统 SHALL 提供 `useAgentSession` hook，通过 openclaw `sessions/detail` 端点加载 Agent 会话（含 workspace 信息），并将结果转换为 AgentComposer 期望的 `Session` 格式。

#### Scenario: 成功加载会话
- **WHEN** AgentComposer 调用 `useAgentSession(sessionId)`
- **THEN** 返回包含 `workspace` 与 `workspaceId` 字段的会话对象
- **THEN** 会话包含 `agentId` 关联

#### Scenario: 会话不存在
- **WHEN** `sessionId` 为空或后端返回失败
- **THEN** 返回 `{ session: null }` 且不抛出异常

### Requirement: Agent 会话更新
系统 SHALL 提供 `updateSession` 能力，通过 openclaw `sessions/patch` 端点更新会话属性（如切换关联 Agent）。

#### Scenario: 更新会话 Agent
- **WHEN** 用户切换会话的 Agent
- **THEN** 调用 `sessions/patch` 持久化
- **THEN** 失败时静默降级，不阻塞 UI

### Requirement: Agent 配置读写
系统 SHALL 提供 `useAgent` 与 `useUpdateAgent` hook，通过 openclaw `agents/detail` 与 `agents/edit` 端点读写 Agent 配置，替换 AgentComposer 中的本地 stub。

#### Scenario: 加载 Agent 配置
- **WHEN** AgentComposer 调用 `useAgent(agentId)`
- **THEN** 返回包含 `id`、`type`、`model`、`knowledgeBaseIds`、`configuration` 字段的 Agent 对象

#### Scenario: 更新推理强度
- **WHEN** 用户调整 Agent 的 `reasoning_effort`
- **THEN** 调用 `agents/edit` 持久化

### Requirement: 技能列表加载
系统 SHALL 提供 `useAvailableSkills` hook，通过 openclaw `skills/list` 端点加载 Agent 可用技能，供 `/` 快捷面板与技能 Token 使用。

#### Scenario: 加载技能列表
- **WHEN** AgentComposer 调用 `useAvailableSkills(agentId)`
- **THEN** 返回包含 `name`、`description`、`filename` 字段的技能数组
- **THEN** 提供 `refresh` 方法重新拉取

### Requirement: 附件文件部件构建
系统 SHALL 提供真实的 `buildFilePartsForAttachments` 实现，将 Agent 工作区内附件转换为可发送的文件部件，替换返回空数组的 stub。

#### Scenario: 工作区内附件
- **WHEN** 附件路径位于 Agent 工作区内
- **THEN** 通过文件元数据端点解析为 `AgentFilePart`（含 `url`、`mediaType`、`filename`）

#### Scenario: 工作区外附件
- **WHEN** 附件路径不在工作区内
- **THEN** 走通用附件转换（本地路径 → file:// URL，无路径 → base64）

### Requirement: 上下文用量与压缩状态
系统 SHALL 提供 `useAgentSessionContextUsage` 与 `useAgentSessionCompaction` hook，展示会话上下文用量百分比与压缩状态，替换返回 null 的 stub。

#### Scenario: 展示上下文用量
- **WHEN** AgentComposer 渲染 `AgentComposerContextUsage`
- **THEN** 显示当前上下文用量百分比（后端无数据时显示 null 且不报错）

#### Scenario: 压缩状态
- **WHEN** 会话处于压缩流程
- **THEN** `useAgentSessionCompaction` 返回非 idle 状态

### Requirement: 会话级斜杠命令
系统 SHALL 提供 `useAgentSessionSlashCommands` hook，返回 Agent 会话可用的 `/` 命令列表（对齐 `slashCommandsTool` 数据源）。

#### Scenario: 获取斜杠命令
- **WHEN** AgentComposer 调用 `useAgentSessionSlashCommands(sessionId)`
- **THEN** 返回命令字符串数组（`/clear`、`/compact`、`/context`、`/usage`）

### Requirement: 工作区路径警告
系统 SHALL 提供 `useAgentWorkspaceWarning` hook，校验 Agent 工作区路径有效性并返回警告文案。

#### Scenario: 工作区路径无效
- **WHEN** 工作区路径不存在或无权限
- **THEN** 返回警告文案，输入栏展示警告 tooltip
