# skills-next-gen — 产品需求提案（proposal）

> 基于最新代码重新评估，2026-07-16

## 一、需求背景

### 现状（修正后）

**yuan-platform 的 MCP 系统已基本完成。** 经过最新代码探索，发现以下关键能力已实现：

| 能力 | 状态 | 文件路径 |
|------|------|---------|
| MCP 后端运行时 | ✅ 已完成 | `src/main/utils/aiRuntime/mcp/` 下的 McpService、McpClientRuntime、McpToolAdapter |
| 4 种传输协议 | ✅ 已完成 | stdio/SSE/StreamableHTTP/InMemory，含 transport/ 目录 |
| 9 个内置 MCP Server | ✅ 已完成 | memory/fetch/filesystem/sequentialthinking/python/brave-search/dify-knowledge/didi-mcp/skills |
| ToolRegistry 工具注册器 | ✅ 已完成 | `src/main/utils/aiRuntime/core/tools/ToolRegistry.ts` |
| MCP 持久化存储 | ✅ 已完成 | `src/main/utils/nodeServer/store/ai/mcp.ts` (McpServerStore) |
| 21 个 nodeServer 路由 | ✅ 已完成 | router/ai/mcp.ts + server/ai/mcp.ts |
| 前端 McpManager 页面 | ✅ 已完成 | 完整管理页面：列表/卡片/详情抽屉(4 Tab)/工具表格/表单/市场/导入/内置设置 |
| 信任机制 | ✅ 已完成 | TrustConfirmModal + trustServer API |
| OAuth 支持 | ✅ 已完成 | oauth/ 目录 |
| 延迟工具系统 | ✅ 已完成 | applyDeferExposition + 4 个 meta-tools |
| AI Runtime 集成 | ✅ 已完成 | prepareRuntime → syncMcpTools → AiRuntimeCore.streamChat → ToolLoopAgent |
| Agent-MCP 关联 | ✅ 已实现 | AgentFormModal 含 MCP 选择器，SubagentConfig 含 mcpServers 字段 |
| 市场搜索 | ✅ 已完成 | McpMarketModal 通过 npm 搜索 + 外部市场聚合链接 |

### 真正剩余差距

与 cherry-studio 对比，真实的剩余差距：

1. **SkillManager 与 McpManager 未集成** — 两个独立页面（Skills / MCP 分别作为侧边栏 Tab），用户需手动切换。cherry-studio 将 MCP/Skills 统一在 Settings 下
2. **缺少 MCP 模式选择** — cherry-studio 支持 `auto/manual/disabled` 三种 MCP 模式，yuan 只有全量绑定
3. **缺少拖拽排序** — MCP 服务器列表固定顺序，不支持拖拽重排
4. **详情页缺少 Description Tab** — cherry-studio 有 6 个 Tab（settings/description/tools/prompts/resources/logs），yuan 有 4 个（tools/resources/prompts/logs），缺少 Description（展示 README）
5. **缺少 DXT/MCPB 包导入** — cherry-studio 有 McpPackageService 支持包上传，yuan 只有 JSON 导入
6. **Skills SKILL.md 系统与 MCP 系统未打通** — 现有 SKILL.md 提示词注入模式与 MCP 工具执行模式无 UI 层面的整合

### 目标

在现有高完成度基础上，对剩余差距进行精准补齐，实现 Skills + MCP 的完整统一管理体验。

## 二、用户故事

### US-1: 统一管理体验

```
作为 AI 助手用户
我想要 在同一个页面中管理 Skills 和 MCP 服务器
以便 获得统一的管理体验
```

### US-2: 精细 MCP 控制

```
作为 AI 高级用户
我想要 为每个子智能体选择不同的 MCP 模式
以便 控制哪些 MCP 服务器对特定 Agent 可见
```

### US-3: 拖拽排序

```
作为 MCP 管理员
我想要 拖拽排序 MCP 服务器
以便 按个人偏好组织服务器列表
```

## 三、需求优先级

| 优先级 | 内容 | 说明 |
|--------|------|------|
| P1 | SkillManager + McpManager UI 整合 | 统一管理入口 |
| P1 | Agent-MCP 模式选择 | auto/manual/disabled |
| P2 | 拖拽排序 | 提升管理体验 |
| P2 | Description Tab | 展示 MCP 服务器 README |
| P3 | DXT/MCPB 包导入 | 高级包管理 |