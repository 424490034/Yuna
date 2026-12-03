# 第十一轮 R7-07：LSP / DAP / 编辑器智能 / 诊断与代码动作

> 角色：第十一轮 OMP 同步第七轮（R7）探索代理 R7-07。
> 上游只读：`D:\code\oh-my-pi`，基线 `v19.2.1`（`b55cd1bb`）→ 交付目标 `v19.4.0`（`b28a3d93`）；分析 HEAD `2c974c4c`（tag `v19.4.1`，未发版，不采用）。
> 下游：`D:\code\me\yuan-platform`（分支 `vite`，worker 锁 `19.2.1`；工作区存在其他会话改动）。
> 性质：**只读分析 + 只写本文件**。未改业务代码、未改上游、未提交、未安装、未构建。
> 输入：`66`（§2 P0-13 / §3 P1）、`67`（§4 任务卡，尤其 §4 `10-delivery` P0-13）、`phase11-r5-02`、`phase11-r6-11`；既有 `25-DAP迁移可行性`、`46-第八期edit与AST诊断`。
> 日期：2026-12-03。

---

## 1. 结论摘要

1. 上游 19.2.1→19.4.0 的 LSP 变化可归为六类：**tsserver 退出识别（P0-13）**、**跨 checkout（符号链接/工作树）解析**、**诊断去重与严重度排序**、**请求在冷索引期间被 `ContentModified(-32801)` 取消后的重试**、**退出错误传播**、**工作区级检查器空结果语义**。DAP 侧主要是 `#openSession` 生命周期合并、socket 连接失败快速失败与 debugpy 缺模块友好错误，**能力面增量很小**。
2. 下游 LSP 已相当成熟：会话池并发去重/崩溃重建（`lspSessionPool.ts`）、拉取诊断去重账本（`lspDiagnosticsLedger.ts`）、推送合并（`lspDiagnosticsCoalescer.ts`/`lspDiagnosticsStore.ts`）、代码动作 source 菜单合并（`lspCodeActions.ts`）、完整性提示（`lspCompleteness.ts`）、嵌套根展开（`lspNestedRoot.ts`）、rust-analyzer 重载策略（`lspServerReloadCore.ts`）均已具备。**P0-13 之外，"生命周期并发"基本已被下游会话池覆盖，不是缺口**。
3. 真正的未登记缺口集中在三处：**(a) 跨 checkout/符号链接解析完全缺失**（下游 lsp 目录 grep `worktree|symlink|realpath|checkout` 为空）；**(b) 诊断只去重不按严重度排序**；**(c) tsserver 退出后的错误传播/快速失败只到日志层**。三者都不依赖 worker 升级，可独立搬运。
4. 共登记 **7 条新候选**（不含 P0-13）：建议**立即搬运 2 条**（跨 checkout 解析、诊断排序），**与 P0-13 合并 1 条**（退出错误传播），**随跨 checkout 搬运 1 条**（-32801 重试），**先比对后决定 1 条**（工作区空结果语义），**随手补 1 条**（debugpy 友好错误），**不搬仅登记 1 条**（LinterClient CLI 抽象，与 `cleanse` 重复）。
5. 与既有文档关系：DAP 主体已由 `25-DAP迁移可行性` 覆盖，本轮 19.4.0 DAP delta 仅作增量；edit/AST 由 `46-第八期edit与AST诊断` 覆盖，本文不重复。P0-13 已由 `66:38`/`67:142` 登记；本文其余候选需回填 `66 §3` P1 或新编号。
6. 待决 **5** 项（§7）：跨 checkout 是否纳入 P1、诊断排序优先级、工作区检查与 `cleanse` 边界、`lsp.shared`/daemon 架构差异、LinterClient 是否吸收。

---

## 2. 上游能力盘点

### 2.1 LSP client / server 生命周期

