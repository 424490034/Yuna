# 25 — DAP 完整迁移可行性调查

> 结论先行：**可行，但不建议一次性整包搬运**。参考实现 DAP 共约 3,968 行核心代码 + 212 行适配器清单，测试约 67 KB；依赖中的 Bun 专属 socket/spawn API 与内部工具包需要替换为 Node/Electron 等价物。建议按「stdio 增强 → socket 模式 → 变量/求值/步进 → attach 与多会话」分四期移植，保留现有 `dapProtocolCore` / `dapSessionCore` / `dapHost` 作为底座。

---

## 1. 参考实现构成

| 文件 | 行数 | 职责 | 可移植性 |
|---|---:|---|---|
| `dap/client.ts` | 1,059 | 进程/套接字传输、请求配对、事件分发、反向请求、超时、日志 | 中：stdio 部分可改写；socket 依赖 Bun |
| `dap/session.ts` | 1,876 | 会话状态机、启动/附加、断点族、步进、变量、求值、输出、终止 | 高：纯协议编排，依赖可替换 |
| `dap/config.ts` | 418 | 适配器配置读取、命令解析、启动参数覆盖 | 高：需接本仓库设置/命令解析 |
| `dap/types.ts` | 615 | DAP 报文与参数类型 | 高：类型可改写 |
| `dap/defaults.json` | 212 | 内置适配器清单（gdb/lldb-dap/codelldb/debugpy/dlv/js-debug 等） | 高：纯数据 |

测试：`dap-config*.test.ts`、`dap-launch-failures.test.ts`、`dap-multi-session.test.ts` 等，合计约 67 KB，可作为移植验收用例的参考。

## 2. 依赖映射

| 参考实现依赖 | 用途 | 本仓库替代 |
|---|---|---|
| `Bun.spawn` / `Bun.FileSink` | 启动适配器与写 stdin | `node:child_process` + `ChildProcess.stdin`（现有 `dapHost` 已实现） |
| `Bun.listen` / `Bun.connect` / `Bun.Socket` | dlv 等 socket 模式适配器 | `node:net` 服务端与客户端 |
| `Bun.sleep` | 轮询等待 | `setTimeout` Promise |
| `@oh-my-pi/pi-utils`（logger/ptree/untilAborted/resolveCommand） | 日志、进程树、取消、命令解析 | `aiLogger`、`AbortSignal`、本地 `which`/`resolveCommand` |
| `jsonrpc/message-framing` | `Content-Length` 帧 | 现有 `dapProtocolCore` 帧编解码 |
| `lsp/config`、`utils/config-file-sources` | 适配器配置与项目根识别 | 新建最小解析器（`.vscode/launch.json`、项目标记文件） |
| `tools/tool-errors` | 工具取消错误 | 本地错误类型 |
| `exec/non-interactive-env` | 子进程非交互环境变量 | 本地环境构造 |

## 3. 现有实现差距

已具备（`068d30ff`）：

- stdio 启动、帧编解码、请求配对、超时
- `initialize` / `launch` / `configurationDone` 握手
- 断点设置、继续、调用栈、停止事件等待
- 适配器登记（debugpy / dlv / lldb-dap / gdb）与程序扩展名推断
- `debug_session` 工具（审批门）与工作区路径约束

缺失：

| 能力 | 影响 | 工作量 |
|---|---|---|
| socket 模式（`net` 服务端 + 适配器回连） | dlv 默认走 socket，当前不可用 | 中 |
| 反向请求（`runInTerminal`、`startDebugging`） | 部分适配器启动/附加会阻塞 | 中 |
| 变量 / 作用域 / 求值 | 调试面板核心能力 | 中 |
| 步进（in/out/over）、暂停 | 基本调试操作 | 小 |
| 输出与模块事件 | 控制台与模块视图 | 小 |
| attach 模式与端口 | 附加到已运行进程 | 小 |
| 多会话与并发隔离 | 多线程/多目标调试 | 中 |
| 适配器配置源（项目/用户） | 自定义启动参数 | 中 |
| 完整类型层（DAP 全量参数） | 工具与 UI 类型安全 | 中 |

## 4. 风险

