# skills-next-gen — 产品需求提案（proposal）

## 一、需求背景

### 现状

yuan-platform 的 Skills 系统当前采用 **提示词注入模式（Prompt Injection Pattern）**：SKILL.md 文档被解析后，其 body 内容作为系统提示词片段注入到 LLM 的 system prompt 中，告知模型"有什么 API 可用、何时使用、怎么调用"。模型根据文档描述自行发起 HTTP 请求。

该模式存在根本性限制：
1. **不可执行** — Skills 只是文档，不是可执行的工具；LLM 需要自己构造 HTTP 请求，容易出错
2. **无工具调用集成** — 缺少 function calling / tool use 集成，无法利用 LLM 的原生工具调用能力
3. **无运行时管理** — 缺少工具的连接、缓存、状态管理
4. **无审批控制** — 所有启用的 skill 对 LLM 完全透明，无法按工具粒度控制

### 对比 cherry-studio

cherry-studio 实现了完整的 **MCP（Model Context Protocol）系统**：
- 完整 MCP SDK 支持（stdio/SSE/StreamableHTTP/InMemory 四种传输）
- ToolRegistry 统一工具注册器 + AI SDK Tool 适配器
- Cache-Only 读取 + 单次航班去重 + 启动预热
- 工具审批门控（needsApproval + forcePrompt）
- 延迟工具系统（tool_search/tool_inspect/tool_invoke）
- 信任机制（useMcpServerTrust）
- 丰富的详情页管理（Tab: settings/tools/prompts/resources/logs）
- 内置 MCP 服务器（memory/filesystem/browser/sequentialThinking 等）

### 目标

将 yuan-platform 的 Skills 系统从"纯文档注入"升级为"文档注入 + MCP 工具执行"的双模式系统，全量对齐 cherry-studio 的 MCP 能力，同时保持与现有 SKILL.md 系统的兼容。

### 目标用户

- AI 助手用户：获得更强大、更可靠的工具执行能力
- Skill 开发者：可以开发基于 MCP 协议的可执行工具服务器
- 系统管理员：获得精细化的工具管理和审批控制

## 二、用户故事

### US-1: MCP 服务器管理

```
作为 AI 助手用户
我想要 添加、配置和管理 MCP 服务器
以便 AI 能够通过 MCP 协议调用外部工具
```

#### 验收标准（AC）

- [ ] 场景：添加 stdio 类型 MCP 服务器
      前提：用户在 SkillManager 页面
      当：点击添加 MCP 服务器，填写名称、命令、参数、环境变量
      那么：服务器被保存，状态显示为"未连接"
- [ ] 场景：连接 MCP 服务器
      前提：已添加 MCP 服务器
      当：用户启用该服务器
      那么：系统通过 stdio 启动服务器进程，状态变为"已连接"，工具列表被加载
- [ ] 场景：服务器连接失败
      前提：MCP 服务器配置错误或命令不存在
      当：用户尝试启用
      那么：状态变为"错误"，显示错误信息，不影响其他服务器

### US-2: 工具调用

```
作为 AI 助手用户
我想要 AI 通过 function calling 调用 MCP 工具
以便 获得可靠、结构化的工具执行结果
```

#### 验收标准（AC）

- [ ] 场景：LLM 发起工具调用
      前提：MCP 服务器已连接且工具已注册到 ToolRegistry
      当：用户与 AI 对话，AI 决定调用工具
      那么：系统通过 MCP SDK Client.callTool 执行工具，结果返回给 LLM
- [ ] 场景：工具调用超时
      前提：工具执行超过配置的超时时间
      当：工具调用超时
      那么：调用被中止，LLM 收到超时错误信息

### US-3: 工具审批

```
作为 AI 助手用户
我想要 控制哪些工具需要审批才能执行
以便 防止 AI 执行敏感操作
```

#### 验收标准（AC）

- [ ] 场景：工具标记为需要审批
      創提：用户在工具管理页面将某工具标记为"需要审批"
      当：AI 尝试调用该工具
      那么：系统暂停执行，弹出审批确认，用户确认后才执行

### US-4: UI 管理界面

```
作为 AI 助手用户
我想要 一个统一的管理界面来管理 Skills 和 MCP 服务器
以便 方便地配置、监控和调试所有 AI 工具
```

#### 验收标准（AC）

- [ ] 场景：MCP 详情页查看工具列表
      前提：MCP 服务器已连接
      当：用户进入详情页的"工具"Tab
      那么：显示该服务器的所有工具，支持单独开关和审批设置
- [ ] 场景：查看服务器日志
      前提：MCP 服务器运行中
      当：用户进入详情页的"日志"Tab
      那么：显示服务器的 stdout/stderr 输出日志

## 三、需求追问

### 3.1 输入边界

- 用户可能的异常输入有哪些？→ MCP 服务器命令不存在、参数格式错误、环境变量含特殊字符、配置 JSON 格式错误
- 空数据/超大数据如何处理？→ 空工具列表显示友好提示；工具返回数据超过限制（如 10MB）时截断并提示

### 3.2 输出格式

- 成功输出的数据结构是什么？→ MCP 标准响应格式（content array + isError flag）
- 失败时的错误码和提示是什么？→ 连接错误（ECONNREFUSED/timeout）、执行错误（工具内部错误）、协议错误（MCP 版本不兼容）

### 3.3 并发与竞态

- 多用户/多窗口同时操作会冲突吗？→ 单实例应用不考虑多用户；多窗口通过 nodeServer 统一管理 MCP 连接，避免重复连接
- 是否需要防重/幂等？→ 是，连接创建需防并发（单次航班去重）；工具调用需支持中止和重试

### 3.4 依赖与影响

- 依赖哪些外部接口/模块？→ @modelcontextprotocol/sdk（MCP SDK）、现有 nodeServer 架构、SQLite(knex) 存储、AiRuntimeCore
- 会影响哪些现有功能？→ SkillManager 页面重构、promptAssembler 注入逻辑、Agent-Skill 关联（需扩展为 Agent-MCP 关联）

### 3.5 降级方案

- 外部依赖不可用时如何降级？→ MCP 服务器不可用时降级为纯 SKILL.md 模式；单个服务器故障不影响其他服务器
- 是否需要 feature flag 灰度？→ 是，通过"继承 OpenClaw 内置 Skills"开关 + 新增 MCP 功能开关控制渐进式启用

## 四、需求优先级

| 优先级 | 定义 | 响应时效 |
| ------ | ---- | -------- |
| P0     | 阻断性 | 4小时内 |
| P1     | 核心 | 本迭代 |
| P2     | 重要 | 下迭代 |
| P3     | 锦上添花 | 待排期 |

> 本次需求优先级：P1（核心能力升级，不阻断现有功能）

## 五、需求评审记录

```
### 需求评审记录
- **评审日期**：2026-07-16
- **参与人员**：Sir（需求方）、AI Agent（分析执行）
- **评审结果**：待评审
- **遗留问题**：
  - [ ] MCP SDK 版本选型和兼容性范围 — 待 design 阶段确认
  - [ ] 现有 SKILL.md 模式与 MCP 模式的共存策略 — 待 brainstorming 确认
- **备注**：本变更基于 d:\code\cherry-studio 的 MCP/Skills 实现进行全量对齐分析
```
