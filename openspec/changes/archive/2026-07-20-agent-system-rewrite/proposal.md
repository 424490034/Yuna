## Why

当前 yuan-platform 的 Agent 系统与 cherry-studio 的成熟 Agent 平台存在全方位功能差距：

1. **Agent 管理层面**：现有 AgentManager 是简单列表（预置区+自定义区），缺少 cherry-studio 的 Tabs 分区、向导式创建、4-Tab 详细配置（Basic/Prompt/Tools/Advanced）、三模型分工（model/planModel/smallModel）、权限模式（permission_mode）、心跳配置等核心能力
2. **Agent 概念层面**：现有系统用 allowedCallers（按 Feature 类型过滤）控制调用权限，而 cherry-studio 用统一的 Agent 概念 + disabledTools 黑名单 + callableAsSubagent 标志，更灵活直观
3. **调度链路层面**：主聊天入口（SystemAiAgent）未注入子智能体调度能力，导致用户配置的 Agent 无法被触发；SubagentRegistry 存在启动竞态
4. **执行体验层面**：子智能体执行为非流式聚合返回（无实时反馈），缺少 cherry-studio 的流式 token 输出、工具审批、中途打断（steer）、上下文压缩（compaction）等运行时能力
5. **回显层面**：现有 SubagentBlock 仅单卡片展示，缺少 cherry-studio 的 30+ 工具渲染器、AgentExecutionTimeline 时间线、右侧面板（Files/Status/Trace/Flow）、产出物结构化展示等

需要弃用现有 Agent 系统设计，参考 cherry-studio 的**完整功能清单**，用 yuan-platform 现有技术栈（nodeServer/knex/Mastra/antd/styled-components）重新实现，做到功能 1:1 对齐。

## What Changes

### 一、Agent 配置字段全面对齐（23 个字段）

对齐 cherry-studio 的 `AgentBaseSchema` + `AgentConfigurationSchema` 完整字段集：

**基础信息（Basic Tab）**：

- `name`（名称，必填）、`description`（描述）、`avatar`（头像 emoji 选择器）
- `instructions`（系统提示词，富文本 PromptEditor）
- `model`（主模型，必填）、`planModel`（规划模型）、`smallModel`（小模型，用于摘要/命名）
- `permission_mode`（权限模式：default/acceptEdits/bypassPermissions/plan）
- `heartbeat_enabled` + `heartbeat_interval`（心跳自检，1-1440 分钟）

**能力标志（新增复选框，对齐用户需求）**：

- `callableAsSubagent`（作为子智能体 — 其他 Agent 可通过 spawn_subagent 调用）
- `apiCallable`（可被 API 调用 — 未来通过 API 对外开放，本次仅打标）

**工具配置（Tools Tab）**：

- `disabledTools`（**BREAKING** 改为黑名单模式，空=全部启用，对齐 cherry-studio）
- `mcps`（MCP 服务列表，网格切换）
- 工具分类展示（file/shell/search/context/orchestration/media）

**高级配置（Advanced Tab）**：

- `env_vars`（环境变量，KEY=VALUE 文本域）
- `max_turns`（最大轮次）

**移除字段**：

- `allowedCallers`（**BREAKING** 移除，由 `callableAsSubagent` 布尔替代）

### 二、AgentManager UI 重构（参考 McpManager + cherry-studio AgentPage）

- **BREAKING** 重构为 Tabs 布局：用户 Agent Tab + 内置 Agent Tab（对齐 McpManager 模式）
- 内置 Agent：可编辑（全字段），不可删除、不可禁用
- 用户 Agent：完整 CRUD
- 新增 Agent 编辑采用 **4-Tab 配置界面**（Basic / Prompt / Tools / Advanced），对齐 cherry-studio 的 AgentEditDialog
- 搜索框 + 分类过滤栏
- Agent 卡片显示：avatar、name、description、能力标签（callableAsSubagent/apiCallable）、模型信息

### 三、后端调度链路修复与对齐

- 修复 `SystemAiAgent` / `WallpaperAiAgent` / `DesktopAiAgent` 的子智能体调度能力缺失
- 修复 `SubagentRegistry.resolveCallableSubagents()` 同步调用竞态（启动时预加载）
- 子智能体调度改为按 `callableAsSubagent: true` 过滤（替代 allowedCallers）
- 工具管理改为黑名单模式（disabledTools，空=全部启用）

### 四、子智能体流式执行

- 子智能体执行改为**实时流式 token 输出**（SSE 通道，冒泡 streamEvent）
- 支持工具调用实时展示（streaming 工具参数解析）

### 五、回显组件全面重写（对齐 cherry-studio 30+ 工具渲染器）