| 能力 | 上游证据 | 说明 |
|---|---|---|
| 客户端身份键与并发锁 | `lsp/client.ts:1541` `clientKey`（command+cwd+args/initOptions/settings/languageId）；`:1637` `getOrCreateClient`；`clientLocks` 去重（`:220` 附近） | 同一身份并发只启动一次；初始化成功后才发布为 ready |
| 重载屏障 | `client.ts:97` `clientReloadBarriers`；`:1561` `shutdownStaleClients`；`:1674` 内 `invalidatedClientKeys` | reload 期间不启动新身份，避免旧进程未停又起新进程 |
| 优雅关停（按实例） | `client.ts:2612` `shutdownClientInstance`（先从注册表按身份移除，再 shutdown/exit/强杀，返回是否确认退出）；`:2649` `shutdownClientServer`（共享服务器先 `MUX_RESTART_METHOD`） | 关停预算超时视为失败，restart 报告需据此判定 |
| 空闲回收 | `client.ts:322`-`:407` idle checker；`config.ts:469` `DEFAULT_IDLE_TIMEOUT_MS = 15*60*1000`（`0`/负值禁用） | 19.4.0 默认 15 分钟；下游默认 10 分钟且可配，非缺口 |
| 转发文件变更不计活动 | `client.ts:1203` `ownWatchedFiles` 用 `writeNotification`（不 stamp `lastActivity`） | 避免繁忙工作区把空闲服务器永久钉住（issue #20451）；下游已等价处理（见 §3） |
| 进程退出兜底 | `client.ts:1762` 附近 `proc.exited` 拼 stderr 生成退出错误并 `recordClientExit` | 与 P0-13 同一退出链路 |

### 2.2 tsserver 退出解析（P0-13）

| 能力 | 上游证据 |
|---|---|
| 识别 TS 语言服务器 | `client.ts:1401` `TYPESCRIPT_LANGUAGE_SERVER_BASENAME_RE`；`:1404` `isTypeScriptLanguageServerClient` |
| 退出日志正则 | `client.ts:1402` `TSSERVER_EXIT_LOG = /^\[tsclient\] \[tsserver\] Exited(?:\. Code: \| with error\. )/` |
| 通知分支 | `client.ts:746` `window/logMessage` 且 `isTypeScriptLanguageServerClient`：命中则 `client.status="error"`，`recordClientExit(...)`，`resolveProjectLoaded()` |
| 退出错误记账 | `client.ts:1412` `recordClientExit`：`clientExitErrors`（`:88`）记录首次错误，拒绝并清空全部 pending |
| 请求前快速失败 | `client.ts` `sendRequestOnce` 内 `clientExitErrors.get(client)` 命中即 reject（约 `:2740`） |
| reload 时重启而非刷新 | `servers.ts:264` `typescript-language-server` 或 `isTypeScriptLanguageServerClient` → `restartServer`（`:267`） |
| 回归测试 | 提交 `98ce7d5384` 新增 `test/tools/lsp-regressions.test.ts`：`restarts typescript-language-server on single-file/workspace reload without configuration change (#19238)` |

> 说明：这是 66 已登记的 P0-13。其本质是「wrapper 存活但 tsserver 子进程已死，wrapper 仍返回空成功」，所以仅靠进程级退出（下游 `lspServerProcess.handleExit`）无法识别，必须解析 wrapper 的 `window/logMessage`。

### 2.3 Diagnostics（推送 / 拉取 / 去重 / 排序 / 延迟注入）

| 能力 | 上游证据 | 说明 |
|---|---|---|
| 推送+拉取合并 | `client.ts:716` `mergeDiagnosticLists(pulled, push)`；`utils.ts:86` 按 range+source+message 去重、保持顺序 | 双模式服务器保留推送诊断 |
| 去重+严重度排序 | `utils.ts:50` `sortDiagnostics`（severity→line→col→message）；`:66` `uniqueSortedDiagnostics`（按 range+message 去重后排序）；`diagnostics.ts:703` 改用 `uniqueSortedDiagnostics` | 19.4.0 新增 `uniqueSortedDiagnostics` 并替换手写去重+`sortDiagnostics` |
| 跨轮增量账本 | `diagnostics-ledger.ts:12` `DiagnosticsLedger.reduce`；`:8` `diagnosticIdentity`（裁掉 `path:line:col` 前缀） | 同根因、位置变化的诊断视为同一条 |
| 延迟注入 | `deferred-diagnostics.ts:8` `DeferredDiagnostics`；`WritethroughDeferredHandle`（begin/finalize/onDeferredDiagnostics） | 慢服务器诊断后台取，晚到注入结果 |
| 工作区级检查 | `workspace-diagnostics.ts:115` `detectProjectTypes`（Rust/TS/Go/Python 多标记全收集）；`:151` `interpretEmptyDiagnosticsResult`（非零退出+空输出≠干净）；`:178` `mapWithConcurrency`（并发上限 2）；`:237` `runWorkspaceDiagnostics` | 多语言根不再只跑首个匹配；空输出不误报「无问题」 |
| 完整性提示 | `completeness.ts:28` `missingOccurrencesNote`（natives grep 核对遗漏）；`:89` `locationsNotMentioning`（位置行未含符号名） | 索引不全时只提示不阻断 |

