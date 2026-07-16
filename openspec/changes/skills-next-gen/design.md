# skills-next-gen — 架构设计（design）

> 本文档记录高层架构决策和方案选型。详细技术 RFC 在 design 阶段（`/idea-design`）的 Design Doc 中产出。

## 一、架构总览

### 1.1 当前架构（yuan-platform Skills 系统）

```
┌─ 渲染进程 ─────────────────────────────────────────────────┐
│  SkillManager 页面                                         │
│    ├── 已安装 Tab (useInstalledSkills)                     │
│    └── 市场 Tab (useSkillMarket)                           │
└──────────┬──────────────────────────────────────────────────┘
           │ nodeServer API (NodeIPCServerUrl.SkillManager*)
┌──────────▼──────────────────────────────────────────────────┐
│  主进程                                                     │
│  ├── SkillManagerService (列表/开关/偏好)                   │
│  ├── SkillService (安装/卸载/更新)                         │
│  └── skillLoader.ts                                        │
│       ├── loadOpenClawSkills() → 读取 ~/.openclaw/skills/   │
│       └── buildSkillsPromptFragment() → 文档拼接            │
│           ↓                                                │
│  promptAssembler.ts                                        │
│    systemPrompt += skillsFragment (纯文本注入)              │
└─────────────────────────────────────────────────────────────┘
```

**核心限制**：Skills 只是 SKILL.md 文档，注入到 systemPrompt 中，LLM 自行根据文档发起 HTTP 请求。无工具执行层。

### 1.2 目标架构（全量对齐 cherry-studio）

```
┌─ 渲染进程 ──────────────────────────────────────────────────┐
│  SkillManager 页面（重构）                                  │
│    ├── 左侧导航: Skills / MCP 服务器 / 内置 / 市场          │
│    ├── MCP 列表页 (拖拽排序 + 搜索 + 状态指示)              │
│    ├── MCP 详情页 (Tab: settings/tools/prompts/res/logs)   │
│    └── Skills Tab（保留现有功能）                           │
└──────────┬──────────────────────────────────────────────────┘
           │ nodeServer API (扩展 MCP 相关路由)
┌──────────▼──────────────────────────────────────────────────┐
│  主进程                                                     │
│  ├── McpRuntimeService (新增 — MCP 连接/调用/通知)          │
│  │    ├── Client 管理 (Map<serverKey, Client>)              │
│  │    ├── 传输层 (stdio / SSE / StreamableHTTP / InMemory)  │
│  │    ├── 工具缓存 (Cache-Only + 单次航班去重 + 预热)       │
│  │    └── 中止控制 (AbortController per call)               │
│  ├── McpCatalogService (新增 — 工具目录缓存)                │
│  ├── ToolRegistry (新增 — 统一工具注册器)                   │
│  │    ├── builtin 工具 (内置)                               │
│  │    ├── mcp 工具 (mcp__serverName__toolName)              │
│  │    └── meta 工具 (tool_search/tool_inspect)              │
│  ├── 现有 SkillManagerService (保留 — SKILL.md 管理)        │
│  └── promptAssembler.ts (扩展)                              │
│       ├── skills 文档注入（保留兼容）                       │
│       └── tools 注册 → AI SDK function calling（新增）      │
└─────────────────────────────────────────────────────────────┘
```

### 1.3 双模式共存策略

```
模式 A: SKILL.md 提示词注入（保留兼容）
  → 适用于纯文档型 skill（API 文档模式）
  → 通过 skillLoader.ts 加载，注入 systemPrompt

模式 B: MCP 工具执行（新增）
  → 适用于可执行工具服务器
  → 通过 ToolRegistry 注册，AI SDK function calling 调用
  → 工具描述自动注入 system prompt（由 AI SDK 处理）
```

## 二、关键架构决策

### 决策 1: MCP SDK 集成方式

