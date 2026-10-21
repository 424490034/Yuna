# omp 对照报告 — yuna-agent-exec-channels

> 对照对象：`D:\code\oh-my-pi\packages\coding-agent\src\tools\bash.ts`（`bash` 工具）、`tools/bash-interactive.ts`（pty）、`tools/bash-pty-selection.ts`、`tools/shell-tokenize.ts`（`extractLeadingCdTarget`）、`tools/tool-timeouts.ts`（`clampTimeout`）
> 对照日期：2026-10-21

## 一、逐项对照

| 维度 | omp 实现 | 本仓实现 | 差异判定 |
|---|---|---|---|
| 参数名 | `command` / `timeout?` / `cwd?` / `pty?` / `async?` / `name?` / `ready?` | `command` / `timeoutMs` / `cwd` / `pty` / `async` | **不一致**（单位与命名） |
| 超时单位 | **秒**（`timeout`），内部 `* 1000` 转毫秒 | **毫秒**（`timeoutMs`） | **不一致** |
| 超时缺省 | 300s | 120000ms = 120s | 不一致（缺省值） |
| 超时区间 | 1–3600s | 500–600000ms（0.5–600s） | **不一致**（下界与上界） |
| 超时 0 语义 | `timeoutDisabled = requestedTimeoutSec === 0` → `timeoutSec = undefined` → **不设截止时间** | `deadlineMs = null` → **不设截止时间** | ✅ 一致 |
| 超时钳制回显 | `Timeout clamped to Xs (requested Ys; allowed range A-Bs).` | `[timeout clamped] requested=Xms effective=Yms allowed=[A,B]ms` | 语义一致，**措辞/单位不同** |
| 全局上限 | `tools.maxTimeout` 先封顶，再套 per-tool 上下界 | 无全局上限层 | **缺失** |
| pty 语义 | **交互式终端 UI 独占**（`ui.custom` + xterm overlay，用户可见可按键） | 建 conpty 会话后返回 `session_id`，由 `terminal` 工具读写 | **不一致**（本仓无终端 UI 浮层） |
| pty 不可用时 | `pendingNotices.push("pty requested but unavailable in this environment; ran without a terminal")` 并**降级为普通执行** | 无此降级 | **缺失** |
| pty 并发 | `concurrency = args.pty === true ? "exclusive" : "shared"` | 无工具级并发互斥声明 | **缺失** |
| pty 与 async 互斥 | pty 分支优先（`bridgeTerminalAvailable` 判据含 `!pty`） | pty 优先于 async | ✅ 一致 |
| 前导 `cd` 提取 | **字符级扫描器**：处理引号（单/双）、反斜杠转义、行连接终止符集、终止符白名单（`&\|;<>()` 与空白）、要求顶层 `&&`、拒绝 `$`/`` ` ``/`(` 展开路径 | **正则**：`/^cd\s+\S+$/` 切分 + 黑名单 | **不一致**（引号路径、转义、顶层 `&&` 判定） |
| 前导 `cd` 提取失败 | 整条命令留给 shell | 同 | ✅ 一致 |
| 前导 `cd` 提取的路径 | 解析出**字面路径**（去引号） | 保留原 token（含引号） | **不一致** |
| `cwd` 解析 | `resolveToCwd(cwd, session.cwd)` → 存在性 + 必须是目录（`stat`） | `resolveWorkspaceCwd` 同语义 | ✅ 一致 |
| `cwd` 越界 | 不做工作区边界判定（omp 无工作区概念） | 越界即拒绝 | 本仓**更严**（有意） |
| 能力门控 | **schema 变体**：`bashSchemaBase` / `WithAsync` / `WithService` / `WithAsyncAndService`，按 `async.enabled` + `launch.enabled` 选变体 | 运行时按设置项**移除 schema 键** + 显式传入报错 | 语义等价（参数不暴露 + 报错），**实现路径不同** |
| 空白字符串 | `blankToUndefined`（服务名空白视为未设） | `resolveExecChannel` 未处理空白 | **缺失** |
| async 能力关闭 | `throw new ToolError("Async bash execution is disabled. Enable async.enabled to use async mode.")` | 返回 `error: 后台化命令能力未启用（…）` | 语义一致，**文案不同** |
| 服务模式冲突 | `name !== undefined` 且 `async`/`timeout` 存在 → 抛错 | （属 ② 变更） | 不适用 |
| 完成通知 | 自动转后台 + 结果自动投递 | 既有后台任务投递 | ✅ 一致 |
| 退出码 | `exitCode` 独立字段；信号杀死映射 137 | `exit_code=` 独立字段 | ✅ 一致 |
| 取消 vs 超时 | 分开：`timedOut` 字段 vs `ToolAbortError` | `status=` 四态 | 本仓**更细**（多「会话退出」态） |

## 二、已修订项（按 1:1 对照结果）

| # | 修订项 | 状态 |
|---|---|---|
| 1 | **超时单位改为秒**（`timeout`），缺省 300s，区间 1–3600s | ✅ 已改（`execChannelCore.resolveCommandTimeoutSec`） |
| 2 | **补全局上限层**：先按 `agent.maxCommandTimeoutSec` 封顶，再套单工具上下界 | ✅ 已加（设置项默认 0 = 无全局上限） |
| 3 | **前导 `cd` 提取改为字符级扫描器**：引号/转义按 shell 规则解析、要求顶层 `&&`、路径去引号、保留 `~`、命中终止符集放弃 | ✅ 已改（`workspaceCwdCore.extractLeadingCdCwd`） |
| 4 | **pty 不可用时降级为普通执行并给出提示** | ✅ 已加（会话创建失败 → `pty channel unavailable in this environment; ran without a terminal`） |
| 5 | **钳制回显措辞对齐**：`Timeout clamped to Xs (requested Ys; allowed range A-Bs).` | ✅ 已改 |
| 6 | **空白字符串视为未设置** | ✅ 已改（`resolveEffectiveCommand` 对 `cwd` 做 `.trim()` 判定；`resolveExecChannel` 只认 `=== true`） |

## 三、本仓有意保留的差异（已在 spec 记录）

1. **pty 语义**：本仓无终端 UI 浮层，pty 通道以「持久会话 + `terminal` 工具读写」承载，与参考实现的「用户可见交互式终端」不同。这是产品形态差异，非缺陷。
2. **cwd 越界拒绝**：本仓有工作区边界概念，越界即拒绝；参考实现无此概念。
3. **结束形态更细**：本仓区分「会话退出」，参考实现只有 cancelled/timeout 二态。
4. **哨兵机制**：参考实现的持久 shell 用内嵌 shell（无哨兵）；本仓用 conpty + 探针，是本仓技术栈下的必要手段。
5. **工具级并发互斥**：参考实现声明 `pty` 调用独占（`concurrency`）；本仓以「同会话串行排队」承载同语义，未引入工具级并发声明。
