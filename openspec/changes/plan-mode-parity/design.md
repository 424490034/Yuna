## Context

yuan-platform 使用 Vercel AI SDK 作为唯一 AI 运行时，48 个文件直接依赖。cherry-studio 采用双运行时并行架构：AI SDK Runtime（标准对话）+ Claude Code Runtime（Plan 模式等场景），通过 `AgentSessionRuntimeDriver` 接口统一抽象。

Plan 模式需要 Claude Agent SDK 原生支持才能可靠工作。自行实现（提示词模拟 + ToolPolicySnapshot 约束）效果难以保证，因此采用与 cherry-studio 相同的双运行时策略。

Claude Agent SDK 使用 Anthropic Messages API 协议，无法直接调用 OpenAI 协议的三方模型。需要同步 cherry-studio 的 **ApiGatewayService** — 本地 HTTP 协议网关，将 Anthropic/OpenAI/Gemini 协议互转，确保 SDK 能通过任何协议访问模型。

## Goals / Non-Goals

**Goals:**

- 新增 ApiGatewayService 协议网关，Anthropic/OpenAI/Gemini 协议互转
- 新增 Claude Agent SDK 运行时，与现有 Vercel AI SDK 运行时并行
- MCP 工具通过桥接层无缝接入 SDK 运行时
- 工具权限系统通过 `canUseTool` 回调桥接到 SDK
- SystemAiAgent 入口处根据 `permissionMode` 策略路由
- 默认所有 Agent 使用 Plan 模式（`permissionMode: 'plan'`）
- 同步前端 ExitPlanModeTool 渲染器
- planModel/smallModel 兜底复用当前对话模型
- 安装 Claude Agent SDK + Elysia 依赖

**Non-Goals:**

- 不修改现有 Vercel AI SDK 运行时
- 不涉及渠道场景的 Plan 模式限制（后续迭代）
- 不修改前端传输层消息类型
- 技能系统（SkillService）本次不实现，后续单独变更

## Decisions

### D1: 双运行时并行架构

**方案**：新增 Claude Agent SDK 运行时，与现有 Vercel AI SDK 运行时并行存在

```
SystemAiAgent.streamChat()
  ├── permissionMode === 'plan' → ClaudeAgentRuntime
  │   ├── ApiGateway 协议路由（非 Anthropic 协议时）
  │   │   ├── 启动本地 Elysia HTTP 服务器
  │   │   ├── 设置 ANTHROPIC_BASE_URL = http://127.0.0.1:{port}
  │   │   └── 网关负责协议转换
  │   ├── ClaudeCodeAgent.streamChat()
  │   │   ├── settingsBuilder → SDK Options
  │   │   ├── createSdkMcpServerInstance → SDK 内联 MCP 服务器
  │   │   ├── ClaudeCodeRuntimeDriver → SDK query() 循环
  │   │   └── ClaudeCodeStreamAdapter → 统一流事件
  └── permissionMode === 'default' → VercelAiRuntime
      ├── AiRuntimeCore.streamChat
      ├── toolAdapter → ToolSet
      └── chatStreamAdapter → 统一流事件
```

**理由**：与 cherry-studio 架构一致，两者互不干扰

### D2: 运行时切换点

**方案**：仅在 `SystemAiAgent.streamChat` 入口处做策略路由

```typescript
streamChat(systemPrompt, userMessage, tools, signal, ..., runtimeConfig) {
  if (runtimeConfig?.permissionMode === 'plan') {
    return this.claudeRuntime.streamChat({ ... })
  }
  return this.core.streamChat({ ... })
}
```

**理由**：单一入口，清晰可控。所有 Agent（Edge/Wallpaper/Desktop 等）都通过 SystemAiAgent 调用，自动继承切换逻辑

### D3: ApiGatewayService 文件结构

**方案**：新建 `src/main/features/apiGateway/` 目录，从 cherry-studio 复制适配器层 + 用 Elysia 重写服务器层

