## ADDED Requirements

### Requirement: AgentToolRenderer 通用 Agent 渲染器

系统 SHALL 提供 `AgentToolRenderer` 组件，用于渲染 Agent 子智能体工具调用的展开/折叠视图。

#### Scenario: 展开子智能体工具调用详情
- **WHEN** AgentToolRenderer 收到包含子智能体工具调用的数据
- **THEN** 显示可折叠的卡片，包含工具名称、参数、状态和结果

#### Scenario: 流式状态显示加载指示器
- **WHEN** AgentToolRenderer 处于流式状态
- **THEN** 显示加载动画和实时更新内容

### Requirement: TaskToolRenderer 增强

系统 SHALL 增强 `TaskToolRenderer` 组件，支持 `TaskCreate`、`TaskUpdate`、`TaskList`、`TaskGet`、`TaskStop`、`TaskOutput` 等多种任务操作类型。

#### Scenario: TaskCreate 显示任务创建详情
- **WHEN** TaskToolRenderer 渲染 TaskCreate 工具结果
- **THEN** 显示任务标题、描述和状态

#### Scenario: TaskList 显示任务列表
- **WHEN** TaskToolRenderer 渲染 TaskList 工具结果
- **THEN** 以列表形式展示多个任务及其状态

#### Scenario: TaskOutput 显示任务输出
- **WHEN** TaskToolRenderer 渲染 TaskOutput 工具结果
- **THEN** 显示任务的输出内容

### Requirement: AskUserQuestionRenderer 用户提问渲染器

系统 SHALL 提供 `AskUserQuestionRenderer` 组件，渲染 Agent 向用户提出的问题，支持结构化多选和文本输入。

#### Scenario: 显示问题列表
- **WHEN** AskUserQuestionRenderer 收到问题数据
- **THEN** 以结构化卡片形式展示问题、选项和说明

#### Scenario: 多选问题显示多个选项
- **WHEN** 问题设置了 `multiSelect=true`
- **THEN** 显示多选 UI（复选框），允许用户选择多个

### Requirement: 渲染器注册到 toolRendererRegistry

系统 SHALL 将新增的渲染器注册到 `toolRendererRegistry`，确保工具名称到渲染器的正确路由。

#### Scenario: 新增渲染器可被 getToolRenderer 获取
- **WHEN** 调用 `getToolRenderer('agent')`
- **THEN** 返回 `AgentToolRenderer` 组件

#### Scenario: 注册不覆盖已有渲染器
- **WHEN** 注册与已有渲染器同名的工具
- **THEN** 保留最后注册的渲染器（约定优先注册默认渲染器，后注册专用渲染器）