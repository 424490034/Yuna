# F39 Edge WebView 调试与外部浏览器控制 — 架构设计文档

## 文档信息

| 属性 | 值 |
|------|-----|
| 文档版本 | v2.2（纯 MCP + 双注册 + 定制化配置 + page_analyze_load） |
| 创建日期 | 2026-06-22 |
| 状态 | 草案 |
| 关联文档 | F7-架构设计文档 / F8-架构设计文档 / F9-架构设计文档 / 上级: 02-架构设计文档 |

## 一、整体架构

### 1.1 纯 MCP 方案总览（双注册路径）

本方案采用**纯 MCP 架构**：共享 CDP 核心作为唯一业务逻辑层，通过内置 MCP Server 暴露 8 个调试工具。Edge AI Agent 通过**双注册路径**获取这些工具：

- **路径 A（Edge Agent dispatch 直调）**：通过 `registerExtraEdgeTool()` 注册为 `AnyAgentTool`（不含 `mcp__` 前缀，工具名直接为 `page_list_network_requests` 等），携带 `_serverId: 'builtin.edge-devtools'` 标识。`execute()` 委托 `McpClientRuntime.callTool()` 执行。该路径使 Edge 自循环 dispatch 能识别工具来源并自动注入 `tabId`。
- **路径 B（MCP 协议/OpenClaw）**：通过标准 `McpToolAdapter` 注册到 `ToolRegistry`（工具名为 `mcp__edge-devtools__page_list_network_requests`），供 OpenClaw 等其他 MCP 客户端使用。

```
                         Edge AI Agent (模型)
                         observe→think→act 自循环
                              │
                              ▼
                     TOOL_DISPATCH (工具路由)
                     ├── page_click / page_type ... (已有 F7/F8 工具)
                     ├── page_list_network_requests (路径A: AnyAgentTool)
                     ├── page_evaluate (路径A: AnyAgentTool)
                     └── lighthouse_audit (MCP 工具, 来自 chrome-devtools-mcp)
                              │
                ┌─────────────┴─────────────┐
                │                           │
                ▼                           ▼
   ┌──────────────────────┐   ┌──────────────────────────┐
   │ IPC → EdgeWebView    │   │ AnyAgentTool.execute()   │
   │ (页面操作，已有)       │   │ _serverId:               │
   │                      │   │  'builtin.edge-devtools'  │
   └──────────────────────┘   │ → McpClientRuntime       │
                              │   .callTool()            │
                              └───────────┬──────────────┘
                                          │ inMemory
                                          ▼
                              ┌──────────────────────┐
                              │ edgeDevtools MCP      │
                              │ Server (inMemory)     │
                              │ tool handler 调用     │
                              │ devtoolsOperations.*  │
                              └───────────┬──────────┘
                                          │
                                          ▼
                              ┌──────────────────────┐
                              │ devtools/ 共享 CDP 核心│
                              │ WebviewDevtoolsRegistry│
                              │ ↓                      │
                              │ webContents.debugger   │
                              │ ↓                      │
                              │ Edge WebView           │
                              └──────────────────────┘
```

### 1.2 与既有体系的关系

| 子系统 | 关系 |
|--------|------|
| **F7/F8 页面操作**（`page_click`/`page_type`/`page_screenshot`） | 不变，仍走 EdgeIpcBridge IPC。F39 不碰。 |
| **F9 CDP 页面增强**（`--remote-debugging-port` WebSocket） | 技术路线不同。F9 走 WebSocket CDP，F39 走 `webContents.debugger`。互补关系。 |
| **F16 内置 MCP 体系** | F39 的 MCP Server 作为 builtin 注册，复用已有注册/生命周期管理 |
| **F38 子智能体系统** | 子智能体可调用 F39 的调试工具（通过 MCP 路径） |

## 二、目标目录结构

