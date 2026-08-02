## 1. Main 层：Schema 与白名单基础

- [ ] 1.1 新增 `claude_permission_mode` 字段到 agent 配置类型定义（与外层 `permissionMode` 分离），类型为 5 档枚举 `default|acceptEdits|bypassPermissions|plan|auto`
- [ ] 1.2 实现 `normalizeClaudePermissionMode`（`.catch()` 降级到 `default`），放在与外层 permissionMode 工具函数同目录
- [ ] 1.3 修正 `builtinApproval.ts`：从 `CHERRY_BUILTIN_AUTO_APPROVED_TOOL_NAMES` 移除 `cron/notify/config`，新增 `AUTONOMY_TOOLS_AUTO_APPROVED`（`mcp__autonomy-tools__*` 前缀）和 `CLI_TOOLS_AUTO_APPROVED`（`mcp__cli-tools__*` 前缀）
- [ ] 1.4 新增 `toBuiltinRuntimeName(server, tool)` 通用构造函数（替代硬编码 `toCherryBuiltinRuntimeName`），保持向后兼容
- [ ] 1.5 重新启用 `buildDefaultAllowedToolsForMcp`（当前废弃），接入 `buildClaudeCodeSessionSettings` 主入口，注入修正后的白名单到 SDK `allowedTools`

## 2. Main 层：toolRules 5 档分支

- [ ] 2.1 `resolveSingleToolAccess` 改为接收内层 `claude_permission_mode`（而非外层 `permissionMode`）作为权限判定输入
- [ ] 2.2 实现 `bypassPermissions` 分支：全部 `'auto'`（除 AskUserQuestion 经 hook 强制 `'prompt'`）
- [ ] 2.3 实现 `acceptEdits` 分支：`ACCEPT_EDITS_TOOLS` 集合内工具 `'auto'`
- [ ] 2.4 实现 `auto` 档：透传 SDK，yuan 侧不做 `prompt` 分支
- [ ] 2.5 保留 `default`/`plan` 档现有行为：`DEFAULT_SAFE_TOOLS` → `'auto'`，其余 `'prompt'`
- [ ] 2.6 补充 `toolRules.test.ts` 用例：5 档各档的 approval 解析（含 AskUserQuestion 在 bypassPermissions 下仍 prompt 的边界）

## 3. Main 层：settingsBuilder 透传与 reconcile 触发链

- [ ] 3.1 `settingsBuilder.ts` 的 `buildClaudeCodeSessionSettings`：`permissionMode` 字段从 agent 配置的 `claude_permission_mode` 读取（而非外层 permissionMode 硬编码 `'plan'`），移除 L1844 的 `?? 'plan'` 默认值改为 `?? 'default'`
- [ ] 3.2 `SystemAiAgent.ts` L248：外层 `permissionMode === 'plan'` 路由保留不变，但内层模式从 agent 配置透传（不再硬编码）
- [ ] 3.3 Spike：确认 yuan-platform agent 配置更新的现有事件机制（IPC/事件总线/其他）
- [ ] 3.4 接通 reconcile 触发链：agent 配置变更 → 事件 → `ClaudeCodeRuntimeDriver.reconcile` → `reconcileOnce` → `query.setPermissionMode()`
- [ ] 3.5 reconcile 失败 fail-closed（关闭连接）

## 4. Main 层：AskUserQuestion 强制 ask hook

- [ ] 4.1 新增最小 PreToolUse hook：`AskUserQuestion` 工具无论 Claude 子模式（含 `bypassPermissions`）均返回 `permissionDecision: 'ask'`
- [ ] 4.2 验证 hook 在所有模式下执行（与 cherry 一致：SDK 在 bypassPermissions 下跳过 canUseTool 但不跳过 hooks）

## 5. 渲染层：Claude 子模式选择器

