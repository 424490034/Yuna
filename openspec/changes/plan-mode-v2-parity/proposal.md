## Why

当前 yuan-platform 的权限模式（permissionMode）系统存在三套碎片化枚举、UI 仅暴露"Plan 模式 / 问答模式"二元硬编码开关、缺 `auto` 档、agent 配置无法持久化模式选择、运行中切换 SDK 权限模式的链路未接通、且 cherry 风格的 Composer Override 审批 UI（已迁移代码）处于零调用方状态。

而 cherry-studio 已有成熟实现：5 档 permissionMode（含 `auto` 自审批）+ agent 配置持久化 + reconcile 热更新 SDK + Composer Override 接管输入框的工具审批交互。

本变更将这两条链路完整同步到 yuan-platform，让用户在 Plan 模式下能选择 5 档 Claude 运行时权限子模式、运行中热切换、并通过接管输入栏的 Composer Override 卡片对工具调用进行手动确认。

## What Changes

- **统一 permissionMode 枚举**：引入与 cherry-studio 对齐的 5 档 schema（`default` / `acceptEdits` / `bypassPermissions` / `plan` / `auto`），替换 Inputbar 本地 state、`permissionModeTool` 空骨架、`transport.ts` 的 `explore|ask|auto` 三套并存枚举。提供 `normalizePermissionMode`（`.catch()` 降级到 `default`）容错解析。
- **保留"plan=启用 SDK"二元开关语义**：`SystemAiAgent.ts` 的 `permissionMode === 'plan' → 启用 ClaudeCodeAgent` 路由**不变**。但在 Inputbar 的 Plan 模式按钮旁，新增一个 Claude 运行时子模式选择器，让用户在 Plan 模式内部进一步选择上述 5 档。Plan 模式（外层开关）与 Claude 子模式（5 档）是**嵌套关系**而非替换关系。
- **agent 配置持久化**：新增 `permission_mode` 字段到 AgentConfiguration（或等价 agent 配置存储），通过现有的 agent 更新 API 持久化；会话中切换模式时静默写入配置（无成功 toast）。
- **reconcile 热更新 SDK**：接通 `ClaudeCodeRuntimeDriver` 已存在的 `setPermissionMode` 调用路径——agent 配置变更事件 → reconcile → `query.setPermissionMode()` 热切换，无需重建连接。失败 fail-closed（关闭连接）。
- **`auto` 档落地**：`auto` 字符串透传给 SDK `Options.permissionMode`（SDK 原生语义：模型侧分类器自动放行常规操作、阻断高风险）。同时接通 cherry 风格的内置只读工具白名单作为 SDK `allowedTools` 注入（独立于 permissionMode 的自动放行）。
- **修正白名单命名错配**：`builtinApproval.ts` 中 `cron/notify/config` 当前用 `toCherryBuiltinRuntimeName` 注入 `mcp__cherry-tools__*` 前缀，但 yuan-platform 已将这些工具拆到 `autonomy-tools` server（实际 runtime name 应为 `mcp__autonomy-tools__*`）。补充 `cli_list/cli_search`（`mcp__cli-tools__*`）。重新接通 `buildDefaultAllowedToolsForMcp`（当前废弃）或等价注入路径到 `buildClaudeCodeSessionSettings`。
- **启用 Composer Override 审批 UI**：将已存在但零调用的 `useToolApprovalComposerOverrides` / `PermissionRequestComposer`（priority 90）/ `AskUserQuestionComposer`（priority 100）接入渲染链路。审批请求从"通过 `aboveSender` 内联在 UnifiedAiChatPanel"升级为"通过 Composer Override 接管整个输入栏"，与 cherry-studio 对齐。
- **AskUserQuestion 特殊处理**：即使 `bypassPermissions` 模式，`AskUserQuestion` 工具仍强制走用户响应路径（PreToolUse hook 返回 `permissionDecision: 'ask'`），且响应通过 `updatedInput.answers` 携带用户答案。
- 旧的 `UnifiedAiChatPanel` 内联 `ApprovalItem` / `AskUserQuestionCard` 渲染路径**移除**，统一走 Composer Override。

## Capabilities

### New Capabilities

- `claude-permission-submode`: Plan 模式内部嵌套的 Claude 运行时权限子模式选择能力——5 档 schema、UI 选择器、agent 配置持久化、reconcile 热更新 SDK、`auto` 档语义、只读工具白名单注入。
- `tool-approval-composer-ui`: 工具审批的 Composer Override 交互能力——`PermissionRequestComposer` / `AskUserQuestionComposer` 接管输入栏、IPC 双向回传、状态机（pending → approved/denied）、optimistic dismiss、Composer Override 注册与优先级仲裁。

### Modified Capabilities

- `plan-mode`: 修改"Plan 模式默认启用"为"Plan 模式内部嵌套 5 档 Claude 子模式"；"ToolPolicySnapshot 默认 Plan 模式"扩展为"默认外层 Plan + 内层 Claude 子模式（默认 `default`）"；`resolve()` 的 approval 计算需考虑内层 5 档（特别是 `auto` 档和 `bypassPermissions` 档的语义）。

## Impact

- **Main 层**（`src/main/utils/aiRuntime/`）：
  - `runtimes/claudeCode/settingsBuilder.ts`：注入默认 `allowedTools`、修正白名单命名、`permissionMode` 透传逻辑调整（外层 plan 不再硬编码为内层模式）
  - `runtimes/claudeCode/toolRules.ts`：`resolveSingleToolAccess` 对 5 档的分支处理（特别是 `auto` 档）
  - `runtimes/claudeCode/builtinApproval.ts`：修正 `cron/notify/config` 前缀、补充 `cli_*`
  - `runtimes/claudeCode/ClaudeCodeRuntimeDriver.ts`：reconcile 触发链接通（已存在 `setPermissionMode` 调用点，需接通 agent 配置变更事件）
  - `agents/SystemAiAgent.ts`：外层 `permissionMode === 'plan'` 路由保留，但内层模式从 agent 配置读取（移除 L1844 的 `?? 'plan'` 硬编码默认）
- **渲染层**（`src/renderer/src/components/ai/shared/`）：
  - `Messages/Inputbar/Inputbar.tsx`：L857-873 二元按钮旁新增 5 档 Claude 子模式选择器（仅 Plan 模式激活时显示）
  - `Messages/Inputbar/composer/`：`useToolApprovalComposerOverrides` 接入组件树（替代 `aboveSender` 注入）
  - `UnifiedAiChatPanel/`：移除内联 `ApprovalItem` / `AskUserQuestionCard` 渲染
- **IPC**：复用现有 `ai:tool-approval:respond` 通道（无新增）
- **测试**：`toolRules.test.ts` 补充 `auto` 档用例；新增 Claude 子模式选择器交互测试、Composer Override 接入测试
