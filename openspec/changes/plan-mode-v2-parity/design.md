---
pulse_change: plan-mode-v2-parity
role: technical-design
canonical_spec: openspec
---

## Context

yuan-platform 当前的权限模式系统呈现"三套碎片化枚举 + 二元硬编码 UI + Composer Override 代码已迁移但零调用"的状态：

- **枚举碎片化**：`Inputbar.tsx`（`default|plan` 本地 state）、`permissionModeTool.tsx`（4 档空骨架）、`transport.ts`（`explore|ask|auto` 未用）
- **Main 层成熟**：`toolRules.ts` 已支持 4 档分支、`SystemAiAgent.ts` 以 `permissionMode === 'plan'` 作为启用 ClaudeCodeAgent 的开关、`ClaudeCodeRuntimeDriver` 已有 `setPermissionMode` 调用点
- **基础设施已迁移**：`PermissionRequestComposer`（priority 90）、`AskUserQuestionComposer`（priority 100）、`useToolApprovalComposerOverrides`、quickPanel 系统、`builtinApproval.ts` 白名单常量均已从 cherry-studio 迁移过来，但处于零调用或废弃状态
- **审批 UI 旧链路**：`UnifiedAiChatPanel` 通过 `aboveSender` prop 注入内联 `ApprovalItem` / `AskUserQuestionCard`

cherry-studio 的对应实现已经成熟：5 档 schema（含 `auto`）+ `agent.configuration.permission_mode` 持久化 + `reconcile` 热切换 SDK + Composer Override 接管输入栏。

## Goals / Non-Goals

**Goals:**

- 统一 permissionMode 枚举为 cherry 风格 5 档（`default` / `acceptEdits` / `bypassPermissions` / `plan` / `auto`）
- 保留"plan=启用 SDK"外层二元开关，在 Plan 模式内部新增 5 档 Claude 子模式选择器
- agent 配置持久化模式选择，运行中热切换 SDK（reconcile → `setPermissionMode`）
- 接通 Composer Override 审批 UI（启用零调用的迁移代码，移除旧 `aboveSender` 链路）
- 落地 `auto` 档语义（透传 SDK + 内置只读工具白名单注入）
- 修正 `builtinApproval.ts` 的 `cron/notify/config` 命名错配（`cherry-tools` → `autonomy-tools`），补充 `cli_*`

**Non-Goals:**

- **不**解耦"启用 SDK"与"permissionMode=plan"的路由（保留二元开关语义，仅在 plan 内嵌子模式）
- **不**实现 cherry 的完整 `agent.configuration` JSON blob + `PATCH /agents/:id` REST API（yuan 用自己的 agent 存储，复用现有更新路径）
- **不**迁移 cherry 的 `aiSdk` 运行时（普通聊天路径，与本次无关）
- **不**实现 cherry 的 `disabledAutoApproveTools` per-MCP-server "总是允许"存储（本次只做 SDK 原生 `allowedTools` 白名单 + `auto` 档透传）
- **不**升级新版 `ChatComposer` / `AgentComposer` 变体组件（仅在现有 `Inputbar` 上接线 Composer Override）
- **不**迁移 cherry 的 8 个 PreToolUse hooks（yuan 已有自己的 hook 体系，本次仅补 AskUserQuestion 强制 ask 的最小逻辑）

## Decisions

### D1：外层 plan 开关与内层 Claude 子模式的嵌套关系

**决策**：保留 `SystemAiAgent.ts` 的 `permissionMode === 'plan' → ClaudeCodeAgent` 路由不变。新增的 5 档 Claude 子模式作为**内层**配置，存储于 agent 配置的 `claude_permission_mode` 字段（与外层 `permissionMode` 分离），仅在 plan 模式生效时由 Inputbar 暴露选择器。

**为什么**：yuan-platform 的"启用 SDK"入口与 cherry 不同——cherry 是 agentType 决定，yuan 是 permissionMode=plan 决定。强行解耦会冲击所有现有调用方（Edge AiSidebar、TerminalAiDrawer、WallpaperAiDrawer、OperatingFloor），违反"最大程度保证功能正常性"的用户规则。嵌套方案改动最小且语义清晰。