- [ ] 5.1 创建 5 档选择器数据源（类似 cherry 的 `permissionModeCards`）：每档含 mode/titleKey/descriptionKey/dangerous/warningKey
- [ ] 5.2 在 `Inputbar.tsx` L857-873 的 Plan 模式按钮旁，新增 Claude 子模式选择器组件（仅外层 Plan 模式激活时显示）
- [ ] 5.3 选择器调用 agent 配置更新 API 静默持久化 `claude_permission_mode`（无成功 toast）
- [ ] 5.4 `auto` 档选项展示 warning 文案；`bypassPermissions` 档选项展示 dangerous 标记
- [ ] 5.5 选择器样式遵循项目 styled-components + 颜色/字体 token 规范（Color.ts/FontSize.ts/FontWeight.ts）

## 6. 渲染层：启用 Composer Override 审批

- [ ] 6.1 在 `Inputbar.tsx`（或父组件 `V2ChatContent`）调用 `useToolApprovalComposerOverrides(parts)`，返回 `ComposerOverride[]`
- [ ] 6.2 将 override 数组注入 `ComposerContext.Provider`，确保 `selectActiveComposerOverride` 能按 priority（90/100）仲裁
- [ ] 6.3 验证 `PermissionRequestComposer`（priority 90）在 pending 普通审批时接管输入栏
- [ ] 6.4 验证 `AskUserQuestionComposer`（priority 100）在 pending 问答时优先接管
- [ ] 6.5 验证 optimistic dismiss：点击 approve/deny 后卡片立即隐藏，IPC 失败回滚

## 7. 渲染层：移除旧 aboveSender 审批注入

- [ ] 7.1 从 `UnifiedAiChatPanel/index.tsx` L134-183 移除内联 `ApprovalItem` 和 `AskUserQuestionCard` 渲染逻辑
- [ ] 7.2 停止通过 `aboveSender` prop 注入审批内容（保留 prop 作向后兼容，但内容为空）
- [ ] 7.3 移除不再使用的旧 `AskUserQuestionCard.tsx` 和 `ApprovalItem` 相关 import（若无其他引用）

## 8. 集成验证与回归

- [ ] 8.1 全链路冒烟：选择 `acceptEdits` → SDK 调用 Edit 类工具 → 自动放行（无审批卡片）
- [ ] 8.2 全链路冒烟：选择 `default` → SDK 调用 Bash → Composer Override 审批卡片出现 → approve → 工具执行
- [ ] 8.3 全链路冒烟：`bypassPermissions` + AskUserQuestion → 仍弹出 `AskUserQuestionComposer`
- [ ] 8.4 全链路冒烟：`auto` 档 → 常规工具自动放行，高风险工具被 SDK 阻断
- [ ] 8.5 回归：4 个 UnifiedAiChatPanel 使用者（Edge AiSidebar / TerminalAiDrawer / WallpaperAiDrawer / OperatingFloor）逐一验证审批链路
- [ ] 8.6 回归：运行中切换 Claude 子模式 → SDK 热切换（无重启）→ 新工具调用按新模式审批
- [ ] 8.7 ts + eslint + typecheck 检查所有修改文件

## 9. 同步完整性对比（对照 cherry-studio 逐项核对）

> 本组任务以 cherry-studio 实现为基准，逐文件/逐能力核对 yuan-platform 是否已同步。每项需确认：已覆盖 / 部分覆盖（注明差距）/ 不适用（注明原因）。目标是"完整同步不遗漏"。

### 9.1 permissionMode 系统（对照 cherry 调研报告第 1-6 节）

