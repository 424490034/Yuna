## ADDED Requirements

### Requirement: Claude 权限子模式 5 档枚举

系统 SHALL 定义 Claude 运行时权限子模式枚举，包含 5 个取值：`default`、`acceptEdits`、`bypassPermissions`、`plan`、`auto`。该枚举独立于外层 `permissionMode`（启用 SDK 的二元开关）。

#### Scenario: 合法值解析

- **WHEN** 输入为 `default` / `acceptEdits` / `bypassPermissions` / `plan` / `auto` 之一
- **THEN** 解析为对应枚举值

#### Scenario: 非法值降级

- **WHEN** 输入为 `undefined`、`null`、空字符串或任何非枚举字符串
- **THEN** 降级为 `default`（使用 `.catch()` 容错，不抛错）

#### Scenario: 默认值

- **WHEN** agent 配置未设置 `claude_permission_mode` 字段
- **THEN** 使用 `default` 作为默认值

### Requirement: Plan 模式内部嵌套 Claude 子模式选择器

当外层 `permissionMode === 'plan'`（启用 SDK）时，Inputbar SHALL 在 Plan 模式按钮旁显示 Claude 子模式选择器，让用户从 5 档中选择 SDK 运行时权限档位。当外层非 plan 模式时，该选择器 SHALL 隐藏。

#### Scenario: Plan 模式下显示选择器

- **WHEN** 外层 `permissionMode` 为 `'plan'`
- **THEN** Inputbar 渲染 Claude 子模式选择器（5 个选项：default/plan/acceptEdits/auto/bypassPermissions）

#### Scenario: 非 Plan 模式隐藏选择器

- **WHEN** 外层 `permissionMode` 为 `'default'`
- **THEN** Claude 子模式选择器不渲染

#### Scenario: 选择器选项展示警告

- **WHEN** 用户悬停或展开 `auto` 档选项
- **THEN** 显示警告文案"需模型支持，否则可能被忽略或仍需询问"

#### Scenario: 选择器选项展示危险标记

- **WHEN** 渲染 `bypassPermissions` 档选项
- **THEN** 该选项带危险标记（`dangerous: true`）

### Requirement: Claude 子模式持久化到 agent 配置

系统 SHALL 将用户选择的 Claude 子模式持久化到 agent 配置的 `claude_permission_mode` 字段。会话中切换模式时 SHALL 静默写入配置（无成功 toast）。

#### Scenario: 持久化模式选择

- **WHEN** 用户在子模式选择器中选择 `acceptEdits`
- **THEN** agent 配置的 `claude_permission_mode` 更新为 `'acceptEdits'`

#### Scenario: 切换不显示成功提示

- **WHEN** 用户切换 Claude 子模式
- **THEN** 不显示成功 toast（静默更新）

### Requirement: Claude 子模式 reconcile 热更新 SDK

当 agent 配置的 `claude_permission_mode` 变更时，系统 SHALL 通过 reconcile 机制调用 `query.setPermissionMode()` 热更新运行中的 SDK，无需重建连接。

#### Scenario: 热切换权限模式

- **WHEN** agent 配置的 `claude_permission_mode` 从 `default` 变更为 `acceptEdits` 且 SDK 会话运行中
- **THEN** 调用 `query.setPermissionMode('acceptEdits')`，SDK 子进程不重启

#### Scenario: reconcile 失败关闭连接

- **WHEN** reconcile 调用 `setPermissionMode` 失败
- **THEN** 关闭连接（fail-closed），避免连接执行比预期更宽松的策略

### Requirement: auto 档透传 SDK

`auto` 档 SHALL 直接透传给 SDK 的 `Options.permissionMode`，由 SDK 内部模型侧分类器决定是否放行工具调用。yuan 侧 `resolveSingleToolAccess` 不对 `auto` 档做 `prompt` 分支处理。

#### Scenario: auto 档透传

- **WHEN** 内层 `claude_permission_mode` 为 `'auto'`
- **THEN** SDK `Options.permissionMode` 设为 `'auto'`

#### Scenario: auto 档不做 yuan 侧 prompt 分支

- **WHEN** 内层模式为 `auto` 且工具不在只读白名单
- **THEN** `resolveSingleToolAccess` 不返回 `'prompt'`（由 SDK 决定）

### Requirement: 内置只读工具白名单注入 SDK allowedTools

系统 SHALL 将内置只读工具注入 SDK 的 `allowedTools`，使其在所有 Claude 子模式下自动放行（独立于 permissionMode）。白名单覆盖：`cherry-tools`（web_search/web_fetch/kb_search/kb_read/kb_list/report_artifacts）、`autonomy-tools`（cron_list/notify/config_get/config_set）、`cli-tools`（cli_list/cli_search）、`agent-memory`、`skills`（search 动作）。

#### Scenario: 只读工具自动放行

- **WHEN** SDK 调用 `mcp__cherry-tools__web_search`
- **THEN** 工具在 `allowedTools` 白名单中，自动放行（无需用户审批）

#### Scenario: 高风险工具不在白名单

- **WHEN** SDK 调用 `mcp__cherry-tools__kb_manage` 或 `mcp__cherry-tools__generate_image` 或 `mcp__cli-tools__cli_install`
- **THEN** 工具不在白名单，需用户审批

### Requirement: 白名单工具名前缀与 MCP server 一致

白名单工具名的 server 前缀 SHALL 与 yuan-platform 实际的 MCP server 名一致：`cherry-tools`、`autonomy-tools`、`cli-tools`、`agent-memory`、`skills`。

#### Scenario: autonomy-tools 前缀正确

- **WHEN** 注入 `cron_list` 到白名单
- **THEN** runtime name 为 `mcp__autonomy-tools__cron_list`（而非 `mcp__cherry-tools__cron_list`）

#### Scenario: cli-tools 前缀正确

- **WHEN** 注入 `cli_list` 到白名单
- **THEN** runtime name 为 `mcp__cli-tools__cli_list`