**替代方案**：完全对齐 cherry，解耦"启用 SDK"与"permissionMode"（拒绝理由见上）。

### D2：Claude 子模式存储字段命名

**决策**：新增字段 `claude_permission_mode`（而非复用 `permission_mode`），避免与外层 `permissionMode` 语义混淆。类型为 5 档枚举，默认值 `default`，通过 `normalizeClaudePermissionMode`（`.catch()` 降级）解析。

**为什么**：外层 `permissionMode`（`default|plan`）决定"是否启用 SDK"，内层 `claude_permission_mode`（5 档）决定"SDK 启用后的运行时权限档位"，两者语义正交。复用同名字段会导致 Main 层 `toolRules.ts` 的 `resolveSingleToolAccess` 分支逻辑混乱。

### D3：`toolRules.ts` 对 5 档的分支处理

**决策**：`resolveSingleToolAccess` 改为接收内层 `claude_permission_mode`（而非外层 `permissionMode`）作为权限判定输入。分支：

- `bypassPermissions` → 全部 `'auto'`（除 AskUserQuestion 经 hook 强制 `'prompt'`）
- `acceptEdits` + `ACCEPT_EDITS_TOOLS` 集合 → `'auto'`
- `default` / `plan` → `DEFAULT_SAFE_TOOLS` → `'auto'`，其余 `'prompt'`
- `auto` → 透传给 SDK，由 SDK 内部模型侧分类器决定（yuan 侧不再做 `prompt` 分支，与 cherry 一致）

**为什么**：cherry 的 `resolveClaudeToolAccess`（`toolRules.ts:75-125`）正是这样设计的——`auto` 档完全交给 SDK，yuan 侧不做额外判定。

### D4：Composer Override 启用路径

**决策**：在 `Inputbar.tsx` 或其父组件（`V2ChatContent`）中调用 `useToolApprovalComposerOverrides(parts)`，将返回的 overrides 注入 `ComposerContext.Provider`。旧 `aboveSender` 注入路径移除。

**为什么**：`useToolApprovalComposerOverrides` 已经实现了从 parts 扫描 pending 审批、组装 `ComposerOverride[]`、optimistic dismiss 全套逻辑，只需接线。`PermissionRequestComposer` / `AskUserQuestionComposer` 两个 override 工厂也完整，priority 90/100 仲裁正确。

**替代方案**：保留 `aboveSender` 内联卡片（拒绝理由：用户明确要求升级到 Composer Override，且与 cherry 对齐是本变更核心目标）。

### D5：reconcile 触发链接通

**决策**：`ClaudeCodeRuntimeDriver` 已有 `reconcileOnce`（L529-581）调用 `query.setPermissionMode()` 的代码路径。需要接通的是**触发链**：agent 配置变更 → 事件广播 → `reconcileEntryConnection` → `reconcile` → `reconcileOnce`。yuan 的 agent 更新事件机制需确认（若没有 cherry 的 `agentService.onAgentUpdated`，则用 yuan 现有的事件总线或 IPC）。

**失败处理**：reconcile 失败 fail-closed（关闭连接），避免连接执行比预期更宽松的策略（与 cherry 一致）。

### D6：白名单命名修正

**决策**：

- `builtinApproval.ts` 的 `CHERRY_BUILTIN_AUTO_APPROVED_TOOL_NAMES` 移除 `cron/notify/config`（它们已不属于 `cherry-tools` server）
- 新增 `AUTONOMY_TOOLS_AUTO_APPROVED` = `['cron_list','cron_create','cron_delete','cron_trigger','notify','config_get','config_set']`（前缀 `mcp__autonomy-tools__`）
- 新增 `CLI_TOOLS_AUTO_APPROVED` = `['cli_list','cli_search']`（前缀 `mcp__cli-tools__`，`cli_install` 仍需审批）
- 新增 `toBuiltinRuntimeName(server, tool)` 通用构造函数（替代硬编码 `toCherryBuiltinRuntimeName`）
- `buildDefaultAllowedToolsForMcp` 重新启用并接入 `buildClaudeCodeSessionSettings`

