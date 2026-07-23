## 1. 依赖安装

- [ ] 1.1 安装 Claude Agent SDK 依赖（主包 + 8 平台可选二进制）
  - `@anthropic-ai/claude-agent-sdk@0.3.215`（dependencies）
  - `@anthropic-ai/claude-agent-sdk-darwin-arm64@0.3.215`（optionalDependencies）
  - `@anthropic-ai/claude-agent-sdk-darwin-x64@0.3.215`
  - `@anthropic-ai/claude-agent-sdk-linux-arm64@0.3.215`
  - `@anthropic-ai/claude-agent-sdk-linux-arm64-musl@0.3.215`
  - `@anthropic-ai/claude-agent-sdk-linux-x64@0.3.215`
  - `@anthropic-ai/claude-agent-sdk-linux-x64-musl@0.3.215`
  - `@anthropic-ai/claude-agent-sdk-win32-arm64@0.3.215`
  - `@anthropic-ai/claude-agent-sdk-win32-x64@0.3.215`
  - `@anthropic-ai/sdk@^0.81.0`
- [ ] 1.2 安装 `elysia@^1.4.28` + `@elysia/bearer@^1.4.4` + `@elysia/cors@^1.4.2` + `@elysia/node@^1.4.6`
- [ ] 1.3 验证原生二进制可加载 + 类型检查通过

## 2. ApiGateway 协议网关 — 适配器层（直接复制 cherry-studio）

- [ ] 2.1 创建 `src/main/features/apiGateway/adapters/interfaces.ts`
  - IMessageConverter / IStreamAdapter / ISseFormatter 接口定义
- [ ] 2.2 创建 `src/main/features/apiGateway/adapters/converters/`
  - AnthropicMessageConverter、OpenAiMessageConverter、OpenAiResponsesMessageConverter、GeminiMessageConverter
- [ ] 2.3 创建 `src/main/features/apiGateway/adapters/stream/`
  - AiSdkToAnthropicSse、AiSdkToOpenAiSse、AiSdkToOpenAiResponsesSse、AiSdkToGeminiSse
- [ ] 2.4 创建 `src/main/features/apiGateway/adapters/formatters/`
  - AnthropicSseFormatter、OpenAiSseFormatter、OpenAiResponsesSseFormatter、GeminiSseFormatter
- [ ] 2.5 创建 `src/main/features/apiGateway/adapters/factory/`
  - MessageConverterFactory、StreamAdapterFactory

## 3. ApiGateway 协议网关 — 服务器层（Elysia）

- [ ] 3.1 创建 `src/main/features/apiGateway/errors.ts`
  - 多方言错误处理（anthropic/openai/google/rest）
- [ ] 3.2 创建 `src/main/features/apiGateway/middleware/auth.ts`
  - authorizeApiRequest（x-api-key | Bearer, timing-safe 比较）
- [ ] 3.3 创建 `src/main/features/apiGateway/routes/messages.ts`
  - POST /v1/messages, POST /v1/messages/count_tokens
- [ ] 3.4 创建 `src/main/features/apiGateway/routes/chat.ts`
  - POST /v1/chat/completions
- [ ] 3.5 创建 `src/main/features/apiGateway/routes/responses.ts`
  - POST /v1/responses
- [ ] 3.6 创建 `src/main/features/apiGateway/routes/models.ts`
  - GET /v1/models
- [ ] 3.7 创建 `src/main/features/apiGateway/routes/schemas.ts`
  - Zod body 校验 schema
- [ ] 3.8 创建 `src/main/features/apiGateway/proxyStream.ts`
  - processMessage()：核心请求→流→响应引擎
  - 输入转换 → 调用 SystemAiAgent.streamChat → 输出方言适配
- [ ] 3.9 创建 `src/main/features/apiGateway/app.ts`
  - buildApp()：组装路由、CORS、错误处理
- [ ] 3.10 创建 `src/main/features/apiGateway/server.ts`
  - ApiGateway 类：Elysia HTTP 服务器 listen/stop
- [ ] 3.11 创建 `src/main/features/apiGateway/ApiGatewayService.ts`
  - 生命周期管理：按需启停，关联 Agent 配置
- [ ] 3.12 创建 `src/main/features/apiGateway/utils/models.ts`
  - getModels(), resolveGatewayModelAddress()

## 4. 内置工具桥接 — cherry-tools 内置 MCP 服务器

- [ ] 4.1 创建 `src/main/utils/aiRuntime/runtimes/claudeCode/createSdkMcpServerInstance.ts`
  - 实现 ListTools、CallTool、ListResources、ReadResource 处理器
  - 将 McpClientRuntime 管理的 MCP 服务器包装为 SDK in-process 服务器
  - 缓存优先策略，订阅缓存更新事件
- [ ] 4.2 创建 cherry-tools 内置 MCP 服务器：汇总现有内置工具（FileReadTool、BashTool 等）注册为 SDK 可识别的工具

## 5. 工具权限桥接层

- [ ] 5.1 创建 `src/main/utils/aiRuntime/runtimes/claudeCode/ToolApprovalRegistry.ts`
  - 新建（claudeCode 专用）管理待审批工具调用，适配 SDK 的 canUseTool 回调
  - register() / dispatch() / abort() / clear() 方法
  - 绑定 AbortSignal，支持超时取消
  - 注意：与 core/tools/ToolApprovalRegistry（Vercel AI SDK 用）并行存在，两者职责不同
