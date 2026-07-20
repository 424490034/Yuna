## ADDED Requirements

### Requirement: AgentTaskEventPartData 类型定义

系统 SHALL 定义 `AgentTaskEventPartData` 接口，作为 `data-agent-task-event` 类型 Part 的数据结构，复用 AI SDK 的 `DataUIPart` 机制。

#### Scenario: AgentTaskEventPartData 包含子智能体元数据
- **WHEN** 定义 `AgentTaskEventPartData` 接口
- **THEN** 它 SHALL 包含 `agentId`、`agentName`、`task`、`status`、`parts`、`error` 等字段

#### Scenario: AgentTaskEventPartData 使用 type: 'data-agent-task-event'
- **WHEN** 创建 `AgentTaskEventPartData` 实例
- **THEN** 其 `type` 字段为 `'data-agent-task-event'`

### Requirement: 向后兼容的 SubagentPart 类型别名

系统 SHALL 保留 `SubagentPart` 接口作为类型别名，确保现有消费者代码无需修改。

#### Scenario: SubagentPart 引用现有代码
- **WHEN** 现有代码引用 `SubagentPart` 类型
- **THEN** 编译通过，不产生类型错误

#### Scenario: SubagentPart 可赋值给 YuanMessagePart
- **WHEN** 将 `SubagentPart` 类型的值赋值给 `YuanMessagePart` 联合类型
- **THEN** 类型系统接受该赋值

### Requirement: isSubagentPart type guard

系统 SHALL 提供 `isSubagentPart()` 类型守卫函数，同时识别旧的 `type: 'subagent'` 和新的 `type: 'data-agent-task-event'` 格式。

#### Scenario: 识别旧格式 subagent part
- **WHEN** 调用 `isSubagentPart(part)`，part 的 `type` 为 `'subagent'`
- **THEN** 返回 `true`

#### Scenario: 识别新格式 agent-task-event part
- **WHEN** 调用 `isSubagentPart(part)`，part 的 `type` 为 `'data-agent-task-event'`
- **THEN** 返回 `true`

#### Scenario: 非子智能体 part 返回 false
- **WHEN** 调用 `isSubagentPart(part)`，part 为 text/reasoning/tool-call 等
- **THEN** 返回 `false`

### Requirement: toAgentTaskEventPart 转换函数

系统 SHALL 提供 `toAgentTaskEventPart()` 转换函数，将旧的 `SubagentPart` 格式转换为新的 `AgentTaskEventPartData` 格式。

#### Scenario: 转换函数保留所有字段
- **WHEN** 调用 `toAgentTaskEventPart(oldPart)`
- **THEN** 返回的 `AgentTaskEventPartData` 包含 `agentId`、`agentName`、`task`、`status`、`parts`、`error` 等字段