```
src/main/features/apiGateway/
├── ApiGatewayService.ts       # 生命周期管理，按需启停
├── server.ts                  # Elysia HTTP 服务器（listen/stop）
├── app.ts                     # buildApp()：组装路由、CORS、错误处理
├── proxyStream.ts             # processMessage()：核心请求→流→响应引擎
├── errors.ts                  # 多方言错误处理
├── reasoningCache.ts          # 推理签名缓存
├── middleware/
│   └── auth.ts                # authorizeApiRequest（x-api-key | Bearer, timing-safe）
├── routes/
│   ├── messages.ts            # POST /v1/messages, POST /v1/messages/count_tokens
│   ├── chat.ts                # POST /v1/chat/completions
│   ├── responses.ts           # POST /v1/responses
│   ├── models.ts              # GET /v1/models
│   └── schemas.ts             # Zod body 校验
├── adapters/
│   ├── interfaces.ts          # IMessageConverter / IStreamAdapter / ISseFormatter
│   ├── converters/            # 输入方言 → AI SDK UIMessage[] + tools + options
│   ├── stream/                # UIMessageChunk → 输出方言事件
│   ├── formatters/            # 输出事件 → SSE 字符串
│   └── factory/               # MessageConverterFactory, StreamAdapterFactory
└── utils/
    └── models.ts              # getModels(), resolveGatewayModelAddress()
```

**理由**：适配器层是纯数据转换，可直接复制；HTTP 服务器层用 Elysia 与 cherry-studio 保持一致

### D4: Claude Agent SDK 运行时文件结构

**方案**：新建 `src/main/utils/aiRuntime/runtimes/claudeCode/` 目录，存放以下文件：

```
src/main/utils/aiRuntime/runtimes/claudeCode/
├── index.ts                       # 重新导出
├── ClaudeCodeAgent.ts             # 对外 streamChat 接口
├── ClaudeCodeRuntimeDriver.ts     # 核心运行时，驱动 SDK query 循环
├── ClaudeCodeStreamAdapter.ts     # SDK 事件 → 统一流格式
├── settingsBuilder.ts             # Agent 配置 → SDK settings（含网关地址）
├── queryOptions.ts                # 剥离内部字段，构建纯 SDK Options
├── ToolApprovalRegistry.ts        # 新建（claudeCode 专用）待审批工具调用管理
├── createSdkMcpServerInstance.ts  # MCP 桥接工厂
└── agentTools.ts                  # ToolPolicySnapshot 适配 canUseTool
```

### D5: MCP 桥接方案

**方案**：通过 `createSdkMcpServerInstance.ts` 将现有 `McpClientRuntime` 管理的 MCP 服务器包装为 `@modelcontextprotocol/sdk` 的 in-process 服务器

```
yuan-platform MCP 系统           桥接层                         Claude Agent SDK
┌────────────────────┐     ┌──────────────────────┐        ┌──────────────────┐
│ McpClientRuntime   │────→│ createSdkMcpServer   │───────→│ SDK 原生 MCP     │
│ (已有)             │     │ Instance.ts          │         │ 支持             │
│                    │     │                      │         │                  │
│ - tools/list       │────→│ ListTools 处理器     │───────→│ tools/list       │
│ - tools/call       │────→│ CallTool 处理器      │───────→│ tools/call       │
│ - resources/list   │────→│ ListResources 处理器 │───────→│ resources/list   │
│ - resources/read   │────→│ ReadResource 处理器  │───────→│ resources/read   │
└────────────────────┘     └──────────────────────┘        └──────────────────┘
```

同时注入 3 个内置 MCP 服务器：

- `cherry-tools`：汇总内置工具（FileReadTool、BashTool 等），通过 `McpServer` 注册
- `agent-memory`：工作区记忆（暂不实现，保留占位）
- `assistant`：Assistant 助手（暂不实现，保留占位）

**理由**：cherry-studio 已验证此桥梁模式，McpClientRuntime 可直接复用

### D6: 工具权限桥接方案

**方案**：`ToolPolicySnapshot` 的权限决策逻辑适配到 SDK 的 `canUseTool` 回调 + `PreToolUse` hooks