```
src/main/utils/aiRuntime/agents/edge/
├── devtools/                                  🆕 共享 CDP 核心（唯一维护代码）
│   ├── types.ts                               🆕 NetworkRequestRecord / ConsoleMessage 等
│   ├── cdpClient.ts                           🆕 cdpSend/wc.debugger 封装
│   ├── eventBuffers.ts                        🆕 每 tab 环形缓冲
│   ├── WebviewDevtoolsRegistry.ts             🆕 注册表 + debugger attach/detach
│   └── devtoolsOperations.ts                  🆕 高层操作（MCP Server 唯一调用者）
│
├── edgeIpc/
│   ├── edgeIpcTypes.ts                        (修改) RegisterSessionParams 增 webContentsId
│   └── edgeIpcControlHandler.ts               (修改) 注册/注销时联动 WebviewDevtoolsRegistry
│
├── edgeIpcBridge.ts                           (修改) getWebviewContents 方法
└── edgeTools.ts                               (修改) 新增 registerEdgeDevtoolsTools()

src/main/utils/aiRuntime/edgeAI/
└── edgePageAgent.ts                           (修改) initDispatch 检测 _serverId 注入 tabId

src/main/utils/aiRuntime/mcp/
├── McpToolAdapter.ts                         (修改) 注册到 ToolRegistry 后桥接注册到 toolAdapter
├── builtins/
│   ├── edgeDevtools/                         🆕 MCP Server（MCP 协议暴露层）
│   │   └── index.ts                          🆕 createEdgeDevtoolsServer()
├── defaults.ts                                (修改) 加 BUILTIN_SERVER_DEFS 条目
├── seed.ts                                    (修改) 加 BUILTIN_SEED 条目
├── types.ts                                   (修改) BuiltinId 联合追加 'builtin.edge-devtools'
└── builtinSettings.ts                         (修改) 新增 EdgeDevtoolsSettings + API

src/main/ai/tools/_shared/
└── toolTypes.ts                               (修改) AnyAgentTool 增加 _serverId 可选字段

src/renderer/src/features/edge/
├── components/EdgeWebView/index.tsx           (修改) 暴露 getWebContentsId
└── components/AiSidebar/hooks/
    └── useEdgePageActionIpc.ts                (修改) 注册/导航时上报 webContentsId

src/renderer/src/features/ai/pages/McpManager/components/
└── BuiltinSettingsModal.tsx                   (修改) 新增 Edge 调试配置表单区
```

### 2.1 相比 v1.0（双层方案）减少的文件

删除整个 `pageActionTools/devtools/` 目录（8 个文件）。**不再需要** `edgePageAgent.ts` 中的 `listTools()` 自动合并逻辑——改为通过 `registerExtraEdgeTool()` 直接注册带 `_serverId` 的 `AnyAgentTool`。

| 删除的文件 | 原因 |
|-----------|------|
| `devtoolsDevtoolsSchemas.ts` | 不需要，MCP Server 用 zod schema |
| `pageListNetworkRequestsTool.ts` | 不再需要原生 TypeBox 工具 |
| `pageGetNetworkRequestTool.ts` | 同上 |
| `pageListConsoleMessagesTool.ts` | 同上 |
| `pageEvaluateTool.ts` | 同上 |
| `pageGetPerformanceMetricsTool.ts` | 同上 |
| `pageEmulateDeviceTool.ts` | 同上 |
| `pageQuerySelectorTool.ts` | 同上 |
| `edgePageTools.ts` 修改 | 不 spread devtools 工具 |

## 三、核心组件设计

### 3.1 WebviewDevtoolsRegistry — WebView CDP 注册表