### 2.4 Code actions / 编辑器智能

| 能力 | 上游证据 | 说明 |
|---|---|---|
| 代码动作请求（source 菜单补取合并） | `tool.ts:1725` `textDocument/codeAction`；`:1741` `mergeCodeActions`；`utils.ts:386` `mergeCodeActions`（结构去重追加） | 显式 source 菜单并行取默认+source，单路失败不丢另一路 |
| 代码动作应用 | `utils.ts:411` `applyCodeAction`：command 直接执行；无 edit 时 `codeAction/resolve` 兜底；先应用 edit 再执行 command；两者皆空且 resolve 失败时抛明确错误 | resolve 可选语义 |
| 应用工作区编辑 | `client.ts:1161` `applyWorkspaceEditWithLsp`；`client.ts:1063` 处理服务器 `workspace/applyEdit`；`edits.ts:317` `applyWorkspaceEdit` | 反向请求闭环 |
| 重命名/引用跨 checkout | `tool.ts:308` `answerShowsCheckout`；`:931` 用 `workspaceDocumentPath` 归一目标 | 见 2.6 |
| 完整性提示接入 | `tool.ts:1644/1666` references、`:1893` rename 后调用 `missingOccurrencesNote` | 与 2.3 完整性耦合 |

### 2.5 Workspace 索引 / 文件监听

| 能力 | 上游证据 | 说明 |
|---|---|---|
| 服务器自身文件监听接管 | `client.ts:1203` `ownWatchedFiles`（`watchFiles` 默认开，`false` 关闭）；`watched-files.ts` `WatchedFilesForwarder`（并发遍历、丢变更重扫、`.ignore` 等） | TS7 不再自监听，由客户端上报 |
| inotify 上限自适应 | `watched-files.ts` diff（19.2.1→19.4.0）与 `CHANGELOG`「On Linux, language-server file watching now adapts to the inotify watch limit」 | 下游 `lspInotifyBudget.ts` 已覆盖 |
| 工作区文件夹动态增补 | `client.ts:969` `ensureWorkspaceFolders`；`:1005` `addWorkspaceFolders`（一次性通知、并发共享、失败回滚） | 桥接到 2.6 跨 checkout |
| 项目加载静默/进度兜底 | `client.ts:862` `settleProjectLoadWhenQuiet`；`:1474` `createProjectLoad`；`client.ts:746` `$/progress` | 下游 `lspJsonRpcClient` 有 projectLoaded 窗口 |

### 2.6 跨 checkout（符号链接 / 嵌套 worktree / submodule）解析