```
SDK 工具调用请求
     │
     ▼
canUseTool(toolName, input)
     │
     ├── 1. 获取 ToolPolicySnapshot（实时策略快照）
     │
     ├── 2. snapshot.resolve(toolName, input)
     │     ├── 'auto' → 允许执行
     │     └── 'prompt' → 需要审批
     │           ├── 生成 approvalId
     │           ├── 注册到 ToolApprovalRegistry（claudeCode 专用实例）
     │           ├── 发送审批请求到渲染进程
     │           └── 等待用户决策
     │
     └── 3. PreToolUse hooks（安全层）
           ├── disabledToolHook → 检查工具是否禁用
           ├── workspacePathHook → 检查文件路径是否越界
           └── dependencyIsolationHook → 阻止全局依赖安装
```

**说明**：claudeCode 的 `ToolApprovalRegistry` 是新建文件，与 `core/tools/ToolApprovalRegistry`（Vercel AI SDK 用）并行存在，两者职责不同但互不冲突

**PreToolUse hooks 清单**：

| Hook | 作用 |
|------|------|
| `disabledToolHook` | 检查工具是否被禁用 |
| `workspacePathHook` | 检查文件工具路径是否在工作区内 |
| `dependencyIsolationHook` | 阻止全局依赖安装（-g、uv tool install 等） |

### D7: 流事件适配方案

**方案**：`ClaudeCodeStreamAdapter` 将 SDK 的流消息转换为 yuan-platform 的 `UIMessageChunk` 格式

| SDK 事件类型 | 转换为 UI 类型 |
|-------------|---------------|
| `stream_event.content_block_delta.text_delta` | `text-delta` |
| `stream_event.content_block_start.tool_use` | `tool-call` |
| `stream_event.content_block_delta.input_json_delta` | 工具参数增量 |
| `stream_event.content_block_stop` | `tool-result` |
| `assistant` | `plan`（ExitPlanMode 工具调用后） |
| `result` | 流结束 |
| `error` | `error` |

### D8: 默认所有 Agent 启用 Plan 模式

**方案**：修改 4 个位置的默认值：

1. `AgentFormModal/index.tsx`：新建 Agent 默认 `permissionMode: 'plan'`
2. `ToolPolicySnapshot` 初始化：`getPolicySnapshot()` 中 `'acceptEdits'` 改为 `'plan'`（`src/main/utils/aiRuntime/core/tools/index.ts` 第 97 行）
3. `agentService.ts` AgentConfig 接口：新增 `permissionMode` 字段
4. `AgentDataService` 创建 Agent 时默认 `configuration.permissionMode = 'plan'`

**理由**：用户要求所有 Agent 默认 Plan 模式

### D9: planModel/smallModel 兜底复用

**方案**：在 settingsBuilder 中，当 `planModel`/`smallModel` 未配置时，复用当前对话模型映射到 `ANTHROPIC_DEFAULT_SONNET_MODEL`/`ANTHROPIC_DEFAULT_HAIKU_MODEL`

**理由**：用户明确要求兜底复用，后续再定制 UI

### D10: 依赖安装

**方案**：安装以下包：

**Claude Agent SDK（主包 + 8 平台可选二进制）**

| 包 | 类型 | 说明 |
|---|------|------|
| `@anthropic-ai/claude-agent-sdk` | `dependencies` | 主 SDK 包，含跨平台解析逻辑 |
| `@anthropic-ai/claude-agent-sdk-darwin-arm64` | `optionalDependencies` | macOS ARM64 二进制 |
| `@anthropic-ai/claude-agent-sdk-darwin-x64` | `optionalDependencies` | macOS Intel 二进制 |
| `@anthropic-ai/claude-agent-sdk-linux-arm64` | `optionalDependencies` | Linux ARM64 二进制（glibc） |
| `@anthropic-ai/claude-agent-sdk-linux-arm64-musl` | `optionalDependencies` | Linux ARM64 二进制（musl） |
| `@anthropic-ai/claude-agent-sdk-linux-x64` | `optionalDependencies` | Linux x64 二进制（glibc） |
| `@anthropic-ai/claude-agent-sdk-linux-x64-musl` | `optionalDependencies` | Linux x64 二进制（musl） |
| `@anthropic-ai/claude-agent-sdk-win32-arm64` | `optionalDependencies` | Windows ARM64 二进制 |
| `@anthropic-ai/claude-agent-sdk-win32-x64` | `optionalDependencies` | Windows x64 二进制 |
| `@anthropic-ai/sdk` | `dependencies` | Anthropic API 类型定义 |

