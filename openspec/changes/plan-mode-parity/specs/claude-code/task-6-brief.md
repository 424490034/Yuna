# Task 6: Claude Agent SDK 运行时核心

## 目标目录

所有文件放入 `src/main/utils/aiRuntime/runtimes/claudeCode/` 下。

## 前置依赖

- Task 1: Claude Agent SDK 包已安装（`@anthropic-ai/claude-agent-sdk@0.3.215` + 8 平台二进制）
- Task 4: MCP 桥接层已创建（`src/main/utils/aiRuntime/mcp-bridge/createSdkMcpServerInstance.ts`）
- Task 5: 工具权限桥接层已创建（`src/main/utils/aiRuntime/runtimes/claudeCode/ToolApprovalRegistry.ts`、`agentTools.ts`）

## 文件清单

### 6.1 settingsBuilder.ts
- `buildClaudeCodeSessionSettings()` 主入口
- 构建 Claude Agent SDK 的 session settings 对象
- 内容包括：
  - cwd：当前工作目录
  - 环境变量：根据模型路由（direct/gateway）设置 ANTHROPIC_BASE_URL、ANTHROPIC_API_KEY、ANTHROPIC_MODEL 等
  - MCP 服务器：遍历 Agent 的 MCP 列表，调用 `createSdkMcpServerInstance()` 创建 SDK 内联服务器
  - 工具权限：调用 `buildToolPolicy()` 和 `createCanUseToolCallback()` 创建 canUseTool 回调
  - system prompt：构建 Plan 模式指令
- `resolveClaudeExecutablePath()`：根据 process.platform + process.arch 自动选择对应平台二进制
- `buildMcpServers()`：遍历 Agent 的 MCP 列表，调用 createSdkMcpServerInstance()
- `buildToolPermissions()`：构建 canUseTool 回调 + hooks + disallowedTools
- `buildSystemPrompt()`：构建 system prompt（含 Plan 模式指令）
- `deriveRouteFacts()`：根据模型提供者协议决定 direct/gateway/external-cli 路由
- `resolveApiGatewayRuntime()`：确保网关运行中

### 6.2 queryOptions.ts
- `createClaudeCodeQueryOptions()` 工厂函数
- 剥离内部字段，构建纯 SDK Options
- 设置 `provider`、`model`、`systemPrompt`、`maxTokens`、`toolChoice`、`temperature` 等
- 设置 `onUpdate` 回调处理流式事件

### 6.3 ClaudeCodeRuntimeDriver.ts
- 核心运行时，驱动 SDK `query()` 异步迭代器
- 管理连接生命周期：`connect()` / `runQueryLoop()` / `disconnect()`
- `connect()`：调用 Agent.create() 或 SDK 的 createSession()
- `runQueryLoop()`：异步迭代 query() 结果，调用 onUpdate 回调
- `disconnect()`：清理资源，断开连接
- 实现 `reconcile()` 热更新权限模式和策略
- 预热查询机制（warmQuery）

### 6.4 ClaudeCodeStreamAdapter.ts
- 将 SDK 流消息转换为 UIMessageChunk 格式
- 处理事件：text-delta、tool-call、tool-result、plan、error
- 适配 `ai` 包的 UIMessageChunk 类型

### 6.5 ClaudeCodeAgent.ts
- 对外暴露 `streamChat()` 接口，适配 SystemAiAgent 调用约定
- 内部组合：settingsBuilder → ClaudeCodeRuntimeDriver → ClaudeCodeStreamAdapter
- `streamChat()` 方法接收 `{ messages, model, options }` 参数
- 返回 `AsyncIterable<UIMessageChunk>` 或 `ReadableStream`

### 6.6 index.ts
- 重新导出所有公共模块

## Claude Agent SDK 使用参考

SDK 的典型用法：

```typescript
import { Agent } from '@anthropic-ai/claude-agent-sdk'

const agent = new Agent({
  sessionSettings: {
    cwd: '/path/to/workspace',
    env: { ANTHROPIC_API_KEY: '...', ANTHROPIC_MODEL: '...' },
    mcpServers: { /* inline MCP servers */ },
    tools: { canUseTool: async (toolName, input) => ({ allowed: true }) }
  }
})

// 异步迭代
for await (const event of agent.query({ messages: [...] })) {
  // event.type: 'text' | 'text_delta' | 'tool_call' | 'tool_result' | 'error' | 'plan'
  console.log(event)
}
```

## 验证

运行 `pnpm run typecheck` 检查类型错误。