```typescript
/**
 * WebviewDevtoolsRegistry（主进程单例）
 *
 * 职责：
 * 1. 维护 conversationId → WebContents 的映射
 * 2. attach/detach webContents.debugger
 * 3. CDP 事件路由（Network/Runtime/Log/Performance 事件 → eventBuffers）
 * 4. 跨进程导航重 attach
 * 5. 生命周期自动清理（webContents destroyed 自动 detach）
 *
 * 本模块独立于 MCP 协议，MCP Server 和未来可能的其他消费者共用它。
 */
class WebviewDevtoolsRegistry {
  private static instance: WebviewDevtoolsRegistry;
  static getInstance(): WebviewDevtoolsRegistry;

  private entries: Map<string, DevtoolsEntry>;

  /**
   * 注册 webview WebContents
   * - webContents.fromId(wcId) 获取 WebContents
   * - wc.debugger.attach()
   * - 依次 enable: Network/Runtime/Log/Performance
   * - 注册事件转发到 eventBuffers
   * - wc.on('destroyed') → 自动 detach
   */
  register(conversationId: string, webContentsId: number): void;

  /** 获取指定会话的 WebContents（undefined 表示不可用） */
  get(conversationId: string): WebContents | undefined;

  /** 卸载指定会话 */
  detach(conversationId: string): void;

  /** 检查是否已注册 */
  has(conversationId: string): boolean;

  /** 所有已注册会话 ID */
  getRegisteredSessions(): string[];

  /** 检查 debugger 是否已 attach */
  isAttached(conversationId: string): boolean;
}

interface DevtoolsEntry {
  webContents: WebContents;
  attached: boolean;
  wcDestroyedHandler: () => void;
}
```

### 3.2 cdpClient — CDP 命令封装

```typescript
/**
 * CDP 命令发送器
 * 封装 webContents.debugger.sendCommand，统一错误处理
 */

/** 发送 CDP 命令 */
export function cdpSend<T>(
  wc: WebContents,
  method: string,
  params?: Record<string, unknown>,
): Promise<T>;

/** 订阅 CDP 事件 */
export function cdpOn(
  wc: WebContents,
  method: string,
  callback: (params: unknown) => void,
): void;
```

### 3.3 eventBuffers — 事件缓冲

```typescript
/**
 * 每 tab 事件缓冲（环形缓冲，按 conversationId 隔离）
 *
 * CDP 事件 → 路由 → eventBuffers：
 * Network.requestWillBeSent     → 创建请求记录
 * Network.responseReceived      → 填充响应头/状态码
 * Network.loadingFinished       → 标记完成，填耗时
 * Network.loadingFailed         → 标记失败
 * Runtime.consoleAPICalled      → 添加控制台消息
 * Log.entryAdded                → 添加浏览器日志
 */

// 网络请求记录
interface NetworkRequestRecord {
  requestId: string;
  url: string;
  method: string;
  statusCode?: number;
  statusText?: string;
  requestHeaders?: Record<string, string>;
  responseHeaders?: Record<string, string>;   // 默认脱敏
  resourceType?: string;
  mimeType?: string;
  timing?: { startTime: number; dnsEnd?: number; connectEnd?: number; ... };
  duration?: number;
  responseBody?: string;
  failed?: boolean;
  errorText?: string;
  timestamp: number;
}

// 控制台消息记录
interface ConsoleMessage {
  level: 'log' | 'info' | 'warn' | 'error' | 'debug';
  text: string;
  source: 'console-api' | 'exception' | 'network' | 'security' | 'other';
  stackTrace?: string;
  timestamp: number;
  line?: number;
  column?: number;
  url?: string;
}

export class EventBuffers {
  /** 添加/更新网络请求记录（按 requestId 聚合各阶段事件） */
  upsertNetwork(cid: string, record: Partial<NetworkRequestRecord>): void;

  /** 获取网络请求列表（支持过滤） */
  listNetwork(cid: string, filter?: NetworkFilter): NetworkRequestRecord[];

  /** 获取单条网络请求详情 */
  getNetwork(cid: string, requestId: string): NetworkRequestRecord | undefined;

  /** 添加控制台消息 */
  addConsole(cid: string, msg: ConsoleMessage): void;

  /** 获取控制台消息列表 */
  listConsole(cid: string, filter?: ConsoleFilter): ConsoleMessage[];

  /** 清空指定会话缓冲 */
  clear(cid: string): void;
}
```

