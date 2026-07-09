# F39 Edge WebView 调试与外部浏览器控制 — 接口设计文档

## 文档信息

| 属性 | 值 |
|------|-----|
| 文档版本 | v2.0（纯 MCP 方案） |
| 创建日期 | 2026-06-22 |
| 状态 | 草案 |
| 关联文档 | F39-产品需求文档 / F39-架构设计文档 / 上级: 03-接口设计文档 |

## 一、MCP 工具接口

所有工具通过 `builtin.edge-devtools` MCP Server 暴露（inMemory transport）。Edge Agent 通过 `listTools()` 自动获取，dispatch 自动注入 `tabId`。

### 1.1 page_list_network_requests

| 属性 | 值 |
|------|-----|
| **名称** | `page_list_network_requests` |
| **Server** | `builtin.edge-devtools` |
| **描述** | 查看 WebView 内所有网络请求列表（URL/方法/状态码/资源类型/耗时）。如需详情和响应体请使用 `page_get_network_request`。 |
| **autoApprove** | ✅ 默认自动（只读操作，可通过配置面板关闭） |

**参数（zod schema）**：

| 参数名 | 类型 | 必填 | 描述 |
|--------|------|------|------|
| `tabId` | string | 是 | 标签页 ID（dispatch 自动注入，模型无需传） |
| `urlFilter` | string | 否 | URL 子串匹配 |
| `methodFilter` | string | 否 | 请求方法：`GET`/`POST`/`PUT`/`DELETE` |
| `statusFilter` | number | 否 | 状态码 |
| `resourceType` | string | 否 | 资源类型：`Document`/`Script`/`XHR`/`Fetch`/`Image`/`Stylesheet`/`Media`/`Other` |
| `limit` | number | 否 | 返回条数限制（默认 50，最大 200） |

**返回**：
```json
{
  "requests": [
    {
      "requestId": "10001.1",
      "url": "https://example.com/api/data",
      "method": "GET",
      "statusCode": 200,
      "resourceType": "Fetch",
      "duration": 123,
      "failed": false,
      "timestamp": 1719000000000
    }
  ],
  "total": 1
}
```

### 1.2 page_get_network_request

| 属性 | 值 |
|------|-----|
| **名称** | `page_get_network_request` |
| **Server** | `builtin.edge-devtools` |
| **描述** | 查看单条网络请求的完整信息。敏感头（Authorization/Cookie/Set-Cookie）默认脱敏，`includeSensitive: true` 可开启。 |
| **autoApprove** | ✅ 默认自动（只读操作，敏感头默认脱敏） |

**参数**：

| 参数名 | 类型 | 必填 | 描述 |
|--------|------|------|------|
| `tabId` | string | 是 | 标签页 ID（dispatch 自动注入） |
| `requestId` | string | 是 | 请求 ID（来自 page_list_network_requests） |
| `includeSensitive` | boolean | 否 | 是否显示敏感头（默认 false） |
| `includeResponseBody` | boolean | 否 | 是否包含响应体（默认 false） |

**返回**（`includeSensitive: false` 时敏感头显示 `[REDACTED]`）：

> `responseBody` 为 **base64 编码**的原始响应体数据。AI Agent 收到后需先解码再使用（文本类型如 JSON/HTML 解码为 UTF-8 字符串，二进制类型如图片需保留 base64 格式）。Agent 可根据 `mimeType` 判断如何处-理。

```json
{
  "requestId": "10001.1",
  "url": "https://example.com/api/data",
  "method": "GET",
  "statusCode": 200,
  "requestHeaders": { "Authorization": "[REDACTED]" },
  "responseHeaders": { "Set-Cookie": "[REDACTED]" },
  "duration": 123,
  "responseBody": "eyJkYXRhIjogW119"
}
```

### 1.3 page_list_console_messages

| 属性 | 值 |
|------|-----|
| **名称** | `page_list_console_messages` |
| **Server** | `builtin.edge-devtools` |
| **描述** | 捕获 WebView 控制台消息和未捕获异常。 |
| **autoApprove** | ✅ 默认自动（只读操作） |

**参数**：