| 能力 | 上游证据 | 说明 |
|---|---|---|
| realpath | `client.ts:915` `realPathOf`（`resolveSyscallTarget`） | 解析符号链接真实路径 |
| 外部 checkout | `client.ts:937` `unservedCheckout`；`:943` `foreignCheckout`；`:947` `foreignCheckoutForRealPath`（对比 client 根所在 repo，排除 home 级 checkout） | 文件所在 repo ≠ client 根 repo |
| 文档路径归一 | `client.ts:957` `workspaceDocumentPath`：realpath 与外根不同时用解析后拼写 | 文档以真实路径打开 |
| 增补工作区文件夹 | `client.ts:926` `workspaceFolderToAdd` → `ensureWorkspaceFolders` | 支持 `workspaceFolders.changeNotifications` 时通知服务器 |
| 答案是否证明确实索引了该 checkout | `tool.ts:308` `answerShowsCheckout`：答案中出现该 checkout 内其它文件即视为已索引；否则 `:1931` 给出 off-target 提示 | 避免把「打开了文件」误当「已索引 checkout」 |
| 写入透传路径归一 | `writethrough.ts` diff：`workspaceDocumentPath(cwd, dst)` 用于 notify/beginPendingDiskWrite/format/sync | 引用/重命名/写诊断都走真实路径 |
| -32801 重试 | `client.ts` `sendRequest`：`ContentModified(-32801)` 且非 `workspace/executeCommand` 且有已增补文件夹时，等 `projectLoaded` 后用剩余预算重试一次 | 新 checkout 索引期间服务器取消请求是正常态 |

### 2.7 DAP

| 能力 | 上游证据 | 说明 |
|---|---|---|
| 统一 launch/attach 生命周期 | `dap/session.ts:365` `#openSession`（`#ensureLaunchSlot` `:373`，失败 dispose；`:180` `mapDebugpyMissingModule`） | 19.4.0 重构，把 initialize→launch/attach→configurationDone→初始 stop 收口 |
| socket 连接失败快速失败 | `dap/client.ts:966` `connectSocket`（ECONNREFUSED/ENOENT/EACCES/TOCTOU 超时都 reject）；`:163` `#startOverTransport`（连接失败 kill 掉 detached adapter） | 避免 connect 挂死与孤儿适配器 |
| 致命失败清理 | `dap/client.ts:210`/`:239`/`:266`/`:317` 各 transport 分支均走 `#startOverTransport` 失败清理 | 与既有 25 号一致 |
| debugpy 缺模块 | `dap/session.ts:180` `mapDebugpyMissingModule`：`adapter 'debugpy' is not available: install with 'pip install debugpy'` | 友好错误 |

---

## 3. 下游现状

> 路径前缀：`src/main/utils/aiRuntime/ide/`。

### 3.1 已有能力（与上游对应）

