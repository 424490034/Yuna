# Design: MCP Architecture Overhaul

## 架构决策

### 1. 前端页面结构

**决策**：保持单页面布局，但引入 Tab 分区 + 搜索栏

```
McpManager（单页面）
├── Tab: 用户 Server（列表 + 搜索 + 过滤 + 排序）
├── Tab: 内置 Server（列表 + 安装/配置状态）
└── 弹窗/路由
    ├── McpServerDetailPage（独立详情，Tab: 设置/工具/日志）
    ├── BuiltinConfigDialog（内置参数配置）
    └── McpServerFormModal（新增/编辑）
```

**不采用路由分离**：Cherry Studio 用 TanStack Router 二级导航，yuan-platform 无此路由基础设施，改用 antd Tabs 实现同等效果。

### 2. 数据模型扩展

```typescript
// McpServerConfig 新增字段
interface McpServerConfig {
  // ... 现有字段
  disabledTools: string[];              // 被禁用的工具名列表
  disabledAutoApproveTools: string[];   // 被禁用自动批准的工具名列表
  isTrusted: boolean;                   // 是否已信任（stdio Server 安全门控）
  sortOrder: number;                    // 排序权重
}

// McpServerRuntimeInfo 新增字段
interface McpServerRuntimeInfo {
  // ... 现有字段
  version?: string;                     // Server 版本号
  tools: McpToolInfo[];                 // 完整工具列表（含 schema）
}

// 工具信息
interface McpToolInfo {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}
```

### 3. 后端生命周期改进

```
McpClientRuntime（改进）
├── clients: Map<string, Client>          // 已连接的 client
├── pendingClients: Map<string, Promise>  // 防并发初始化
├── activeToolCalls: Map<string, AbortController>  // 工具调用追踪
├── getOrCreateClient(serverId)           // 统一入口
│   ├── 检查 pending → 等待复用
│   ├── 检查 connected → ping 验证（1s 超时）
│   └── 新建连接
├── callTool(serverId, toolName, args)    // 工具调用（带审批检查）
│   ├── 检查 disabledTools → 拒绝
│   ├── 检查 autoApprove → 自动通过 or 弹窗确认
│   └── 执行调用 + 追踪 AbortController
└── stopAll()                             // 优雅停止
```

### 4. 实时日志推送

```
Main Process
├── ServerLogBuffer（内存环缓冲，保留 200 条）
├── onLog(serverId, log) → 推送 IPC 事件 'mcp:server:log'
└── 前端通过 ipcRenderer.on('mcp:server:log') 订阅

Renderer
├── useEffect → 订阅 + 首次拉取历史
├── 实时追加新日志
└── 去重（按 timestamp + content hash）
```

### 5. 敏感信息脱敏

```typescript
function redactSensitive(text: string): string {
  return text
    .replace(/(authorization|apiKey|token|secret)[:=]\s*\S+/gi, '$1: [REDACTED]')
    .replace(/Bearer\s+[A-Za-z0-9\-._~+\/]+=*/g, 'Bearer [REDACTED]');
}
```

## 方案选型

| 决策点 | 选择 | 理由 |
|--------|------|------|
| 页面布局 | antd Tabs | 无需引入路由基础设施 |
| 工具列表展示 | antd Table | 支持 Switch/展开行 |
| 拖拽排序 | react-dnd 或 @dnd-kit | 轻量、与 antd Table 兼容 |
| 日志推送 | IPC 事件 | Electron 原生，无需 WebSocket |
| 排序持久化 | sortOrder 字段 | 存入 electron-store |
