## 架构决策

### 1. Agent 字段全面对齐（23 字段映射表）

与 cherry-studio `AgentBaseSchema` + `AgentConfigurationSchema` 1:1 对齐：

| # | cherry-studio 字段 | yuan-platform 字段 | 类型 | 必填 | 默认值 | UI Tab | 备注 |
|---|---|---|---|---|---|---|---|
| 1 | `name` | `name` | string | ✅ | — | Basic | ≤20 字符 |
| 2 | `description` | `description` | string | ❌ | — | Basic | 描述 |
| 3 | `avatar` | `avatar` | string | ❌ | '🤖' | Basic | emoji 选择器 |
| 4 | `instructions` | `systemPrompt` | string | ❌ | — | Prompt | 系统提示词（对齐字段名） |
| 5 | `model` | `modelRef` | string | ✅ | — | Basic | 主模型 |
| 6 | `planModel` | `planModelRef` | string | ❌ | null | Basic | 规划模型（新增） |
| 7 | `smallModel` | `smallModelRef` | string | ❌ | null | Basic | 小模型（新增） |
| 8 | `permission_mode` | `permissionMode` | enum | ❌ | 'default' | Basic | 权限模式（新增） |
| 9 | `heartbeat_enabled` | `heartbeatEnabled` | boolean | ❌ | false | Basic | 心跳开关（新增） |
| 10 | `heartbeat_interval` | `heartbeatInterval` | number | ❌ | — | Basic | 心跳间隔分钟（新增） |
| 11 | `disabledTools` | `disabledTools` | string[] | ❌ | [] | Tools | **BREAKING** 黑名单模式替代白名单 |
| 12 | `mcps` | `mcps` | string[] | ❌ | [] | Tools | MCP 服务列表（重命名自 mcpServers） |
| 13 | `env_vars` | `envVars` | Record | ❌ | {} | Advanced | 环境变量（新增） |
| 14 | `max_turns` | `maxTurns` | number | ❌ | — | Advanced | 最大轮次（新增） |
| 15 | — | `callableAsSubagent` | boolean | ❌ | true | Basic 能力 | **新增** 替代 allowedCallers |
| 16 | — | `apiCallable` | boolean | ❌ | false | Basic 能力 | **新增** API 开放标记 |
| 17 | `whenToCall` | `whenToCall` | string | ✅ | — | Prompt | 调用时机（yuan 独有，保留） |
| 18 | `tools` | — | — | — | — | — | **移除** 由 disabledTools 替代 |
| 19 | `mcpMode` | — | — | — | — | — | **移除** 由 mcps 空与非空决定 |
| 20 | `allowedCallers` | — | — | — | — | — | **移除** 由 callableAsSubagent 替代 |
| 21 | `slash_commands` | — | — | — | — | — | 不实现（SDK 特性） |
| 22 | `bootstrap_completed` | — | — | — | — | — | 不实现（runtime 内部） |
| 23 | `scheduler_*` | — | — | — | — | — | 不实现（留作后续 change） |

### 2. UI 布局：Tabs 分区 + 4-Tab 配置

```
AgentManager 主页面（对齐 McpManager + cherry-studio AgentPage）
─────────────────────────────────────────────────────
┌─────────────────────────────────────────────────────┐
│ 智能体                    [刷新] [+ 新增智能体]    │
│ 管理 Agent，可被调用或未来通过 API 访问              │
├─────────────────────────────────────────────────────┤
│ [搜索框]                              [过滤栏]      │
├─────────────────────────────────────────────────────┤
│ │ 用户 Agent (5) │ 内置 Agent (6) │                │
│ │                │                │                │
│ │ ┌────────────┐ │ ┌────────────┐ │                │
│ │ │ AgentCard  │ │ │ AgentCard  │ │                │
│ │ │ 🤖 名称     │ │ │ 🤖 名称     │ │                │
│ │ │ 描述...     │ │ │ 描述...     │ │                │
│ │ │ [子][API]   │ │ │ [子][API]   │ │ ← 能力标签     │
│ │ │ [编辑][删除]│ │ │ [编辑]      │ │ ← 内置无删除   │
│ │ └────────────┘ │ └────────────┘ │                │
└─────────────────────────────────────────────────────┘
```

**Agent 编辑界面（4-Tab，对齐 cherry-studio AgentEditDialog）**：

```
┌─────────────────────────────────────────────────────┐
│ 编辑智能体：xxx                              [X]    │
├─────────────────────────────────────────────────────┤
│ │ Basic │ Prompt │ Tools │ Advanced │              │
│ │       │        │       │          │              │
│ │  基础信息        │       │          │              │
│ │  🤖 avatar       │       │          │              │
│ │  名称: [____]    │       │          │              │
│ │  描述: [____]    │       │          │              │
│ │                  │       │          │              │
│ │  模型配置        │       │          │              │
│ │  主模型: [▼]     │       │          │              │
│ │  规划模型: [▼]   │       │          │              │
│ │  小模型: [▼]     │       │          │              │
│ │                  │       │          │              │
│ │  能力标志        │       │          │              │
│ │  ☑ 作为子智能体  │       │          │              │
│ │  ☐ 可被 API 调用 │       │          │              │
│ │                  │       │          │              │
│ │  权限模式        │       │          │              │
│ │  [default ▼]     │       │          │              │
│ │                  │       │          │              │
│ │  心跳配置        │       │          │              │
│ │  ☐ 启用 间隔[60] │       │          │              │
├─────────────────────────────────────────────────────┤
│                              [取消] [保存]          │
└─────────────────────────────────────────────────────┘
```