| 下游模块:行 | 能力 | 与上游关系 |
|---|---|---|
| `lsp/lspServerProcess.ts:149` `terminate`、`:218` `handleExit`、`:254` `killTree`、`:29` `alignServerIdleTimeoutMs` | 子进程 spawn/崩溃检测/宽限强杀/空闲回收 | 进程级已强；**不解 JSON-RPC，不解析 tsserver 退出日志** |
| `lsp/lspJsonRpcClient.ts:281` `stop`、`:324` `handleProcessExit`、`:358` `subscribeDiagnostics` | 握手、shutdown/exit、退出清理、推送订阅 | `handleProcessExit` 仅 dispose + `onError` 日志；无 canonical 退出错误 |
| `lsp/lspSessionPool.ts:109` `ensureSession`、`:239` `launchSession`、`:206` `restartServer` | 并发去重、崩溃重建、重启隔离、daemon 复用 | 已覆盖上游 `clientLocks`/`clientReloadBarriers` 语义 |
| `lsp/lspSessionDaemon.ts` | 进程级跨窗口空闲复用（按根+服务器+配置） | 下游自研，对应上游 `lsp.shared`/lspmux，但无跨进程 mux |
| `lsp/lspPullDiagnostics.ts:113` `diagnosticKey`、`:129` `mergeDiagnosticSources`、`:165` `collectPullOutcomes` | 拉取诊断去重合并 | **按包含 severity/code/source 的键去重，保源序，无 severity 排序** |
| `lsp/lspDiagnosticsLedger.ts:27` `diagnosticIdentity`、`:47` `reduce` | 跨轮增量去重 | 等价上游 `diagnostics-ledger.ts` |
| `lsp/lspDiagnosticsStore.ts` | 推送/拉取按 server 分槽合并 | 等价上游 `published/pulled + mergeDiagnosticLists` |
| `lsp/lspDiagnosticsCoalescer.ts` + `lspDiagnosticsPush.ts` | 80ms 窗口合并 + IPC 广播到 Monaco | 下游自有推送链路 |
| `lsp/lspCodeActions.ts:33` `mergeCodeActions`、`:76` `requestCodeActions` | source 菜单并行补取+结构去重 | 等价上游 `tool.ts:1741`/`utils.ts:386` |
| `lsp/lspCompleteness.ts:199` `missingOccurrencesNote`、`:232` `locationsNotMentioning` | 文本层完整性提示 | 等价上游 `completeness.ts`（下游本地 fs 扫描，上游用 natives grep） |
| `lsp/lspNestedRoot.ts:168` `resolveNestedServers` | 标记式嵌套根展开为独立配置 | 下游自有；**只按 rootMarkers，不做 realpath/checkout** |
| `lsp/lspServerReloadCore.ts:25` `lspServerFamilyOf`、`:52` `planLspServerReload` | rust 原地重载/重启、clang 配置、其它配置 | **`typescript-language-server` 归 generic → 仅 configure，不重启** |
| `lsp/lspDocumentRouting.ts:63` `routeLspServers`、`:93` `routeLspServer` | 按扩展名/`isLinter` 路由 | 已覆盖 |
| `lsp/lspRequestDispatch.ts` | 请求分发、失败隔离、`lspRetryRunner` | 默认 `shouldRetry: () => false` |
| `lsp/lspWorkspaceEditApply.ts:237` `applyWorkspaceEditToDisk`、`lspQueryExecutor.ts:33` `executeLspCommand` | 应用工作区编辑/执行命令 | 后端能力在，但无 `codeAction/resolve` 应用编排 |
| `lsp/managedJreInstaller.ts` `ensureManagedJre` | 托管 JRE 下载/校验/原子落位 | 语言服务器安装链，非 DAP |
| `lsp/lspInotifyBudget.ts`、`lspWatchedFilesForwarder.ts` 等 | 文件监听与 inotify 预算、转发 | 对应上游 `watched-files.ts` |
| `dap/dapSessionManager.ts`（`ensureLaunchSlot`、`initialStop`、`configurationDone` 握手）、`dap/dapSocketCore.ts`、`dap/dapHost.ts:212` `connectWithRetry` | DAP 全套（见 `25-DAP迁移可行性` §7） | 已覆盖上游 19.4.0 DAP 主体 |
| 渲染层 `features/yuna/.../EditorProblemsSidebarSection`、`auxbar/auxBuiltinContainers.tsx` | Problems 面板 | 消费推送诊断 |

### 3.2 已核对为「已覆盖、非缺口」的项

- **转发文件变更不计活动**：`lsp/lspJsonRpcClient.ts:269` `notifyWatchedFiles` 不调用 `process.touch()`，注释明确「外部改文件不代表使用方仍在工作」——与上游 `ownWatchedFiles` 用 `writeNotification` 等价。
- **延迟诊断注入**：`src/main/utils/ai/tools/ide/worker/lspCapability.ts:221` `emitDeferredDiagnostics`、`lspSettingsRuntime.ts` 与 `ideChatService` 的 `kernelDeferredDiagnostics` 已具备。
- **生命周期并发**：`lspSessionPool.ensureSession` 的 `starting` 去重、`restartServer` 隔离，已覆盖上游锁与重载屏障。
- **inotify 上限**：`lspInotifyBudget.ts` 已有。

---

## 4. 可搬运候选（不含 P0-13）

> 口径：可搬运性=代码逻辑能否以 Node/Electron 等价改写（无 Bun 专属）；价值=对下游编辑器智能/稳定性的实际收益；工作量=落点与测试的综合估算。证据均为上游 `v19.4.0` 行号。

