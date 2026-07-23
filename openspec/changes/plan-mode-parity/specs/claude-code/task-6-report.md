# Task 6: Claude Agent SDK 运行时核心 — 报告

## 实现内容

创建了 6 个文件，构建了 Claude Agent SDK 运行时核心：

### 6.1 settingsBuilder.ts
- `buildClaudeCodeSessionSettings()` — 主入口，整合 cwd、环境变量、MCP 服务器、工具权限、系统提示词
- `resolveClaudeExecutablePath()` — 平台感知的二进制路径解析（当前返回 undefined，由 SDK 自动选择）
- `buildMcpServers()` — 遍历 Agent 的 MCP 配置列表，创建 SDK 内联 MCP 服务器（支持 inMemory/builtinId、stdio、SSE 传输）
- `buildToolPermissions()` — 构建 canUseTool 回调
- `buildSystemPrompt()` — 构建 Plan 模式系统提示词
- `deriveRouteFacts()` — 决定 direct/gateway/external-cli 路由（当前默认 direct）
- `resolveApiGatewayRuntime()` — 确保网关运行中（当前占位实现）

### 6.2 queryOptions.ts
- `createClaudeCodeQueryOptions()` — 工厂函数，将内部字段转换为 SDK Options 格式
- 设置 `cwd`、`env`、`model`、`permissionMode`、`canUseTool`、`mcpServers` 等
- `cleanupSession()` — 清理会话资源

### 6.3 ClaudeCodeRuntimeDriver.ts
- 核心运行时驱动类，管理连接生命周期
- `connect()` — 调用 SDK `query()` 创建异步迭代器
- `runQueryLoop()` — 异步迭代 `query()` 结果，通过 `ClaudeCodeStreamAdapter` 分发
- `disconnect()` — 清理资源，断开连接，中止挂起的审批
- `reconcile()` — 热更新权限模式（通过 `Query.setPermissionMode()`）
- `warmQuery()` — 预热查询机制

### 6.4 ClaudeCodeStreamAdapter.ts
- 将 SDK 流消息（SDKMessage）转换为 UIMessageChunk 格式
- 处理：assistant 消息（text/thinking/tool_use 块）、stream_event（content_block_start/delta/stop）、result 消息、status 消息
- `convertSdkStreamToChunks()` — 辅助 async generator 转换

### 6.5 ClaudeCodeAgent.ts
- 对外暴露 `streamChat()` 接口，返回 `{ streamResult, collectResult }`
- 内部组合：settingsBuilder → ClaudeCodeRuntimeDriver → ClaudeCodeStreamAdapter
- 使用 `TransformStream<UIMessageChunk>` 实现流式输出

### 6.6 index.ts
- 重新导出所有公共模块

## 验证结果

运行 `pnpm run typecheck`：
- 我创建的文件中 0 个错误
- 6 个预先存在的错误在其他文件中，与本次更改无关

## 文件变更

| 文件 | 操作 |
|------|------|
| `src/main/utils/aiRuntime/runtimes/claudeCode/settingsBuilder.ts` | 新建 |
| `src/main/utils/aiRuntime/runtimes/claudeCode/queryOptions.ts` | 新建 |
| `src/main/utils/aiRuntime/runtimes/claudeCode/ClaudeCodeRuntimeDriver.ts` | 新建 |
| `src/main/utils/aiRuntime/runtimes/claudeCode/ClaudeCodeStreamAdapter.ts` | 新建 |
| `src/main/utils/aiRuntime/runtimes/claudeCode/ClaudeCodeAgent.ts` | 新建 |
| `src/main/utils/aiRuntime/runtimes/claudeCode/index.ts` | 新建 |

## 自审发现

1. **SDK API 适配**：SDK 的 `query()` 函数（非 class-based Agent）接受 `Options` 类型参数，包含 `canUseTool`、`mcpServers`、`permissionMode` 等字段。`Options.systemPrompt` 支持 `string | string[] | { type: 'preset'; preset: 'claude_code' }` 联合类型，已正确处理。
2. **MCP 桥接**：`createSdkMcpServerInstance` 创建 `McpServer` 实例，通过 `McpSdkServerConfigWithInstance`（`{ type: 'sdk', name, instance }`）传递给 SDK 的 `mcpServers` 选项。
3. **权限控制**：`createCanUseToolCallback` 适配 SDK 的 `CanUseTool` 类型签名，使用 `ToolPolicySnapshot` 进行策略决策。
4. **流式事件**：`SDKPartialAssistantMessage` 的 `event` 字段包含 `BetaRawMessageStreamEvent` 类型，已按 `content_block_start/delta/stop`、`message_delta` 等事件类型正确映射。
5. **ClaudeCodeRuntimeDriver 使用 `require`**：`disconnect()` 方法中使用了 `require('./ToolApprovalRegistry')`，这是为了在运行时加载模块，避免循环依赖。后续可优化为依赖注入。

## 问题与关注点

- 无严重问题。所有 `as unknown as` 类型断言针对 SDK 外部类型，是合理的边界适配。
- Claude Code SDK 的 `query()` 需要 `prompt` 参数作为首次用户输入，`systemPrompt` 通过 `Options` 传入。当前 `buildPrompt()` 方法从 `Options.systemPrompt` 提取字符串。