- **BREAKING** 重写 SubagentBlock 为 `AgentExecutionTimeline` 时间线视图
- 新增工具渲染器（分阶段实现，核心优先）：
  - **阶段 5.1（核心）**：AgentTool（子 Agent 卡片）、TaskTool（任务状态）、ReportArtifacts（产出物）、BashTool（命令执行）、ReadTool/WriteTool/EditTool（文件操作）
  - **阶段 5.2（搜索类）**：GlobTool、GrepTool、WebSearchTool、WebFetchTool、SearchTool
  - **阶段 5.3（高级）**：MultiEditTool、NotebookEditTool、ExitPlanModeTool、SkillTool
- 新增辅助组件：AgentToolCallCard（通用外壳）、AgentFileDiffView（文件 diff）、TerminalOutput（终端色化）、AgentToolDisclosure（折叠容器）
- 右侧 Status 面板：任务列表（pending/in_progress/completed/error 状态图标）+ 产出物列表 + 上下文用量

### 六、对话交互增强

- Composer 增强：文件拖拽、@资源搜索、斜杠命令、Skills 选择、工具栏定制
- 消息操作：复制、重试、删除
- 工具调用审批（permission_mode 触发）

## Capabilities

### New Capabilities

- `agent-management-v2`: Agent 管理 v2 — Tabs 布局、4-Tab 配置（Basic/Prompt/Tools/Advanced）、23 字段对齐、内置可编辑不可删除、callableAsSubagent/apiCallable 标志
- `agent-execution-streaming`: Agent 执行流式输出 — SSE 通道、实时 token 渲染、工具调用流式展示
- `agent-timeline-renderer`: Agent 执行回显 — AgentExecutionTimeline 时间线、30+ 工具渲染器、Status 面板、产出物结构化展示、AgentFileDiffView 文件 diff
- `agent-composer-enhanced`: Agent 对话增强 — 文件拖拽、@资源、斜杠命令、Skills、工具审批

### Modified Capabilities

（无现有 spec 需要修改——现有 Agent 系统未建立 OpenSpec capability）

## Impact

### 受影响代码

**前端（renderer）**：

- `src/renderer/src/features/ai/pages/AgentManager/` — 整体重构（index + 组件拆分为 4-Tab 配置）
- `src/renderer/src/components/ai/shared/Messages/components/SubagentBlock.tsx` — 重写为 AgentExecutionTimeline
- `src/renderer/src/components/ai/shared/Messages/components/ToolRenderers/` — 新增 Agent 系列工具渲染器
- `src/renderer/src/components/ai/shared/Messages/components/AgentExecutionTimeline/` — 新增目录
- `src/renderer/src/apis/aiRuntime/subagent.ts` — API hook 字段对齐

**后端（main）**：

- `src/main/utils/aiRuntime/agents/subagents/types.ts` — 类型重构（23 字段对齐）
- `src/main/utils/aiRuntime/agents/subagents/subagentPersistence.ts` — 持久化字段更新
- `src/main/utils/aiRuntime/agents/subagents/SubagentRegistry.ts` — 修复竞态 + callableAsSubagent 过滤
- `src/main/utils/aiRuntime/agents/subagents/subagentRunner.ts` — 流式输出改造
- `src/main/ai/tools/builtins/SpawnSubagentTool.ts` — 调用逻辑对齐
- `src/main/utils/aiRuntime/agents/SystemAiAgent.ts` — 注入调度能力
- `src/main/utils/nodeServer/server/ai/subagent/` — handler 字段对齐

### 数据迁移

- `customAgents.json` 持久化结构变更：`allowedCallers` → `callableAsSubagent`（默认 true）
- 新增字段：`callableAsSubagent`、`apiCallable`、`disabledTools`、`permission_mode`、`heartbeat_enabled`、`planModel`、`smallModel`、`env_vars`、`max_turns`、`avatar`
- 内置 Agent 配置支持编辑覆盖层（builtinOverrides.json）

### 分阶段交付（避免大爆炸式发布）

| 阶段 | 内容                                             | 优先级 |
| ---- | ------------------------------------------------ | ------ |
| 1    | 数据层重构 + 调度链路修复                        | P0     |
| 2    | 流式执行改造                                     | P0     |
| 3    | AgentManager UI 重构（Tabs + 4-Tab 配置）        | P0     |
| 4    | 核心工具渲染器（Agent/Task/Bash/File/Artifacts） | P1     |
| 5    | 搜索类工具渲染器（Glob/Grep/WebSearch）          | P1     |
| 6    | 高级工具渲染器 + 右侧 Status 面板                | P2     |
| 7    | Composer 增强（文件/@/斜杠命令）                 | P2     |

### 不在本次范围

- 定时任务（JobManager）— 留作后续 change
- Steer（中途打断）— 留作后续 change（需要 AiRuntimeCore 深度改造）
- Workspace 隔离 — 留作后续 change
- 外部 API 调用实现 — 本次仅打标 `apiCallable` 字段
- Channel 多平台接入 — 不实现
- Trace 面板（OpenTelemetry）— 不实现
- Classic Layout（实体轨道）— 不实现，仅 Modern Layout