| ID | 能力 | 上游证据 | 下游缺口 | 可搬运性 | 价值 | 工作量 | 风险 | 依赖 | 建议 | 落点 | 测试 |
|---|---|---|---|---|---|---|---|---|---|---|---|
| R7-07-01 | 跨 checkout（符号链接/嵌套 worktree）解析与工作区折叠 | `client.ts:915` `realPathOf`；`:943` `foreignCheckout`；`:957` `workspaceDocumentPath`；`:969` `ensureWorkspaceFolders`；`tool.ts:308` `answerShowsCheckout`；`:1931` off-target 提示；`writethrough.ts` diff | lsp 目录 grep `worktree\|symlink\|realpath\|checkout` 为空；仅有 `lspNestedRoot.ts:168` 标记式嵌套根；写/引用/重命名用原始路径 | 高 | **高** | 中 | 中（win32 大小写/短路径、工作区误折叠） | 无 | **立即搬运** | `lspPathUtils.ts`、`lspSessionManager`/`lspDocumentRouting`、`lspNestedRoot.ts`、写透传路径 | 符号链接/嵌套 worktree 下 definition/references/rename/diagnostics 命中；`answerShowsCheckout` 误判用例 |
| R7-07-02 | 诊断去重后按严重度排序 | `utils.ts:50` `sortDiagnostics`；`:66` `uniqueSortedDiagnostics`；`diagnostics.ts:703` | `lspPullDiagnostics.ts:129` `mergeDiagnosticSources` 仅去重保序；`diagnosticKey` 含 severity/code | 高 | 低-中 | 小 | 低 | 无 | **立即搬运** | `lspPullDiagnostics.ts` 合并后排序 | 多 server 同文件不同严重度顺序断言 |
| R7-07-03 | 请求 `ContentModified(-32801)` 重试 | `client.ts` `sendRequest`（-32801 非 command 且已增补文件夹时等 `projectLoaded` 后重试一次，保留预算） | `lspPullDiagnostics.ts:60` 仅拉取诊断重试；`lspRequestDispatch.ts` 默认 `shouldRetry=false`；语义请求无重试 | 中 | 中 | 小 | 低 | R7-07-01 | **随 01 搬运** | `lspRequestDispatch`/`lspRetryRunner` 或 session 包装 | -32801 后重试成功；`workspace/executeCommand` 不重试 |
| R7-07-04 | 退出错误传播/快速失败（含 stderr 与恢复提示） | `client.ts:88` `clientExitErrors`；`:1412` `recordClientExit`；`sendRequestOnce` 退出即 reject；`proc.exited` 拼 stderr | `lspJsonRpcClient.ts:324` `handleProcessExit` 仅 dispose+日志；`lspSessionTypes.ts` 会话无 status/error；陈旧句柄调用只得泛化「连接不可用」 | 高 | 低-中 | 小 | 低 | 与 P0-13 同文件 | **并入 P0-13** | `lspJsonRpcClient.ts`、`lspSessionTypes.ts`（status+error） | 退出后 pending 拒绝；后续调用返回退出原因 |
| R7-07-05 | 工作区检查器空结果语义（非零退出+空输出≠干净） | `workspace-diagnostics.ts:151` `interpretEmptyDiagnosticsResult`；`:115` 多语言检测；`:178` 并发上限；`:237` `runWorkspaceDiagnostics` | 下游有独立 `cleanse/*` 检查修复体系；未见 `interpretEmptyDiagnosticsResult` 等价（未确认是否已覆盖） | 中 | 中 | 小-中 | 低 | 需先比对 `cleanse` | **先比对后决定** | `cleanse/checkers*` 或 lsp 工作区诊断 | 非零退出空输出 → 明确失败；多语言聚合 |
| R7-07-06 | DAP debugpy 缺模块友好错误 | `dap/session.ts:180` `mapDebugpyMissingModule` | `dap/dapAdapters.ts:44` 有 debugpy，但 grep 未见 `pip install debugpy` 友好映射 | 高 | 低 | 极小 | 低 | 无 | **随手补** | `dap/dapSessionManager.ts`/`dapConfigCore.ts` | 启动报 `ModuleNotFoundError` → 友好提示 |
| R7-07-07 | LinterClient CLI 抽象（Biome/SwiftLint） | `clients/index.ts` `getLinterClient`；`clients/biome-client.ts`、`swiftlint-client.ts`、`lsp-linter-client.ts` | 仅 `lspDocumentRouting` 的 `isLinter` 路由；无统一 CLI lint/format 客户端；`cleanse` 承担部分 | 中 | 低-中 | 中 | 中（与 `cleanse` 重复） | — | **不搬，仅登记** | — | — |