**敏感头脱敏**：`Authorization`/`Cookie`/`Set-Cookie` 的值默认替换为 `[REDACTED]`。`includeSensitive: true` 参数显式开启。

### 3.4 devtoolsOperations — 高层操作（唯一业务逻辑层）

```typescript
/**
 * DevTools 高层操作
 *
 * 唯一的业务逻辑层。MCP Server 是唯一调用者。
 * 所有操作签名显式接受 conversationId（不依赖全局上下文）。
 */

export async function listNetworkRequests(
  conversationId: string,
  options?: {
    urlFilter?: string;
    methodFilter?: string;
    statusFilter?: number;
    resourceType?: string;
    includeSensitive?: boolean;
    limit?: number;
  },
): Promise<{ requests: NetworkRequestRecord[]; total: number }>;

export async function getNetworkRequest(
  conversationId: string,
  requestId: string,
  options?: { includeSensitive?: boolean; includeResponseBody?: boolean },
): Promise<NetworkRequestRecord | { error: string }>;

export async function listConsoleMessages(
  conversationId: string,
  options?: {
    level?: string;
    textFilter?: string;
    since?: number;
    limit?: number;
  },
): Promise<{ messages: ConsoleMessage[]; total: number }>;

export async function evaluate(
  conversationId: string,
  expression: string,
  options?: { awaitPromise?: boolean; returnByValue?: boolean; timeout?: number },
): Promise<{ type: string; value?: unknown; isError?: boolean; exception?: object }>;

export async function getPerformanceMetrics(
  conversationId: string,
): Promise<{ metrics: Array<{ name: string; value: number }>; timing?: object }>;

export async function emulateDevice(
  conversationId: string,
  options: {
    device?: string;     // 预置设备名（与 width/height 互斥，device 优先）
    width?: number;      // 自定义宽度（仅 device 未设时生效）
    height?: number;     // 自定义高度（仅 device 未设时生效）
    userAgent?: string;  // 自定义 UA（可选覆盖）
    clear?: boolean;     // 清除模拟恢复原始设置
  },
): Promise<{ success: boolean }>;

export async function querySelector(
  conversationId: string,
  selector: string,
  options?: {
    all?: boolean;       // querySelectorAll（默认 false）
    depth?: number;      // 子节点展开深度，范围 1-5，默认 1。仅 all=false 时生效
  },
): Promise<{ nodes: Array<{ nodeId: number; nodeName: string; ... }>; count: number }>;

/** 🆕 刷新页面并聚合加载数据 */
export async function analyzeLoad(
  conversationId: string,
  options?: {
    includeResponseBody?: boolean;
    timeout?: number;      // 默认 15000ms
  },
): Promise<{
  url: string;
  loadTimeMs: number;
  requests: NetworkRequestRecord[];
  consoleMessages: ConsoleMessage[];
  metrics: Record<string, number>;
  timing?: Record<string, number>;
  errors: Array<{ type: string; url?: string; errorText: string }>;
  timeout?: boolean;
}>;
```

### 3.5 MCP Server — 唯一的工具暴露层

```typescript
// edgeDevtools/index.ts
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { devtoolsOperations } from '../../agents/edge/devtools/devtoolsOperations';

export function createEdgeDevtoolsServer(): McpServer {
  const server = new McpServer(
    { name: 'edge-devtools', version: '1.0.0' },
    { capabilities: { tools: {} } },
  );

  server.registerTool(
    'page_list_network_requests',
    {
      description: '查看 WebView 内所有网络请求列表...',
      inputSchema: z.object({
        tabId: z.string().describe('标签页 ID'),
        urlFilter: z.string().optional(),
        methodFilter: z.string().optional(),
        statusFilter: z.number().optional(),
        resourceType: z.string().optional(),
        limit: z.number().optional(),
      }),
    },
    async (args) => {
      if (!args.tabId) return { content: [{ type: 'text', text: '错误: 缺少 tabId' }], isError: true };
      const result = await devtoolsOperations.listNetworkRequests(args.tabId, args);
      return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
    },
  );

  // 注册其余 7 个工具（相同模式）...
  // page_analyze_load 特殊：handler 内触发刷新 + 等待加载完成 + 聚合数据

  return server;
}
```

