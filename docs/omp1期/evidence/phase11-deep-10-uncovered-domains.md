# 第十一期第二轮深挖 D10 — 第一轮未覆盖域补充探索

> 上游：`D:\code\oh-my-pi`，基线 `0ba99d7b35`（19.2.1）→ HEAD `2c974c4c298004bdfd06ec43e153c5c7afabf1f8`（19.4.1，3560 commits）。
> 下游：`D:\code\me\yuan-platform`（Electron + React/TS，分支 `vite`）。
> 范围：LSP/DAP/终端/SSH、computer/desktop、eval、security/审批、memory 深度、prompts/plan/goals、settings/i18n/主题、性能热点。
> 方法：`git diff --stat 0ba99d7b35 HEAD` 按路径定位 + 关键文件 `git diff -w` 语义审阅 + 下游 `grep` 现状核对。只读，未运行 pnpm/build/test。
> 去重：与 66 号清单的 12 项 P0 无重复；仅登记本轮**新增或更深**的项。依赖 66 号 P0-01（worker 19.2.1→19.4.1）/P0-02（native 单 addon）的项在表中标注「依赖」。

---

## 1. 最大发现（结构性）

**这些域在下游几乎全部是 main 进程自研实现，不是 worker 直通。** 下游 `src/main/utils/aiRuntime/ide/` 下已有独立的 `lsp/`（100+ 文件）、`dap/`、`eval/`、`computer/`、`ssh/`、`terminal/`、`memory/`、`goals/` 子系统；只有 read/write/edit/bash/glob 等**文件工具**真正经 `build/ide-tool-poc` 的 worker（19.2.1）执行。

因此：

1. 上游 19.4.1 在这些域的改动**不是升级 worker 即生效**，而是「参考实现 / 行为修复」，需手工回灌到下游自研代码；P0-01 ad worker 升级只影响工具 catalog 与 eval prelude 调用面。
2. 反过来，上游这些域自身也大量重写为 Bun-only（`Bun.spawn`/`Bun.file`/`bun:sqlite`/`Bun.connect`），**不可直接复制**，必须改写为 Node/Electron 等价物。
3. DAP 19.4.1 是**纯重构**（去重 start/transport/breakpoint 路径），无新能力；下游 DAP 更完整（多会话/reuse/probe），**不搬**。
4. plan/goal 状态机**源码本区间未变**（`src/goals`、`src/plan-mode` diff 为空，仅测试重写）；plan 相关修复落在 controllers/session-maintenance/bash.ts/ACP，见 §3.7。

---

## 2. 各域改动定位

### 2.1 LSP（`packages/coding-agent/src/lsp/**`，19 个 src 文件）

| 文件 | 变化 | 提交 |
|---|---|---|
| `lsp/client.ts` | +374，跨 checkout 解析（`realPathOf`/`foreignCheckout`/`workspaceDocumentPath`）、tsserver 子进程退出检测（`TSSERVER_EXIT_LOG` + `recordClientExit`）、`readFramedMessages` 共享化 | `98ce7d5384` `af4bdcb8f2` `8692a4dc4b` |
| `lsp/watched-files.ts` | +123，rescan 改为按目录流式 `onFiles`（百万文件不驻留内存 #20853） | `2edafd5913` |
| `lsp/completeness.ts` | +46，`missingOccurrencesNote` 改按文件所在 checkout 扫描并解析真实路径 | `af4bdcb8f2` |
| `lsp/diagnostics.ts` / `tool.ts` / `utils.ts` | 诊断去重/排序收敛到 `uniqueSortedDiagnostics`；批量诊断取消 400ms 上限（改 per-file wait） | `3bd7b67520` `a882488c74` `95c6114ef8` |
| `lsp/servers.ts` | `forEachServerClient` 共享循环；`typescript-language-server` reload → **restart** | `98ce7d5384` `a1c622eddb` |
| `lsp/writethrough.ts` | 写穿透统一用 `workspaceDocumentPath`（远程/外来文档用解析后拼写） | `af4bdcb8f2` |
| `lsp/config.ts` | 新增 `DEFAULT_IDLE_TIMEOUT_MS = 15min`（`idleTimeoutMs:0` 关闭）；删 `hasCapability` | — |
| `lsp/workspace-diagnostics.ts` | 抽取 `runChecker`，信号/退出码/`signalCode` 统一 | — |
| `lsp/clients/{biome,swiftlint,lsp-linter}-client.ts` | 抽 `runLinterCli`；Biome/SwiftLint JSON 解析健壮化 | — |

