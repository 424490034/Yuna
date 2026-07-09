# F39 Edge WebView 调试与外部浏览器控制 — 测试用例文档

## 文档信息

| 属性 | 值 |
|------|-----|
| 文档版本 | v2.0（纯 MCP 方案） |
| 创建日期 | 2026-06-22 |
| 状态 | 草案 |
| 关联文档 | F39-产品需求文档 / F39-架构设计文档 / 上级: 05-测试用例文档 |

## 一、测试环境

| 项目 | 要求 |
|------|------|
| Electron | 当前项目版本（Chrome 130+） |
| 测试页面 | `https://httpbin.org`、`https://example.com`、本地静态页 |
| Chrome | 轨道 B 需要安装 Chrome（stable 144+） |

## 二、共享 CDP 核心

### TC-C1: WebviewDevtoolsRegistry 注册

| 项目 | 内容 |
|------|------|
| **ID** | TC-C1 |
| **标题** | 验证 webview WebContents 注册和 debugger attach |
| **步骤** | 1. 打开 Edge AI 侧边栏<br>2. 导航到 `https://example.com`<br>3. 检查主进程日志 |
| **预期** | 注册成功，日志显示 `已注册 webview 调试: conversationId=xxx`<br>`debugger.attach` 无异常 |

### TC-C2: 跨进程导航重 attach

| 项目 | 内容 |
|------|------|
| **ID** | TC-C2 |
| **标题** | 验证跨站点导航后 debugger 重 attach |
| **步骤** | 1. 导航到 `https://example.com`<br>2. 调用 `page_list_network_requests` 确认有数据<br>3. 导航到 `https://httpbin.org`（跨站点）<br>4. 再次调用 `page_list_network_requests` |
| **预期** | 步骤4仍返回正常数据，是新页面的请求（旧已清空） |

### TC-C3: 销毁清理

| 项目 | 内容 |
|------|------|
| **ID** | TC-C3 |
| **标题** | 验证 WebView 销毁后 debugger detach |
| **步骤** | 1. 关闭 tab<br>2. 检查日志 |
| **预期** | 日志 `已清理: conversationId=xxx`，无 debugger 泄漏 |

## 三、MCP Server（轨道 A）

### TC-M1: MCP 工具自动注册

| 项目 | 内容 |
|------|------|
| **ID** | TC-M1 |
| **标题** | 验证 builtin.edge-devtools 注册到 MCP Manager |
| **步骤** | 1. 打开 MCP Manager<br>2. 查看 Server 列表 |
| **预期** | 列表包含「Edge 调试」内置 Server，状态「未连接」|

### TC-M2: Agent 双注册路径验证

| 项目 | 内容 |
|------|------|
| **ID** | TC-M2 |
| **标题** | 验证 Edge Agent dispatch 包含调试工具（路径 A：AnyAgentTool 直注） |
| **步骤** | 1. 启动 Edge AI 对话<br>2. 检查 `TOOL_DISPATCH` 中是否包含 `page_list_network_requests` 等 7 个调试工具<br>3. 检查工具名**不包含** `mcp__` 前缀 |
| **预期** | 工具以 `page_list_network_requests` 等原生名存在，dispatch 可正常调度 |

### TC-M2b: MCP 协议路径注册验证（v2.0 新增）

| 项目 | 内容 |
|------|------|
| **ID** | TC-M2b |
| **标题** | 验证 MCP 协议路径注册（路径 B：ToolRegistry） |
| **步骤** | 1. MCP Manager 中「Edge 调试」Server 已连接<br>2. 查看工具列表 |
| **预期** | 工具列表以 `mcp__edge-devtools__page_list_network_requests` 前缀显示，供 OpenClaw 使用 |

### TC-M3: page_list_network_requests

| 项目 | 内容 |
|------|------|
| **ID** | TC-M3 |
| **标题** | 验证网络请求列表 |
| **步骤** | 1. WebView 加载 `https://httpbin.org`<br>2. Agent 调用 `page_list_network_requests` |
| **预期** | 返回非空列表，含 URL/method/statusCode/resourceType/duration。不包含 headers/body |

### TC-M4: page_list_network_requests 过滤

| 项目 | 内容 |
|------|------|
| **ID** | TC-M4 |
| **标题** | 验证 URL/方法/状态码过滤 |
| **步骤** | 调用 `page_list_network_requests` 传 `urlFilter: "httpbin"` |
| **预期** | 只返回 URL 含 `httpbin` 的请求 |

### TC-M5: page_get_network_request

