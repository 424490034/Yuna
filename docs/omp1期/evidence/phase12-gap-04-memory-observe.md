# 第十二期 G4 记忆/压缩/可观测/诊断 — 遗漏扫描（新增候选）

> 上游：`D:\code\oh-my-pi` HEAD `ec6b512c22`（v19.5.1+34），基线 `2c974c4c29`（v19.4.1），区间 `2c974c4c29..HEAD`。
> 下游：`D:\code\me\yuan-platform`（`vite`）。
> 性质：**只读**扫描；不重复 `70-第十二期OMP同步清单.md` §2/§3 已登记项，仅找**新增候选**。唯一写入本文件。
> 扫描范围：`coding-agent/src/{mnemopi,eval,hindsight,autoresearch,perf,debug,lsp,spotlight,size-bench,wm-bench,auto-graph}/**`、`packages/{mnemopi,snapcompact,stats}/**`、`crates/{vfs,vcs,xfs,iso}/**`。
> 分级：P1 高价值/正确性；P2 次要/可选；P3 记录/延后；N-A 架构不适用或已由他轨登记。

---

## 1. 概览

- **本轨体积**：`coding-agent/src` 相关目录 114 文件（+11458/−2625），`packages/{mnemopi,snapcompact,stats}/src` + `crates/{vfs,vcs,xfs,iso}` 共 86 文件（+4613/−7649）。大量为 `packages/mnemopi` 的**删除性重构**（−7649：删 shmr/typed-memory/webbul/plugins 等数百行）与 `crates/vfs` 变更追踪引擎重写。
- **已覆盖（不再重复）**：记忆/压缩主体（`phase12-07`：denseMinCosine、snapcompact 帧形状、hindsight outbox、eval JS 取消/Python asyncio、压缩方法注册表/smolscan/spotlight/idle-gate）与基础设施（`phase12-08`：stats 符号链接 OOM、sloppy 统计、perf CPU 采样、LSP venv/SourcePolicy/IdentitySplit、debug 目录、size/wm-bench）已在 70 号 §2/§3 登记。
- **本轮新增价值点集中在 4 处此前未细化的能力面**：
  1. **LSP 工作区诊断的操作者安全门**（`lsp.workspaceDiagnostics`，执行项目受控检查器）——T08 只登记了 `LspSourcePolicy`（projectConfig/localBinaries），未含此项。
  2. **eval 代码执行的文件写入追踪（touch-hook）**——Python/Node/Bun 预载 + 内嵌 shell 共享 touch 通道，pre-write 快照，支撑改动上报/审批；下游 eval 无此机制。
  3. **eval 环境变量透传白名单**（`eval.envPassthrough.{names,prefixes}`）——provider 密钥保持阻断；下游 eval 无。
  4. **mnemopi 记忆库 store 移出主线程**——worker 持有 SQLite，recall/retention/consolidation 不阻塞事件循环；下游自有 JSON/memdir 后端在主线程做全量文件 IO。
- **明确 N/A 面**：`crates/{vfs,iso,xfs}` 内部逻辑（随 `ide-natives`/worker 重编带入）、`debug/**`、`size-bench`/`wm-bench`、`autoresearch`、`hindsight` 实现、snapcompact 新帧轴均按 T07/T08/T10 口径不重复搬运。

---

## 2. 新增候选表