### 2.2 DAP（`src/dap/{client,session}.ts`，纯重构）

- `client.ts` -/+250：抽 `#startOverTransport`、`connectingSocketHandlers`、`DapTransportOptions`，统一 tcp/unix/listen 三种传输的「连接失败杀 adapter」。
- `session.ts` -/+436：抽 `#openSession`、`#sendStartRequest`、`#syncSourceBreakpoints`、`#syncFunctionBreakpoints`、`#syncInstructionBreakpoints`。
- 提交：`b1dbaf187f` `f41f1a584e` `e5f5263d25` `aca0b69268` `b1a3ae0b07`。**无行为/协议变更**（`src/dap/config.ts` diff 为空，测试大改是重写）。

### 2.3 终端 / SSH

| 域 | 上游变化 | 说明 |
|---|---|---|
| 终端渲染 | 新增 `launch/terminal-lines.ts`(+226)、`launch/terminal-output.ts`(+247) | `TerminalLines` 把 `\r`/退格/CSI/OSC 重绘归并成行，用于 `omp` 服务日志回放；**非 IDE 终端** |
| 终端输入 | `packages/tui/src/driver/process/terminal-input.ts`(+144) | TUI 驱动，N/A |
| SSH 传输 | `ssh/file-transfer.ts`(+182) | `sshTargetKey` 规范化（host 小写、去 alias、含 keyPath）、`readRemoteFileForEdit`/`updateRemoteFileIfUnchanged` 用**同一条远端命令内 cksum 校验后原子回写**，拒绝符号链接/目录/特殊文件 |
| SSH 连接 | `ssh/connection-manager.ts`(±112) | 新增 `ssh.multiplexing` 关闭开关（不传 ControlMaster/ControlPath/ControlPersist，#17532）；`getCachedHostInfoSync` 等删除 |
| SSH 设置 | `ssh/settings.ts`(+19) | `ssh.multiplexing` 注册 |
| SSH 内部 URL | `internal-urls/ssh-protocol.ts`(+173) | `ssh://` 编辑镜像：批准后拉取+cksum 回写，符号链接拒绝文案 |
| SSH 移除 | `ssh/sshfs-mount.ts`(-163) | 删除 sshfs 挂载路径 |
| SSH 补全 | `autocomplete/mentions/sources/ssh.ts`(+145) | 终端补全用的 SSH 主机源 |
| 提交 | `399e38f224` `9e6a8c7ab6` `06d04887cf` `440ff55688` `f1b64bcbcc` |

### 2.4 computer / desktop（`src/tools/computer/**`）

| 文件 | 变化 | 说明 |
|---|---|---|
| `computer/act.ts` | **+286 新增** | `win.act(intent)` / `win.expect(condition)`：读窗口 AX 树 → judge 选元素（`../act/decide`）→ 通过 ref 执行 press/type/setValue；`threshold`、`dry_run` |
| `computer/owner-state.ts` | **+85 新增** | 按 owner 记录 turn 与 display hold：`begin/end/resumeComputerTurnForOwner`、`revokeComputerControlForOwner`（任务结束撤销前台控制、显示可休眠） |
| `computer/supervisor.ts` | ±404 | 支持 `revokeControl`/`releaseDisplay`/`resumeDisplay` |
| `computer/worker.ts` | ±1141 | 重构 + act 路径 |
| `computer.ts` | ±226 | schema 增 `act`/`expect`；审批 `expect=read`、`act`（dry_run=read 否则 exec）；prompt 增加 act 变体 |
| 提交 | `224cc0f278`（act 不确定时二次截图）、`8f407c24c0`、`3d11225704`（重建/分屏窗口） |

### 2.5 eval（`src/eval/**`，本域最有价值）