**Prompt Tab**：系统提示词（TextArea/PromptEditor）+ 何时调用 + 记忆配置
**Tools Tab**：工具黑名单（分类网格切换）+ MCP 服务网格
**Advanced Tab**：环境变量（KEY=VALUE）+ max_turns

### 3. 工具渲染器完整清单（分阶段实现）

| 阶段 | 工具 | 渲染内容 | 对齐 cherry-studio 文件 |
|------|------|----------|------------------------|
| **5.1 核心** | AgentTool | 子 Agent 标题 + 描述 + 展开流程 | AgentTool.tsx |
| 5.1 | TaskTool | 任务状态（pending/in_progress/completed） | TaskTool.tsx |
| 5.1 | ReportArtifacts | 产出物文件卡片列表 | ReportArtifacts.tsx |
| 5.1 | BashTool | 命令 + 终端输出（色化） | BashTool.tsx |
| 5.1 | ReadTool | 文件路径 + 内容预览 | ReadTool.tsx |
| 5.1 | WriteTool | 文件路径 + diff 视图 | WriteTool.tsx |
| 5.1 | EditTool | 文件路径 + old/new diff | EditTool.tsx |
| **5.2 搜索** | GlobTool | 模式 + 匹配文件列表 | GlobTool.tsx |
| 5.2 | GrepTool | 模式 + 匹配行 | GrepTool.tsx |
| 5.2 | WebSearchTool | 查询 + 结果列表 | WebSearchTool.tsx |
| 5.2 | WebFetchTool | URL + 摘要 | WebFetchTool.tsx |
| 5.2 | SearchTool | 查询 + 结果 | SearchTool.tsx |
| **5.3 高级** | MultiEditTool | 多 diff 列表 | MultiEditTool.tsx |
| 5.3 | NotebookEditTool | notebook 编辑 | NotebookEditTool.tsx |
| 5.3 | ExitPlanModeTool | 计划文本展示 | ExitPlanModeTool.tsx |
| 5.3 | SkillTool | Skill 名 + 参数 | SkillTool.tsx |

**辅助组件**：
- `AgentToolCallCard`（通用外壳，对齐 cherry-studio）
- `AgentExecutionTimeline`（时间线聚合视图）
- `AgentFileDiffView`（文件 diff 渲染，支持多模式）
- `TerminalOutput`（终端色化输出）
- `AgentToolDisclosure`（折叠展开容器）

### 4. AgentExecutionTimeline 组件结构

```
AgentExecutionTimeline（顶层，聚合同轮所有子 Agent 调用）
├── Header: "🤖 子智能体执行 (2/3 已完成)" + 总状态
├── TaskList
│   ├── AgentTaskCard #1
│   │   ├── AgentTaskStatus（状态图标：pending/in_progress/completed/error）
│   │   ├── 任务描述
│   │   ├── AgentToolDisclosure（折叠详情）
│   │   │   ├── AgentTaskThoughtChain（思考过程，复用现有 ThoughtChain）
│   │   │   ├── ToolCallList（工具调用列表，每个用对应渲染器）
│   │   │   └── AgentTaskArtifacts（产出物文件卡片）
│   │   └── TextContent（最终文本回复，SafeMarkdown）
│   ├── AgentTaskCard #2（运行中，实时 token 流）
│   └── AgentTaskCard #3（待开始）
└── ArtifactsSummary（产出物汇总面板）
```

### 5. 右侧 Status 面板（简化版）

```
Status 面板（嵌入对话界面右侧或底部）
┌─────────────────────────────────────┐
│ 📊 执行状态                          │
├─────────────────────────────────────┤
│ 任务进度: 2/3 已完成                 │
│ ┌─────────────────────────────────┐ │
│ │ ◉ 运行中  分析项目结构           │ │
│ │ ✓ 已完成  读取配置文件           │ │
│ │ ○ 待开始  生成报告               │ │
│ └─────────────────────────────────┘ │
├─────────────────────────────────────┤
│ 📦 产出物                            │
│ ┌────────┐ ┌────────┐ ┌────────┐   │
│ │📄 file1│ │📄 file2│ │📄 file3│   │
│ └────────┘ └────────┘ └────────┘   │
├─────────────────────────────────────┤
│ 📝 上下文用量                        │
│ ████████░░ 80% (8k/10k tokens)      │
└─────────────────────────────────────┘
```