| ID | 级别 | 候选 | 上游落点/依据 | 下游现状 | 下游落点 |
|---|---|---|---|---|---|
| G4-01 | **P2** | **LSP 工作区诊断操作者安全门**：`lsp.workspaceDiagnostics`（默认开，仅操作者层可设）；`diagnostics file="*"` 运行项目受控检查器（`cargo check`/`npx tsc --noEmit`/`go build`/`pyright`），仓库不能自开 | `lsp/settings.ts`（`cfgLspWorkspaceDiagnostics`+`cfgOperatorLspWorkspaceDiagnostics`）、`lsp/tool.ts`（`"*"` 分支门禁） | **部分/缺安全门**：下游有 `cleanse`（执行 `tsc --noEmit` 等）与 LSP 诊断聚合，但无「仅操作者层、项目不可开」的统一门，仓库可通过配置触发项目代码执行 | `src/main/utils/aiRuntime/ide/lsp/*`、`ide/cleanse/*` |
| G4-02 | **P2** | **eval 代码执行文件写入追踪（touch-hook）**：`PYTHONPATH`/`NODE_OPTIONS`/`BUN_OPTIONS` 注入 `_omp_pyhook.py`/`_omp_touch.cjs`，经 `PI_TOUCH_SOCK/ID/SYNC` 共享 daemon 通道，pre-write 快照 + 触及即报，内嵌 shell 同契约；支撑「代码执行改了哪些文件」的上报/审批 | `eval/touch-hook/**`（`_omp_pyhook.py` +536、`_omp_touch.cjs` +419、`env.ts` 重写、`sitecustomize.py`）、`crates/vfs/src/changes.rs`（+810 变更作用域） | **缺失**：`ide/eval/` 有 Python/JS 工具桥与 `evalIdleWatchdog`，但无「被执行代码改动文件」追踪；selective commit 仅靠 git diff，不掌握 eval 内写入 | `ide/eval/*`（Python 桥 spawn env）、`ide/chat/commit/*`（消费改动源） |
| G4-03 | **P2** | **eval 环境透传白名单**：`eval.envPassthrough.names`/`.prefixes` 让 Python kernel（及 Python 托管工具运行时）继承指定 env 名/前缀，**provider API key 始终阻断**；kernel 可用性缓存键纳入透传设置 | `eval/settings.ts`（`cfgEvalEnvPassthroughNames/Prefixes`、`evalEnvPassthrough`）、`eval/py/kernel.ts`（`availabilityKey` 纳入 `envPassthroughKey`）、`eval/py/runtime.ts`（`EnvPassthrough`/`filterEnv`） | **缺失**：`ide/eval/` grep `envPassthrough|filterEnv|inheritEnv` 无匹配；Python 桥未见受控透传语义 | `ide/eval/evalToolBridgePythonCore.ts`、`ide/eval/pythonToolBridgeCore.ts` |
| G4-04 | **P2** | **mnemopi 记忆库 store 移出主线程**：每 bank 驻 `store-worker`（持有 SQLite），recall/retention/consolidation 不在事件循环执行；idle unref、调用中 ref、worker 死后重开 | `mnemopi/bank.ts`（+279 新）、`mnemopi/store-protocol.ts`（+88 新）、`mnemopi/store-worker.ts`（+150 新）、`mnemopi/state.ts`（468 行重构，#22061） | **部分/未 offload**：`ide/memory/mnemopiBackend.ts`（~9.7KB JSON+FTS）、`localBackend.ts`（~6.2KB memdir 文件）均主线程同步文件 IO；大库并发时可能卡事件循环 | `ide/memory/mnemopiBackend.ts`、`ide/memory/localBackend.ts`（引入 worker/异步化） |
| G4-05 | P3 | **eval mentionable preludes**：`@int:` 面板列出 eval prelude，插入 `help://eval/<name>`，提交含该 mention 的 prompt 即会话级开启（computer/browser），写 session override 不落盘 | `eval/mentionable-preludes.ts`（+72 新：`MENTIONABLE_PRELUDES`/`switchPrelude`）、`eval/preludes.ts` | **部分**：`ide/eval/evalPreludeHostCore.ts` 有 prelude 宿主，但无「mention→prelude 开关」桥接 | `ide/eval/evalPreludeHostCore.ts`、mention 解析层 |
| G4-06 | P3 | **eval Python 系统解释器发现 + kernel 可用性缓存键**：Windows `WindowsApps` Store 别名排到末位（版本探针拒绝 stub）；`availabilityKey` 纳入 env passthrough/设置 | `eval/py/venv.ts`（`systemPythonCandidates`）、`eval/py/kernel.ts` | **待核验**：下游 Python 解释器发现路径未体现 Store 别名排序 | `ide/eval/*`（Python runtime 解析，若启用托管解释器） |
| G4-07 | P3 | **LSP 目录 rename 配对 / 符号链接祖先改名 / 身份分裂与索引进度展示**：rename 路径按服务器打开拼写、符号链接祖先改名目录项、`$/progress` 显示「indexing: …」与 `LspIdentitySplit` 诊断 | `lsp/tool.ts`（`enumerateRenamePairs` 重构、`describeIdentitySplit`、`describeActiveProgress`）、`lsp/client.ts` | **部分**：`ide/lsp/lspWorkspaceEditApply.ts`/`lspNestedRoot.ts` 有改名与嵌套根，但无身份分裂/索引进度呈现（T08 已把 SourcePolicy/IdentitySplit 记 P2，此条仅补 rename/进度细节） | `ide/lsp/lspWorkspaceEditApply.ts`、`ide/lsp/lspJsonRpcClient.ts` |
| G4-08 | P3 | **auto-graph 表格自动图表化**：`tui.autoGraph: smart` 两轮 judge 为 assistant 表格选图（sankey/treemap/scatter/calendar heatmap/scorecard），产出 SVG | `auto-graph/{planner,chart-plan,chart-svg,table-data}.ts`（+≈4000） | **N-A/可选**：下游 Electron 渲染 markdown 表格为纯文本，无自动图表；TUI 特性、依赖 judge 角色 | `src/renderer/.../features/yuna`（表格渲染，需产品决策） |
| G4-09 | P3 | **eval completion 模型角色 `@role` + 重试回退候选**：`completion` 支持 `@role[:level]` 解析 + `appendRetryFallbacks`；`getSupportedStandardEfforts` | `eval/completion-bridge.ts`（+109） | **待核验**：下游 eval completion 的模型角色解析/回退链 | `ide/eval/*`（completion 桥，若存在） |

