# yuna-agent-exec-channels 端到端验证报告

> 验证对象：agent 命令执行通道模型（`run_command` 增 `pty` / `cwd` 与超时契约、终端会话内执行、输出净化、能力门控、工具描述教学）
> 验证方式：CDP 驱动运行中的 IDE 调试实例（`pnpm start:debug:ide`，cdpPort=9223 / servePort=13114）
> 验证日期：2026-10-21
> 关联变更：`openspec/changes/yuna-agent-exec-channels`

## 一、验证范围

| 范围项 | 覆盖内容 |
|---|---|
| 主进程纯逻辑核心 | shell 族识别、完成/目录探针生成与解析、ANSI 剥离、纯 cd 识别、通道判定、超时契约、工作目录解析与前导 cd 归一 |
| 终端会话服务层 | 服务端观察者通道、会话内执行内核（哨兵完成判定 / 退出码 / 工作目录读回）、同会话串行排队 |
| agent 工具装配层 | `run_command` 的 `pty` / `cwd` 参数与超时契约、通道分派、`terminal` 工具 `session_id` 会话内执行、输出净化接入、能力门控、工具描述教学 |
| 渲染层 | 两个能力开关的设置项接线（类型 / 持久化 / 面板 / 中英文案） |
| 端到端行为 | 真实 agent 会话中的 pty 通道、会话内执行、工作目录延续、对话重写后存活、ANSI 剥离、退出码与结束形态 |

**不在本次范围**：常驻服务注册表、守护进程（daemon broker）、模型侧等待 / 取消工具（属 `yuna-agent-service-daemon` 变更）。

## 二、验证项与证据

### 2.1 单元与集成层

| 验证点 | 状态 | 证据 |
|---|---|---|
| shell 族识别（posix / powershell / cmd / unknown） | 通过 | `terminalCommandRunnerCore.test.ts`：4 用例 |
| 完成探针按族分派 + 退出码解析 + 回显行不误判 | 通过 | `terminalCommandRunnerCore.test.ts`：9 用例（含「回显行在先、真实输出在后时取真实输出」） |
| 真实会话缓冲区夹具下解析 | 通过 | `terminalCommandRunnerCore.test.ts` + `testFixtures/powershellSessionBuffer.ts`（采自运行中实例的 conpty 缓冲原文） |
| ANSI 剥离（颜色 / 光标 / OSC 两种终止 / 纯文本 / 异常输入） | 通过 | `ansiStripCore.test.ts`：6 用例 |
| 纯 cd 识别（裸 cd / 带路径 / 引号 / 选项终止；拒绝复合、多参数、选项、shell 展开、换行、前缀相似） | 通过 | `persistentShellCdCore.test.ts`：7 用例 |
| 通道判定优先级（pty > 后台 > 前台） | 通过 | `execChannelCore.test.ts`：3 用例 |
| 超时契约（缺省 / 0 无截止 / 超界钳制 / 区间内 / 非法值 / 钳制回显） | 通过 | `execChannelCore.test.ts`：8 用例 |
| 工作目录解析（缺省 / 相对 / 不存在 / 非目录 / 越界） | 通过 | `workspaceCwdCore.test.ts`：7 用例 |
| 前导 cd 归一化（提取 / 放弃条件）与有效执行计划 | 通过 | `workspaceCwdCore.test.ts`：8 用例 |
| 会话内执行（完成 / 非零退出码 / 回显不误判 / 退出码缺失硬错误 / ANSI 剥离 / 纯 cd 读回 / 非 cd 不读回 / PowerShell 退出码重置 / 未知族降级 / 会话退出判定） | 通过 | `terminalInSessionRunner.test.ts`：10 用例 |
| 同会话串行排队 + 排队计数 | 通过 | `terminalInSessionRunner.test.ts`：2 用例 |
| 服务端观察者通道（收到增量 / 注销后不再收到 / 会话不存在 / 工作目录可更新） | 通过 | `terminalSessionObserver.test.ts`：4 用例 |
| `run_command` 通道分派（pty 建会话返回会话标识 / cwd 不存在报错 / pty 使用解析后工作目录） | 通过 | `runCommandExecChannel.test.ts`：3 用例 |
| `terminal run` 会话内执行（会话内执行返回退出码 / 会话不存在报错） | 通过 | `terminalRunInSession.test.ts`：2 用例 |
| 输出净化管线（ANSI 剥离 / 纯文本原样 / 超长裁剪提示） | 通过 | `terminalOutputSanitize.test.ts`：3 用例 |
| 能力门控（能力开启时参数暴露 / pty 关闭时 schema 不含 pty 且显式传入报错 / async 关闭时同理） | 通过 | `runCommandCapabilityGate.test.ts`：3 用例 |

### 2.2 端到端层（真实 agent 会话，CDP 驱动）