- [ ] 9.1.1 Schema 5 档枚举：cherry `src/shared/data/api/schemas/agents.ts:39-40` → yuan 对应字段定义（含 `auto`）
- [ ] 9.1.2 `normalizePermissionMode`（`.catch()` 降级）：cherry `src/renderer/utils/agent/permissionMode.ts` → yuan `normalizeClaudePermissionMode`
- [ ] 9.1.3 默认值常量 `DEFAULT_PERMISSION_MODE`：cherry 同上 → yuan 对应常量
- [ ] 9.1.4 持久化字段 `permission_mode`：cherry `AgentConfigurationSchema` → yuan agent 配置 `claude_permission_mode`
- [ ] 9.1.5 更新 API（`PATCH /agents/:id` 或等价）：cherry `useUpdateAgent` → yuan 现有 agent 更新路径
- [ ] 9.1.6 settingsBuilder 透传：cherry `settingsBuilder.ts:483` → yuan `buildClaudeCodeSessionSettings`
- [ ] 9.1.7 queryOptions 透传：cherry `queryOptions.ts` → yuan `queryOptions.ts`
- [ ] 9.1.8 live vs rebuild 区分：cherry `agentSessionWarmup.ts:194-358`（permissionMode 属于 live）→ yuan 对应 ConnectionConfig
- [ ] 9.1.9 reconcile `setPermissionMode`：cherry `ClaudeCodeRuntimeDriver.ts:529-581` → yuan `ClaudeCodeRuntimeDriver.reconcileOnce`
- [ ] 9.1.10 reconcile 串行化：cherry `reconcileChain`（512-527）→ yuan 是否有等价串行化
- [ ] 9.1.11 handleAgentUpdated 触发 reconcile：cherry `AgentSessionRuntimeService.ts:600-618` → yuan agent 更新事件机制
- [ ] 9.1.12 `bypassPermissions` 分支：cherry `toolRules.ts:80-83` → yuan `resolveSingleToolAccess`
- [ ] 9.1.13 `acceptEdits` 分支 + `ACCEPT_EDITS_TOOLS` 集合：cherry `toolRules.ts:85-88` → yuan
- [ ] 9.1.14 `auto` 档透传（yuan 侧无分支）：cherry `toolRules.ts` 无 auto 分支 → yuan 同样无分支
- [ ] 9.1.15 `buildClaudeToolPolicy` 读取 agent 配置：cherry `agentTools.ts:38-42` → yuan 对应
- [ ] 9.1.16 `createClaudeAgentToolPolicySnapshot.resolve()`：cherry `agentTools.ts:193-207` → yuan ToolPolicySnapshot
- [ ] 9.1.17 无"启用 SDK=硬编码 plan"路由：cherry 完全由用户选 → yuan 保留外层 plan 开关（设计决策 D1，确认是有意保留）

### 9.2 工具审批 UI（对照 cherry 调研报告第 1-6 节）

- [ ] 9.2.1 `ToolApprovalRegistry`（register/dispatch/abort/clear/peek）：cherry 完整 → yuan 对应
- [ ] 9.2.2 `canUseTool` 回调发射 `approvalEmitter.emit`：cherry `settingsBuilder.ts:844-934` → yuan 对应
- [ ] 9.2.3 `ToolApprovalEmitterHolder`（emit/dispose）：cherry `types.ts:67-72` → yuan 对应
- [ ] 9.2.4 `bindApprovalEmitter` 推 eventQueue：cherry `ClaudeCodeRuntimeDriver.ts:774-777` → yuan 对应
- [ ] 9.2.5 `AgentRuntimeToolApprovalRequest` payload 结构（approvalId/toolCallId/toolName/input/presentation/providerMetadata）：cherry `types.ts:95-102` → yuan 对应
- [ ] 9.2.6 IPC 通道 `ai.tool.respond_approval`：cherry → yuan 复用现有 `ai:tool-approval:respond`（通道名差异确认）
- [ ] 9.2.7 `AiService.respondToolApproval` 双路径（Claude-Agent fast-path + MCP path）：cherry `AiService.ts:317-438` → yuan 对应
- [ ] 9.2.8 `AgentSessionRuntimeService.respondToolApproval`：cherry `:1031-1064` → yuan 对应
- [ ] 9.2.9 presentation='message' 持久化决策：cherry `applyToolApprovalDecision` → yuan 对应
- [ ] 9.2.10 presentation='stream' 调用 `AiStreamManager.resolveToolApproval`：cherry → yuan 对应
- [ ] 9.2.11 `useToolApprovalBridge` hook：cherry → yuan 已存在（确认行为一致）
- [ ] 9.2.12 `PermissionRequestComposer`（priority 90）：cherry → yuan 已迁移（确认接线启用）
- [ ] 9.2.13 `AskUserQuestionComposer`（priority 100）：cherry → yuan 已迁移（确认接线启用）
- [ ] 9.2.14 `useToolApprovalComposerOverrides` hook：cherry → yuan 已迁移（确认接线启用）
- [ ] 9.2.15 `findLatestPendingPermissionRequest`：cherry → yuan 对应
- [ ] 9.2.16 `findLatestPendingAskUserQuestionRequest`：cherry → yuan 对应
- [ ] 9.2.17 optimistic dismiss + 回滚：cherry → yuan 对应
- [ ] 9.2.18 `AskUserQuestionComposer` 多题导航/单选/多选/自定义输入：cherry → yuan 已迁移（确认完整）
- [ ] 9.2.19 AskUserQuestion 响应通过 `updatedInput.answers` 携带：cherry → yuan 对应
- [ ] 9.2.20 AskUserQuestion PreToolUse hook 强制 `permissionDecision: 'ask'`：cherry `settingsBuilder.ts:994-1001` → yuan 新增（任务 4.1）
- [ ] 9.2.21 审批状态常量 `APPROVAL_REQUESTED`/`APPROVAL_RESPONDED`：cherry `toolResponse.ts:13-15` → yuan 对应
- [ ] 9.2.22 `findToolPartByCallId` + `ToolApprovalMatch`：cherry → yuan 对应
- [ ] 9.2.23 `AiStreamManager` 记录 `pendingApprovalToolCallIds`：cherry `:869-871` → yuan 对应

