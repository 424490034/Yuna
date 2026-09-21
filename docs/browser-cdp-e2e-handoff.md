# IDE Yuna 内置浏览器 CDP 实测交接文档

> 状态：测试中断待续（页面白屏卡死）。本文档供新会话接手，覆盖已完成结论、关键机制、卡点与环境清理清单。
> 测试日期：2026-09-20。测试方式：`pnpm start:debug:ide` 调试会话 + `scripts/cdp-driver.mjs` CDP 驱动 + nodeServer RPC + 真实模型（用户自备网关账户）。

## 一、环境与入口速查

| 项 | 值 |
| --- | --- |
| 启动命令 | `pnpm start:debug:ide`（长驻进程，stdout → `output-debug-ide.txt`） |
| 就绪标记 | `node_modules/.cache/yuna-debug/ready-ide.json`（pid 稳定约 6 秒后再连） |
| CDP 端口 | 9223（主窗口会话是 9222，勿混） |
| nodeServer | `http://127.0.0.1:<ready-ide.json 的 servePort>/api/...`（本次为 13114） |
| yunaWinId | 每次**重启会话都会变**，从 `node scripts/cdp-driver.mjs list --port 9223` 的页面 URL 里取 |
| 浏览器视图入口 | 右栏 `button[title=浏览器]`（`ref-agent-rail-toggle`） |
| 关键 RPC | `POST /api/ide/chat/rpc`，信封 `{action, args, yunaWinId}`；线程消息用 `threads:messages`（args 传 threadId） |

CDP 驱动命令注意：`--port` 必须放在子命令之后；含空格的 title 选择器不可用（用 eval 直接 `.click()`）。

## 二、已验证结论（无需重测）

### A. 内置浏览器 UI 功能 —— 10/10 全通过

1. 右栏「浏览器」入口打开视图（地址栏 + 标签栏 + 抓包 dock）
2. 地址栏导航：填 `ref-browser-address-input` 后点击 `button.ref-browser-address-go`（form submit，Enter dispatch 无效），webview.src 与地址栏双向同步
3. 页面真实加载（title=Example Domain，标签显示页面标题）
4. 新建标签 `.ref-browser-tabstrip-add`（多 webview 独立共存）
5. 标签切换（地址栏/视口跟随活动标签）
6. 抓包启动/停止（「抓包中」状态、dock 展开为 网络请求/JS Hook/存储/外部设备 4 tab）
7. 请求捕获（httpbin.org/html → `GET 200 565ms`，请求头/响应详情完整）
8. 请求筛选器（状态/方法/来源/资源类型）
9. 「AI 分析」弹层渲染正常（5 种分析模式；附带验证了此前 AnchoredPopover 修复）
10. **抓包→Agent→真实模型分析闭环**：分析弹层「自动判断」→ 自动建会话（标题 `Capture · Auto-detect`）→ 结构化 brief（含请求头/body）→ 模型返回四维度分析 → assistant 落库

### B. 对话驱动 browser 工具链路 —— 机制已摸清

- browser 工具由内置 MCP server 提供（`builtin.browser`，9 个工具：open/list_tabs/switch_tab/close_tab/screenshot/snapshot/execute/reset 等，前 6 个默认自动批准），启动日志 `已注册 9 个工具来自 browser`
- **关键机制**：IDE 对话轮 MCP 工具总数 > 10 时触发 `tool_search` 延迟装配（`ideChatService.ts` 的 `deferredMcpTools`），browser 工具被剥离出初始工具集（防 schema 爆炸的设计行为）；系统提示有 `mcpHintBlock` 引导模型先搜后调
- 验证手段：向线程快照 `ide-yuna-chat.json` 的 `IDE_YUNA_CHAT_STORE.discoveredTools[threadId]` 注入 6 个 `mcp__browser__*` 工具名后重启会话，模型下一轮工具列表即含 browser 工具
- **已证实工具 schema 传达到模型**：模型准确输出了 `mcp__browser__open` + `{"url": "https://example.com"}`