### 4.1 候选统计

- 新候选 **7** 条。
- 建议立即搬运 **2** 条（R7-07-01、R7-07-02）。
- 并入/随附 **2** 条（R7-07-03 随 01、R7-07-04 并入 P0-13）。
- 先比对后决定 **1** 条（R7-07-05）。
- 随手补 **1** 条（R7-07-06）。
- 不搬仅登记 **1** 条（R7-07-07）。

---

## 5. 与 P0-13 / 既有文档关系

### 5.1 P0-13（已登记，不在本文新候选内）

- 登记位置：`66:38`（P0 表）、`67:142`（10-delivery 任务卡）、`66:136`（D10 深挖结论）。
- 上游落点：`lsp/client.ts:1402` `TSSERVER_EXIT_LOG`、`:746` `window/logMessage` 分支、`:1412` `recordClientExit`；`servers.ts:264` reload→restart。提交 `98ce7d5384`（PR #20459）。
- 下游缺口确认：`lspServerProcess.ts:218` `handleExit` 只覆盖**进程**退出；`lspJsonRpcClient.ts:358` 订阅只有 `publishDiagnostics` 与 `$ /progress`，**未订阅 `window/logMessage`**；`lspServerReloadCore.ts:25` 把 `typescript-language-server` 归 `generic` → reload 只发 `didChangeConfiguration`（测试 `lspServerReloadCore.test.ts:13` 断言 generic），**不会重启**。
- 结论：P0-13 需在**主进程通用 LSP** 手动实现；worker 升级（P0-01）修复的是 worker 内核 LSP，**不能替代**本项。R7-07-04（退出错误传播）与 P0-13 同文件、同链路，建议合并实现。

### 5.2 与既有文档的关系（避免重复）

| 既有文档 | 覆盖范围 | 本文关系 |
|---|---|---|
| `25-DAP迁移可行性` | DAP 全套协议、socket/反向请求/变量/步进/多会话、19.4.0 前的四期落地 | 本文 DAP 仅列 19.4.0 增量（`#openSession` 收口、socket 快速失败、debugpy 友好错误）；R7-07-06 为唯一新增；其余标注「已覆盖」 |
| `46-第八期edit与AST诊断` | edit/hashline/apply_patch/AST、`LSP diagnostics/diff/approval/历史回放` 验收 | 本文不重复 edit/AST；仅诊断去重/排序与完整性提示与 46 的「LSP diagnostics」验收项交叉，46 为验收清单、本文为实现级候选 |
| `phase11-r5-02-prompts` | 提示模板引擎与文案 | 无交叉（prompt 层） |
| `phase11-r6-11-conformance-matrix` | 86 行符合性矩阵，P0-13 已覆盖（#76） | R7-07-01~07 属矩阵未列的新缺口，需回填 `66 §3` 或新编号 |
| `12-全栈缺口清单` H5 | `LSP 通道（连接、诊断、编辑写回）` | 本文细化了 H5 中「跨 checkout / 诊断排序 / 退出传播」三个具体缺口 |

### 5.3 与 worker（P0-01）的边界

- 下游存在两条 LSP 路径：**主进程通用 LSP**（`aiRuntime/ide/lsp`，服务 Monaco/Problems/编辑器智能）与 **worker 内核 LSP**（bundled `@oh-my-pi/pi-coding-agent`，服务 `ai/tools/ide` 的 write/edit 诊断）。
- worker 升级 19.2.1→19.4.0（P0-01）会自动带入内核侧 LSP 工具行为（如 source 菜单补取、`applyCodeAction` 语义），但**不会**改变主进程通用 LSP。本文候选均针对主进程通用 LSP，与 worker 升级无依赖，可并行。

---

## 6. 排序建议