| 文件 | 变化 | 说明 |
|---|---|---|
| `eval/touch-hook/` | **8 个新文件** | `_omp_pyhook.py`(369)、`_omp_touch.cjs`(284)、`_omp_touch_worker.cjs`、`_omp_preload.cjs`、`sitecustomize.py`、`env.ts`、`stage.ts` |
| `eval/touch-log.ts` | +77 新增 | cell 通过 `PI_TOUCH_SOCK` 命名管道上报写路径，host 快照前后差异，记成 `recordFileChange`（eval 卡片 `details.changes`） |
| `eval/write-bridge.ts` | +46 新增 | eval `write()` 经 host 写入，进 session change journal |
| `eval/js/shared/file-tracking.ts` | +169 新增 | JS worker 包装 `node:fs`/`Bun` 写，接入 touch |
| `eval/py/memory-guard.ts` | +145 新增 | Python kernel 常驻内存保护：2GB 空闲释放、4GB 请求 reset、每轮检测 |
| `eval/py/windows-interrupt.ts` | +96 新增 | Windows 上 Python kernel Ctrl-C/中断 |
| `eval/prelude-sync.ts` | +40 新增 | prelude 同步 |
| `eval/py/runner.py` | -/+1028 | 重构 runner（请求派发、stdio 捕获、source transform） |
| `eval/py/kernel.ts` | ±263 | 内存/中断接入 |
| `eval/py/prelude.py` | ±90 | `write()` 走桥接、`sh()` **移除 `cwd` 参数**、`_tool_bridge_available` |
| `eval/agent-bridge.ts` + `budget-bridge.ts` | ±60 | goal 预算在 `agent()` 入口强制（`assertEvalSpawnBudget`） |
| `eval/js/speculation/*` | 删除 | speculation 评估器整体移除 |

### 2.6 security / 审批 / 脱敏

| 文件 | 变化 | 说明 |
|---|---|---|
| `crates/shell/src/approval.rs` | +1569 新增 | 原生 bash AST 审批分析器（`analyzeBashApproval`） |
| `tools/bash-approval-policy.ts` | +659 新增 | bash 审批策略（已由 02 轨道 A-1 登记） |
| `tools/approval-cache.ts` | ±191 | 重构 `#use`，行为不变（session=Set、global=sqlite、read/write/clear 打开选项） |
| `tools/approval-targets.ts` / `search-approval-targets.ts` | ±120 / ±67 | 目标解析重构 |
| `secrets/obfuscator.ts` | ±289 | 重构 + **幂等定点修复**：跨 pass 不漂移，避免破坏 prompt-cache 前缀 |
| `cleanse/parsers.ts` | ±425 | 抽取 line/json-list 解析器，行为不变 |
| `security-scan.ts` | ±233 | 重构；`SecurityScanMetrics` 增 `aiuNano`/`aiuUnknownCalls` |
| `security/contracts/{schemas,types,validation}.ts` | + | 增 AI credits 字段；`repositoryRelativePath` 校验 |
| `security/remediation.ts` | **-102 删除** | 移除 remediation 模块（下游无对应，反向） |
| 提交 | `450a983ab6` `6949baf224` `138e98af2b` `0bc4026a4c` |

### 2.7 memory（`packages/mnemopi`、`src/memories`、`src/hindsight`）

| 面 | 变化 | 提交 |
|---|---|---|
| mnemopi beam | recall 预览**居中到 query 命中段**（CJK/代理对安全）、consolidate 保留原始证据、store/schema（embedding refusals、NULL-safe rebuild） | `ba091d29f1` `4c1dfac2dd` `3d534abbd9` `8581aa9bd1` `30183aa0f7` |
| mnemopi embeddings | hosted provider 拒绝的输入隔离记录、分批、首轮 recall 等待有界 | `c4fe2d4cd8` `f339f36f87` `e0707b4901` |
| `memories/index.ts` + `storage.ts` | stage1 任务 ownershipToken 完成、JSON 解析抽取 | `820693d9cd` |
| hindsight/outbox.ts | `sequence` 保证发布顺序（mtime 同刻不再乱序） | `136094e77f` `a17177b7ae` |
| hindsight/settings.ts | `hindsight.mentalModelMaxTokens`（256–8192） | — |
| hindsight/state.ts + content.ts | 首轮 recall 失败仍消耗首轮、auto-recall query 上限、weekly mental-model 刷新 | `23dfaa8898` `24b96885f3` `3c046aad73` |

### 2.8 prompts / plan / goals