> 计数：**P1=0，P2=4（G4-01/02/03/04），P3=5（G4-05~09）**，N-A 见 §4。

---

## 3. 重点项详述（Top）

### G4-01 LSP 工作区诊断操作者安全门（P2）
- **上游**：`lsp/tool.ts` 在 `action==="diagnostics"` 且 `file==="*"` 时先查 `cfgOperatorLspWorkspaceDiagnostics`，关闭即返回提示而非执行；`lsp/settings.ts` 新增三设置全部经 `operatorValue(...)`，**项目层不可覆写**（`condition: lspWorkspaceDiagnosticsNotProject`）。原因是 `"*"` 会跑 `cargo check`/`npx tsc --noEmit`/`go build`/`pyright`，即**执行项目受控代码与配置**。
- **下游**：`ide/cleanse/*` 存在运行 `tsc --noEmit` 的等价能力（`cleanseServiceStream`/`executorAdapter`），`ide/lsp/*` 有诊断聚合；但 `grep workspaceDiagnostic|tsc --noEmit` 显示执行点分散于 cleanse，**无「仅操作者层可开启、仓库不可自开」的统一安全门**。
- **价值**：安全边界——把一个可能执行不可信仓库代码的诊断动作收敛为操作者显式授权，避免「打开项目即跑其 checker」。**建议 P2，先与 cleanse 合流加门，不新增第二套执行路径**。

### G4-02 eval 代码执行文件写入追踪（P2）
- **上游**：`eval/touch-hook/env.ts` 把 `sitecustomize`（Python）、`_omp_preload.cjs`（Node/Bun）注入 `PYTHONPATH`/`NODE_OPTIONS`/`BUN_OPTIONS`；客户端经 `PI_TOUCH_SOCK/ID/SYNC` 与 daemon 共享 touch 通道，pre-write 请求快照、每步可 flush；内嵌 shell 同契约。`crates/vfs/src/changes.rs`（+810）为「一个工作单元改了哪些宿主文本文件」的变更作用域实现（preimage 比对、超限/二进制/符号链接排除、外部 splice 报告）。
- **下游**：`ide/eval/` 有 Python/JS 工具桥与审批流，但 `grep touchHook|PI_TOUCH|sitecustomize|fileWrite` **无匹配**；selective commit（`ide/chat/commit/selectiveCommitCore.ts`）靠 git diff，未掌握 eval/子进程内的实际写入。
- **价值**：安全与提交保真——掌握「模型通过 eval 跑代码改了哪些文件」，用于审批与选择性提交。**建议 P2**（与 `crates/vfs/changes` 随 worker 重编带入，但下游消费侧需新增）。

### G4-03 eval 环境透传白名单（P2）
- **上游**：`eval.envPassthrough.{names,prefixes}`（数组，默认空）经 `evalEnvPassthrough()` 传给 `filterEnv`，Python kernel 继承指定名/前缀，**provider API key 恒阻断**；`availabilityKey` 纳入 `envPassthroughKey` 避免跨设置复用缓存。
- **下游**：`ide/eval/` grep `envPassthrough|filterEnv|inheritEnv|blockedEnv` **无匹配**；Python 桥未见「白名单透传 + 密钥阻断」语义。
- **价值**：可用性（让 eval 代码拿到必要 env，如代理/工具链变量）同时保安全（不泄漏密钥）。**P2**，落点 `evalToolBridgePythonCore.ts`/`pythonToolBridgeCore.ts`。