## 三、当前卡点（新会话主攻方向）

1. **gpt-4.1-mini（弱模型）把工具调用写成 JSON 文本而非原生 tool_call**，`toolCalls=0`。这是模型/网关协议行为，不是应用链路缺陷。
2. 切换 `deepseek-v4-flash`（真实 key 账户）重试：user 消息落库但 **17 分钟无 doStream、无 assistant、渲染层事件为空**，原因未定位。两个嫌疑：
   - 手动编辑 `ide-yuna-chat.json` 注入 discoveredTools 时 PowerShell 往返可能使 JSON 结构变形，`readSnapshot` 归一化后 `runIdeChatTurn` 静默抛错（`void` 调用无日志）
   - `runningTurns` 残留（已执行过一次 `chat:abort`，未复验）
3. 中断时 CDP 页面白屏，`location.reload()` 后 Runtime.evaluate 超时，需整体重启会话。

### 建议接手步骤（按序）

1. 重启调试会话（杀 pid → `pnpm start:debug:ide` → 等 ready-ide.json → 取新 yunaWinId）
2. 清理线程级脏状态：删除 `ide-yuna-chat.json` 中该测试线程的 discoveredTools 注入（或直接新建线程测试）
3. 用**渲染层 UI 输入框**发消息（避开 RPC 事件路由疑点），消息明示「直接调用 mcp__browser__open 打开 https://example.com」
4. 验证点：`ai.log` 出现 doStream → `toolCalls>=1` → 内置浏览器 webview.src 变为 example.com → 模型汇报页面标题
5. 若弱模型仍不调工具：结论定为「链路通、模型能力不足」，换强模型账户，或考虑在 mcpHintBlock 中直接列出 browser 工具名（产品改进项）

## 四、环境状态与清理清单

- IDE 调试会话进程：可能仍在跑（重启前需杀干净，`taskkill /F /T /PID <pid>`）
- **模型配置未还原**：调试实例 models 当前指向 `custom-gw-6iz4mw/deepseek-v4-flash` 桥接（原始为 `approval-e2e-model` / e2e mock）。还原方式：`POST /api/ide/settings/rpc`，`action:"set"`、`settings.models` 写回原 providers/entries/defaultModel（原始值见本文件末尾「原始模型配置」或调试实例 gitignore 的存储文件）
- **discoveredTools 注入未清理**：`ide-yuna-chat.json` 中 `thread-1789888863729-bb73fb` 残留 6 个 `mcp__browser__*`
- 临时 payload 未删：`node_modules/.cache/yuna-browser-model.json`、`yuna-browser-drive.json`、`yuna-browser-drive2.json`、`yuna-browser-tools-ask.json`、`yuna-drive3.json`
- 测试会话/抓包数据均在隔离 userData（`node_modules/.cache/yuna-debug-userdata-ide`），可整目录删除重置
- **仓库源码**：仅含上一轮「规则 frontmatter 分桶（P1+P2）」的 3 个文件改动（已过 45/45 jest + eslint + typecheck + CDP 实测），本轮浏览器测试未改任何源码；均未提交

## 五、事故与教训（务必遵守）

- **PowerShell `Set-Content -Encoding UTF8` 写 JSON 带 BOM** → electron-store `JSON.parse` 失败 → 应用崩溃循环（electronmon 只监听源码变更，改 userData 文件不会自动重启）。修复：无 BOM 重写后重启会话。
- **规则**：所有 JSON payload 一律用 Write 工具创建，或 `[System.IO.File]::WriteAllText(path, text, (New-Object System.Text.UTF8Encoding($false)))`
- CDP 首次加载偶发白屏：`eval "location.reload()"` + 等数秒；若 eval 超时则整体重启会话
- 验证涉及 UI 的交互事件时，主进程状态与 DOM 必须双重取证（SOP 既有约定）