### 6. 数据模型（统一 AgentConfig）

```typescript
interface AgentConfig {
  id: string;
  name: string;
  source: 'builtin' | 'custom';

  // Basic Tab
  avatar: string;                    // emoji
  description?: string;
  systemPrompt?: string;             // instructions
  modelRef: string;                  // 主模型
  planModelRef?: string | null;      // 规划模型
  smallModelRef?: string | null;     // 小模型
  permissionMode: 'default' | 'acceptEdits' | 'bypassPermissions' | 'plan';
  callableAsSubagent: boolean;       // 替代 allowedCallers
  apiCallable: boolean;              // API 开放标记
  heartbeatEnabled: boolean;
  heartbeatInterval?: number;        // 分钟

  // Prompt Tab
  whenToCall: string;
  memory?: AgentMemoryConfig;

  // Tools Tab
  disabledTools: string[];           // 黑名单（空=全部启用）
  mcps: string[];                    // MCP 服务列表

  // Advanced Tab
  envVars?: Record<string, string>;
  maxTurns?: number;

  // 元数据
  createdAt?: number;
  updatedAt?: number;
}
```

### 7. 迁移策略

| 旧字段 | 新字段 | 迁移规则 |
|--------|--------|----------|
| `allowedCallers: FeatureAgentType[]` | `callableAsSubagent: boolean` | 非空数组 → true；空/未定义 → true（默认可调） |
| `tools: string[]`（白名单） | `disabledTools: string[]`（黑名单） | 反转：全选=空黑名单，非全选=补集 |
| `mcpServers + mcpMode` | `mcps: string[]` | mcpMode=disabled → mcps=[] 特殊标记；其他 → 直接迁移 |
| 无 avatar | `avatar: '🤖'` | 默认值 |
| 无 modelRef | `modelRef: ''` | 空=继承（需 UI 强制选择） |

### 8. 流式执行改造

```
subagentRunner.ts → SSE 流式推送
─────────────────────────────────

现状: agent.stream() → fullStream 循环收集 → 完成后聚合返回

目标:
  agent.stream() → fullStream 循环
    ├─ 每个 streamEvent 实时推送 SSE
    │   ├─ text-delta → token 流
    │   ├─ tool-call-streaming-start → 工具开始
    │   ├─ tool-call-delta → 工具参数流
    │   ├─ tool-result → 工具结果
    │   └─ finish → 完成
    └─ 完成后聚合返回（兼容现有 tool-result 解析）

SSE 端点: POST /ai/subagent/stream-events
  入参: { partId }
  返回: text/event-stream
```

### 9. 内置 Agent 编辑覆盖层

```
builtinRegistry (代码内置，只读基线)
     ↓
用户编辑 → builtinOverrides.json (持久化覆盖层)
     ↓
运行时: deepMerge(builtin基础, override覆盖) = 最终配置
     ↓
编辑界面: 显示最终配置，保存时写入 override
```

## 方案选型

### 选型 1: 工具管理 — 白名单 vs 黑名单

| 方案 | 优点 | 缺点 |
|------|------|------|
| 保留白名单（现有 tools[]） | 精确控制 | 新工具默认不可用，需手动添加 |
| **黑名单（disabledTools[]）** | 新工具自动可用 | 需手动禁用敏感工具 |

**决策**：黑名单，对齐 cherry-studio。

### 选型 2: 配置界面 — 单页 vs 4-Tab

| 方案 | 优点 | 缺点 |
|------|------|------|
| 单页表单（现有） | 简单 | 字段多时过长 |
| **4-Tab** | 分类清晰、对齐 cherry-studio | 实现稍复杂 |

**决策**：4-Tab。

### 选型 3: Status 面板 — 独立右侧 vs 嵌入对话

| 方案 | 优点 | 缺点 |
|------|------|------|
| 独立右侧面板（cherry-studio） | 信息密度高 | 布局复杂 |
| **嵌入对话底部/折叠面板** | 实现简单、适合现有布局 | 信息密度低 |

**决策**：嵌入对话（阶段 6），未来可升级为独立右侧面板。

## 数据流

```
1. Agent 创建/编辑流
   AgentManager UI → nodeServer /ai/subagent/create|update
   → customAgents.json (custom) 或 builtinOverrides.json (builtin)
   → SubagentRegistry.reload()

2. Agent 调用流（主聊天触发子 Agent）
   用户消息 → SystemAiAgent (已注入 spawn_subagent)
   → LLM 决策调用 spawn_subagent
   → SpawnSubagentTool.execute()
     → 按 callableAsSubagent=true 过滤可用 Agent
     → runSubagent() 流式执行
       → SSE 实时推送 streamEvent
   → 前端 AgentExecutionTimeline 实时渲染

3. 工具渲染流
   子 Agent 执行中的 tool-call/tool-result
   → streamEvent 推送到前端
   → AgentExecutionTimeline 路由到对应 ToolRenderer
   → 实时展示（Bash 命令、文件 diff、搜索结果等）
```
