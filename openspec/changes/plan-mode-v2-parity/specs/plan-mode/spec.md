## MODIFIED Requirements

### Requirement: Plan 模式默认启用

所有 Agent 创建时 SHALL 默认启用外层 Plan 模式（`permissionMode: 'plan'`，作为启用 Claude SDK 的二元开关）。同时，内层 Claude 子模式（`claude_permission_mode`）SHALL 默认为 `'default'`。

#### Scenario: 新建 Agent 默认 Plan 模式

- **WHEN** 用户创建新的 Agent
- **THEN** 该 Agent 的外层 `permissionMode` 默认为 `'plan'`，内层 `claude_permission_mode` 默认为 `'default'`

#### Scenario: 已有 Agent 不受影响

- **WHEN** 用户编辑已有 Agent 的配置
- **THEN** 不会自动修改其 `permissionMode` 或 `claude_permission_mode`

### Requirement: Plan 模式系统提示词注入

当外层 `permissionMode === 'plan'` 时，`SystemAiAgent.streamChat` SHALL 在 `systemPrompt` 中追加 Plan 模式策略提示词，指导 AI 先制定计划再执行操作。内层 Claude 子模式不影响提示词注入逻辑。

#### Scenario: Plan 模式注入提示词

- **WHEN** 外层 `permissionMode` 为 `'plan'`
- **THEN** `systemPrompt` 末尾追加 Plan 模式指令

#### Scenario: 非 Plan 模式不注入

- **WHEN** 外层 `permissionMode` 不为 `'plan'`
- **THEN** `systemPrompt` 不包含 Plan 模式指令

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
