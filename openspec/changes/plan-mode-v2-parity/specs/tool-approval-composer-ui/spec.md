## ADDED Requirements

### Requirement: Composer Override 审批接管输入栏

当存在 pending 工具审批请求时，系统 SHALL 通过 Composer Override 机制接管整个输入栏渲染，替代旧的内联 `aboveSender` 卡片注入。`PermissionRequestComposer`（priority 90）用于普通工具审批，`AskUserQuestionComposer`（priority 100）用于结构化问答。

#### Scenario: pending 审批时输入栏被接管

- **WHEN** 消息 parts 中存在 state 为 `approval-requested` 的工具调用 part
- **THEN** 输入栏渲染 `PermissionRequestComposer`（或 `AskUserQuestionComposer`），普通输入框不可见

#### Scenario: 无 pending 审批时输入栏正常

- **WHEN** 消息 parts 中无 pending 审批
- **THEN** 输入栏渲染普通输入框

#### Scenario: AskUserQuestion 优先级高于普通审批

- **WHEN** 同时存在 pending 的 AskUserQuestion 和普通工具审批
- **THEN** 优先渲染 `AskUserQuestionComposer`（priority 100 > 90）

### Requirement: useToolApprovalComposerOverrides 接入渲染链路

系统 SHALL 在 Inputbar（或其父组件）中调用 `useToolApprovalComposerOverrides(parts)` hook，将返回的 `ComposerOverride[]` 注入 `ComposerContext.Provider`，作为活跃 override 的候选集。

#### Scenario: hook 调用并注入 override

- **WHEN** Inputbar 组件渲染
- **THEN** 调用 `useToolApprovalComposerOverrides`，返回的 override 数组注入 `ComposerContext`

#### Scenario: 无 pending 时返回空数组

- **WHEN** 当前消息 parts 无 pending 审批
- **THEN** hook 返回空数组，`selectActiveComposerOverride` 选中 null

### Requirement: 乐观 dismiss 隐藏审批卡片

用户点击 approve/deny 后，系统 SHALL 立即（optimistic）将审批卡片从 override 候选集中移除，不等 IPC 回调。若 IPC 调用失败，SHALL 回滚 optimistic 状态。

#### Scenario: 点击后立即隐藏

- **WHEN** 用户点击 Allow
- **THEN** 审批卡片立即消失（optimistic dismiss），15-30ms 后 IPC 确认

#### Scenario: IPC 失败回滚

- **WHEN** IPC 调用 `ai:tool-approval:respond` 失败
- **THEN** 审批卡片重新出现（回滚 optimistic dismiss）

### Requirement: 移除旧 aboveSender 审批注入

系统 SHALL 移除 `UnifiedAiChatPanel` 通过 `aboveSender` prop 注入内联 `ApprovalItem` / `AskUserQuestionCard` 的渲染路径。审批统一走 Composer Override。

#### Scenario: aboveSender 不再注入审批内容

- **WHEN** `UnifiedAiChatPanel` 渲染
- **THEN** `aboveSender` prop 不包含审批卡片（`ApprovalItem` / `AskUserQuestionCard`）

#### Scenario: 旧 ApprovalItem 组件不再渲染

- **WHEN** 存在 pending 审批
- **THEN** 不渲染 `<ApprovalItem>`（由 `PermissionRequestComposer` 替代）

### Requirement: AskUserQuestion 强制用户响应路径

即使 Claude 子模式为 `bypassPermissions`，`AskUserQuestion` 工具 SHALL 强制走用户响应路径（PreToolUse hook 返回 `permissionDecision: 'ask'`）。用户响应 SHALL 通过 `updatedInput.answers` 携带答案。

#### Scenario: bypassPermissions 下仍询问

- **WHEN** Claude 子模式为 `bypassPermissions` 且工具为 `AskUserQuestion`
- **THEN** PreToolUse hook 返回 `permissionDecision: 'ask'`，渲染 `AskUserQuestionComposer`

#### Scenario: 答案通过 updatedInput 携带

- **WHEN** 用户在 `AskUserQuestionComposer` 中提交答案
- **THEN** IPC 调用 `ai:tool-approval:respond` 的 `updatedInput` 包含 `answers` 字段

### Requirement: 审批 IPC 复用现有通道

Composer Override 审批的 approve/deny 响应 SHALL 复用现有 IPC 通道（`ai:tool-approval:respond`），不新增 IPC 通道。

#### Scenario: approve 调用 IPC

- **WHEN** 用户在 `PermissionRequestComposer` 点击 Allow
- **THEN** 调用现有 `useToolApprovalBridge` → IPC `ai:tool-approval:respond`

#### Scenario: deny 调用 IPC

- **WHEN** 用户在 `PermissionRequestComposer` 点击 Deny
- **THEN** 调用现有 `useToolApprovalBridge` → IPC `ai:tool-approval:respond`（`approved: false`）