- [ ] 5.2 创建 `src/main/utils/aiRuntime/runtimes/claudeCode/agentTools.ts`
  - 创建 ToolPolicySnapshot 适配 SDK 的 canUseTool 回调
  - 实现 canUseTool(toolName, input) → PermissionResult
  - 实现 disabledToolHook、workspacePathHook、dependencyIsolationHook 三个 PreToolUse hooks

## 6. Claude Agent SDK 运行时核心

- [ ] 6.1 创建 `src/main/utils/aiRuntime/runtimes/claudeCode/settingsBuilder.ts`
  - buildClaudeCodeSessionSettings() 主入口：cwd、环境变量、网关地址、MCP 服务器、工具权限、system prompt
  - resolveClaudeExecutablePath()：根据 process.platform + process.arch 自动选择对应平台二进制，Linux 优先尝试 musl 变体
  - buildMcpServers()：遍历 Agent 的 MCP 列表，调用 createSdkMcpServerInstance() 创建 SDK 内联服务器
  - buildToolPermissions()：构建 canUseTool 回调 + hooks + disallowedTools
  - buildSystemPrompt()：构建 system prompt（含 Plan 模式指令）
  - deriveRouteFacts()：根据模型提供者协议决定 direct/gateway/external-cli 路由
  - resolveApiGatewayRuntime()：确保网关运行中
- [ ] 6.2 创建 `src/main/utils/aiRuntime/runtimes/claudeCode/queryOptions.ts`
  - createClaudeCodeQueryOptions()：剥离内部字段，构建纯 SDK Options
- [ ] 6.3 创建 `src/main/utils/aiRuntime/runtimes/claudeCode/ClaudeCodeRuntimeDriver.ts`
  - 核心运行时，驱动 SDK query() 异步迭代器
  - 管理连接生命周期：connect() / runQueryLoop() / disconnect()
  - 实现 reconcile() 热更新权限模式和策略
  - 预热查询机制（warmQuery）
- [ ] 6.4 创建 `src/main/utils/aiRuntime/runtimes/claudeCode/ClaudeCodeStreamAdapter.ts`
  - 将 SDK 流消息转换为 UIMessageChunk 格式
  - 处理事件：text-delta、tool-call、tool-result、plan、error
- [ ] 6.5 创建 `src/main/utils/aiRuntime/runtimes/claudeCode/ClaudeCodeAgent.ts`
  - 对外暴露 streamChat() 接口，适配 SystemAiAgent 调用约定
  - 内部组合：settingsBuilder → ClaudeCodeRuntimeDriver → ClaudeCodeStreamAdapter
- [ ] 6.6 创建 `src/main/utils/aiRuntime/runtimes/claudeCode/index.ts`
  - 重新导出所有公共模块

## 7. SystemAiAgent 策略路由

- [ ] 7.1 修改 `src/main/utils/aiRuntime/agents/SystemAiAgent.ts`
  - 注入 Claude Code Runtime 实例
  - streamChat() 入口处根据 permissionMode 分流：
    - 'plan' → 调用 ClaudeCodeAgent.streamChat()
    - 'default' → 调用现有 AiRuntimeCore.streamChat()
  - 透传 runtimeConfig 参数（含 permissionMode）

## 8. 默认所有 Agent 启用 Plan 模式

- [ ] 8.1 修改 `src/main/utils/aiRuntime/core/tools/index.ts`：`getPolicySnapshot()` 中默认模式从 `'acceptEdits'` 改为 `'plan'`（第 97 行）
- [ ] 8.2 修改 `src/main/utils/nodeServer/services/agentService.ts`：`AgentConfig` 接口新增 `permissionMode` 字段
- [ ] 8.3 修改 `src/main/data/services/AgentService.ts`：创建 Agent 时默认 `configuration.permissionMode = 'plan'`

## 9. 前端 — 同步 ExitPlanModeTool 渲染器

- [ ] 9.1 创建 `src/renderer/src/components/ai/shared/Messages/components/ToolRenderers/ExitPlanModeToolRenderer.tsx`，使用 Streamdown 渲染 Markdown 计划内容
- [ ] 9.2 在 `toolRendererRegistry.ts` 中注册 `exit_plan_mode` 和 `enter_plan_mode` 渲染器

## 10. 前端 — 添加 enter_plan_mode 到渲染器系统

- [ ] 10.1 在 `toolIconMap.tsx` 中添加 `enter_plan_mode` 图标映射
- [ ] 10.2 在 `getToolActivity.ts` 中添加 `enter_plan_mode` 活动描述

## 11. 前端 — 默认 Agent 表单 Plan 模式

- [ ] 11.1 修改 `src/renderer/src/features/ai/pages/AgentManager/components/AgentFormModal/index.tsx`：新建 Agent 默认 `permissionMode: 'plan'`

## 12. 验证

- [ ] 12.1 运行 `pnpm run typecheck` 检查类型错误
- [ ] 12.2 运行 `npx eslint` 检查 lint 错误
- [ ] 12.3 验证所有新建/修改文件无报错