## Risks / Trade-offs

- **[外层 plan 默认值与内层 default 模式的语义重叠]** → 外层 `permissionMode: 'plan'` 决定启用 SDK，内层 `claude_permission_mode: 'default'` 决定 SDK 内权限档位。两者命名相近但语义正交，需在 UI 文案和注释中明确区分（外层="Plan 模式=AI 先规划"，内层="Claude 权限档位=工具执行策略"）
- **[auto 档效果依赖模型能力]** → `auto` 档的"安全检查阻断高风险"是 SDK/模型侧分类器实现，不同模型表现不一。UI 选择器需展示 warning（与 cherry 一致：`warningKey: '...auto.warning'`）
- **[Composer Override 启用后旧 `aboveSender` 链路移除的回归风险]** → 需确认所有 `UnifiedAiChatPanel` 使用者（Edge/Terminal/Wallpaper/OperatingFloor）在移除 `aboveSender` 注入后审批仍正常工作。建议保留 `aboveSender` prop 但不再注入审批内容（仅作向后兼容），审批统一走 Override
- **[reconcile 触发链依赖 yuan 现有事件机制]** → 若 yuan 没有 `agentService.onAgentUpdated` 等价物，需新增轻量事件总线或复用 IPC。这是本变更中**最不确定**的部分，需在 build 阶段 spike 验证
- **[白名单命名修正可能影响现有行为]** → `cron/notify/config` 当前虽前缀错配（`mcp__cherry-tools__`），但若 SDK 实际运行时容忍了这种错配（如通配符匹配），修正后反而可能改变放行行为。需在修正前验证 SDK 对工具名的精确匹配规则

## Migration Plan

1. **Main 层先行**：统一 schema、修正白名单、接通 reconcile 触发链（不改 UI，旧 Inputbar 二元按钮仍可工作）
2. **渲染层跟进**：新增 5 档选择器、启用 Composer Override、移除旧 `aboveSender` 审批注入
3. **回归验证**：所有 `UnifiedAiChatPanel` 使用者（4 个 feature）逐一验证审批链路正常
4. **回滚策略**：若 Composer Override 启用后出现回归，可通过 feature flag（或临时保留 `aboveSender` 路径）快速回滚

## Open Questions（已解决）

- ~~yuan-platform 的 agent 配置更新事件机制是什么？~~ → **已解决**：reconcile 链路已完整搭建（`notifyAgentUpdatedByAgentId` → `handleAgentUpdated` → `applyReconcileResult` → `connection.reconcile`），仅缺主 Feature Agent 的 IPC handler 触发源。新增 `/ai/feature-agent/update-config` handler 接通。canHotPatch 用 Feature Agent ID 匹配。
- ~~SDK 对 `allowedTools` 的匹配规则是精确匹配还是支持通配符？~~ → **待 build 阶段验证**（已有 `mcp__cherry-tools__*` 通配符先例，精确匹配 + 通配符并存）。
- ~~新版 ChatComposer / AgentComposer 变体组件是否会在短期内被启用？~~ → **本次仅在现有 Inputbar 接线 Override**，新版变体不在本次范围。

## Brainstorming 确认的实现细节

### 外层 plan 开关持久化（用户确认追加）

外层 `permission_mode`（`default|plan`）也持久化到 `agentTable.configuration`，不再使用本地 state。用户下次进入会话时复用之前的设置。`Inputbar.tsx` 二元按钮从 `useState` 改为读 agent 配置 + 通过新 IPC 持久化。

### 组件改动清单（10 项，按依赖顺序）

