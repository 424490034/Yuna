## Requirements

### Requirement: Plan 模式默认启用

所有 Agent 创建时 SHALL 默认启用外层 Plan 模式（`permissionMode: 'plan'`，作为启用 Claude SDK 的二元开关）。同时，内层 Claude 子模式（`claude_permission_mode`）SHALL 默认为 `'default'`。

#### Scenario: 新建 Agent 默认 Plan 模式

- **WHEN** 用户创建新的 Agent
- **THEN** 该 Agent 的外层 `permissionMode` 默认为 `'plan'`，内层 `claude_permission_mode` 默认为 `'default'`

#### Scenario: 已有 Agent 不受影响

- **WHEN** 用户编辑已有 Agent 的配置
- **THEN** 不会自动修改其 `permissionMode` 或 `claude_permission_mode`

### Requirement: EnterPlanMode/ExitPlanMode 工具注册

系统 SHALL 在 `ToolRegistry` 中注册 `EnterPlanMode` 和 `ExitPlanMode` 工具，`exposure` 为 `internal`（始终可用，不显示在 UI 工具列表中）。

#### Scenario: 工具存在于 ToolRegistry
- **WHEN** 查询 `ToolRegistry.getAll()`
- **THEN** 返回结果中包含 `EnterPlanMode` 和 `ExitPlanMode` 工具条目

#### Scenario: 工具 exposure 为 internal
- **WHEN** 检查工具条目的 `exposure` 属性
- **THEN** `EnterPlanMode` 和 `ExitPlanMode` 的 `exposure` 均为 `'internal'`

### Requirement: Plan 模式系统提示词注入

当外层 `permissionMode === 'plan'` 时，`SystemAiAgent.streamChat` SHALL 在 `systemPrompt` 中追加 Plan 模式策略提示词，指导 AI 先制定计划再执行操作。内层 Claude 子模式不影响提示词注入逻辑。

#### Scenario: Plan 模式注入提示词

- **WHEN** 外层 `permissionMode` 为 `'plan'`
- **THEN** `systemPrompt` 末尾追加 Plan 模式指令

#### Scenario: 非 Plan 模式不注入

- **WHEN** 外层 `permissionMode` 不为 `'plan'`
- **THEN** `systemPrompt` 不包含 Plan 模式指令

### Requirement: ExitPlanModeTool 前端渲染器

系统 SHALL 提供 `ExitPlanModeTool` 渲染器，以 Markdown 方式展示 Plan 内容。

#### Scenario: 渲染 Plan 内容
- **WHEN** `ExitPlanMode` 工具调用包含 `input.plan` 字段
- **THEN** 渲染器以 Markdown 形式展示计划内容

#### Scenario: 长内容截断
- **WHEN** Plan 内容超过截断阈值
- **THEN** 渲染器显示截断指示器，用户可展开查看完整内容

### Requirement: enter_plan_mode 注册到渲染器系统

`enter_plan_mode` SHALL 注册到 `toolIconMap`、`getToolActivity` 和 `toolRendererRegistry` 中。

#### Scenario: 图标映射存在
- **WHEN** 查询 `getToolIcon('enter_plan_mode')`
- **THEN** 返回对应的图标组件

#### Scenario: 活动描述存在
- **WHEN** 查询 `getToolActivity('enter_plan_mode')`
- **THEN** 返回可读的活动描述

#### Scenario: 渲染器已注册
- **WHEN** 查询 `getToolRenderer('enter_plan_mode')`
- **THEN** 返回对应的渲染器组件

### Requirement: planModel/smallModel 兜底复用

当 `planModel` 或 `smallModel` 未配置时，系统 SHALL 复用当前对话选择的模型。

#### Scenario: planModel 未配置
- **WHEN** `planModel` 为 `null` 或 `undefined`
- **THEN** 使用当前对话模型作为 Plan 模式模型

#### Scenario: smallModel 未配置
- **WHEN** `smallModel` 为 `null` 或 `undefined`
- **THEN** 使用当前对话模型作为轻量任务模型

### Requirement: ToolPolicySnapshot 默认 Plan 模式

`ToolPolicySnapshot` 初始化时 SHALL 默认使用 `'plan'` 权限模式。

#### Scenario: 默认模式为 plan
- **WHEN** `ToolPolicySnapshot` 首次初始化
- **THEN** `getPermissionMode()` 返回 `'plan'`

#### Scenario: Plan 模式只读工具自动通过
- **WHEN** `permissionMode` 为 `'plan'` 且工具在 `READ_ONLY_TOOLS` 集合中
- **THEN** `resolve()` 返回 `{ approval: 'auto' }`

#### Scenario: Plan 模式写操作需审批
- **WHEN** `permissionMode` 为 `'plan'` 且工具不在 `READ_ONLY_TOOLS` 集合中
- **THEN** `resolve()` 返回 `{ approval: 'prompt' }`

### Requirement: ToolPolicySnapshot 默认模式与权限解析

`ToolPolicySnapshot` 初始化时 SHALL 默认使用外层 `'plan'` 权限模式（启用 SDK）。`resolve()` 的 approval 计算 SHALL 基于内层 Claude 子模式（`claude_permission_mode`）：

- 内层 `bypassPermissions` → 全部 `'auto'`（除 AskUserQuestion 经 hook 强制 `'prompt'`）
- 内层 `acceptEdits` + `ACCEPT_EDITS_TOOLS` 集合 → `'auto'`
- 内层 `default` / `plan` → `DEFAULT_SAFE_TOOLS` → `'auto'`，其余 `'prompt'`
- 内层 `auto` → 透传给 SDK，yuan 侧不做 `prompt` 分支

#### Scenario: 默认外层模式为 plan

- **WHEN** `ToolPolicySnapshot` 首次初始化
- **THEN** 外层 `getPermissionMode()` 返回 `'plan'`

#### Scenario: 默认内层模式为 default

- **WHEN** `ToolPolicySnapshot` 首次初始化且 agent 配置未设置 `claude_permission_mode`
- **THEN** 内层模式为 `'default'`

#### Scenario: 内层 plan 模式只读工具自动通过

- **WHEN** 内层 `claude_permission_mode` 为 `'plan'` 或 `'default'` 且工具在 `DEFAULT_SAFE_TOOLS` 集合中
- **THEN** `resolve()` 返回 `{ approval: 'auto' }`

#### Scenario: 内层 plan 模式写操作需审批

- **WHEN** 内层 `claude_permission_mode` 为 `'plan'` 或 `'default'` 且工具不在 `DEFAULT_SAFE_TOOLS` 集合中
- **THEN** `resolve()` 返回 `{ approval: 'prompt' }`

#### Scenario: 内层 bypassPermissions 全部自动通过

- **WHEN** 内层 `claude_permission_mode` 为 `'bypassPermissions'` 且工具不为 `AskUserQuestion`
- **THEN** `resolve()` 返回 `{ approval: 'auto' }`

#### Scenario: 内层 acceptEdits 编辑类工具自动通过

- **WHEN** 内层 `claude_permission_mode` 为 `'acceptEdits'` 且工具在 `ACCEPT_EDITS_TOOLS` 集合中
- **THEN** `resolve()` 返回 `{ approval: 'auto' }`

#### Scenario: 内层 auto 档不做 yuan 侧 prompt

- **WHEN** 内层 `claude_permission_mode` 为 `'auto'`
- **THEN** `resolve()` 不返回 `'prompt'`（由 SDK 内部分类器决定）