1. **第一优先（立即，独立于 W0）**：R7-07-01 跨 checkout 解析。这是唯一「能力级」缺口，直接影响 monorepo/多 worktree 下的定义、引用、重命名与写诊断正确性；且不与 worker 升级冲突。
2. **第二优先（立即，极小改）**：R7-07-02 诊断排序，几行改动即可让 Problems 面板错误优先、顺序稳定。
3. **与 P0-13 合并**：R7-07-04 退出错误传播。与 P0-13 同文件同链路，合并可避免二次改动 `lspJsonRpcClient`。
4. **随 01**：R7-07-03 `-32801` 重试，依赖「已增补工作区文件夹」，在 01 落地后才有意义。
5. **先比对**：R7-07-05 工作区空结果语义。先核对 `cleanse` 是否已把「非零退出+空输出」判为失败，避免重复实现。
6. **随手**：R7-07-06 debugpy 友好错误。
7. **仅登记**：R7-07-07 LinterClient CLI 抽象，与 `cleanse` 职责重叠，不搬。

---

## 7. 风险与待决

| 编号 | 待决/风险 | 背景 | 建议 |
|---|---|---|---|
| Q1 | 跨 checkout 解析是否纳入 P1 并立即实施 | D10 仅一句「P1 跨 checkout 解析」，无实现设计；本文确认为能力级缺口 | 纳入 P1，授权后按 R7-07-01 实施 |
| Q2 | 诊断排序是否改变既有 UI 呈现/测试基线 | 下游 Problems 面板与 `lspPullDiagnostics.test.ts` 现有顺序断言 | 先补排序测试，确认无破坏既有断言 |
| Q3 | 工作区检查与 `cleanse` 的职责边界 | `cleanse/*` 已是独立检查/修复体系；上游 `workspace-diagnostics.ts` 是其超集还是重复 | 先比对，再决定补语义或复用 |
| Q4 | `lsp.shared`/lspmux 跨进程共享 vs 下游 `lspSessionDaemon` 进程内复用 | 上游默认 `lsp.shared=true` 走 daemon broker + 外部 lspmux；下游为进程内 daemon | 视为架构差异，不搬；如要多实例共享再评估 |
| Q5 | LinterClient CLI 抽象是否吸收 | 上游 Biome/SwiftLint 走 CLI 而非 LSP（避免 stale diagnostics） | 与 `cleanse` 重复，暂不吸收，仅登记 |
| Q6 | win32 路径归一（realpath + 大小写 + 8.3 短名） | 跨 checkout 依赖 realpath，Windows 短名/大小写需与 `utils` 的 `resolveEquivalentPath` 对齐 | 实施时复用下游既有路径归一路径 |

> 未确认项：`lsp` 目录内 `cleanse` 与工作区诊断的实际覆盖边界、`lspPullDiagnostics.test.ts` 是否已有顺序断言、`lspJsonRpcClient` 是否在别处以事件形式暴露进程退出——均需实施前代码核对，本文按「未确认」标注，不臆测。

---

## 8. 结论

- 上游 19.2.1→19.4.0 的 LSP/DAP 变化以**正确性修复与小步增强**为主；下游通用 LSP 已具备会话并发、诊断账本、代码动作合并、完整性提示、嵌套根等主体能力。
- **P0-13 之外，共 7 条未登记候选**：跨 checkout 解析（高价值、能力级）、诊断排序（小而值）、退出错误传播（并入 P0-13）、`-32801` 重试（随 01）、工作区空结果语义（先比对 `cleanse`）、debugpy 友好错误（随手）、LinterClient CLI（不搬）。
- **建议立即搬运 2 条**（R7-07-01、R7-07-02），并**将 R7-07-04 并入 P0-13**；其余按 §6 排序推进。
- DAP 方面 19.4.0 增量基本已被 `25-DAP迁移可行性` 覆盖，仅 debugpy 友好错误值得随手补；不重复迁移。
- 待决 5 项（Q1-Q5）与 1 项跨平台风险（Q6），均需 Sir 决策或实施前代码核对。

---

*证据边界：本文件汇总上游 `v19.2.1`→`v19.4.0` 只读 `git diff/log/grep/show` 与下游 `src/main` 只读代码检索；未运行 build/test/install，未修改业务代码、上游仓库或其他文档。所有行号以对应版本/工作区为准。*