### 9.3 白名单与只读工具（对照 cherry 调研报告）

- [ ] 9.3.1 `CHERRY_BUILTIN_AUTO_APPROVED_TOOL_NAMES`：cherry → yuan 已存在（确认内容对齐）
- [ ] 9.3.2 `CHERRY_BUILTIN_APPROVAL_REQUIRED_TOOL_NAMES`（kb_manage/generate_image）：cherry → yuan 对应
- [ ] 9.3.3 `ASSISTANT_AUTO_APPROVED_RUNTIME_NAMES`（mcp__assistant__navigate）：cherry → yuan 对应
- [ ] 9.3.4 `adjustAllowedToolsForMcp` 注入 SDK allowedTools：cherry `:1503-1511` → yuan 重新启用（任务 1.5）
- [ ] 9.3.5 `autoAllowRuntimeNames` + `autoAllowRuntimeNameExceptions`：cherry `settingsBuilder.ts:833-842` → yuan 对应
- [ ] 9.3.6 `autoAllowRuntimeNamePrefixes`（前缀匹配）：cherry → yuan 对应
- [ ] 9.3.7 `mcp__agent-memory__*` 白名单：cherry → yuan（确认 yuan 的 agent-memory 单工具 `memory` 是否被通配符覆盖）
- [ ] 9.3.8 `mcp__skills__*`（search 动作）：cherry 用 `mcp__skills__search_skills` → yuan 用 `mcp__skills__skills`（action=search），命名差异确认
- [ ] 9.3.9 yuan 独有 server 前缀修正：`autonomy-tools` / `cli-tools`（任务 1.3，确认无遗漏）
- [ ] 9.3.10 MCP server 的 `defaultAutoApproveTools`（`defaults.ts` per-server 配置）：cherry → yuan 已存在（确认与白名单协同）

### 9.4 未同步项确认（有意排除，注明原因）

- [ ] 9.4.1 cherry 的 `disabledAutoApproveTools` per-MCP-server "总是允许"存储 → 本次不实现（design Non-Goals），确认
- [ ] 9.4.2 cherry 的 8 个 PreToolUse hooks（interactiveToolPermission/headlessConfigMutation/headlessSkillInstall/disabledTool/workspacePath/dependencyIsolation/rtkRewrite/steer/postToolTiming）→ yuan 仅补 AskUserQuestion 强制 ask（任务 4.1），其余确认 yuan 已有等价或不适用
- [ ] 9.4.3 cherry 的 `ChatComposer`/`AgentComposer` 新版变体组件 → 本次仅在现有 Inputbar 接线 Override，不启用新版变体（design Non-Goals），确认
- [ ] 9.4.4 cherry 的 `aiSdk` 运行时（普通聊天）→ 与本次无关，确认