**Main 层（M1-M6，先行）：**
- **M1** agentTable.configuration 字段扩展：`permission_mode`（`default|'plan'`，默认 `plan`）+ `claude_permission_mode`（5 档，默认 `default`）。`AgentService.getAgentConfig` 读取两字段。
- **M2** 新增 IPC handler `/ai/feature-agent/update-config`：位置 `nodeServer/server/ai/featureAgent/updateConfig.ts`，浅合并 configuration → `AgentDataService.updateAgent` → `notifyAgentUpdatedByAgentId(agentId, updates)`。路由注册到 `router.ts` + `NodeIPCServerUrl` 枚举。
- **M3** `toolRules.resolveSingleToolAccess` 改为接收内层 5 档（非外层 permissionMode）。分支：`bypassPermissions`→auto（除 AskUserQuestion）；`acceptEdits`+`ACCEPT_EDITS_TOOLS`→auto；`auto`→透传 SDK（yuan 侧无 prompt 分支）；`default`/`plan`→`DEFAULT_SAFE_TOOLS`→auto，其余 prompt。
- **M4** `settingsBuilder` + `builtinApproval` 修正：permissionMode 从 `claude_permission_mode` 读取（非外层），移除 L1844 `?? 'plan'` 改 `?? 'default'`；修正 `cron/notify/config` → `autonomy-tools` 前缀；补充 `cli_list/cli_search` → `cli-tools` 前缀；重新启用 `buildDefaultAllowedToolsForMcp` 接入主入口。
- **M5** AskUserQuestion 强制 ask hook（最小）：`bypassPermissions` 下仍返回 `permissionDecision: 'ask'`。
- **M6** `SystemAiAgent` 路由微调：外层 `permissionMode` 从 agent 配置读取（非本地 state），`=== 'plan'` → 启用 `ClaudeCodeAgent`（路由不变）。

**渲染层（R1-R4，跟进）：**
- **R1** `useFeatureAgentConfig` hook（新增）：读取 agent 配置（`permission_mode` + `claude_permission_mode`），调用 IPC 持久化，静默更新（无 toast）。
- **R2** `Inputbar.tsx` 改造：L857-873 二元按钮从本地 state 改为读 agent 配置 + 持久化；旁侧新增 Claude 子模式选择器（5 档，仅外层 plan 时显示）；选择器样式遵循 styled-components + Color.ts/FontSize.ts/FontWeight.ts。
- **R3** Composer Override 接线启用：`V2ChatContent` 或 `Inputbar` 调用 `useToolApprovalComposerOverrides(parts)`，注入 `ComposerContext.Provider`，验证 `PermissionRequestComposer`(p90) / `AskUserQuestionComposer`(p100) 正确接管。
- **R4** 移除旧 aboveSender 审批注入：`UnifiedAiChatPanel` L134-183 移除内联 `ApprovalItem` / `AskUserQuestionCard`；`aboveSender` prop 保留但内容清空（向后兼容，可快速回填回滚）。

**测试（T1-T3，收尾）：**
- **T1** jest 单元测试：`toolRules.test.ts`（5 档用例 + AskUserQuestion 边界）、`builtinApproval.test.ts`（前缀修正）、`normalizeClaudePermissionMode.test.ts`（降级）。
- **T2** 4 个 UnifiedAiChatPanel 使用者回归：Edge AiSidebar / TerminalAiDrawer / WallpaperAiDrawer / OperatingFloor。
- **T3** 全链路冒烟：5 档 × 工具审批 × Composer Override。

### UI 设计引用现有迁移组件

`PermissionRequestComposer`（priority 90）和 `AskUserQuestionComposer`（priority 100）已从 cherry-studio 迁移且带完整样式，本次接线启用，不重新设计视觉。新增 5 档选择器与 Inputbar 工具栏视觉一致。

### 测试策略（jest 强制）

- 单元测试：`toolRules` 5 档、`builtinApproval` 前缀、`normalize` 降级
- 集成冒烟：`default`→Bash→审批卡片→approve；`acceptEdits`→Edit→自动放行；运行中切 `bypassPermissions`→热切换；`auto`→常规放行/高风险阻断；4 使用者回归
- 回归：`pnpm run typecheck` + `pnpm run lint`（仅修改文件）