| 参数名 | 类型 | 必填 | 描述 |
|--------|------|------|------|
| `tabId` | string | 是 | 标签页 ID（dispatch 自动注入） |
| `level` | string | 否 | 过滤级别：`log`/`info`/`warn`/`error`/`debug` |
| `textFilter` | string | 否 | 消息文本子串匹配 |
| `since` | number | 否 | 时间戳，仅返回之后的消息 |
| `limit` | number | 否 | 最大条数（默认 50） |

**返回**：
```json
{
  "messages": [
    {
      "level": "error",
      "text": "Uncaught TypeError: Cannot read property 'foo' of undefined",
      "source": "exception",
      "stackTrace": "TypeError: ...\n    at https://example.com/app.js:10:5",
      "timestamp": 1719000000000,
      "line": 10,
      "column": 5,
      "url": "https://example.com/app.js"
    }
  ],
  "total": 1
}
```

### 1.4 page_evaluate

| 属性 | 值 |
|------|-----|
| **名称** | `page_evaluate` |
| **Server** | `builtin.edge-devtools` |
| **描述** | 在 WebView 内执行 JS 表达式。支持 awaitPromise（异步）、returnByValue（结构返回）。比 webview.executeJavaScript 更强：完整错误堆栈、await、结构化类型。 |
| **autoApprove** | ❌ 默认需审批（可执行任意代码，用户可通过 McpManager 配置面板开启自动） |

**参数**：

| 参数名 | 类型 | 必填 | 描述 |
|--------|------|------|------|
| `tabId` | string | 是 | 标签页 ID（dispatch 自动注入） |
| `expression` | string | 是 | JS 表达式 |
| `awaitPromise` | boolean | 否 | 是否等待 Promise 解析（默认 false） |
| `returnByValue` | boolean | 否 | 是否按值返回（默认 true） |

**返回**：
```json
{
  "type": "string",
  "value": "页面标题",
  "isError": false
}
```

### 1.5 page_get_performance_metrics

| 属性 | 值 |
|------|-----|
| **名称** | `page_get_performance_metrics` |
| **描述** | 获取 WebView 性能指标。返回 JS 堆内存、DOM 节点数、布局/样式计数、脚本耗时等 CDP Performance.getMetrics 指标，以及页面导航时间（Navigation Timing）。注意：CDP 不直接提供 FPS 指标，FPS 需通过 Performance Observer 另行计算，本期不包含。 |
| **autoApprove** | ✅ 默认自动（只读操作） |

**参数**：仅 `tabId`（dispatch 自动注入）

**返回**：
```json
{
  "metrics": [
    { "name": "Nodes", "value": 342 },
    { "name": "JSEventListeners", "value": 15 },
    { "name": "JSHeapUsedSize", "value": 5242880 }
  ],
  "timing": {
    "responseStart": 80.0,
    "domContentLoadedEventEnd": 158.0,
    "loadEventEnd": 305.0
  }
}
```

### 1.6 page_emulate_device

| 属性 | 值 |
|------|-----|
| **名称** | `page_emulate_device` |
| **描述** | 模拟设备视口和 UserAgent。`device` 可指定预置设备名，也可用 `width`/`height` 自定义。`clear: true` 恢复原始设置。 |
| **autoApprove** | ❌ 默认需审批（修改 webview 状态，可通过配置面板开启自动） |

**参数**：

| 参数名 | 类型 | 必填 | 描述 |
|--------|------|------|------|
| `tabId` | string | 是 | 标签页 ID（dispatch 自动注入） |
| `device` | string | 否 | 预置设备：`iPhone14`(390x844)/`Pixel7`(412x915)/`iPad`(768x1024) |
| `width` | number | 否 | 自定义宽度（与 device 互斥） |
| `height` | number | 否 | 自定义高度（与 device 互斥） |
| `userAgent` | string | 否 | 自定义 UA |
| `clear` | boolean | 否 | 清除模拟（默认 false） |

### 1.7 page_query_selector

| 属性 | 值 |
|------|-----|
| **名称** | `page_query_selector` |
| **描述** | CSS 选择器查询 DOM 节点。`all: true` 获所有匹配节点。 |
| **autoApprove** | ✅ 默认自动（只读操作） |

**参数**：

| 参数名 | 类型 | 必填 | 描述 |
|--------|------|------|------|
| `tabId` | string | 是 | 标签页 ID（dispatch 自动注入） |
| `selector` | string | 是 | CSS 选择器 |
| `all` | boolean | 否 | querySelectorAll（默认 false） |
| `depth` | number | 否 | 子节点展开深度 1-5（默认 1） |

