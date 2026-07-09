# F39 Edge WebView 调试与外部浏览器控制 — 产品需求文档

## 文档信息

| 属性 | 值 |
|------|-----|
| 文档版本 | v2.2（纯 MCP + 双注册 + 定制化配置 + page_analyze_load） |
| 创建日期 | 2026-06-22 |
| 状态 | 草案 |
| 关联文档 | F7-产品需求文档 / F8-产品需求文档 / F9-产品需求文档 / F38-产品需求文档 / 上级: 01-产品需求文档 |

## 一、背景与目标

### 1.1 现状问题

Edge AI Agent 目前只具备**页面操作能力**（`page_click`/`page_type`/`page_scroll`/`page_screenshot` 等 9 个工具），通过 IPC 桥接调用 `webview.executeJavaScript()` / `webview.capturePage()` 实现。Agent **完全没有 DevTools 级调试能力**：

1. **看不到网络请求** — 无法分析页面加载资源、接口返回数据、请求耗时
2. **看不到控制台日志** — 无法捕获页面 console.error/warn、JS 异常堆栈
3. **无法结构化 DOM 查询** — executeJavaScript 返回字符串，无法用 CDP 协议精确查询
4. **无法做性能分析** — 没有 FPS、内存、导航时间等指标
5. **无法模拟设备** — 不能切换移动端/平板视口进行兼容性测试
6. **无法做深度分析** — Lighthouse 审计、Performance Trace 录制、Heap Snapshot 全部不可用

### 1.2 目标

采用**纯 MCP 架构**（不维护两套工具代码），为 Edge AI Agent 构建**双轨调试能力**：

**轨道 A — WebView 内联调试**：通过 Electron 原生 `webContents.debugger` API 直连 Edge WebView 的 Chromium 内核，以 CDP 协议提供实时调试能力。通过内置 MCP Server（inMemory transport）暴露 8 个调试工具。

**轨道 B — 外部 Chrome 深控**：通过 chrome-devtools-mcp（stdio MCP Server）控制外部安装的 Chrome，提供 WebView 内核不支持的重型调试能力（Lighthouse 审计、Heap Snapshot）。

### 1.3 纯 MCP 方案设计原则

| 原则 | 说明 |
|------|------|
| **一套代码** | 只维护共享 CDP 核心（`devtools/`）+ MCP Server（`edgeDevtools/`）。不维护两套工具。 |
| **双注册路径** | 轨道 A 工具通过 `registerExtraEdgeTool()` 注册为 `AnyAgentTool`（不带 `mcp__` 前缀，供 Edge Agent dispatch 直调），同时通过 `McpToolAdapter` 标准路径注册到 `ToolRegistry`（供 OpenClaw 使用）。两路共享同一 `devtoolsOperations` 业务逻辑。 |
| **tabId 自动注入** | Edge Agent 的 TOOL_DISPATCH 通过检测 `AnyAgentTool._serverId === 'builtin.edge-devtools'` 自动注入当前 tabId，模型无需感知。 |
| **审批可配置** | 用户可通过 McpManager → 内置设置 → Edge 调试面板，选择每个工具是否需人工审批。`page_evaluate` 和 `page_emulate_device` 默认需审批。 |
| **共享给 OpenClaw** | builtin MCP Server 天然对 OpenClaw 可用（MCP 协议统一）。 |

### 1.4 参考项目