- `src/prompts/**` 171 文件：语法由 handlebars 换成 Jinja 风格（`6f4420a6e5`，已由 01 轨道 B-16 登记为 P2/N/A）。语义新增：`resultShaping`、`secretsEnabled` 输出 token、`intentTracing`、`reactions`、`renderMermaid/svg/embeds/autoGraph`。
- `src/goals/**`、`src/plan-mode/**`：**diff 为空**（状态机未变）。
- plan 相关修复（落在别处）：
  - `858d055d2b`：plan 审批「无操作压缩」应视为 `ok`，继续用选定/计划前模型，而非计划模型。
  - `5f78567939`：bash 计划提案保持前台直到用户答复（`tools/bash.ts`）。
  - `b1f9810946` / `3180744e7c` / `e34db190cd`：ACP 无 elicitation 表单时拒绝计划审批并给出出路（下游无 ACP）。
- `src/auto-graph/chart-svg.ts`(+322)：图表/Mermaid 渲染与边路由。

### 2.9 settings / i18n / 主题 / 性能

- settings：`config/registry.ts`(+128) 建中央注册表，`config/settings.ts`(±348) 重构；新键 `ssh.multiplexing`、`hindsight.mentalModelMaxTokens`、`images.noAutoResize`（已由 02 S-1 登记）。
- i18n：**无应用级 i18n 改动**；仅 `crates/builtins/src/locale.rs`(+146)（shell locale）与 stealth locale（测试）。
- 主题：`ui/theme/accent-hue.ts` **+88 新增**（OKLCH 派生 accent hue，避开主题主色、保证对比度），TUI theme data 大改（N/A），`config/provider-icons.ts` **+350 新增**（模型 provider 图标导入/规范化，TUI）。
- 性能热点（本域相关）：LSP watched-files 流式 rescan（`2edafd5913`）、LSP 15min idle、mentions 历史 relist 跳过（`864fa83d0f`）、Mermaid 边路由（`f635be4a95`）、`perf(coding-agent): skip unnecessary work in Bash output previews`、`retain only visible wrapped shell tail`。

---

## 3. P0 / P1 / P2（新增）

> 判定：P0=正确性/安全/协议破坏；P1=高价值能力或正确性缺口；P2=次要/加固/性能；N/A=不适用。