### 3.6 tabId 自动注入机制（v2.0 更新）

**关键问题**：MCP Server 的 handler 不在 Edge Agent 的 `AsyncLocalStorage` 上下文中运行，无法通过 `getConversationId()` 自动获取当前 tabId。

**解决方案**：采用**双注册路径**——Edge Agent dispatch 不直接从 `listTools()` 拉 MCP 工具，而是通过 `registerExtraEdgeTool()` 注册带 `_serverId` 标识的 `AnyAgentTool`，在 dispatch 层检测 `_serverId` 自动注入 tabId：

```typescript
// edgeTools.ts — 双注册入口
export function registerEdgeDevtoolsTools(): void {
  const toolDefs = [
    { name: 'page_list_network_requests', desc: '...' },
    { name: 'page_get_network_request', desc: '...' },
    // ... 8 个工具（含 page_analyze_load）
  ];
  for (const { name, desc } of toolDefs) {
    registerExtraEdgeTool({
      name,
      description: desc,
      parameters: getDevtoolsSchema(name),
      _serverId: 'builtin.edge-devtools',        // 🆕 来源标识
      execute: async (input) => {
        // 委托 MCP 执行路径
        const result = await McpClientRuntime.callTool('builtin.edge-devtools', name, input);
        const texts = result.content
          .filter((c: any) => c.type === 'text')
          .map((c: any) => c.text);
        return texts.join('\n') || JSON.stringify(result.content);
      },
    });
  }
}
```

```typescript
// edgePageAgent.ts — initDispatch()
for (const tool of allTools) {
  TOOL_DISPATCH[tool.name] = async (args: Record<string, unknown>) => {
    // 🆕 对 builtin.edge-devtools 的 MCP 工具自动注入当前 tabId
    // 模型无需感知 tabId，dispatch 层自动处理
    const srvId = (tool as AnyAgentTool)._serverId;
    if (srvId === 'builtin.edge-devtools' && !args.tabId) {
      args.tabId = getConversationId();
    }
    const result = await (tool as AnyAgentTool).execute(args);
    return typeof result === 'string' ? result : JSON.stringify(result, null, 2);
  };
}
```

**`AnyAgentTool` 扩展**（`src/main/ai/tools/_shared/toolTypes.ts`）：

```typescript
export interface AnyAgentTool {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
  execute(input: Record<string, unknown>): Promise<string>;
  executeWithContext?(...): Promise<unknown>;
  forceApproval?: boolean;
  needsApprovalInput?(input: Record<string, unknown>): boolean;
  _serverId?: string;  // 🆕 工具来源标识（MCP 工具自动填充）
}
```

**双注册路径说明**：

| 路径 | 注册方式 | 工具名 | 使用者 | _serverId |
|------|----------|--------|--------|-----------|
| A — Edge dispatch 直调 | `registerExtraEdgeTool()` → `toolAdapter.ts` Map | `page_list_network_requests` | Edge 自循环 Agent | `builtin.edge-devtools` |
| B — MCP 协议 | `McpToolAdapter.registerMcpTools()` → `ToolRegistry` | `mcp__edge-devtools__page_list_network_requests` | OpenClaw 等 MCP 客户端 | 通过 namespace 识别 |

**适用范围**：
- 路径 A 的 tabId 自动注入**只对 Edge Agent 的 TOOL_DISPATCH 生效**
- 当 OpenClaw 或其他 MCP 客户端（路径 B）直接调用 edge-devtools MCP Server 时，必须**显式传入 `tabId` 参数**

### 3.7 轨道 B：外部 Chrome 深控