### 1.8 page_analyze_load（v2.2 新增）

| 属性 | 值 |
|------|-----|
| **名称** | `page_analyze_load` |
| **Server** | `builtin.edge-devtools` |
| **描述** | 刷新当前页面，等待完全加载后返回全部网络请求、控制台消息、异常和性能指标的聚合数据。一站式获取页面加载全过程信息，无需分多步手动调用。 |
| **autoApprove** | ❌ 默认需审批（刷新页面属破坏性操作 + 网络数据隐私敏感） |

**参数**：

| 参数名 | 类型 | 必填 | 描述 |
|--------|------|------|------|
| `tabId` | string | 是 | 标签页 ID（dispatch 自动注入） |
| `includeResponseBody` | boolean | 否 | 是否包含响应体（默认 false，base64 编码） |
| `timeout` | number | 否 | 页面加载等待超时（毫秒，默认 15000） |

**返回**：

```json
{
  "url": "https://example.com",
  "loadTimeMs": 1234,
  "requests": [
    {
      "requestId": "10001.1",
      "url": "https://example.com",
      "method": "GET",
      "statusCode": 200,
      "resourceType": "Document",
      "duration": 120,
      "failed": false,
      "timestamp": 1719000000000
    },
    {
      "requestId": "10001.2",
      "url": "https://example.com/api/data",
      "method": "POST",
      "statusCode": 500,
      "resourceType": "Fetch",
      "duration": 300,
      "failed": false,
      "timestamp": 1719000000100
    }
  ],
  "consoleMessages": [
    {
      "level": "error",
      "text": "Failed to load resource: the server responded with a status of 500",
      "source": "network",
      "timestamp": 1719000000200
    }
  ],
  "metrics": {
    "Nodes": 342,
    "JSEventListeners": 15,
    "JSHeapUsedSize": 5242880
  },
  "timing": {
    "responseStart": 80.0,
    "domContentLoadedEventEnd": 158.0,
    "loadEventEnd": 305.0
  },
  "errors": [
    {
      "type": "network",
      "url": "https://example.com/api/data",
      "errorText": "HTTP 500"
    },
    {
      "type": "console",
      "text": "Uncaught TypeError: Cannot read property 'foo' of undefined"
    }
  ],
  "timeout": false
}
```

**返回字段说明**：

| 字段 | 类型 | 说明 |
|------|------|------|
| `url` | string | 当前页面 URL |
| `loadTimeMs` | number | 页面完全加载耗时（毫秒） |
| `requests` | NetworkRequestRecord[] | 刷新后所有网络请求列表（不含敏感头） |
| `consoleMessages` | ConsoleMessage[] | 控制台消息列表 |
| `metrics` | Record<string, number> | CDP Performance.getMetrics 指标 |
| `timing` | object | Navigation Timing 时间线 |
| `errors` | object[] | 聚合的错误信息（网络失败 + 控制台异常） |
| `timeout` | boolean | 是否超时（超时时仍返回已捕获数据） |

## 二、IPC 控制通道接口

### 2.1 RegisterSessionParams 扩展

```typescript
interface RegisterSessionParams {
  conversationId: string;
  tabId: string;
  webContentsId?: number;  // 🆕 webview 的 WebContents 路由 ID
}
```

### 2.2 UPDATE_WEBCONTENTS_ID 通道

| 属性 | 值 |
|------|-----|
| **通道名** | `edge:update-webcontents-id` |
| **方向** | 渲染 → 主（invoke） |
| **触发** | WebView did-navigate 后不等同 wcId 时 |

```typescript
interface UpdateWebContentsIdParams {
  conversationId: string;
  webContentsId: number;
}
// 响应: { success: boolean }
```

## 三、MCP Server 注册接口

### 3.1 createEdgeDevtoolsServer

```typescript
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';

function createEdgeDevtoolsServer(): McpServer;
// 注册 8 个工具（zod schema），每个工具 tabId 为必填 string
```

### 3.2 内置注册

