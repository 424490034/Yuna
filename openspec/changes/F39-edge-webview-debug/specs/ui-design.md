# F39 Edge WebView 调试与外部浏览器控制 — 页面与动效设计文档

## 文档信息

| 属性 | 值 |
|------|-----|
| 文档版本 | v1.0 |
| 创建日期 | 2026-06-22 |
| 状态 | 草案 |
| 关联文档 | F39-产品需求文档 / F39-架构设计文档 / 上级: 04-页面与动效设计文档 |

## 一、本次涉及的 UI 变更

F39 以**后端能力**为主，不涉及大的 UI 重构。UI 变更仅以下 3 处：

### 1.1 MCP Manager 新增「Edge 调试」内置 Server

| 变更 | 说明 |
|------|------|
| **位置** | MCP Manager → Server 列表 |
| **新增** | `Edge 调试` 内置 Server |
| **类型** | inMemory（与 sequentialthinking/fetch 同级） |
| **图标** | 🔧（调试工具图标） |
| **状态** | 默认 `自动连接`（autoStart=true，Edge 打开即就绪）+ 用户可查看详情 |
| **交互** | 连接后 7 个页面调试工具出现在 Agent 工具列表中（通过双注册路径） |
| **位置示意** | |

```
MCP Manager
┌─────────────────────────────────────────────────────────┐
│  MCP  Server列表                                          │
│                                                          │
│  ┌────────────────────────────────────────────────────┐  │
│  │ 🔧 思维链          ● 已连接        [断开] [详情]    │  │
│  ├────────────────────────────────────────────────────┤  │
│  │ 🔧 网页抓取        ● 已连接        [断开] [详情]    │  │
│  ├────────────────────────────────────────────────────┤  │
│  │ 🔧 记 忆           ● 已连接        [断开] [详情]    │  │
│  ├────────────────────────────────────────────────────┤  │
│  │ 🔧 文件系统        ● 已连接        [断开] [详情]    │  │
│  ├────────────────────────────────────────────────────┤  │
│  │ 🔧 Edge 调试       ● 已连接        [断开] [详情]    │  │  ← 🆕 (autoStart=true)
│  └────────────────────────────────────────────────────┘  │
└─────────────────────────────────────────────────────────┘
```

### 1.2 内置设置弹窗新增「Edge 调试」配置区（v2.0 新增）

在 `BuiltinSettingsModal` 中增加 Edge 调试专属配置区，表单字段如下：

```
┌──────────────────────────────────────────────────────────┐
│ 内置 MCP 设置                                             │
│                                                          │
│ 内置 server 开箱即用，以下参数修改后需重启生效。              │
│                                                          │
│ ─── 文件系统 (filesystem) ───                            │
│ [允许访问的目录(每行一个路径)]                               │
│                                                          │
│ ─── Edge 调试 (edge-devtools) 🆕 ───                    │
│                                                          │
│ 自动批准工具：                                             │
│ ☑ page_list_network_requests   (网络请求列表)              │
│ ☑ page_get_network_request     (请求详情)                 │
│ ☑ page_list_console_messages   (控制台日志)               │
│ ☐ page_evaluate                (JS执行 ⚠️ 危险)           │
│ ☑ page_get_performance_metrics (性能指标)                 │
│ ☐ page_emulate_device          (设备模拟)                 │
│ ☑ page_query_selector          (DOM查询)                  │
│                                                          │
│ 敏感头字段(逗号分隔):                                       │
│ [Authorization, Cookie, Set-Cookie]                      │
│                                                          │
│ 网络请求缓冲上限: [500] 条   控制台消息上限: [200] 条        │
│ page_evaluate 超时: [5000] ms                             │
│                                                          │
│ ────────────────────────────────────────────              │
│                                     [取消]  [保存]         │
└──────────────────────────────────────────────────────────┘
```

### 1.3 工具列表变化

Edge AI 面板的 Agent 工具列表新增 7 个 `page_*` 调试工具，位于原有 `page_click`/`page_type` 等操作工具之后：

**原有工具列表**（F7/F8）：
`page_perceive` / `page_click` / `page_type` / `page_scroll` / `page_select` / `page_hover` / `page_press` / `page_extract_text` / `page_get_element_detail` / `page_screenshot`

**新增工具列表**（F39）：
`page_list_network_requests` / `page_get_network_request` / `page_list_console_messages` / `page_evaluate` / `page_get_performance_metrics` / `page_emulate_device` / `page_query_selector` / **`page_analyze_load`**

**MCP 合并工具**（轨道 B）：
`lighthouse_audit` / `take_heapsnapshot` / `list_network_requests` / `get_console_messages` / `evaluate_script` / 等 chrome-devtools-mcp 原生工具

## 二、边界场景与提示

| 场景 | 行为 | 提示方式 |
|------|------|----------|
| WebView 尚未加载页面 | `page_evaluate` 等工具返回 `DevTools 未连接` 错误 | Agent 文本回复 + 工具结果中的 error 字段 |
| WebView 跨站点导航 | 自动清空 network/console 缓冲 | 无 UI 变化，Agent 看到新页面数据 |
| 网络缓冲满（500 条） | 自动淘汰最旧请求 | 无 UI 变化 |
| 敏感头脱敏 | `Authorization`/`Cookie`/`Set-Cookie` 显示 `[REDACTED]` | Agent 得知可通过 `includeSensitive` 开启 |
| 轨道 B：Chrome 未安装 | chrome-devtools-mcp 启动失败 | MCP Server 状态显示 `error` |
| 轨道 B：MCP 未连接 | chrome-devtools-mcp 工具不可用 | Agent 自然不使用该类工具 |
| **page_evaluate 需审批**（新增） | 不在 autoApprove 白名单时触发审批弹窗 | Agent 等待用户确认后继续 |
| **配置已修改但未重启**（新增） | 设置保存提示"重启后生效" | 设置面板 Tag 提示 "需重启生效" |
| **page_analyze_load 超时**（新增） | 页面加载超过 timeout 后返回已有部分数据 | `timeout: true` 标记，Agent 仍可基于部分数据分析 |
| **page_analyze_load 审批**（新增） | 默认弹出审批确认框 | 审批弹窗提示「此操作将刷新当前页面」|

## 三、动效设计

无新增动效。工具调用结果在 AiSidebar 聊天区标准渲染（文本格式）。

## 四、无障碍

无新增 UI 元素，不影响无障碍。