### G4-04 mnemopi 记忆库 store 移出主线程（P2）
- **上游**：新增 `bank.ts`/`store-protocol.ts`/`store-worker.ts`，每个 bank 驻单 worker 持有 SQLite，主线程仅 RPC 句柄；idle unref、调用中 ref、worker 崩溃后重开（#22061）。
- **下游**：`ide/memory/mnemopiBackend.ts`（JSON+FTS）与 `localBackend.ts`（memdir 文件）均在主线程同步读写，无 worker/异步化。
- **判定说明**：`phase12-07` 将「store 移出主线程」判为 **N-A/部分**（因下游无向量后端）。但「**大记忆库操作阻塞事件循环**」的**根因与上游一致**（与向量无关），offload 原则对下游 JSON/memdir 后端仍成立。**建议新列为 P2 独立项**：将 recall/save/consolidation 的整库读改写移出主线程或改为增量，避免大库卡 UI。

### G4-05 eval mentionable preludes（P3）
- 上游 `mentionable-preludes.ts` 让 `@int:` 面板插入 `help://eval/<name>`，提交含该 mention 的 prompt 即**会话级**开启 computer/browser prelude（`switchPrelude` 写 session override，不持久化；不可用时回滚）。下游 `evalPreludeHostCore.ts` 有宿主但无 mention 桥接。P3（体验增强，依赖 mention/`@int:` 迁移）。

### G4-06~09（简）
- **G4-06** Python 解释器发现（WindowsApps 别名排后、探针拒绝 Store stub、缓存键含 env）：Windows 环境正确性，P3。
- **G4-07** LSP rename 目录项/符号链接祖先/身份分裂与索引进度展示：多为 T08 已登记项的呈现细节，P3 补。
- **G4-08** auto-graph 表格自动图表化：TUI 特性，Electron 侧 N-A 倾向，P3（产品若要表格可视化再评估）。
- **G4-09** eval completion `@role` + 回退：模型角色解析边缘能力，P3 待核验。

---

## 4. N/A 与排除

| 面 | 上游 | 排除理由 |
|---|---|---|
| `crates/vfs`（changes +810 / msys +369 / touch_server 删除） | `vfs/src/{changes,msys,native}.rs` | 变更追踪/路径引擎，**worker 内部**；下游不直连 vfs（`nativeTypes.ts` 仅 diff/token/fs）。随 `ide-natives` 重编带入（T10）。N-A |
| `crates/iso`（overlayfs +143 / diff +58） | Linux overlayfs 沙箱 + fuse 回退 | 仅 Linux 隔离后端，worker/平台内部；下游 `ide` 无直连。N-A |
| `crates/xfs`（glob +78 / walk/tree） | `{name}` 字面处理、walk 预读预算 | grep/glob 行为细节，已由 T10 P1-2「fs 对拍回归」登记。N-A（不新增） |
| `crates/vcs`（read +769 / mutate +451 / diff +374） | `logCommits`/`readTree*`/`git://show` 依赖 | 已由 T10 P1-1 + 70 号 P0-06（`git://` 协议族）登记。N-A（不新增） |
| `debug/**`（agents +142 / menu 新 / report-bundle +213） | live 子代理/顾问 debug、`/debug` 菜单、report bundle、raw SSE | T08 P3/N-A 已登记「debug：live 子代理/顾问 + 原始流查看器 + CPU 脱敏」。N-A |
| `size-bench`/`wm-bench` | 模型基准 harness | T08 N-A（omp 内部基准，下游无 bench 目录）。N-A |
| `autoresearch` | 提示词/字段清理 | T07 P3 N-A（下游 `ide/research` 为不同实现）。N-A |
| `hindsight/**`（outbox +318 / state +194） | outbox 串行/序号/关机持久化/full-session | T07 P2 已登记（下游 `hindsight` 解析为 `off` 未启用）。N-A（不新增） |
| `packages/mnemopi`（删除性重构 + denseMinCosine） | 删 shmr/typed-memory/webbul/plugins 等；denseMinCosine | T07 P1 已判 N-A（下游 JSON+FTS 无向量）。删除项为上游内部裁剪。N-A |
| `packages/snapcompact`（19.5.1 readerImages catalog-endpoint / dense cutoff） | 帧形状/文本归档/端点点规则 | T07 P1 已登记（下游依赖外部包 + 无 catalog 规则层）。N-A（不新增） |
| `packages/stats`（sloppy-history / symlink walk / gain parseJsonlLenient / trend align） | 统计摄取/遍历/图表 | sloppy→T08 P1-3；symlink→P0-11 已规避；gain 用 `parseJsonlLenient`→P3 公共；trend→N-A（UI 细节）。N-A（不新增） |
| `spotlight/shape/**`（outline/window/dumps/test-runs/seen-collapse/fold） | Spotlight 工具输出整形 | 是 70 §3 T07「spotlight/smolscan 压缩方法」的**实现形态**，已作为压缩方法 P1 登记；不单独计。N-A（去重，见 §5） |
| `perf/**`（sampler/report/wal/aggregate） | 全线程 CPU 采样 `perf.db` | T08 P1-6 已登记（与看门狗采样双轨待决）。N-A（不新增） |
| `eval` JS 取消/Python asyncio/日志渲染 | worker `tool-cancel` 等 | T07 P2 已登记。N-A（不新增） |