外部 Chrome 控制通过 **chrome-devtools-mcp** 实现（标准 MCP Server，不是 F39 内置）。用户通过 MCP 市场搜索 `chrome-devtools-mcp` 一键安装，或手动添加为 stdio Server。

```
Edge Agent → TOOL_DISPATCH
  → lighthouse_audit (工具名: mcp__chrome-devtools-mcp__lighthouse_audit)
    → AnyAgentTool.execute()
      → McpClientRuntime.callTool(serverId, 'lighthouse_audit', params)
        → chrome-devtools-mcp (stdio 子进程)
          → 外部 Chrome 实例
```

**关键桥接**：外部 MCP Server 的工具通过 `McpToolAdapter.registerMcpTools()` 注册到 `ToolRegistry` 后，**桥接注册到 `toolAdapter.ts`**（`registerTool()`），使其出现在 `listTools()` 返回值中，从而进入 `edgePageAgent.ts` 的 `TOOL_DISPATCH`。否则外部 MCP 工具对 Edge Agent dispatch 不可见。

```typescript
// McpToolAdapter.ts — registerMcpTools() 增加桥接
import { registerTool } from '../core/toolAdapter';

// ... 现有 ToolRegistry 注册逻辑 ...

// 🆕 桥接到 toolAdapter（供 edgePageAgent dispatch 使用）
registerTool({
  name: toolName,   // mcp__chrome-devtools-mcp__lighthouse_audit
  description: mcpTool.description,
  parameters: mcpTool.inputSchema,
  _serverId: serverId,
  execute: async (input) => { /* 同现有逻辑 */ },
});
```

与轨道 A 同属 MCP 体系，区别在于：
- **轨道 A**：F39 内置 builtin MCP Server，inMemory transport，`webContents.debugger` 直连，无需额外 Chrome
- **轨道 B**：外部 MCP Server，stdio transport，启动 chrome-devtools-mcp 子进程，需要用户安装 Chrome

### 3.8 McpManager 定制化配置（v2.0 新增）

由于 `edge-devtools` 是内置 MCP Server，可在 McpManager 的 `BuiltinSettingsModal` 中为其提供**针对性配置面板**，覆盖以下参数：

| 配置项 | 类型 | 默认值 | 说明 |
|--------|------|--------|------|
| `autoApproveTools` | `string[]` | 见下表 | 用户可勾选每个工具是否需审批 |
| `sensitiveHeaders` | `string[]` | `['Authorization','Cookie','Set-Cookie']` | 请求/响应头脱敏字段 |
| `maxNetworkBuffers` | `number` | 500 | 网络请求缓冲上限（条） |
| `maxConsoleBuffers` | `number` | 200 | 控制台消息缓冲上限（条） |
| `evaluateTimeoutMs` | `number` | 5000 | page_evaluate 执行超时（毫秒） |

**autoApprove 默认白名单**：

| 工具 | 默认 autoApprove | 理由 |
|------|-----------------|------|
| `page_list_network_requests` | ✅ 自动 | 只读 |
| `page_get_network_request` | ✅ 自动 | 只读（敏感头默认脱敏） |
| `page_list_console_messages` | ✅ 自动 | 只读 |
| `page_get_performance_metrics` | ✅ 自动 | 只读 |
| `page_query_selector` | ✅ 自动 | 只读 |
| `page_emulate_device` | ❌ 需审批 | 修改 webview 状态 |
| `page_evaluate` | ❌ 需审批 | 可执行任意代码 |
| `page_analyze_load` | ❌ 需审批 | 刷新页面（破坏性操作）+ 网络数据隐私 |

**配置 UI 位置**：McpManager → 内置设置 → Edge 调试区块

**配置持久化**：通过 `builtinSettings.ts` 的 `electron-store` 模式，与 filesystem/fetch/memory 设置共用 `StoreStorageKey.McpBuiltinSettingsStore`。

## 四、数据流

### 4.1 调试工具调用流程