**选项 A**: 直接使用 `@modelcontextprotocol/sdk`（cherry-studio 方案）
- 优点：标准协议兼容，生态丰富
- 缺点：新增依赖

**选项 B**: 自研轻量协议适配层
- 优点：可控性强
- 缺点：维护成本高，不兼容标准 MCP 生态

**决策**: 选 A，直接使用 `@modelcontextprotocol/sdk`，与 cherry-studio 保持一致

### 决策 2: 存储层方案

**约束**: yuan-platform 使用自研 nodeServer + knex/SQLite，不使用 cherry-studio 的 DataApi/Drizzle 架构

**决策**: 在现有 `src/main/utils/nodeServer/store/` 下新增 MCP 相关 Store：
- `McpServerStore` — MCP 服务器配置（类似现有 SkillStore 模式）
- `McpAgentStore` — Agent-MCP 关联（类似现有 SkillAgentStore）
- `McpToolApprovalStore` — 工具审批配置

### 决策 3: 工具注册器设计

**参考 cherry-studio ToolRegistry**，但适配 yuan 的 AiRuntimeCore：

```
ToolRegistry
  ├── register(namespace, tool) → 注册工具
  ├── getTools(filter?) → 获取可见工具列表
  ├── callTool(name, args) → 执行工具
  └── syncMcpTools(serverId, tools) → 同步 MCP 工具

工具命名规范（与 cherry-studio 一致）:
  builtin: web_search, kb_search
  mcp: mcp__{camelCase(serverName)}__{camelCase(toolName)}
  meta: tool_search, tool_inspect
```

### 决策 4: UI 架构演进

**不推翻现有 SkillManager 页面，在其基础上扩展**：

```
SkillManager (index.tsx)
  ├── Tab: 我的 Skills (保留)
  │   ├── 已安装 Skills (现有 SkillInstalledView)
  │   └── MCP 服务器 (新增 MCP 列表视图)
  ├── Tab: 发现 (保留)
  │   └── 市场搜索 (现有 SkillMarketView)
  └── MCP 详情页 (新增 — 嵌套路由或 Modal)
      ├── settings Tab (服务器配置)
      ├── tools Tab (工具列表 + 开关 + 审批)
      ├── prompts Tab (MCP Prompts)
      ├── resources Tab (MCP Resources)
      └── logs Tab (运行日志)
```

### 决策 5: nodeServer 路由扩展

在现有 `NodeIPCServerUrl` 枚举中新增 MCP 路由：

```typescript
// MCP 服务器管理
McpServerList = '/mcp-server/list',
McpServerCreate = '/mcp-server/create',
McpServerUpdate = '/mcp-server/update',
McpServerDelete = '/mcp-server/delete',
McpServerToggle = '/mcp-server/toggle',
McpServerReorder = '/mcp-server/reorder',
McpServerRestart = '/mcp-server/restart',
McpServerCheckConnection = '/mcp-server/check-connection',

// MCP 工具管理
McpToolList = '/mcp-tool/list',
McpToolToggle = '/mcp-tool/toggle',
McpToolSetApproval = '/mcp-tool/set-approval',
McpToolCall = '/mcp-tool/call',

// MCP Prompts/Resources
McpPromptList = '/mcp-prompt/list',
McpResourceList = '/mcp-resource/list',

// MCP 日志
McpServerLogs = '/mcp-server/logs',
```

## 三、数据流

### 3.1 MCP 工具调用完整链路

```
用户与 AI 对话
  → AiRuntimeCore.streamChat()
  → promptAssembler.assembleSystemPrompt()
     ├── SKILL.md 文档注入（模式 A）
     └── ToolRegistry.getTools() → AI SDK tools 参数（模式 B）
  → 发送给 LLM（含 tools 定义）
  → LLM 返回 tool_call
  → AiRuntimeCore 处理 tool_call
     ├── 审批检查（needsApproval?）
     │    └── 需要审批 → 弹出确认 → 用户确认/拒绝
     └── ToolRegistry.callTool(name, args)
         → McpRuntimeService.callTool(serverId, toolName, args)
           → MCP SDK Client.callTool()
           → 返回结果
  → 结果返回 LLM，继续对话
```