---

## 5. 与 70 号去重说明

- **T07 已登记且本轮不重复**：`denseMinCosine`（P1 N-A）、snapcompact 2048 dense / 读取方形状 / 文本归档 / `readerImagesReadResults` catalog-endpoint（P1）、hindsight outbox（P2）、eval JS 单调用取消/Python asyncio/日志渲染（P2）、压缩方法注册表 + spotlight/smolscan/idle-gate（P1）、超大工具输入整交换折叠（P1）、shake 不改 args（P0）。
- **T08 已登记且本轮不重复**：stats 符号链接 OOM（P0 已规避）、sloppy 统计解析（P1）、perf CPU 采样 `perf.db`/`/perf`（P1）、LSP venv 注入（P1）+ `LspSourcePolicy`/`LspIdentitySplit`（P2）、debug 目录（P3/N-A）、size/wm-bench（N-A）、`SessionState.continueShortcuts` 等协作态（P1）。
- **T10 已登记且本轮不重复**：vcs 新能力（P1）、fs grep/glob 对拍（P1）、crates shell/edit/web/ast/iso/vfs 内部逻辑（N-A，随 worker 重编）。
- **本文件相对 T07/T08 的净新增**：
  1. G4-01 把 T08「LSP SourcePolicy」之外、此前未拆出的 **`lsp.workspaceDiagnostics` 执行门**单列（安全）。
  2. G4-02/03 **eval touch-hook 写入追踪** 与 **eval env 透传白名单** 均为 T07 eval 条目未覆盖的新能力面。
  3. G4-04 把 T07「store 移出主线程」从「N-A」改为对下游 JSON/memdir 后端**可执行的 P2 offload**（根因与向量无关）。
  4. G4-05~09 为 P3 细节补录（mention→prelude、Python 解释器发现、LSP rename/进度、auto-graph、completion 角色）。
- **`spotlight/shape`**：虽体量大（shape.ts +383、outline +129、run +74），但其定位属 T07 已登记的「spotlight 压缩方法」，故不单列候选，仅在本文件 §4 显式记录其实现形态，避免与他轨重复计点。

---

## 6. 建议摘要

- **优先级结论**：本轨**无新增 P1**（高价值/正确性项均已由 T07/T08/T10 覆盖）；净新增 **4 项 P2 + 5 项 P3**。
- **P2 建议顺序**（性价比）：
  1. **G4-04 记忆库 offload**（P2）：下游 JSON/memdir 后端主线程整库 IO 是真实卡顿根因，offload/增量改造收益直接，且不依赖外部包。
  2. **G4-02 eval 写入追踪**（P2）：支撑审批与选择性提交保真，与 `crates/vfs/changes` 随 worker 升级可低成本接入消费侧。
  3. **G4-03 eval env 透传白名单**（P2）：小改动、直接提升 eval 可用性且不泄密钥。
  4. **G4-01 LSP 工作区诊断安全门**（P2）：安全收敛，建议与 `cleanse` 合流加「操作者层」门，避免双套执行路径。
- **P3 记录**：mention→prelude（G4-05）、Python 解释器发现（G4-06）、LSP rename/进度（G4-07）、auto-graph 表格图表化（G4-08，Electron 侧 N-A 倾向）、eval completion `@role`（G4-09）。
- **不建议搬运**：`crates/{vfs,iso,xfs,vcs}` 内部逻辑、`debug/**`、`size/wm-bench`、`autoresearch`、`hindsight` 实现、`packages/{mnemopi,snapcompact,stats}` 的 N-A 面（均随 worker/natives 升级或下游架构不同而排除）。
- **待决（供 Sir 拍板）**：
  - Q1：G4-04 记忆库 offload 是否纳入本周期（受益明显但触碰 `ide/memory/*` 主链）。
  - Q2：G4-02 eval 写入追踪是否与 selective commit 审批合流（需定义「eval 改动」与「git diff 改动」的合并语义）。
  - Q3：G4-08 auto-graph 是否在 yuna 表格渲染落地（TUI 特性移植到 Electron 的取舍）。
  - Q4：G4-01 安全门与现有 `cleanse` 执行路径的收敛方式（单门挂载 vs 双规）。