```
Agent 需要查看网络请求
  ↓
模型输出: {"page_list_network_requests": {"urlFilter": "/api/"}}
  ↓
edgePageAgent.ts normalizeResponse + resolveTargetTab
  ↓
TOOL_DISPATCH['page_list_network_requests'](params)
  ↓
判断 tool._serverId === 'builtin.edge-devtools'
  → 自动注入 args.tabId = getConversationId()
  ↓
McpClientRuntime.callTool('builtin.edge-devtools', 'page_list_network_requests', args)
  ↓
inMemory transport → MCP Server handler
  ↓
devtoolsOperations.listNetworkRequests(args.tabId, args)
  ↓
eventBuffers.listNetwork(cid, filter) → NetworkRequestRecord[]
  ↓
JSON.stringify → 返回 Agent
```

### 4.2 CDP 事件流入

```
WebView 发起网络请求
  ↓
Chromium 内核触发 CDP 事件
  ↓
webContents.debugger.on('message', (event, method, params))
  ↓
WebviewDevtoolsRegistry 事件路由
  ├── Network.requestWillBeSent    → eventBuffers.upsertNetwork
  ├── Network.responseReceived     → eventBuffers.upsertNetwork
  ├── Network.loadingFinished      → eventBuffers.upsertNetwork
  ├── Network.loadingFailed        → eventBuffers.upsertNetwork
  ├── Runtime.consoleAPICalled     → eventBuffers.addConsole
  └── Log.entryAdded               → eventBuffers.addConsole
```

## 五、WebContents 关联打通

```
渲染进程 (EdgeWebView)                    主进程
┌────────────────────────┐    IPC    ┌──────────────────────────┐
│ dom-ready →             │──────────→│ registerSession:         │
│ webview.getWebContentsId()│         │  WebviewDevtoolsRegistry │
│                         │          │  .register(cid, wcId)    │
│ did-navigate →           │──────────→│ updateWebContentsId:   │
│ (跨站点时 wcId 变化)      │          │  detach旧 + register新 │
│                         │          │                          │
│ 销毁 →                  │──────────→│ unregisterSession:      │
│                         │          │  .detach(cid)            │
└────────────────────────┘          └──────────────────────────┘
```

**扩展点**：
- `RegisterSessionParams` 增加 `webContentsId?: number`
- 新增 `UPDATE_WEBCONTENTS_ID: 'edge:update-webcontents-id'` 控制通道
- `EdgeWebViewRef` 新增 `getWebContentsId(): number | undefined`

### 4.3 page_analyze_load 数据流（v2.2 新增）

```
Agent 请求刷新并分析页面
  ↓
模型输出: {"page_analyze_load": {"includeResponseBody": false}}
  ↓
TOOL_DISPATCH → _serverId 检测 → 自动注入 tabId
  ↓
McpClientRuntime.callTool('builtin.edge-devtools', 'page_analyze_load', args)
  ↓
devtoolsOperations.analyzeLoad(tabId, options)
  ↓
1. 保存当前 buffer 快照（用于后续去重）
2. wc.reload() 或 CDP Page.reload()
3. 监听 Page.frameStoppedLoading / 等待 load 事件
4. 额外等待 500ms（异步请求缓冲）
5. 从 eventBuffers 读取新页面所有记录
6. 按序号/时间戳去重（排除刷新前残留）
7. 聚合：requests + consoleMessages + metrics + errors
  ↓
JSON.stringify → 返回 Agent（一站式数据）
```

**去重策略**：通过 `requestId` 的前缀或时间戳比较，仅返回刷新后新页面产生的记录。eventBuffers 的 `clear()` 在导航后立即调用，确保新页面的事件从头记录。

## 六、生命周期管理

### 6.1 debugger 生命周期