| ID | 级别 | 项 | 上游落点 | 下游现状（rg 判定） | 判定 |
|---|---|---|---|---|---|
| D10-P0-1 | **P0** | **TypeScript 语言服务 tsserver 子进程退出被当作「无诊断」**：wrapper 仍存活并回空结果，agent 误判代码干净 | `lsp/client.ts` `TSSERVER_EXIT_LOG` + `recordClientExit` + reload→restart；`lsp/servers.ts` | 下游 `lspServerProcess.ts` 仅处理进程退出，无 `window/logMessage` 类型 1 解析；`lspServerReloadCore.ts` 对非 rust 一律 `configure`（不重启） | **缺失** |
| D10-P1-1 | P1 | LSP 跨 checkout / 嵌套 worktree 解析：诊断、引用、补全按文件真实 checkout 扫描与打开 | `lsp/client.ts`（`realPathOf`/`foreignCheckout`/`workspaceDocumentPath`）、`lsp/completeness.ts`、`lsp/tool.ts`、`lsp/writethrough.ts` | 下游 `lspCompleteness.ts` 只按 `input.root` 扫描；无 foreign checkout；`lspSessionManager`/`lspPathUtils` 无该语义 | **缺失** |
| D10-P1-2 | P1 | eval 文件写入进入 commit/changes 归因：eval cell 与 `write()` 写的文件被 `recordFileChange` 记录 | `eval/touch-log.ts`、`eval/write-bridge.ts`、`eval/touch-hook/**`、`eval/js/shared/file-tracking.ts`（依赖 native `TouchSession`） | 下游 `eval/jsPreludeCore.ts` 仅 `bash()`；`evalSessionCore`/`evalToolBridge*` 无 `recordFileChange`/journal/touch | **缺失**（`write()` 子集可先做，无需 native） |
| D10-P1-3 | P1 | computer `act`/`expect`：自然语言选元素并执行/断言窗口状态（judge + AX ref） | `tools/computer/act.ts`、`tools/computer.ts`、`src/act/decide`、`src/act/candidates` | 下游 `aiRuntime/ide/computer/**` 有 AX/input/capture/displayKeeper，但无 `win.act`/`win.expect`/judge 选取 | **缺失** |
| D10-P1-4 | P2 | eval Python 常驻内存保护：空闲释放(2GB)、reset 提示(4GB)、每轮探测 | `eval/py/memory-guard.ts`、`prompts/system/python-memory-notice.md` | 下游 `evalResourceCore.ts` 只有硬 `memoryLimitBytes`；无 turn-end 空闲释放/reset 提示 | **缺失** |
| D10-P1-5 | P2 | plan 审批「无操作压缩」不应失败/不应切到计划模型 | `packages/agent/src/compaction/errors.ts`、`modes/controllers/command-controller.ts`、`session/session-maintenance.ts` | 下游 `planModelTransitionCore.ts`/`planApprovalCore.ts`/`planAutosaveCore.ts` 无该 `ManualCompactionNoOpError→ok` 语义 | **缺失** |
| D10-P2-1 | P2 | LSP watched-files rescan 流式化（按目录 `onFiles`，控制大仓内存） | `lsp/watched-files.ts`（#20853） | 下游 `lspWatchedFilesForwarder.ts` + `lspWatchTree.ts` 按层 `readdir` 收集，未流式 | **缺失**（大仓性能） |
| D10-P2-2 | P2 | LSP 默认 server idle 15min（可 0 关闭） | `lsp/config.ts` `DEFAULT_IDLE_TIMEOUT_MS` | 下游 `lspServerProcess.ts` `LSP_IDLE_TIMEOUT_MS = 10min` | **差异**（调参即可） |
| D10-P2-3 | P2 | SSH 远端编辑 cksum 原子回写（同一条远端命令内校验+写，关闭 TOCTOU） | `ssh/file-transfer.ts`、`internal-urls/ssh-protocol.ts` | 下游 `remoteWriteGuardCore.ts` 用 mtime/size 预检 + SFTP 写（预检与写之间有窗口）；`ideSshUrlCore` 拒绝符号链接/目录 | **部分**（加固） |
| D10-P2-4 | P2 | SSH multiplexing 可关闭（不传 ControlMaster 系列，尊重 ssh_config/wrapper） | `ssh/connection-manager.ts`、`ssh/settings.ts` | 下游 `sshConfigCore.ts`/`sshPoolCore.ts` 无该 opt-out 设置 | **缺失** |
| D10-P2-5 | P2 | 密钥脱敏跨 pass 定点（避免破坏 prompt-cache 前缀） | `secrets/obfuscator.ts` | 下游 `aiRuntime/core/secrets/obfuscatorCore.ts`（自研）未见 origin/定点逻辑 | **缺失**（如命中缓存问题） |
| D10-P2-6 | P2 | security scan 记录 AI credits（`aiuNano`/`aiuUnknownCalls`） | `security/contracts/*`、`security-scan.ts` | 下游 `securityScanCore.ts`/`securityScanRpc.ts` 无该指标 | **缺失** |
| D10-P2-7 | P2 | 主题 accent hue 派生（OKLCH 避主色 + 对比度） | `ui/theme/accent-hue.ts` | 下游 renderer 用固定 `--void-*` 令牌，无 oklch/accent 派生 | **不适用**（TUI/tern；仅参考） |
| D10-P2-8 | P2 | provider 图标导入/规范化（models.yml `providerIcons`，64px PNG） | `config/provider-icons.ts` | 下游 settings 无该能力 | **不适用**（TUI） |
| D10-P2-9 | P2 | mnemopi 引擎修复（预览居中、embedding 拒绝隔离、首轮有界、NULL-safe trim） | `packages/mnemopi/src/**` | 下游自研 `memory/mnemopiBackend.ts` 为 JSON bank，不是引擎；引擎在 worker 19.2.1 | **依赖 P0-01** |
| D10-P2-10 | P2 | hindsight outbox 顺序与 mental-model 预算 | `hindsight/outbox.ts`、`hindsight/settings.ts` | 下游无 hindsight 后端 | **不适用/可选新后端** |

---

## 4. 补充任务卡