1. **Bun 专属 API**：socket 模式必须重写为 `node:net`，不能直接复用；stdio 模式已可用。
2. **反向请求**：`runInTerminal` 需要终端会话与审批链路对接，不能静默执行。
3. **适配器可用性**：debugpy 需 Python 包、dlv 需 Go 工具链、lldb-dap/gdb 需系统安装；缺失时应给出明确错误。
4. **Windows 路径与大小写**：断点源路径需统一为正斜杠/绝对路径，跨盘符需拒绝。
5. **安全边界**：调试会执行目标程序，必须复用 `debug_session` 的审批门，且限制工作区内路径。
6. **输出缓冲**：适配器输出可能很大，需要上限与落盘策略（与 `run_command` 一致）。
7. **许可与脱敏**：只能按设计改写，禁止搬运注释、命名与内部约定。

## 5. 分期建议

| 期 | 内容 | 预估 | 验收 |
|---|---|---|---|
| P0 | socket 模式 + 反向请求 + 变量/作用域/求值 + 步进/暂停（**已完成**，落点见文末四期回填节） | 3–5 天 | 新增单测 + 假适配器端到端 |
| P1 | 输出/模块事件、attach、适配器配置源 | 2–3 天 | 配置优先级与 launch 失败用例 |
| P2 | 多会话、并发隔离、完整类型层 | 3–4 天 | 多会话测试 |
| P3 | 调试面板 UI 接入（渲染进程） | 5–8 天 | 实机联调 |

## 6. 结论

- **完整搬运不可取**：Bun 专属传输与内部工具包需要重写，直接复制还会违反本仓库脱敏规则。
- **完整能力可达**：按上述四期改写，Node/Electron 环境可以覆盖参考实现的全部协议能力。
- **建议路线**：先做 P0（socket + 反向请求 + 变量/求值/步进），可把当前「只能起停与断点」提升到「可日常调试」；UI 与多会话按产品节奏推进。

## 7. 本轮实现状态（`c540d906` / `2b4ae58f` / `f58f356b` / `87a5bd46` / `c1c6c0b4` / `a660a5f0` / `1db61dee` / `217365be`）

| 能力 | 状态 |
|---|---|
| stdio 传输、帧编解码、请求配对、独立超时/中止 | 已实现 |
| socket 传输（通用 `--listen` 与 `${port}` 模板） | 已实现 |
| 反向请求 `runInTerminal`（终端面板会话 + 输出回灌 + shell 解释）、`startDebugging`（子会话） | 已实现 |
| launch/attach 握手顺序（先订阅停止与 initialized、launch 不阻塞、configurationDone 后等响应） | 已实现 |
| configurationDone 能力门（不支持时跳过） | 已实现 |
| attach 支持 pid/processId/port/host 与 `skipAttachRequest` | 已实现 |
| 源/函数/指令/数据断点（集合语义、条件、命中条件、树内同步、verified/message） | 已实现 |
| 继续、暂停、单步、等待 stopped、停止位置补捕获 | 已实现 |
| 线程、调用栈、作用域、变量、求值 | 已实现 |
| 反汇编（resolveSymbols/allowPartial）、读/写内存 | 已实现 |
| 模块、已加载源文件、自定义请求 | 已实现 |
| 适配器输出采集（stderr + output 事件 + 终端回灌，128KB 上限） | 已实现 |
| 多会话（单根 + 子会话）、级联清理、父会话保持激活 | 已实现 |
| 空闲回收（10 分钟、30 秒巡检） | 已实现 |
| 适配器能力门（模块/源文件/反汇编/内存/断点族） | 已实现 |
| 配置源（`dap.json`/`.dap.json`/YAML，用户目录、工具配置目录、项目配置目录、工作区、环境变量） | 已实现 |
| 启动选择（扩展名、根标记、命令可用性、目录程序） | 已实现 |
| attach 自动选择（端口匹配） | 已实现 |
| dlv `mode` 覆盖（目录/.go → debug，二进制 → exec） | 已实现 |
| js-debug 服务端定位与 node 启动 | 已实现 |
| 会话摘要字段（状态/路径/时间/停止位置/断点计数/输出字节/退出码/父子） | 已实现 |
| 终端真实进程号 | 已实现（终端会话 pid） |
| 内置适配器清单 | 已对齐 14 个 |
| 断点变更队列 | 已实现（按会话串行） |
| 插件配置根 | 已接 `~/.yuna/plugins` 与 `<cwd>/.yuna/plugins` |
| 会话激活切换 | 已实现 `activateSession`，终止后优先回到根会话 |
| 输出裁剪 | 已按字节 128KB 裁剪，累计字节独立统计 |
| socket 监听参数替换 | 已实现（js-debug `server port host`、codelldb `--port`） |
| 适配器写入超时 | 已实现（30 秒，超时释放客户端） |
| 非交互环境 | 已实现（分页器、编辑器、凭据提示、包管理器等） |
| 停止事件队列 | 已实现（无等待者时保留最近 8 条，继续/暂停前清陈旧停止） |
| 等待者结算 | 已实现（连接失败/退出时 `failAll` 结算全部等待者，不挂起） |
| socket 启动失败 | 已实现（启动失败立即 kill 子进程并清理监听） |
| 应用退出清理 | 已实现（`before-quit` 调用 `terminateAll`） |
| userData 插件根 | 已通过 `setDapUserPluginsRoot` 注入 |