| 项目 | 内容 |
|------|------|
| **ID** | TC-M5 |
| **标题** | 验证请求详情 + 敏感头脱敏 |
| **步骤** | 1. 先调用 `page_list_network_requests` 获 requestId<br>2. 调用 `page_get_network_request` 传 requestId + includeResponseBody:true |
| **预期** | 返回请求头/响应头/耗时/响应体。敏感头显示 `[REDACTED]` |

### TC-M6: page_get_network_request 敏感头

| 项目 | 内容 |
|------|------|
| **ID** | TC-M6 |
| **标题** | 验证 includeSensitive 开启敏感头 |
| **步骤** | 调用 `page_get_network_request` 传 `includeSensitive: true` |
| **预期** | 敏感头显示原始值 |

### TC-M7: page_list_console_messages

| 项目 | 内容 |
|------|------|
| **ID** | TC-M7 |
| **标题** | 验证控制台消息捕获 |
| **步骤** | 1. 先通过 `page_evaluate` 执行 `console.warn('test')`<br>2. 调用 `page_list_console_messages` |
| **预期** | 列表含 `{ level: 'warn', text: 'test', ... }` |

### TC-M8: page_list_console_messages 过滤

| 项目 | 内容 |
|------|------|
| **ID** | TC-M8 |
| **标题** | 验证按级别过滤 |
| **步骤** | 调用 `page_list_console_messages` 传 `level: "warn"` |
| **预期** | 只返回 warn 级别消息 |

### TC-M9: page_evaluate

| 项目 | 内容 |
|------|------|
| **ID** | TC-M9 |
| **标题** | 验证 JS 表达式执行 |
| **步骤** | 调用 `page_evaluate` 传 `expression: "document.title"` |
| **预期** | `{ type: 'string', value: 'Example Domain', isError: false }` |

### TC-M10: page_evaluate 异步

| 项目 | 内容 |
|------|------|
| **ID** | TC-M10 |
| **标题** | 验证 awaitPromise |
| **步骤** | 调用 `page_evaluate` 传 `expression: "fetch('https://httpbin.org/get').then(r=>r.json())"` + `awaitPromise: true` |
| **预期** | 返回 fetch 结果的 JSON 对象 |

### TC-M11: page_evaluate 错误

| 项目 | 内容 |
|------|------|
| **ID** | TC-M11 |
| **标题** | 验证错误返回 |
| **步骤** | 调用 `page_evaluate` 传 `expression: "undefinedVar.foo()"` |
| **预期** | `{ isError: true, exception: { message, stack } }` |

### TC-M12: page_get_performance_metrics

| 项目 | 内容 |
|------|------|
| **ID** | TC-M12 |
| **标题** | 验证性能指标 |
| **步骤** | 调用 `page_get_performance_metrics` |
| **预期** | 返回非空 metrics（Nodes/JSHeapUsedSize/...）+ timing |

### TC-M13: page_emulate_device

| 项目 | 内容 |
|------|------|
| **ID** | TC-M13 |
| **标题** | 验证设备模拟和清除 |
| **步骤** | 1. 调用 `page_emulate_device` 传 `device: "iPhone14"`<br>2. 调用 `page_evaluate` 执行 `window.innerWidth`<br>3. 调用 `page_emulate_device` 传 `clear: true` |
| **预期** | 步骤1 current.width=390；步骤2 返回 390；步骤3 后恢复原始宽度 |

### TC-M14: page_query_selector

| 项目 | 内容 |
|------|------|
| **ID** | TC-M14 |
| **标题** | 验证 DOM 查询 |
| **步骤** | 1. WebView 加载 `https://example.com`<br>2. 调用 `page_query_selector` 传 `selector: "h1"` |
| **预期** | `{ nodes: [{ nodeName: 'H1', textContent: 'Example Domain' }], count: 1 }` |

### TC-M15: page_analyze_load（v2.2 新增）

| 项目 | 内容 |
|------|------|
| **ID** | TC-M15 |
| **标题** | 验证刷新页面并聚合加载数据 |
| **步骤** | 1. WebView 加载 `https://httpbin.org`<br>2. 调用 `page_analyze_load`<br>3. 检查返回结构 |
| **预期** | - 刷新后新页面的网络请求列表（非空，含 Document 类型请求）<br>- `consoleMessages` 数组（可能为空）<br>- `metrics` 含 Nodes/JSHeapUsedSize<br>- `timing` 含 loadEventEnd<br>- `errors` 数组（可能为空）<br>- `loadTimeMs` > 0<br>- `timeout` 为 false |

### TC-M16: page_analyze_load 超时

| 项目 | 内容 |
|------|------|
| **ID** | TC-M16 |
| **标题** | 验证超时返回部分数据 |
| **步骤** | 1. WebView 加载一个慢加载页面（如 `https://httpbin.org/delay/10`）<br>2. 调用 `page_analyze_load` 传 `timeout: 3000`<br>3. 等待返回 |
| **预期** | `timeout: true`，`requests` 可能为部分已捕获的请求 |