| 验证点 | 状态 | 证据 |
|---|---|---|
| `run_command` 带 `pty:true` 建会话并立即返回会话标识 | 通过 | agent 实际工具调用 `{"command":"echo YUNA_PTY_E2E_MARKER","pty":true}` → 返回 `session_id=c47d333a-e0b7-4b3c-9aa7-f67a6cf3e6ea` + 交互指引；`terminal read` 显示 `alive=true` |
| pty 会话输出剥离 ANSI 控制序列 | 通过 | `terminal read` 返回内容正则 `\u001b` 匹配数为 0（同一会话的原始 pty 缓冲含 `\u001b[?25l` 等转义序列，净化后干净） |
| 同会话内执行并等待完成 | 通过 | `terminal run` 带 `session_id` + `command:"pwd"` → `status=completed exit_code=0` |
| 同会话工作目录延续 | 通过 | 先 `run_command` pty 执行 `cd /tmp`，再同会话 `terminal run` 执行 `pwd` → 输出含 `PS D:\tmp>`（会话工作目录已变为 `D:\tmp`） |
| 退出码随命令结束回传 | 通过 | 同会话 `terminal run` → `exit_code=0`（与命令实际退出码一致） |
| 命令终止会话本身时的结束形态可辨 | 通过 | `terminal run` 执行 `exit 7` → `status=session_exited`（会话整体退出，探针无从回显），不再误报为 `timed_out` |
| 对话重写后终端会话仍存活 | 通过 | `chat:editResend` 返回 `{"ok":true}` 后，会话列表中存活会话 `92c396c0-…` 仍为 `alive=true` |
| 超时以秒为单位且超界钳制回显 | 通过 | agent 调用 `{"command":"echo YUNA_T1","timeout":0.2}` → 返回 `Timeout clamped to 1s (requested 0.2s; allowed range 1-3600s).` |
| 前导 cd 提取为结构化工作目录 | 通过 | agent 调用 `{"command":"cd \"D:\\tmp\" && echo YUNA_T2"}` → 引号路径被解析为字面路径并提取为 cwd，命令体改写为 `echo YUNA_T2`（返回中可见 cmd 回退提示，路径分隔符问题属 Windows 命令语义本身） |

## 三、端到端验证中发现并修复的缺陷

以下三个问题由真实应用验证暴露，均已修复并补充回归用例：

1. **命令提交缺少平台行结束符**：Windows conpty 下 PSReadLine 只把 CR 视为「提交」，LF 被当作插入换行（产生 `>>` 续行提示符），命令根本没执行。修复：新增 `writeTerminalLine`（按平台补 `CRLF` / `LF`），会话内执行与 pty 通道统一改用。
2. **目录标记被命令回显行误判**：回显行含占位文本（`$PWD.Path` 等），贪婪匹配把它当成路径。修复：目录解析改为「取最后一个路径形态合法的匹配」，并排除含占位符、引号、ANSI 残留的载荷。
3. **会话退出被误报为超时**：命令终止会话本身（如 `exit`）时探针永不回显，旧实现统一判为 `timed_out`。修复：结果新增 `sessionExited` 形态，工具输出以 `status=session_exited` 呈现。

## 四、说明与边界

- 端到端验证在 **Windows + PowerShell 7（conpty）** 环境完成。posix 与 cmd 两族的探针语法与解析规则由单测覆盖，未在真实 shell 下逐族复验。
- 「纯 cd 命令读回工作目录」的端到端复验未单独执行（`cd /tmp` 由 pty 通道发起，其工作目录延续经同会话 `pwd` 间接确认）；该路径的读回由单测 + 真实会话缓冲区夹具覆盖。
- 三个既有测试套件在本次改动前即失败（`p-queue` ESM 解析问题，与本变更无关）：`gitRpcStatusForRoot` / `chatIdentityUpgrade` / `gitRpcSmartCommit`。
- 能力门控开关的**渲染层**接线（设置面板开关）未做端到端点击验证；主进程侧门控行为由单测覆盖。
- 与参考实现的 1:1 对照结论见 `docs/omp-parity-yuna-agent-exec-channels.md`：已对齐超时单位/区间/缺省/0 语义/钳制回显、前导 cd 提取语义；保留的差异（本仓有工作区边界概念、无终端 UI 浮层、结束形态更细、conpty 需哨兵）已在该文档中逐条说明。

## 五、复现命令

```bash
# 1) 启动调试实例并等待就绪
pnpm start:debug:ide
# 等待 node_modules/.cache/yuna-debug/ready-ide.json 出现（mode=ide、cdpPort=9223）

# 2) 静态检查与单测
pnpm run typecheck
pnpm run lint:changed
pnpm run rules:check
npx jest src/main/utils/aiRuntime/ide/chat/__tests__ src/main/utils/aiRuntime/ide/terminal/__tests__ --forceExit

# 3) CDP 驱动
node scripts/cdp-driver.mjs list --port 9223
node scripts/cdp-driver.mjs analyze --port 9223
# 会话内执行 / 通道分派等经由 http://localhost:13114/api/ide/{chat,terminal}/rpc 触发
```