### T1（P0）LSP tsserver 退出检测与 reload 重启
- 目标：`src/main/utils/aiRuntime/ide/lsp/lspJsonRpcClient.ts`（解析 `window/logMessage` type=1 且 `^\[tsclient\] \[tsserver\] Exited`）、`lspServerProcess.ts`（标记 error 并 reject pending）、`lspServerReloadCore.ts`（`typescript-language-server` 的计划改为 `restart`）、`lspSessionReloadOps.ts`。
- 验收：伪造 tsserver 退出日志后，`lsp` 诊断返回明确错误/「重启分析器」而非「No issues」；`lsp reload` 重建 wrapper 子进程；Jest 覆盖正常退出与 wrapper 存活两种情况。

### T2（P1）LSP 跨 checkout/worktree 解析
- 目标：`lsp/lspCompleteness.ts`（`root` 改为「文件所在 checkout」）、`lspSessionManager`/`lspPathUtils`（新增 `realPathOf`/`foreignCheckout`/`workspaceDocumentPath`）、`lspWatchedFilesForwarder`/文档打开路径。
- 验收：嵌套 worktree 内文件的引用/诊断走其真实 checkout；同一宿主多别名共享 HOME/符号解析；符号链接路径不进主仓索引；Windows 大小写归一。

### T3（P1）eval 写入 journal + touch
- 目标：`eval/jsPreludeCore.ts`（`write()` 走 host）、`evalSessionCore.ts`、`evalToolBridgeCore.ts`，新增 `eval/touchLogCore.ts`/`eval/writeBridgeCore.ts`（Node 版）；native 侧待 19.4.1 `TouchSession` 到位后接 `PI_TOUCH_SOCK`/Python hook。
- 验收：eval cell 写/改/删文件出现在 commit draft 与 eval 卡片 `changes`；`commit` 不再把 eval 写入列为 Unrecorded；中断的 cell 的 `finally` 写入仍落地；无 session journal 时零开销。

### T4（P1）computer act / expect
- 目标：新增 `src/main/utils/aiRuntime/ide/computer/actCore.ts`（AX 候选 + judge 选取 + ref 执行），在 computer 工具 schema/代理暴露 `act`/`expect`，接 settings gate（`computer.act`）与 `dry_run`/`threshold`；复用现有 `ax.ts`/`inputSupervisor`。
- 验收：文本意图选中 AX 元素并 press/type/setValue；低置信时二次截图；`expect` 返回 pass/fail 与证据；`dry_run` 不改状态；明暗主题/多窗口不越权；单测覆盖候选过滤、wrapper 角色、引号解析。

### T5（P2）LSP 大仓内存与 idle
- 目标：`lspWatchedFilesForwarder.ts`+`lspWatchTree.ts`（rescan 按目录 `onFiles` 流式，限制并发 stat）、`lspServerProcess.ts`（idle 15min 可配）。
- 验收：百万文件目录 rescan 峰值内存有界；丢失变更后 rescan 不 OOM；idle=0 时永不自动关闭；状态日志含 walked/reported/ms。

### T6（P2）SSH 远端编辑原子化 + multiplexing
- 目标：`ssh/remoteWriteGuardCore.ts`（增加 cksum 守卫，或 `ideSshUrlCore` 用单条远端命令校验+写）、`sshPoolCore.ts`/`sshConfigCore.ts`（`multiplexing:false` 不传 ControlMaster 系列）、settings catalog 增 `ssh.multiplexing`。
- 验收：预检后远端被改则拒绝写且文件不变；符号链接/目录/特殊文件拒绝；关闭 multiplexing 后每次独立连接、尊重 ssh_config；Windows/POSIX 均通过。

---

## 5. 不搬运项及理由

| 项 | 理由 |
|---|---|
| DAP `client.ts`/`session.ts` 全部改动 | 纯重构（去重传输/启动/断点树），无契约或行为变化；下游 `aiRuntime/ide/dap/**` 已更完整（reuse/probe/soak），照搬反而降级 |
| `launch/terminal-lines.ts`、`launch/terminal-output.ts` | 面向 `omp` 服务日志回放，非 IDE 终端；下游终端用 `@xterm/xterm`（含 ProgressAddon），语义不同 |
| `packages/tui/**` 终端输入/主题数据 | TUI 专用；下游 renderer/xterm，且 66 号已整体排除 tui |
| 应用级 i18n | 上游本区间无应用 i18n 改动；仅 shell `locale.rs`（随 native/worker） |
| Jinja 提示词语法迁移 | 下游自有 prompt 装配；01 轨道 B-16 已判 P2/N/A，仅按工具语义同步文案 |
| `goals/`、`plan-mode/` 状态机 | 源码本区间未变；仅测试重写 |
| `security/remediation.ts` | 上游删除该模块，下游无对应，反向 |
| ACP plan 审批拒绝 | 下游无 ACP 客户端 |
| `auto-graph/chart-svg.ts`、Mermaid 边路由 | 上游图表工具链；下游若无 auto-graph/tern 渲染则 N/A |
| `sshfs-mount.ts` 删除 | 下游无 sshfs 挂载，用 SFTP/exec |
| `computer/worker.ts` 整文件 | 大改为 Bun/worker 专用实现；下游 computer 架构不同，只取 act/expect/owner-state 语义 |
| `crates/shell/approval.rs`、`eval/touch-hook` native 依赖 | 依赖 19.4.1 native leaf（P0-01/P0-02），未升级前不可用 |

