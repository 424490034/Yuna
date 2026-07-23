## Why

yuan-platform 目前缺少完整的 Claude Code Plan 模式。现有的 ToolPolicySnapshot 虽已支持 `plan` 权限模式（只读工具自动通过、写操作需审批），但缺少 Claude Agent SDK 原生运行时。自行实现 Plan 模式效果难以保证，应直接复用 cherry-studio 已验证的架构：**双运行时并行** — Vercel AI SDK 运行时保留，新增 Claude Agent SDK 运行时专门处理 Plan 模式。

同时，Claude Agent SDK 使用 Anthropic Messages API 协议，无法直接调用 OpenAI 协议的三方模型。需要同步 cherry-studio 的 **ApiGatewayService** — 本地协议网关，将 Anthropic/OpenAI/Gemini 协议互转，确保 SDK 能通过任何协议访问模型。

## What Changes

### 1. 新增 ApiGatewayService（协议网关，~21 个文件）

跨平台 Native 二进制 + 协议网关，共 21 个文件：

| 模块 | 文件数 | 说明 |
|------|--------|------|
| `adapters/converters/` | ~4 个 | 输入方言 → UIMessage[]（Anthropic/OpenAI/Gemini） |
| `adapters/stream/` | ~4 个 | UIMessageChunk → 输出方言事件 |
| `adapters/formatters/` | ~4 个 | 事件 → SSE 字符串 |
| `adapters/factory/` | ~2 个 | 工厂模式创建适配器 |
| `adapters/interfaces.ts` | 1 个 | 接口定义 |
| `routes/` | ~4 个 | POST /v1/messages, /v1/chat/completions, /v1/responses, GET /v1/models |
| `server.ts` | 1 个 | Elysia HTTP 服务器 |
| `proxyStream.ts` | 1 个 | 核心流引擎 |
| `middleware/auth.ts` | 1 个 | 认证中间件 |
| `errors.ts` | 1 个 | 多方言错误处理 |
| `ApiGatewayService.ts` | 1 个 | 生命周期管理（按需启停） |

### 2. 新增 Claude Agent SDK 运行时（5-8 个新文件）

| 文件 | 职责 |
|------|------|
| `ClaudeCodeRuntimeDriver.ts` | 核心运行时，驱动 SDK query 循环，管理连接生命周期 |
| `ClaudeCodeStreamAdapter.ts` | SDK 事件 → 统一 UI 流格式 |
| `settingsBuilder.ts` | Agent 配置 → SDK settings（含 MCP、工具权限、网关地址） |
| `ClaudeCodeAgent.ts` | 对外暴露 streamChat 接口，适配 SystemAiAgent 调用约定 |
| `queryOptions.ts` | 剥离内部字段，构建纯 SDK Options |
| 运行时选择器 | 在 SystemAiAgent 中注入，根据 permissionMode 分流 |

### 3. MCP 桥接层（1 个新文件）

| 文件 | 职责 |
|------|------|
| `createSdkMcpServerInstance.ts` | 将现有 `McpClientRuntime` 管理的 MCP 服务器包装为 SDK in-process 服务器 |

### 4. 工具权限桥接层（2 个新文件）

| 文件 | 职责 |
|------|------|
| `ToolApprovalRegistry.ts` | 新建（claudeCode 专用）管理待审批工具调用，适配 SDK 的 `canUseTool` 回调 |
| `agentTools.ts` | 创建 `ToolPolicySnapshot` 适配 SDK 的 `canUseTool` 回调 |

### 5. 内置工具桥接

| 修改 | 职责 |
|------|------|
| 注册已有内置工具为 SDK 可识别格式 | 将 FileReadTool、BashTool 等通过 `createSdkMcpServerInstance` 注入为 `cherry-tools` 内置 MCP 服务器 |

### 6. SystemAiAgent 策略路由

入口处根据 `permissionMode` 分流：
- `'plan'`（默认）→ Claude Agent SDK 运行时（通过 ApiGateway 路由到模型）
- `'default'` → 现有 Vercel AI SDK 运行时

### 7. 依赖安装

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

运行时通过 `settingsBuilder.ts` 中的 `resolveClaudeExecutablePath()` 根据 `process.platform` + `process.arch` 自动选择对应二进制，Linux 下优先尝试 musl 变体。

**ApiGateway（Elysia 框架）**

| 包 | 类型 | 说明 |
|---|------|------|
| `elysia` | `dependencies` | HTTP 框架 |
| `@elysia/bearer` | `dependencies` | Bearer 认证中间件 |
| `@elysia/cors` | `dependencies` | CORS 中间件 |
| `@elysia/node` | `dependencies` | Node.js 适配器 |

**打包配置**：electron-builder 需添加 `asarUnpack` 规则，确保原生二进制文件在打包后保留在磁盘上而非归档到 asar 中。构建脚本需过滤其他平台包，仅保留目标平台对应的二进制。

### 8. 默认所有 Agent 启用 Plan 模式

修改 4 个位置的默认值：
- `AgentFormModal/index.tsx`：新建 Agent 默认 `permissionMode: 'plan'`
- `ToolPolicySnapshot` 初始化：`getPolicySnapshot()` 中默认模式从 `'acceptEdits'` 改为 `'plan'`
- `agentService.ts` AgentConfig 接口：新增 `permissionMode` 字段
- `AgentDataService` 创建 Agent 时默认 `configuration.permissionMode = 'plan'`

### 9. 同步前端 ExitPlanModeTool 渲染器

- `ExitPlanModeToolRenderer.tsx`：Streamdown 渲染 Markdown 计划内容
- `toolRendererRegistry.tsx`：注册 exit_plan_mode + enter_plan_mode 渲染器
- `toolIconMap.tsx`：添加 enter_plan_mode 图标
- `getToolActivity.ts`：添加 enter_plan_mode 活动描述

### 10. planModel/smallModel 兜底复用

在 Subagent 配置和 SystemAiAgent 中，当 `planModel`/`smallModel` 未配置时，复用当前对话模型

## Capabilities

### New Capabilities
- `claude-code-runtime`: 完整的 Claude Agent SDK 运行时，包括会话管理、流式适配、MCP 桥接、工具权限桥接、ApiGateway 协议路由
- `plan-mode`: 基于 Claude Agent SDK 原生 Plan 模式支持
- `api-gateway`: 本地协议网关，Anthropic/OpenAI/Gemini 协议互转

### Modified Capabilities
- 无

## Impact

- **新建文件**（~30 个）：ApiGateway 21 个 + ClaudeCode Runtime 9 个 + 前端渲染器 4 个
- **修改文件**（~6 个）：SystemAiAgent（策略路由）、AgentService（默认值）、ToolPolicySnapshot（默认值）、AgentFormModal（默认值）、toolRendererRegistry、toolIconMap、getToolActivity
- **依赖新增**：7 个 npm 包（含原生二进制）
- **零影响**：现有 48 个 Vercel AI SDK 文件无需修改