# skills-next-gen 完成进度（tasks）

> **Task 拆分原则**：实现与集成必须在同一个 Task 内完成。禁止将"实现 A"和"集成 A"拆成两个独立 Task。

## 任务拆分

### 阶段 1: MCP 运行时基础设施

| 任务ID | 任务 | 状态 | 说明 |
| ------ | ---- | ---- | ---- |
| T01 | MCP SDK 集成 + 类型定义 | 📋 待开始 | 安装 `@modelcontextprotocol/sdk`；定义 McpServer/McpTool/McpConnection 等核心类型；配置 tsconfig |
| T02 | McpServerStore 持久化层 | 📋 待开始 | 实现 MCP 服务器配置的 SQLite 存储(McpServerStore + McpAgentStore)；在 StoreStorageKey 枚举中注册；支持 CRUD + 排序 |
| T03 | McpRuntimeService 核心 | 📋 待开始 | 实现 MCP 连接管理(Client Map + 防并发)；支持 stdio/SSE/StreamableHTTP/InMemory 四种传输；通知监听(ToolListChanged 等)；中止控制(AbortController) |
| T04 | nodeServer 路由 + Handler | 📋 待开始 | 新增 NodeIPCServerUrl.Mcp* 枚举；注册路由(router/ai/mcpServer.ts)；实现 10+ handler(list/create/update/delete/toggle/restart/check-connection)；前端 API 封装 |

### 阶段 2: 工具执行层

| 任务ID | 任务 | 状态 | 说明 |
| ------ | ---- | ---- | ---- |
| T05 | ToolRegistry 统一工具注册器 | 📋 待开始 | 实现 ToolRegistry 单例(register/getTools/callTool/syncMcpTools)；工具命名规范(mcp__server__tool)；工具可见性过滤 |
| T06 | MCP 工具适配器 + AI SDK 集成 | 📋 待开始 | 将 MCP tool schema 转换为 AI SDK Tool；syncMcpToolsToRegistry 实现；工具执行链路(callTool → McpRuntimeService) |
| T07 | promptAssembler 工具注册集成 | 📋 待开始 | 修改 promptAssembler，将 ToolRegistry 工具注册到 LLM 的 tools 参数；保持与 SKILL.md 文档注入共存 |
| T08 | 工具调用链路 + 审批门控 | 📋 待开始 | 实现 tool_call 处理流程；needsApproval 检查 + 用户确认 UI；超时中止 + 错误处理 |

### 阶段 3: UI 重构

| 任务ID | 任务 | 状态 | 说明 |
| ------ | ---- | ---- | ---- |
| T09 | SkillManager 页面架构重构 | 📋 待开始 | 重构 index.tsx 为左侧导航 + 右侧内容区；导航分组: Skills / MCP 服务器 / 发现；保留现有 Skills Tab 兼容 |
| T10 | MCP 服务器列表视图 | 📋 待开始 | McpServerList 组件：拖拽排序(Sortable)；状态指示(连接中/已连接/错误)；搜索 + 过滤；空状态；卡片(McpServerCard) |
| T11 | MCP 服务器详情页(Tab 布局) | 📋 待开始 | McpServerDetail 组件：SegmentedControl Tab 切换；settings(配置表单) / tools(工具表) / prompts / resources / logs(日志) |
| T12 | MCP 工具管理表格 | 📋 待开始 | McpToolTable 组件：工具列表(DataTable 风格)；单独开关；审批设置(needsApproval)；工具描述/schema 预览 |
| T13 | MCP 服务器添加/编辑表单 | 📋 待开始 | 表单组件：按类型动态渲染(stdio: command+args+env / sse: url+headers / http: url+headers)；表单校验；保存/取消 |

### 阶段 4: 高级功能

| 任务ID | 任务 | 状态 | 说明 |
| ------ | ---- | ---- | ---- |
| T14 | McpCatalogService 缓存策略 | 📋 待开始 | 实现 Cache-Only 读取；单次航班去重(warmToolsCache)；启动预热(prewarmActiveServerTools, 并发3)；onToolsCacheUpdated 事件 |
| T15 | 信任机制 | 📋 待开始 | useMcpServerTrust Hook；首次启用时信任确认弹窗；trustedAt 时间戳记录；untrusted 服务器不自动连接 |
| T16 | 延迟工具系统 | 📋 待开始 | tool_search(搜索可用工具) + tool_inspect(查看 schema) meta 工具；defer 策略(auto/always/never)；减少 prompt 体积 |
| T17 | 内置 MCP 服务器 | 📋 待开始 | 实现 2+ 内置 InMemory MCP 服务器：filesystem(文件读写) + memory(记忆存储)；createInMemoryMcpServer 工厂函数 |

### 阶段 5: 集成与测试

| 任务ID | 任务 | 状态 | 说明 |
| ------ | ---- | ---- | ---- |
| T18 | Agent-MCP 关联扩展 | 📋 待开始 | 扩展 Agent 配置支持 MCP 服务器关联；McpAgentStore 实现；Agent 编辑界面增加 MCP 选择器；prepareRuntime 预连接 Agent 的 MCP |
| T19 | McpRuntimeService 通知与日志 | 📋 待开始 | 实现日志收集(stdout/stderr)；McpServerLogEntry 类型；日志 Tab 数据源；Server log 事件推送到渲染进程 |
| T20 | 端到端集成 + 回归测试 | 📋 待开始 | 全链路测试(添加→连接→工具调用→结果)；现有 SKILL.md 功能回归；SkillManager 旧功能兼容验证；性能测试(多 MCP 并发) |

## 里程碑

| 里程碑 | 目标日期 | 状态 | 技术验证 |
| ------ | -------- | ---- | -------- |
| M1-MCP 运行时可用 | 待定 | 📋 | T01-T04 完成，能连接 stdio MCP 服务器并 listTools |
| M2-工具调用闭环 | 待定 | 📋 | T05-T08 完成，LLM 能通过 function calling 调用 MCP 工具 |
| M3-UI 管理完整 | 待定 | 📋 | T09-T13 完成，用户可通过 UI 完整管理 MCP 生命周期 |
| M4-高级功能就绪 | 待定 | 📋 | T14-T17 完成，缓存/信任/延迟工具/内置服务器 |
| M5-全量对齐完成 | 待定 | 📋 | T18-T20 完成，端到端验证通过，现有功能回归 |

## 技术债影响分析 — 2026-07-16

- **已扫描技术债**：2
- **影响本期开发的**：
  - [ ] TD-001 SkillManager 双链路(SkillManager + OpenClaw Skills)架构冗余 — 处理方式：纳入开发，MCP 模块统一走 SkillManager 链路，逐步收敛 OpenClaw Skills
  - [ ] TD-002 promptAssembler 注入链路较长(personality → basePrompt → pythonEnv → skills → memory) — 处理方式：纳入开发，新增 tools 注册环节，不重构现有链路
- **无影响的技术债**：0（当前模块无其他已知技术债）
- **结论**：可启动，技术债在开发过程中顺带处理

## 变更回顾

> 变更验收完成后追加。