---

## 6. 风险

1. **伪「干净」风险**：D10-P0-1 是最高危——tsserver 实际已死但 wrapper 回空，agent 会认为「无诊断」并交付未验证代码。下游当前 reload 对 TS 只做 `configure`，不重启子进程。
2. **归因缺口**：eval 任意写文件不入 journal，`commit` 可能把 agent 实际改动列为 Unrecorded 或漏掉冲突检测（D10-P1-2）。
3. **Bun-only 依赖**：上游 LSP/DAP/eval/SSH/computer 源大量 `Bun.spawn`/`Bun.file`/`bun:sqlite`/`Bun.connect`，直接搬运到 Electron main 会崩；必须逐处改写（本报告已按行为语义而非代码复制登记）。
4. **native 版本偏斜**：`TouchSession`/`analyzeBashApproval`/`MessageCounter` 等 19.4.1 新导出在 19.2.1 leaf 不存在；T3 的 touch 全量与 bash AST 审批必须等 P0-01/P0-02。
5. **提示词/设置体系冲突**：上游 Jinja prompt 与中央 settings registry 与下游自研体系不同，不能照搬；只同步具体设置键（`ssh.multiplexing` 等）。
6. **plan 修复易遗漏**：状态机不变但 controller/session-maintenance 的行为修复可能被「源码无 diff」误判为无变更；下游 `planModelTransitionCore` 需单独核对。
7. **SSH 预检 TOCTOU**：下游 mtime/size 预检与 SFTP 写之间存在窗口，远程并发写可能被覆盖；上游 cksum+单命令方案更强但需改写远端命令。

---

## 7. 证据索引

- `git diff --stat 0ba99d7b35 HEAD -- packages/coding-agent/src/lsp` / `-- src/dap` / `-- src/eval` / `-- src/ssh` / `-- src/tools/computer` / `-- src/secrets` / `-- src/security` / `-- src/cleanse` / `-- src/hindsight` / `-- src/memories` / `-- packages/mnemopi/src` / `-- src/config` / `-- src/ui/theme`
- 关键提交：`98ce7d5384`（tsserver 退出）、`af4bdcb8f2`/`8692a4dc4b`（跨 checkout）、`2edafd5913`（watch rescan 内存）、`3bd7b67520`（诊断去重）、`399e38f224`/`9e6a8c7ab6`/`06d04887cf`（ssh edit cksum）、`e10fa2f28a`（eval touch）、`224cc0f278`/`8f407c24c0`（computer act）、`858d055d2b`（plan no-op compaction）、`5f1895b98c`（goal 预算 eval）、`ba091d29f1`/`4c1dfac2dd`（mnemopi）、`136094e77f`/`a17177b7ae`（hindsight outbox）。
- 下游核对文件：`src/main/utils/aiRuntime/ide/lsp/{lspServerProcess,lspServerReloadCore,lspCompleteness,lspWatchedFilesForwarder,lspWatchTree}.ts`、`.../dap/dapSessionManager.ts`、`.../eval/{jsPreludeCore,evalSessionCore,evalToolBridgeCore,evalResourceCore}.ts`、`.../computer/**`、`.../ssh/{sshPoolCore,remoteWriteGuardCore}.ts`、`.../chat/ideSshUrlCore.ts`、`.../memory/mnemopiBackend.ts`、`.../goals/goalModeRuntime.ts`、`.../core/secrets/obfuscatorCore.ts`。
