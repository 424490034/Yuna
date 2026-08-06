## Requirements

### Requirement: AgentSession API 迁移
系统 SHALL 将 AgentSession API 迁移到 src/renderer/src/apis/aiRuntime/agentSession.ts（useRequest + NodeIPCServerUrl），并从 apiClient.ts 移除重复实现。

#### Scenario: API 迁移完成
- **WHEN** 前端导入 apis/aiRuntime/agentSession
- **THEN** 提供 useAgentSessionPrewarm/CloseWarm/BeginTurn/SendMessage/CloseSession 5 个 hooks

#### Scenario: 无重复实现
- **WHEN** 检查 apiClient.ts
- **THEN** 不再包含 agentSession 方法

### Requirement: useAgentSessionSync 数据源切换
系统 SHALL 将 useAgentSessionSync 的数据源从 SyncApiClient 切换为 apis/aiRuntime/agentSession API。

#### Scenario: 数据源切换
- **WHEN** useAgentSessionSync 执行 prewarm/beginTurn/sendMessage/close
- **THEN** 调用 apis/aiRuntime/agentSession 的对应 hooks

### Requirement: AgentChatContent 单会话接入
系统 SHALL 将 AgentChatContent 改造为复用 useAgentSessionSync 的单会话模式（去掉失效的会话列表与 featureType='agent' 调用）。

#### Scenario: 会话管理
- **WHEN** AgentChatContent 打开
- **THEN** 通过 useAgentSessionSync.prewarm 建立会话连接

#### Scenario: 发送消息
- **WHEN** 用户输入消息
- **THEN** 通过 useAgentSessionSync.sendMessage 真实发送（替换 mock setTimeout）

### Requirement: AgentComposer 输入栏接入
系统 SHALL 将 AgentComposer 替换废弃 Inputbar 作为 AgentChatContent 输入栏，适配 sendMessage 契约。

#### Scenario: 输入栏替换
- **WHEN** AgentChatContent 渲染输入栏
- **THEN** 使用 AgentComposer

#### Scenario: 发送契约适配
- **WHEN** AgentComposer 调用 sendMessage
- **THEN** 适配为 AgentSessionSendMessageRequest

### Requirement: 完整性检查
系统 SHALL 验证所有代码完整接入业务流程，无 mock/占位残留，AgentComposer 被真实消费。

#### Scenario: 无残留
- **WHEN** 扫描 AgentManager
- **THEN** 无废弃 Inputbar/mock setTimeout/featureType='agent' 残留
