## ADDED Requirements

### Requirement: 动态系统提示词构建

系统 SHALL 提供 PromptBuilder 根据 agent 配置动态构建系统提示词，替换硬编码静态模板。

#### Scenario: 根据角色定义构建提示词
- **WHEN** agent 配置包含 instructions 或 systemPrompt
- **THEN** PromptBuilder 将其作为角色层注入系统提示词

#### Scenario: 注入工作区上下文
- **WHEN** 提供 cwd 参数
- **THEN** 系统提示词包含当前工作区路径信息段落

#### Scenario: 注入运行时工具指导
- **WHEN** 构建系统提示词
- **THEN** 包含 Node.js/bun/uv 等运行时工具路径和安装策略指导

#### Scenario: 注入语言指令
- **WHEN** 提供 uiLanguage 参数
- **THEN** 系统提示词包含响应语言指令

#### Scenario: 硬编码模板作为 fallback
- **WHEN** agent 配置无 instructions
- **THEN** 使用现有硬编码模板作为 fallback，保证向后兼容

### Requirement: ConnectionConfig 双层签名

系统 SHALL 分离 rebuild 签名和 live 签名，支持热更新检测。

#### Scenario: rebuild 签名涵盖重连维度
- **WHEN** 计算 rebuildSignature
- **THEN** 包含 cwd/model/route/skills/mcp/env 配置

#### Scenario: live 签名涵盖热更新维度
- **WHEN** 计算 liveSignature
- **THEN** 包含 permissionMode/disabledTools/mcps 配置

#### Scenario: rebuild 变更触发重连
- **WHEN** rebuildSignature 变化
- **THEN** 返回需要重建连接

#### Scenario: live 变更支持热更新
- **WHEN** 仅 liveSignature 变化，rebuildSignature 不变
- **THEN** 返回可热更新，无需重连

### Requirement: API Key 轮转

系统 SHALL 支持多 Key 提供者的 round-robin 轮转。

#### Scenario: round-robin 轮转
- **WHEN** 提供者配置多个 API Key
- **THEN** 按 round-robin 方式轮转使用

#### Scenario: 会话亲和
- **WHEN** 同一会话后续请求
- **THEN** 优先使用上次的 Key

#### Scenario: Key 失败自动切换
- **WHEN** 当前 Key 请求失败
- **THEN** 自动切换到下一个 Key

### Requirement: MCP 工具结果标准化

系统 SHALL 标准化处理多种工具结果类型。

#### Scenario: mcp_tool_result 标准化
- **WHEN** 接收到 mcp_tool_result 消息
- **THEN** 提取工具结果内容并标准化输出

#### Scenario: web_search_tool_result 标准化
- **WHEN** 接收到 web_search_tool_result 消息
- **THEN** 提取搜索结果并标准化输出

#### Scenario: MCP 非文本内容规范化
- **WHEN** MCP 工具结果包含图片/audio/resource 内容块
- **THEN** 规范化为标准格式输出

### Requirement: 任务事件完整处理

系统 SHALL 支持完整的 SDK 任务事件类型。

#### Scenario: task_updated 事件
- **WHEN** 接收到 task_updated 系统消息
- **THEN** 输出任务更新事件 chunk

#### Scenario: task_notification 事件
- **WHEN** 接收到 task_notification 系统消息
- **THEN** 输出任务通知事件 chunk

#### Scenario: 完整字段映射
- **WHEN** 处理任务事件
- **THEN** 映射 subagentType/workflowName/prompt 等完整字段

### Requirement: 附件路由

系统 SHALL 经过附件路由系统处理多模态输入。

#### Scenario: fileEntryId 解析
- **WHEN** 用户输入包含 fileEntryId
- **THEN** 通过附件路由解析为实际文件内容

#### Scenario: OCR 降级
- **WHEN** 模型不支持视觉且附件包含图片
- **THEN** 降级为 OCR 文本处理

#### Scenario: 外部文件路径附加
- **WHEN** 附件为外部文件 file:// 路径
- **THEN** 作为路径附加到工具可读位置

### Requirement: 模型视觉能力检测

系统 SHALL 检测模型是否支持视觉能力。

#### Scenario: 视觉模型发送图片
- **WHEN** 模型支持视觉
- **THEN** 正常发送图片内容

#### Scenario: 非视觉模型不发送图片
- **WHEN** 模型不支持视觉
- **THEN** 不发送图片，避免请求失败

### Requirement: 连接 pinning

系统 SHALL 支持 turn-scoped model 锁定。

#### Scenario: 锁定创建时模型
- **WHEN** 会话活动轮次进行中
- **THEN** 锁定到创建时的模型，不受 agent 中途编辑影响

### Requirement: providerMetadata 构建

系统 SHALL 为工具调用构建 providerMetadata。

#### Scenario: 工具元信息注入
- **WHEN** 输出工具调用 chunk
- **THEN** 包含 parentToolCallId/sdkBlockType/serverName 等元信息

### Requirement: JSON responseFormat

系统 SHALL 支持结构化 JSON 输出模式。

#### Scenario: JSON 模式累积输出
- **WHEN** responseFormat.type === 'json'
- **THEN** 累积完整 JSON 后一次性输出 structured_output

### Requirement: ToolPolicySnapshot 会话级管理

系统 SHALL 按 sessionId 管理多个工具策略快照。

#### Scenario: 并发会话独立快照
- **WHEN** 多个会话并发
- **THEN** 每个会话有独立的工具策略快照

#### Scenario: 运行时热更新
- **WHEN** agent 配置变更
- **THEN** 热更新对应会话的工具策略，无需重连