| 项目 | 用途 |
|------|------|
| **[chrome-devtools-mcp](https://github.com/ChromeDevTools/chrome-devtools-mcp)** | 轨道 B 直接集成，轨道 A 参考 CDP 命令模式 |
| **Electron `webContents.debugger`** | 轨道 A 底层基础设施 |
| **F9-CDP页面增强** | 参考（`--remote-debugging-port` WebSocket 方案，与 F39 技术路线不同） |

## 二、用户故事

### US-1: 查看 WebView 网络请求

> 作为 Edge 用户
> 我想要 AI 能查看 WebView 内所有网络请求的 URL、方法、状态码、请求头、响应体
> 以便 AI 分析接口返回数据、定位加载失败原因

### US-2: 捕获 WebView 控制台日志

> 作为 Edge 用户
> 我想要 AI 能捕获 WebView 的控制台消息（console.log/warn/error）和未捕获异常
> 以便 AI 排查页面 JS 报错和调试信息

### US-3: 在 WebView 执行 JS

> 作为 Edge 用户
> 我想要 AI 能在 WebView 内执行任意 JS 表达式并获取结构化结果
> 以便 AI 读取页面状态、调用页面函数、获取运行时数据

### US-4: 查看 WebView 性能指标

> 作为 Edge 用户
> 我想要 AI 能获取 WebView 的性能指标（FPS/内存/节点数/导航时间）
> 以便 AI 评估页面渲染性能

### US-5: 模拟设备

> 作为 Edge 用户
> 我想要 AI 能将 WebView 切换到移动端/平板设备视口
> 以便 AI 测试页面的响应式兼容性

### US-6: 结构化 DOM 查询

> 作为 Edge 用户
> 我想要 AI 能通过 CSS 选择器查询 WebView DOM 节点并获取结构化信息
> 以便 AI 精确分析页面结构和元素状态

### US-7: 外部浏览器深控

> 作为 Edge 用户
> 我想要 AI 能控制外部安装的 Chrome 浏览器做深度审计（Lighthouse/Trace/Heap）
> 以便 AI 对 WebView 无法或受限支持的能力做补充分析

### US-8: 刷新页面并分析加载全过程

> 作为 Edge 用户
> 我想要 AI 能一键刷新当前页面，自动捕获加载过程中的所有网络请求、控制台日志、异常和性能指标
> 以便 AI 一次性分析页面启动时的完整行为，无需分多步手动拼接

## 三、功能范围

### 3.1 本期实现

**共享 CDP 核心：**
| 功能 | 描述 | 优先级 |
|------|------|--------|
| WebviewDevtoolsRegistry | 管理 webview WebContents 注册、debugger attach/detach | P0 |
| cdpClient | CDP 命令封装 | P0 |
| eventBuffers | 网络请求+控制台消息缓冲 | P0 |
| devtoolsOperations | 8 个高层操作（CDP 核心的唯一业务逻辑） | P0 |

**轨道 A — MCP Server（inMemory）：**
| 工具名 | 描述 | 优先级 |
|--------|------|--------|
| `page_list_network_requests` | 网络请求列表（URL/方法/状态码过滤） | P0 |
| `page_get_network_request` | 单条请求详情（头/体/耗时，默认脱敏） | P0 |
| `page_list_console_messages` | 控制台日志（级别/文本过滤） | P0 |
| `page_evaluate` | CDP Runtime.evaluate（支持 awaitPromise） | P0 |
| `page_get_performance_metrics` | 性能指标 | P1 |
| `page_emulate_device` | 设备模拟 | P1 |
| `page_query_selector` | DOM 查询 | P1 |
| `page_analyze_load` | **刷新页面+聚合返回**所有网络请求/控制台消息/异常/性能指标 | P1 |

**轨道 B — chrome-devtools-mcp（stdio）：**
| 功能 | 描述 | 优先级 |
|--------|------|--------|
| chrome-devtools-mcp 内置注册 | 注册为 builtin MCP Server | P1 |
| Agent 自动合并 | 工具通过 listTools() 纳入 | P1 |

**WebContents 打通：**
| 功能 | 描述 | 优先级 |
|------|------|--------|
| registerSession 扩展 | 渲染进程上报 webContentsId | P0 |
| 跨进程导航重 attach | 自动 detach 旧 + register 新 | P0 |
| tabId 自动注入 | dispatch 层对 edge-devtools MCP 工具自动注入 tabId | P0 |

**McpManager 定制化配置：**
| 功能 | 描述 | 优先级 |
|------|------|--------|
| BuiltinSettings Edge 调试配置区 | autoApprove 勾选、敏感头、缓冲上限、evaluate 超时 | P1 |
| 配置持久化 | electron-store 存储设置，重启生效 | P1 |

### 3.2 本期不实现

| 功能 | 原因 |
|------|------|
| Performance Trace 录制 | webContents.debugger Tracing 域 Electron 支持有限 |
| Heap Snapshot | HeapProfiler 域 webContents.debugger 不支持 |
| 网络请求拦截/修改 | 需 Network.* 高级 API，后续 |
| CDP 持续监听 | 需长连接管理，后续 |

## 四、验收标准

### US-1: 查看网络请求

- [ ] **场景**：WebView 加载后列出网络请求。调用 `page_list_network_requests` 返回 URL/方法/状态码/资源类型/耗时，不包含敏感头
- [ ] **场景**：按 URL/方法/状态码/资源类型过滤。传入 `urlFilter` 等参数返回匹配子集
- [ ] **场景**：查看单条请求详情。`page_get_network_request` 返回请求头/响应头/耗时/响应体，敏感头显示 `[REDACTED]`

### US-2: 捕获控制台日志

- [ ] **场景**：捕获 console.log/warn/error。列表含 level/text/timestamp/source
- [ ] **场景**：捕获 JS 未捕获异常。含文本和堆栈信息
- [ ] **场景**：按级别过滤。传入 `level: "error"` 只返回错误

### US-3: 执行 JS

- [ ] **场景**：执行表达式。`document.title` → `{ type: 'string', value: '...' }`
- [ ] **场景**：异步表达式。`fetch('/api').then(r=>r.json())` + `awaitPromise: true` → 解析结果
- [ ] **场景**：错误返回。非法表达式 → `{ isError: true, exception: { message, stack } }`

### US-4/5/6: 性能/设备模拟/DOM

- [ ] `page_get_performance_metrics` 返回 JS 堆内存/DOM 节点数/事件监听器/布局耗时等 Performance API 指标，以及页面导航时间
- [ ] `page_emulate_device device: "iPhone14"` 切换到 390x844 视口
- [ ] `page_emulate_device clear: true` 恢复原始视口
- [ ] `page_query_selector selector: "h1"` 返回匹配节点的 tagName/textContent

### US-7: 外部浏览器

- [ ] MCP Manager 出现「Edge 调试」内置 Server
- [ ] Agent 工具列表包含 chrome-devtools-mcp 的工具

### US-8: 刷新页面并分析加载全过程

- [ ] **场景**：刷新页面并获取完整加载数据。调用 `page_analyze_load` 返回网络请求列表、控制台消息、错误信息、性能指标
- [ ] **场景**：刷新后数据精确性。返回的数据仅包含刷新后新页面的请求和日志，不混入刷新前残留记录
- [ ] **场景**：包含响应体。传入 `includeResponseBody: true` 时网络请求条目附带 base64 编码的响应体
- [ ] **场景**：超时处理。页面加载超过 `timeout`（默认 15s）时返回已捕获的部分数据并标记 `timeout: true`
- [ ] **场景**：审批。该工具需审批（刷新页面属破坏性操作+隐私敏感）

## 五、非功能需求

| 维度 | 要求 |
|------|------|
| 性能 | CDP sendCommand ≤ 100ms；每 tab 缓冲 ≤ 5MB |
| 安全 | 敏感头默认脱敏；page_evaluate 需审批；page_analyze_load 需审批（刷新页面+网络数据隐私） |
| 兼容性 | 不影响现有 F7/F8 页面操作能力 |
| 稳定性 | 跨进程导航自动重 attach，无 debugger 泄漏 |

## 六、需求评审记录

- **评审日期**：2026-06-24（v2.1 评审通过）
- **参与人员**：Claude Code（架构师/JS专家）
- **评审结果**：有条件通过
- **遗留问题**：
  - [ ] L1. `listTools()` 返回的 MCP 工具需携带 `serverId`，供 dispatch 层识别工具来源。实现时确认 `McpTool → AnyAgentTool` 包装路径保留 `serverId`。— 负责人：开发者
  - [ ] L2. `page_evaluate` 的安全审批（dangerous flag）在 MCP 工具中不直接支持，需在 dispatch 层或 MCP 调用前加审批拦截。— 负责人：架构师
  - [ ] L3. chrome-devtools-mcp 与 F39 MCP 工具名前缀不同（`lighthouse_audit` vs `page_list_network_requests`），无命名冲突，但系统提示词需加入区分指引。— 负责人：开发者