```
1. 注册: register({cid, wcId}) → attach debugger → enable domains → 注册事件监听

2. 同进程导航: wcId 不变 → 仅清 eventBuffers（旧页面请求/日志过期）

3. 跨站点导航: wcId 变化 → detach 旧 + register 新 → debugger 重建

4. 销毁: detach(cid) → debugger.detach → 清 eventBuffers → 删映射
```

### 6.3 page_analyze_load 生命周期（v2.2 新增）

```
page_analyze_load 被调用
  ↓
1. 保存当前 requestId 水位线（用于去重）
2. 触发页面刷新（WebContents.reload()）
3. debugger 短暂断开 → 自动重 attach（跨导航处理）
4. 等待 Page.frameStoppedLoading 事件
5. 额外等待 500ms（确保异步请求/日志到达）
6. 从 eventBuffers 读取水位线之后的所有记录
7. 聚合返回

超时处理:
  - 若超时（默认 15s），返回已捕获的部分数据，标记 timeout: true
  - 不抛出异常，Agent 仍可基于部分数据做分析
```

### 6.2 轨道 B 生命周期

轨道 B 的 chrome-devtools-mcp 不是 F39 的内置 Server。用户通过 **MCP 市场**搜索 `chrome-devtools-mcp` 一键安装，或手动添加为 stdio MCP Server。安装后，其工具通过 `listTools()` 自动合并到 Agent。

```
1. 安装: MCP 市场搜索 chrome-devtools-mcp → 一键安装
   或手动: MCP Manager 添加 stdio Server (npx chrome-devtools-mcp@latest)

2. 连接: McpClientRuntime.connect(serverId)
   → stdio 启动 chrome-devtools-mcp 子进程
   → chrome-devtools-mcp 连接/启动 Chrome 浏览器
   → 工具注册到 ToolRegistry

3. 调工具: McpClientRuntime.callTool(serverId, name, params)
   → 通过 MCP SDK 发送到 chrome-devtools-mcp
   → chrome-devtools-mcp 执行 CDP 命令
   → 返回结果

4. 断连: disconnect(serverId)
   → stdio 子进程终止 → Chrome 进程关闭（chrome-devtools-mcp 自带清理）
```

## 七、安全设计

| 约束 | 实现 |
|------|------|
| 网络请求头脱敏 | Authorization/Cookie/Set-Cookie 默认 `[REDACTED]` |
| 无外部端口暴露 | `webContents.debugger` 不依赖 `--remote-debugging-port` |
| 表达式超时 | `page_evaluate` 默认 5 秒超时，防止死循环（可通过配置面板调整） |
| 缓冲上限 | 网络 500 条 / 控制台 200 条（可通过配置面板调整） |
| 自动清理 | wc.on('destroyed') → 自动 detach，杜绝悬挂 debugger |
| CDP 隔离 | 仅对已注册的 webview 有效，不暴露浏览器级 CDP |
| **page_evaluate 审批** | 默认不在 autoApprove 白名单，执行任意代码需人工审批 |
| **page_emulate_device 审批** | 默认不在 autoApprove 白名单，修改视口需确认 |
| **page_analyze_load 审批** | 默认需审批（刷新页面属破坏性操作且聚合网络数据隐私敏感） |
| **审批可配置** | 用户可在 McpManager → 内置设置 → Edge 调试中勾选 autoApprove 列表 |

## 八、chrome-devtools-mcp 源码参考

本地路径：`D:\code\chrome-devtools-mcp`

| 模块 | 参考内容 |
|------|----------|
| `src/tools/network.ts` | Network.* CDP 命令序列 + 聚合逻辑 |
| `src/tools/console.ts` | Runtime.consoleAPICalled + Log.entryAdded 处理 |
| `src/tools/emulation.ts` | Emulation.setDeviceMetricsOverride 参数 |
| `src/tools/snapshot.ts` | DOM.getDocument + DOM.querySelector |
| `src/tools/performance.ts` | Performance.getMetrics |
| `src/formatters/NetworkFormatter.ts` | 头脱敏策略 |
| `src/index.ts` | McpServer 注册模式 |