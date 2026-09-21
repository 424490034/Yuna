# IDE Yuna 内置浏览器 CDP 实测交接文档

> 状态：**已完成（2026-09-21）**。核心链路「会话发送 → 真实模型 → 工具调用 → 内置浏览器操作」全链路验证通过。
> 历史：2026-09-20 测试中断（页面白屏 + 无 doStream 卡点），2026-09-21 经插桩取证定位根因并修复。
> 测试方式：`pnpm start:debug:ide` 调试会话 + `scripts/cdp-driver.mjs` CDP 驱动 + nodeServer RPC + 真实模型（deepseek-v4-flash 网关账户）。

## 一、环境与入口速查

| 项             | 值                                                                                                            |
| -------------- | ------------------------------------------------------------------------------------------------------------- |
| 启动命令       | `pnpm start:debug:ide`（长驻进程，stdout → `output-debug-ide.txt`）                                           |
| 就绪标记       | `node_modules/.cache/yuna-debug/ready-ide.json`（pid 稳定约 6 秒后再连）                                      |
| CDP 端口       | 9223（主窗口会话是 9222，勿混）；eval 需 `--target "Yuna IDE"`（存在浏览器页面 target 时默认选取会落错）      |
| nodeServer     | `http://127.0.0.1:<ready-ide.json 的 servePort>/api/...`（本次为 13114）                                      |
| yunaWinId      | 每次**重启会话都会变**，从页面 URL `yunaWinId=` 参数取                                                        |
| 浏览器视图入口 | 右栏 `button[title=浏览器]`（`ref-agent-rail-toggle`）                                                        |
| 关键 RPC       | `POST /api/ide/chat/rpc`，信封 `{action, args, yunaWinId}`；线程消息用 `threads:messages`（args 传 threadId） |
| ai.log 位置    | `C:\ProgramData\YuanPlatform-Dev\logFolder\<yyyy-M-d>\ai.log`（LOG_PATH=ProgramData，非 userData）            |

CDP 驱动命令注意：`--port`/`--target` 必须放在子命令之后；含空格的 title 选择器不可用（用 eval 直接 `.click()`）。

## 二、历史已验证结论（无需重测）

### A. 内置浏览器 UI 功能 —— 10/10 全通过（2026-09-20）

地址栏导航 / 多标签 / 抓包 dock（网络请求/JS Hook/存储/外部设备）/ 请求筛选 / AI 分析弹层 / 抓包→Agent→真实模型分析闭环（`Capture · Auto-detect`）。

### B. browser 工具链机制

- `builtin.browser` MCP server 9 个工具（open/list_tabs/switch_tab/close_tab/screenshot/snapshot/execute/reset 等），启动日志 `已注册 9 个工具来自 browser`
- 对话轮 MCP 工具总数 > 10 时触发 `tool_search` 延迟装配（`ideChatService.ts` 的 `deferredMcpTools`）：browser 工具被剥离出初始工具集，需模型先 `tool_search` 发现，**发现后下一轮才可调用**（本轮调用报 unavailable tool；此为设计取舍，hint 有声明）

## 三、2026-09-21 根因定位与修复（原「17 分钟无 doStream」卡点）

### 根因（插桩实锤）

`resolveIdeModelRuntimeConfig` 失败早退：桥接条目（requestName `custom-gw-6iz4mw/deepseek-v4-flash`、providerId 带 `oc-` 前缀）走平台账户解析，但该账户只存在于 electron-store（yuanx-providers.json）、**从未注册进 openclaw.json**（平台唯一数据源）→ 未命中 → 回退本地 provider（桥接条目无 apiKey）→ 报「未配置 API Key」→ 轮次 **11ms 内失败**（agentSession status=failed）。error 事件实际有推送，测试会话未观测到。

### 修复

1. 经正规 API `POST /api/openclaw/providers/upsert`（`{account, apiKey}`）把账户注册进 openclaw.json（runtime key `custom-customgw`，model deepseek-v4-flash，baseUrl `https://api.ai.996day.com/v1`）。**注意 schema 必须用 ProviderAccount 形状：`vendorId`/`label`/`authMode`**；误用 `type`/`name` 会使 runtimeKey 计算出 `undefined` 脏键（已清理，备份 `C:\Users\徐立\.openclaw\openclaw.json.bak-dostream-cleanup`）。
2. IDE settings models 指向该桥接（现已可用），保持为调试实例默认模型。

### post-fix 验证（全通过）

- doStream 正常（`[NativeModel/custom] doStream url=https://api.ai.996day.com/v1/chat/completions`）
- 轮1：toolCalls=4（tool_search("browser") → 尝试 mcp__browser__open（本轮不可用，报错被模型消化）→ browser_control.navigate（报 browser-window-not-open）→ **web__fetch 兜底成功**，自主汇报标题 Example Domain）
- 轮2（发现后下一轮）：`mcp__browser__open {url, showWindow:true}` **直接成功**，返回 `{currentUrl, title: "Example Domain", tabId}`；CDP targets 出现真实页面
- 清理插桩后无痕冒烟：doStream → finishReason=stop

## 四、附带发现与处理状态

| 项                                                                                                                                                           | 状态                                                                                                                       |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------- |
| DLNA 启动阻塞：`dlna/index.ts` 顶层单例同步 `os.networkInterfaces()` + `default-gateway.v4.sync()` 在 Windows 可阻塞主进程启动 10+ 分钟（窗口/CDP 全部延迟） | **已修**：构造函数零网络探测，探测延迟到宏任务；TDD 回归测试 `src/main/utils/dlna/__tests__/dlnaStartup.test.ts`（3/3 绿） |
| tool_search 发现的工具当轮不可调用（弱模型易当轮尝试）                                                                                                       | 设计取舍（hint 已声明），如需当轮可用可评估 AI SDK dynamic tools（中等工作量，未实施）                                     |
| 上游创建链路应保证 openclaw.json 与 electron-store 账户同步（本次根因）                                                                                      | 已在修复中绕过（正规 upsert API 两边同写），系统性方案待产品决策                                                           |

## 五、事故与教训（务必遵守）

- **PowerShell `Set-Content -Encoding UTF8` 写 JSON 带 BOM** → electron-store `JSON.parse` 失败 → 应用崩溃循环。规则：所有 JSON payload 一律用 Write 工具创建，或 `[System.IO.File]::WriteAllText(path, text, (New-Object System.Text.UTF8Encoding($false)))`
- CDP 首次加载偶发白屏：`eval "location.reload()"` + 等数秒；若 eval 超时则整体重启会话
- 验证涉及 UI 的交互事件时，主进程状态与 DOM 必须双重取证（SOP 既有约定）
- **Node Inspector（--inspect 端口）探针必须在退出前 `Debugger.resume`**，否则主进程被遗留暂停态卡死（本次亲测：resume 后应用数秒内完成启动）
- **应用启动慢勿盲目等待**：先用 9230 Inspector 抓暂停栈定位（本次即抓到 DLNAManager 构造阻塞）
- electronmon 由构建产物变更触发重启；手工 touch 源文件即可触发重建；重启竞争可能出现 `app exited due to signal (SIGINT)` 需再次触发