**ApiGateway（Elysia 框架）**

| 包 | 类型 | 说明 |
|---|------|------|
| `elysia` | `dependencies` | HTTP 框架 |
| `@elysia/bearer` | `dependencies` | Bearer 认证中间件 |
| `@elysia/cors` | `dependencies` | CORS 中间件 |
| `@elysia/node` | `dependencies` | Node.js 适配器 |

**跨平台二进制解析**：在 `settingsBuilder.ts` 中实现 `resolveClaudeExecutablePath()`，根据 `process.platform` + `process.arch` 自动选择对应二进制：

```typescript
function resolveClaudeExecutablePath(): string {
  const extension = isWin ? '.exe' : '';
  const nativePackages = isLinux
    ? [`@anthropic-ai/claude-agent-sdk-linux-${arch}-musl`, `@anthropic-ai/claude-agent-sdk-linux-${arch}`]
    : [`@anthropic-ai/claude-agent-sdk-${process.platform}-${process.arch}`];
  // 遍历查找可用二进制
  for (const packageName of nativePackages) {
    try { return resolve(packageName + '/claude' + extension); } catch { }
  }
  throw new Error(`Claude Code native binary not found for ${process.platform}-${process.arch}`);
}
```

**打包配置**：electron-builder 需添加 `asarUnpack` 规则，确保原生二进制文件在打包后保留在磁盘上而非归档到 asar 中。构建脚本需过滤其他平台包，仅保留目标平台对应的二进制。

### D11: ApiGateway 路由决策

在 `settingsBuilder.ts` 中，根据模型提供者协议决定路由：

```
用户选模型 → UniqueModelId "providerId::modelId"
  → parseUniqueModelId() 解析
  → deriveRouteFacts() 决定路由：

  ├── direct: 模型是 Anthropic 原生协议
  │   ├── 直接设置 ANTHROPIC_MODEL + ANTHROPIC_API_KEY
  │   └── SDK 直连 Anthropic API

  ├── gateway: 非 Anthropic 协议（OpenAI、兼容 API 等）
  │   ├── 启动/确保 ApiGateway 运行
  │   ├── 设置 ANTHROPIC_BASE_URL = http://127.0.0.1:{port}
  │   ├── 设置 ANTHROPIC_API_KEY = 网关密钥
  │   └── SDK 请求 → 网关 → 协议转换 → 实际供应商

  └── external-cli: 用户已登录 Claude Code
      ├── 所有子模型强制回退到主模型
      └── 不注入 API key，使用登录凭据
```

## Risks / Trade-offs

- **[Risk] Claude Agent SDK 原生二进制兼容性**：Windows x64 平台已验证（cherry-studio 已使用），但需确认版本兼容性 → **Mitigation**: 使用与 cherry-studio 相近的版本
- **[Risk] 双运行时维护成本**：两个运行时并行，Bug 修复需要分别处理 → **Mitigation**: 通过 `AgentSessionRuntimeDriver` 接口统一抽象，新增运行时不影响现有运行时
- **[Risk] ApiGateway 协议转换开销**：每个非 Anthropic 协议请求都经过 HTTP 网关 → **Mitigation**: 网关是本地 in-process 服务器，延迟极低
- **[Risk] MCP 桥接性能**：in-process 内存传输有额外开销 → **Mitigation**: 缓存优先策略，减少重复转化
- **[Risk] Elysia 框架适配**：yuan-platform 现有 Express 生态，Elysia 是新引入的依赖 → **Mitigation**: Elysia 是轻量框架（~50KB），仅用于 ApiGateway，不影响现有 Express 路由