## 8. 仍存差异

| 项 | 说明 |
|---|---|
| 呈现格式 | 参考实现使用 TUI 渲染器；本仓库工具返回结构化文本/JSON |
| 适配器安装 | 调试器二进制需用户自行安装（debugpy/dlv/gdb/lldb-dap 等） |
| 调试面板 | 参考实现无独立面板，工具驱动；本仓库同样以工具驱动 |
| 反向请求审批 | `runInTerminal`/`startDebugging` 直接执行并返回成功；参考实现有审批事件与会话所有权语义 |

协议动作、握手顺序、配置源、适配器选择、断点树、会话树、输出与错误路径均已对齐；剩余差异为呈现格式、外部二进制安装与反向请求审批。

## 二期整改回填（2026-10-24）

- 反向请求审批：`dapSessionManager.ts` 已将 `runInTerminal`/`startDebugging` 接入审批，本文上一节「直接执行」结论作废。
- 陈旧事件：`pause`/`continue`/`step` 前调用 `clearEventBacklog('stopped')`，连续步进不再误读陈旧状态。
- 非交互环境：`dapHost.ts` 已补齐包管理器、编辑器、凭据提示等变量。
- 配置优先级：`dapConfigCore.ts` 覆盖工作区/用户级适配器配置合并。
- 证据：`dapHost.test.ts`、`dapSessionManager.test.ts`（22 例通过）。

## 四期 WS-AM 回填（2026-10-28）

P0 内核四能力完成，P0 表更新为已完成，落点登记如下：

| 能力 | 落点文件 |
|---|---|
| socket 模式（宿主 net 服务端 + 适配器 `--client-addr` 回连，超时/提前退出清理） | `src/main/utils/aiRuntime/ide/dap/dapSocketCore.ts`（dlv 登记走 `transport: 'reverse'`：`dapAdapters.ts`） |
| 反向请求 runInTerminal/startDebugging 分发与审批门（缺省拒绝，可配放行） | `src/main/utils/aiRuntime/ide/dap/dapReverseRequestCore.ts`（`dapSessionManager.ts` 接线） |
| 变量/作用域/求值（栈帧 → 作用域 → 变量树、深度/预算/环路防护、evaluate、类型渲染） | `src/main/utils/aiRuntime/ide/dap/dapEvalCore.ts`（`dapSessionManager.ts` 增 `variableTree`） |
| 步进/暂停与断点族状态机（stopped/continued/exited/terminated 事件驱动、异步断点命中、暂停空操作） | `src/main/utils/aiRuntime/ide/dap/dapSessionManager.ts` |

证据：`dapSocketCore.test.ts`（5 例）、`dapReverseRequestCore.test.ts`（10 例）、`dapEvalCore.test.ts`（10 例）、`dapSessionManager.test.ts`（增至 13 例），dap 目录合计 53 例通过。