### 3.2 MCP 服务器连接生命周期

```
用户启用 MCP 服务器
  → McpRuntimeService.getOrCreateClient(server)
     → 检查 clients Map（防并发）
     → 根据传输类型创建 Transport
       ├── stdio → StdioClientTransport(command, args, env)
       ├── sse → SSEClientTransport(url, headers)
       ├── http → StreamableHTTPClientTransport(url, headers)
       └── inMemory → InMemoryTransport
     → Client.initialize()
     → 注册通知监听(ToolListChanged/ResourceListChanged)
  → McpCatalogService.warmToolsCache(serverId)
     → listTools() → 缓存
  → ToolRegistry.syncMcpTools(serverId, tools)
  → UI 状态更新（已连接 + 工具数）
```

## 四、模块清单

### 新增模块

| 模块 | 路径 | 职责 |
|------|------|------|
| McpRuntimeService | `src/main/utils/aiRuntime/mcp/McpRuntimeService.ts` | MCP 连接管理、工具调用、通知处理 |
| McpCatalogService | `src/main/utils/aiRuntime/mcp/McpCatalogService.ts` | 工具目录缓存、预热 |
| ToolRegistry | `src/main/utils/aiRuntime/tools/ToolRegistry.ts` | 统一工具注册器 |
| McpServerStore | `src/main/utils/nodeServer/store/ai/mcpServerStore.ts` | MCP 服务器配置持久化 |
| McpServerHandler | `src/main/utils/nodeServer/server/ai/mcpServer.ts` | nodeServer handler |
| McpServerRouter | `src/main/utils/nodeServer/router/ai/mcpServer.ts` | nodeServer 路由 |
| MCP 类型定义 | `src/main/utils/aiRuntime/mcp/types.ts` | MCP 相关 TypeScript 类型 |
| MCP 前端 API | `src/renderer/src/apis/aiRuntime/mcpServer.ts` | 前端 API 封装 |
| MCP 列表视图 | `src/renderer/src/features/ai/pages/SkillManager/components/McpServerList.tsx` | MCP 服务器列表 |
| MCP 详情页 | `src/renderer/src/features/ai/pages/SkillManager/components/McpServerDetail.tsx` | MCP 详情(Tab) |
| MCP 工具表格 | `src/renderer/src/features/ai/pages/SkillManager/components/McpToolTable.tsx` | 工具管理表格 |

### 修改模块

| 模块 | 变更 |
|------|------|
| `src/main/consts/index.ts` | 新增 MCP 相关 StoreStorageKey、NodeIPCServerUrl 枚举 |
| `src/main/utils/nodeServer/consts/router.ts` | 新增 MCP 路由枚举 |
| `src/main/utils/aiRuntime/core/promptAssembler.ts` | 集成 ToolRegistry 工具注册 |
| `src/main/utils/aiRuntime/core/prepareRuntime.ts` | 预热 MCP 连接 |
| `src/renderer/src/features/ai/pages/SkillManager/index.tsx` | 增加 MCP Tab/导航 |
| `src/renderer/src/features/ai/pages/SkillManager/hooks/useInstalledSkills.ts` | 增加 MCP 数据获取 |

## 五、非目标

1. **不替换 SKILL.md 模式** — 现有的 SKILL.md 提示词注入保持兼容，新旧模式共存
2. **不迁移到 DataApi/Drizzle** — 保持 yuan-platform 的 nodeServer + knex 架构
3. **不引入生命周期装饰器系统** — 不照搬 cherry-studio 的 BaseService/@Injectable，使用 yuan 现有模式
4. **不实现 OAuth**（第一版） — OAuth 支持作为 P2 延后
5. **不实现 agent_exec** — cherry-studio 的动态代码执行工具不引入（安全风险）