```typescript
// defaults.ts
{
  builtinId: 'builtin.edge-devtools',
  name: 'edge-devtools',
  displayName: 'Edge 调试',
  description: 'Edge WebView DevTools 调试工具',
  transport: 'inMemory',
  autoStart: true,
  defaultAutoApproveTools: [
    'page_list_network_requests',
    'page_get_network_request',
    'page_list_console_messages',
    'page_get_performance_metrics',
    'page_query_selector',
  ],  // page_evaluate / page_emulate_device / page_analyze_load 默认需审批
  factory: async () => {
    const settings = getEdgeDevtoolsSettings();
    return createEdgeDevtoolsServer({
      autoApproveTools: settings.autoApproveTools,
      sensitiveHeaders: settings.sensitiveHeaders,
      bufferLimits: {
        maxNetwork: settings.maxNetworkBuffers,
        maxConsole: settings.maxConsoleBuffers,
      },
    });
  },
}

// seed.ts
{
  builtinId: 'builtin.edge-devtools',
  serverId: 'builtin.edge-devtools',
  name: 'edge-devtools',
  displayName: 'Edge 调试',
  autoApproveTools: [
    'page_list_network_requests',
    'page_get_network_request',
    'page_list_console_messages',
    'page_get_performance_metrics',
    'page_query_selector',
  ],
}
```

## 四、EdgeWebView Ref 接口

```typescript
interface EdgeWebViewRef {
  // 原有方法：reload, stop, goBack, goForward, loadURL, openDevTools, getURL, ...
  // 🆕 新增
  getWebContentsId(): number | undefined;
}
```

## 五、WebviewDevtoolsRegistry 接口

```typescript
interface IWebviewDevtoolsRegistry {
  register(conversationId: string, webContentsId: number): void;
  get(conversationId: string): WebContents | undefined;
  detach(conversationId: string): void;
  has(conversationId: string): boolean;
  isAttached(conversationId: string): boolean;
  getRegisteredSessions(): string[];
}
```

## 六、配置接口（v2.0 新增）

### 6.1 EdgeDevtoolsSettings 结构

```typescript
// builtinSettings.ts — 扩展 BuiltinMcpSettings
interface EdgeDevtoolsSettings {
  // 自动批准工具列表（用户可在 McpManager 勾选）
  autoApproveTools: string[];
  // 敏感头字段列表
  sensitiveHeaders: string[];
  // 网络请求缓冲上限（条）
  maxNetworkBuffers: number;     // 默认 500
  // 控制台消息缓冲上限（条）
  maxConsoleBuffers: number;     // 默认 200
  // page_evaluate 执行超时（毫秒）
  evaluateTimeoutMs: number;     // 默认 5000
  // 🆕 page_analyze_load 等待超时（毫秒）
  analyzeLoadTimeoutMs: number;  // 默认 15000
}

// 默认值
const DEFAULT_EDGE_DEVTOOLS_SETTINGS: EdgeDevtoolsSettings = {
  autoApproveTools: [
    'page_list_network_requests',
    'page_get_network_request',
    'page_list_console_messages',
    'page_get_performance_metrics',
    'page_query_selector',
    // page_evaluate / page_emulate_device / page_analyze_load 默认不在列表
  ],
  sensitiveHeaders: ['Authorization', 'Cookie', 'Set-Cookie'],
  maxNetworkBuffers: 500,
  maxConsoleBuffers: 200,
  evaluateTimeoutMs: 5000,
  analyzeLoadTimeoutMs: 15000,   // 🆕 page_analyze_load 超时
};
```

### 6.2 配置读取 API

```typescript
// 获取 Edge 调试设置（从 electron-store 读取，含默认值合并）
function getEdgeDevtoolsSettings(): EdgeDevtoolsSettings;

// 保存在 BuiltinSettingsModal 中通过 updateBuiltinMcpSettings patch
// 持久化 key: StoreStorageKey.McpBuiltinSettingsStore → edgeDevtools
```

### 6.3 配置影响范围

| 配置项 | 影响 | 生效时机 |
|--------|------|----------|
| `autoApproveTools` | MCP Server 注册时的 autoApprove 白名单 | 重启 MCP Server（重启应用） |
| `sensitiveHeaders` | NetworkFormatter 脱敏策略 | 重启 MCP Server |
| `maxNetworkBuffers` / `maxConsoleBuffers` | EventBuffers 环形缓冲上限 | 重启 MCP Server |
| `evaluateTimeoutMs` | page_evaluate 超时时间 | 重启 MCP Server |
| `analyzeLoadTimeoutMs` | page_analyze_load 等待超时 | 重启 MCP Server |