### TC-M17: page_analyze_load 需审批

| 项目 | 内容 |
|------|------|
| **ID** | TC-M17 |
| **标题** | 验证 page_analyze_load 默认触发审批 |
| **步骤** | 1. 连接「Edge 调试」Server（默认设置）<br>2. 调用 `page_analyze_load` |
| **预期** | 弹出审批确认框（默认不在 autoApprove 白名单）|

## 四、定制化配置（v2.0 新增）

### TC-C4: Edge 调试配置面板

| 项目 | 内容 |
|------|------|
| **ID** | TC-C4 |
| **标题** | 验证 BuiltinSettingsModal 中 Edge 调试配置生效 |
| **步骤** | 1. 打开 MCP Manager → 内置设置<br>2. 确认显示「Edge 调试」配置区<br>3. 取消 `page_query_selector` 的勾选<br>4. 保存设置<br>5. 重启应用<br>6. 调用 `page_query_selector` |
| **预期** | 步骤2: 配置区正常渲染，含 autoApprove 复选框、敏感头输入框、缓冲上限数字输入<br>步骤6: 触发审批弹窗（因已取消自动批准） |

### TC-C5: page_evaluate 默认需审批

| 项目 | 内容 |
|------|------|
| **ID** | TC-C5 |
| **标题** | 验证 page_evaluate 默认不在 autoApprove 白名单 |
| **步骤** | 1. 恢复默认设置<br>2. 调用 `page_evaluate` 执行 `document.title`<br>3. 观察审批流 |
| **预期** | 弹出审批确认框（`page_evaluate` 默认需审批） |

### TC-C6: sensitiveHeaders 脱敏生效

| 项目 | 内容 |
|------|------|
| **ID** | TC-C6 |
| **标题** | 验证敏感头可配置 |
| **步骤** | 1. 内置设置中将 sensitiveHeaders 改为 `['Token']`<br>2. 保存重启<br>3. 调用 `page_get_network_request` |
| **预期** | `Token` 头显示 `[REDACTED]`，`Authorization` 头显示原始值（测试站点的 Authorization 头可能不存在，以配置的字段名为准） |

### TC-C7: 配置保存提示

| 项目 | 内容 |
|------|------|
| **ID** | TC-C7 |
| **标题** | 验证修改配置后的提示 |
| **步骤** | 1. 修改任意参数并保存 |
| **预期** | 提示「设置已保存，重启应用后生效」|

## 五、轨道 B：外部 Chrome

### TC-B1: 通过 MCP 市场安装 chrome-devtools-mcp

| 项目 | 内容 |
|------|------|
| **ID** | TC-B1 |
| **标题** | 验证 chrome-devtools-mcp 可通过 MCP 市场安装 |
| **前置条件** | 系统已安装 Chrome |
| **步骤** | 1. 打开 MCP Manager → 点击「市场」<br>2. 搜索 `chrome-devtools-mcp`<br>3. 点击「安装」<br>4. 返回 Server 列表连接该 Server |
| **预期** | - 搜索结果包含 `chrome-devtools-mcp`<br>- 安装后 Server 列表新增该 Server<br>- 连接后 Agent 工具列表包含 `lighthouse_audit`/`evaluate_script` 等工具 |

### TC-B2: 外部 MCP 工具桥接到 Edge Agent dispatch（v2.1 新增）

| 项目 | 内容 |
|------|------|
| **ID** | TC-B2 |
| **标题** | 验证外部 MCP 工具通过 bridge 进入 Edge Agent TOOL_DISPATCH |
| **前置条件** | chrome-devtools-mcp 已安装并连接 |
| **步骤** | 1. 启动 Edge AI 对话<br>2. 检查 `TOOL_DISPATCH` 是否包含 `mcp__chrome-devtools-mcp__lighthouse_audit` 等工具名<br>3. Agent 输出指令调度该工具 |
| **预期** | 工具出现在 dispatch 中，可正常调度到 chrome-devtools-mcp 执行 |

## 六、回归测试

### TC-R1: 页面操作不受影响

| 项目 | 内容 |
|------|------|
| **ID** | TC-R1 |
| **标题** | 验证 F7/F8 页面操作工具正常 |
| **步骤** | 调用 `page_click` / `page_type` / `page_screenshot` |
| **预期** | 与 F7/F8 行为一致 |

### TC-R2: TypeCheck + Lint

| 项目 | 内容 |
|------|------|
| **ID** | TC-R2 |
| **标题** | typecheck + eslint 通过 |
| **步骤** | `pnpm run typecheck` + `pnpm run lint` |
| **预期** | 无错误 |