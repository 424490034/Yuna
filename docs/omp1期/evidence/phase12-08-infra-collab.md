# Phase 12 — 第 08 轨：基础设施 / 统计 / wire / 协作 / 中继 / 浏览器 / daemon / 任务 / 性能 / LSP 只读分析

> 第十二轮 OMP 同步（round 12），第 08 轨。
> 上游：`D:\code\oh-my-pi` HEAD `ec6b512c22`（区间 `2c974c4c29..HEAD`，2802 commits），交付目标 **v19.5.1**。
> 下游：`D:\code\me\yuan-platform`（`vite` 分支，React/TS + Electron，nodeServer + unified daemon）。
> 范围：`packages/{stats,wire,utils,browser-relay,collab-web,metaharness}` + `coding-agent/src/{daemon,async,perf,debug,irc,collab,size-bench,wm-bench,lsp}` 源码 / 测试 / CHANGELOG。
> 纪律：只读，未运行 pnpm / build / test，未修改任何源码，唯一写入本证据文件。
> 例外说明：本轨跨越 19.4.2~19.5.1 大量提交；下游并未直接复用 `@oh-my-pi/*` 包，而是等价重写在 `src/main`，故按「具备 / 部分 / 缺失」对标下游自有实现落点，而非逐文件搬运。

---

## 1. 变更概览

- **抓取方式**：`git diff --name-only/--stat 2c974c4c29..HEAD -- <本轨路径>`，257 文件 / +12376 / −2427（本轨路径子集）；读 `packages/{stats,wire,utils,browser-relay,collab-web,coding-agent,metaharness}/CHANGELOG.md` 的 19.4.2~19.5.1 段；读关键新增/改动源文件。
- **主题分布**：
  - **stats / usage / aiu**：`aiu_nano`（NULL≠0）、工具审批跨 sync 合并、reset-fork 继承前缀、Spotlight ingest/recovery、**传输会话文件遍历防符号链接死循环 OOM（#22253）**、`parseJsonlLenient` 复用、19.5.1 趋势图对齐修复。
  - **wire / sdk 协议**：`RichText`（secret/image/video/audio/paste/mention 原子）、`TspChatPart`、`TspTapeCommand`、TSP `el` 节点 + `s` 样式表 verb、`SessionState.{continueShortcuts,isCompacting,isRetrying}`、`CompactionEntry.{tokensAfter,method,warning}`、`CustomEntry`、`auto_compaction_end.result`、`fetch-transcript` 文件身份（`file`/`atRecordStart`）。
  - **browser-relay 面板 fast slash 命令**：`/fast`、`/ultrafast`（可带 on/off）切换速度；附件音频/视频；下载跟踪；RPC 会话。
  - **collab 协议**：`isCompacting/isRetrying`、`continueShortcuts`、guest 重读 transcript 游标失效重启、plan 审批。
  - **daemon 凭据通道 / 通知**：新增 `perf`、`judgment`、`session-leases` 模块；`provider-slots` 凭据泳道 + plan 限额；`upgrade` 拒绝理由 `DaemonUpgradeRefusal`、`blocksUpgrade`；`start-failure` 退避；`touch-client`（原生 touch 中继）；`window` headed Chromium 标志；`units` spawn 选项动态化。
  - **后台任务 observe-only 与 `--wait-async`**：移除 `bash` 工具 `async`（改用 `cmd &`），`notify` 观察输出；`FOREGROUND_WINDOW_MS` 60s 共享；`&`/`nohup`/`setsid` 后台命令获得 job id、`wait`/`proc://`；`--wait-async` 有限超时等待 shell 作业（否则 observe-only）；observe-only 不再使子代理已完成 `yield` 失效；`job-output`/`wait-output` 尾部游标、`NotifyAllowance` 共享配额；running 行显示 retry 倒计时与 shell step。
  - **perf 采集**：`dev.perfSampling` 后台全线程 CPU 采样（`sampler`/`capture`/`thread-listener`/`wal`/`aggregate`/`report`），`/perf [days]` 报告，daemon `perf` 模块把各进程 WAL 汇聚到 `perf.db`。
  - **LSP 判定**：Python `.venv` 激活注入 `VIRTUAL_ENV`/`PATH`、`$/progress` work-done 进度（`describeActiveProgress`）、`LspIdentitySplit` 身份分裂诊断、`LspSourcePolicy`（`projectConfig`/`localBinaries`，cwd 外项目仅从 PATH 解析）、符号链接祖先下 rename 目录项。
  - **utils 公共能力**：终稿输出守卫（`terminal-output-guard` 取代 `stderr-guard`）、`shake-text`、`ansi-escape`、`edit-input-paths`（sloppy 方言）、`regex/jit`、`openSqliteReader`、XDG 目录（`getAgentCacheDir`/`getPerfDir`/`getJudgmentCacheDbPath`/`getTaskAgentsCachePath`）、`stringifyJsonLine`/`escapeJsonLineBreakers`、`mathCloserEnd`、`fetchWithRetry.onRetry`、`doc/parser` SVG 大小写保留、移除 `xml`（破坏性）。
  - **metaharness 模型池**：`bench:tb` 默认 flash 池更新（弃 `tencent/hy3`、`poolside/laguna-s-2.1`，换 `tencent/hy4-flash`）；`max_disk_mb`、E2B 兼容 API、gateway provider 发现、镜像复用（下游无对应包，N/A）。

---

## 2. P0

### P0-1 stats 会话文件遍历防符号链接死循环（上游 #22253，19.4.10）
- **上游**：`packages/stats/src/parser.ts` 的 `listSessionFiles` 改为手写栈式遍历，**从不进入 `local/**` 与 `node_modules`**、**从不跟随符号链接**（`entry.isFile()` 才算转录、`isDirectory()` 才下探），新增 `isExcludedTranscriptPath`、`TRANSCRIPT_WALK_SKIP_DIRS`。此前 `readdir(..., {recursive:true})` 会跟随目录符号链接，`local://` 工件检出（pnpm 工作区软链 + 环）导致 stats 全量同步无界遍历直至 OOM。同一规则被 live ingest 复用。
- **下游现状**：`src/main/utils/aiRuntime/ide/session/sessionStoreScanner.ts:70` 的 `listSessionFiles` 已是**两级遍历 + realpath 去重 + 越界跳过**：桶级软链跟随但以 `realpath` 判越界、同真实目录只扫一次；文件级软链转录按 realpath 去重。**不会**进入深层 `local/` 工件树（只下探「桶/文件」两层），因此**结构性规避了该 OOM**。
- **判定**：**具备 / 已规避**（等价安全语义，实现不同）。仅需核验：若未来下游把 `local/` 工件树放在「桶目录」内，两级遍历不会进入（安全），但需确认不会漏计合法转录。**不阻塞**。

---

## 3. P1

### P1-1 LSP Python 虚拟环境激活注入（上游 #21077）
- **上游**：`coding-agent/src/lsp/client.ts` 新增 `virtualEnvOverlay(dir)`，在 `.venv`/`venv` 存在 `pyvenv.cfg` 时注入 `VIRTUAL_ENV` 与前置 `PATH`（`Scripts`/`bin`），pyright 等才会命中项目 venv。
- **下游现状**：`src/main/utils/aiRuntime/ide/lsp/` 有自有 LSP 客户端（`lspJsonRpcClient.ts`/`lspInitialize.ts` 等），`grep VIRTUAL_ENV|venvOverlay` **无匹配**；仅 `.venv` 出现在 `lspCompleteness.ts`/`lspNestedRoot.ts`/`lspProjectMarkers.ts` 的标记集合里，**无环境覆盖注入**。
- **判定**：**缺失**。落点：`src/main/utils/aiRuntime/ide/lsp/lspJsonRpcClient.ts`（`getOrCreateClient`/spawn env 组装处）。
- **建议**：P1。Python 项目（pyright/pylance）在未手工激活 venv 时诊断指向系统解释器，出现「找不到依赖」误诊。

### P1-2 wire `SessionState` 新增 `continueShortcuts` / `isCompacting` / `isRetrying`
- **上游**：`packages/wire/src/index.ts`（`SessionState`）新增三字段；`packages/wire/CHANGELOG.md` 19.4.8/19.4.10。协作用户据此判断宿主是否压缩/重试中、以及 `.`/`c` 续跑快捷键文本。browser-relay 面板 `.`/`c` 快捷键遵循 `input.continueShortcuts`（19.4.8）。
- **下游现状**：`src/main/utils/aiRuntime/ide/collab/`（`protocolCore.ts`/`v3FrameCore.ts`/`sessionSource.ts`/`types.ts`）`grep continueShortcuts|isCompacting|isRetrying` **无匹配**；渲染侧 `features/yuna` 也无对应，协作 guest 无法感知宿主压缩/重试态与续跑快捷键。
- **判定**：**缺失**。落点：`collab/sessionSource.ts`（宿主快照投影）+ `types.ts` + 渲染协作态。
- **建议**：P1（协作体验/一致性），与编译压缩 UI 联动。

### P1-3 stats Spotlight/sloppy 方言解析（与 19.5「默认 sloppy 编辑」交叉依赖）
- **上游**：`packages/stats/src/sloppy-history.ts`（新）+ `spotlight-ingest.ts`：`editedPaths` 通过 `patchInputDialect`/`patchInputPaths` 识别 sloppy `@@:open/@@:find/@@:rep(n)/@@:before/@@:after` 方言，`visitSloppyHistory` 遍历且**不把归档补丁语法误当成操作**；`EDIT_HEADER` 增加分组以区分 `Edit` 与 `Update/Move`。依赖 `utils/edit-input-paths` 默认方言迁移（19.5.0 默认 `sloppy`）。
- **下游现状**：下游已有 `src/main/utils/aiRuntime/ide/chat/inlineSloppyEditCore.ts`（sloppy 编辑实现）；但统计侧 `grep sloppy|@@:open|@@:find|@@:rep` 仅命中 `inlineSloppyEditCore` 与 `chatRpc.ts`，**统计摄取没有 sloppy 历史解析**。
- **判定**：**部分**（编辑侧具备、统计摄取缺失）。落点：下游统计/使用量摄取（等价 `usageJournalAggregate`/`toolApprovalMergeCore` 附近的 editedPaths 归类）需新增 sloppy 方言处理，避免把 `@@:` 历史行误计入「变更文件」。
- **建议**：P1，需与「编辑轨」合流确认 sloppy 为默认后再落地（前后端口径一致）。

### P1-4 daemon `start-failure` 跨调用退避（防启动风暴）
- **上游**：`coding-agent/src/daemon/start-failure.ts`（新）：`start-failure.json` 记录启动失败，锁持有者写、监听后删；客户端 spawn 前读取，按 `attempts` 指数退避（5s→10min 顶），避免「每次拨号都 spawn 一个 daemon 并记日志」的故障放大。
- **下游现状**：`src/main/utils/aiRuntime/ide/services/daemon/unified/`（`server.ts`/`lock.ts`/`supervisor.ts`/`portProbe.ts`）`grep start-failure|backoff|retryAt` **无匹配**，无共享启动失败退避记录。
- **判定**：**缺失**。落点：`unified/`（新增 start-failure 记录 + client spawn 前读取退避）。
- **建议**：P1（可靠性）。运行目录不可 bind、socket 权限拒绝等持久失败场景下现网可能反复 spawn。

### P1-5 后台任务 observe-only / `--wait-async` / running 行语义对齐
- **上游**：`coding-agent/src/async/*`：移除 bash `async`，改 `cmd &`；`FOREGROUND_WINDOW_MS` 60s 共享；`&`/`nohup`/`setsid` 后台命令获 job id + `wait` + `proc://`；头部 `-p --wait-async` 对有限超时 shell 作业等待（否则 observe-only）；**observe-only 后台作业不再使子代理已完成 `yield` 失效**，running-notice 只列保持运行开启的作业（#22457）；running 行显示 retry 倒计时与 shell step（`job-control.ts` `retrySnapshot`/`shellStep`）；`NotifyAllowance` 跨包装器与子作业共享通知配额。
- **下游现状**：`src/main/utils/aiRuntime/ide/chat/` 已有等价体系：`asyncJobManagerCore.ts`、`asyncJobSnapshotCore.ts`、`asyncAutoBackground.ts`（5s→后台 + job id）、`asyncNotifyCore.ts`、`ideAsyncJobs.ts`（`yieldQueueByThread`）、`waitKernel{Ladder,Run,Format,Delivery}.ts`（有界等待 5s→30min 梯）、`ideProcUrlCore.ts`（`proc://` 全形态）+ `asyncJobJournalCore.ts`。**基础能力具备**；但需核对：observe-only 不使 yield 失效、`setsid` 解包、retry 倒计时/shell step 的行渲染是否等价。
- **判定**：**部分具备**。落点：`asyncJobManagerCore.ts`/`ideAsyncJobs.ts` 的子代理 yield 与 observe-only 交互、`asyncJobSnapshotCore.ts` 的 retry/step 字段。头部 `--wait-async` 属 CLI 侧，下游 GUI 无对应开关 → N/A。
- **建议**：P1（子代理结果一致性），重点核验 #22457 语义。

### P1-6 后台 CPU 采样 `dev.perfSampling` + `perf.db` + `/perf` + daemon perf 模块
- **上游**：`coding-agent/src/perf/*`（`protocol`/`settings`/`sampler`/`capture`/`thread-listener`/`wal`/`aggregate`/`report`）全线程 5~20s 随机窗采样，主线程 WAL 落 `perf.db`，daemon `perf` 模块（`daemon/modules/perf.ts`）汇聚各进程 WAL；`/perf [days]` + Tern 图表；`debug/profiler` 对正则源码脱敏（#22266/#6a2340a）。
- **下游现状**：`src/main/utils/aiRuntime/perf/` 是**看门狗运行时采样**（`perfSampling.ts`/`perfSamplingGovernor.ts`/`perfWatchdogCore.ts`/`calibration/`），语义为「操作耗时→阈值→降频/告警」，**非** CPU profile 热点采集，无 `perf.db`、无全线程采样、无 daemon perf 模块。
- **判定**：**缺失**（能力类型不同，非等价）。落点：新增 CPU profile 采集/聚合（若产品需要开发者性能面板）；daemon `perf` 模块映射到 `unified/modules.ts`。
- **建议**：P1（若做性能洞察）/ 可降 P2（若暂不做），见 §8。

---

## 4. P2 / P3 / N-A

| 级别 | 上游变更 | 落点文件 | 下游现状 | 建议 |
|---|---|---|---|---|
| P2 | wire `RichText`（secret/image/video/audio/paste/mention/model/skill 原子 + `richText?` 于 UserMessage） | `wire/src/rich-text.ts`、`wire/index.ts` | `collab`/`renderer` grep `richText` **无** | 协作/附件结构化 prompt 重放需补，P2 |
| P2 | wire `TspChatPart`（`chatPart`）、`TspTapeCommand`/`omp.tape.cmd`、TSP `el` 节点 + `s` 样式表 verb、`TspSpan.from/to/fg`/`hovercard` | `wire/src/tsp.ts` | 下游自有 TSP/渲染，`chatPart` 无；Tape 时间线可见 | 视 UI 需求 P2/P3 |
| P2 | wire `fetch-transcript` 文件身份（`file`/`atRecordStart`，增量读游标失效重启 #21460） | `wire/index.ts` | 下游 `collab` 有 `relayGuestSession`/`snapshotCore`，无文件身份语义 | P2，增量转录重写场景 |
| P2 | wire `CompactionEntry.{tokensAfter,method,warning}`、`CustomEntry`、`auto_compaction_end.result` | `wire/index.ts` | 下游 `threadTypes.ts`/`compactionDividerView.ts` 已有 `tokensBefore/tokensAfter/method/warning/snapcompactFrames` | **具备** |
| P2 | daemon `session-leases` 模块（live 项目迁移协调，`Move` 状态机） | `daemon/modules/session-leases.ts` | 下游 `unified/modules.ts` 无；ovnfs 有 daemon 传输 | P2，`omp mv` 协调若做再补 |
| P2 | daemon `perf`/`judgment` 模块（WAL 汇聚 / 判缓迁移裁剪） | `daemon/modules/{perf,judgment}.ts` | 下游无 | P2/P3 |
| P2 | daemon `provider-slots` 凭据泳道 + plan 限额（CoralBricks #22493） | `daemon/modules/provider-slots.ts` | 下游自有 provider 体系，无 daemon 泳道 | 归 provider 轨 P2 |
| P2 | daemon `upgrade` 拒绝理由 `DaemonUpgradeRefusal` + `blocksUpgrade` 重试（#d90dca78） | `daemon/protocol.ts`、`units.ts` | 下游 `protocolCore.ts` 无 `reason`/`blocksUpgrade` | P2，老 daemon 升级语义 |
| P2 | daemon `touch-client`（原生 touch 中继）/ `window` headed Chromium 标志（#22459） | `daemon/touch-client.ts`、`daemon-types.ts`、`units.ts` | 下游 `unified/` 无 touch 路由；headed window 归浏览器轨 | P2/P3 |
| P2 | LSP `LspSourcePolicy`（`projectConfig`/`localBinaries` 安全策略；cwd 外项目仅 PATH 解析） | `lsp/config.ts` | 下游 LSP 无该策略，下载式服务器 | **P2 安全**：若加载项目配置/本地 bin 需引入 |
| P2 | LSP `LspIdentitySplit` 身份分裂诊断 + `$/progress` work-done（`describeActiveProgress`） | `lsp/mux/protocol.ts`、`lsp/client.ts` | 下游 `lspJsonRpcClient.ts` 有 `$/progress` 静默窗但 `workDoneProgress:false`，无身份分裂 | P2/P3 |
| P2 | utils 输出守卫 `terminal-output-guard`（取代 `stderr-guard`，可同时压 stdout） | `utils/src/terminal-output-guard.ts` | 下游自有日志/输出处理，无同名能力 | P3，按需 |
| P3 | utils `shake-text`（207 行，上下文 shake 稳健化） | `utils/src/shake-text.ts` | 下游 `chatContextCore.ts` 内联 `shakeTextBlocks`（简化版） | 部分；按压缩轨需要再对齐 |
| P3 | utils `stringifyJsonLine`/`escapeJsonLineBreakers`、`mathCloserEnd`、`parseJsonlLenient`、`regex/jit`、`ansi-escape`、`getAgentCacheDir`/`getPerfDir`/`getJudgmentCacheDbPath` | `utils/src/*` | 下游 grep 全 **无** | P3 公共能力，按需补齐 |
| P3 | utils `openSqliteReader`（WAL 安全只读打开，Apple 缺 sidecar 亦可） + 移除 `xml`（破坏性） | `utils/src/sqlite.ts` | 下游 `sqlite3/knex*`，未见只读打开封装；无 xml 依赖 | P3 |
| P3 | debug：live 子代理/顾问 debug + 原始流查看器跟随 + CPU profile 正则脱敏 | `debug/{agents,profiler,raw-sse-buffer,report-bundle}.ts` | 下游无独立 `debug/` 目录 | P3/N-A（GUI 调试形态不同） |
| N-A | metaharness 全包（`tb/vmon`/`guest-relay`/`forwarder`/`oci`、`max_disk_mb`、E2B API、gateway provider 发现、镜像复用） | `packages/metaharness/**` | 下游 `packages/` 仅 `dsh-bridge`，无 metaharness | N-A（omp 内部 benchmark 工具） |
| N-A | collab-web 全包（web guest 预选答案 #22250、plan review 滚动、favicon/og、standalone 导出） | `packages/collab-web/**` | 下游 yuna UI，协作 UI 自建 | N-A（Web 分享站） |
| N-A | size-bench / wm-bench（模型基准；`size-bench --par` 并发默认） | `coding-agent/src/{size,wm}-bench/**` | 下游无 bench 目录 | N-A（omp 内部基准） |
| N-A | browser-relay `/fast`、`/ultrafast` 面板命令、附件音视频、下载跟踪、`contentSettings` 权限 | `packages/browser-relay/**` | 下游 `ide/browser/browserRelay*` 为 IDE 内嵌中继，非 Chrome 扩展面板；有 `browserDownloadTracker` | N-A（扩展面板形态）/ 下载跟踪已具备 |
| N-A | stats 19.5.1 趋势图同行对齐修复（#22432） | `stats/src/client/*` | 下游自有成本仪表盘 | N-A（UI 细节） |
| N-A | utils `fetchWithRetry.onRetry` + Retry-After 增强（RFC9110/asctime/ISO/tagged body） | `utils/src/fetch-retry.ts` | 下游 `core/retryAfterCore.ts` **已覆盖** asctime/RFC850/HTTP-date/tagged body/`retry-after-ms` | **具备** |

---

## 5. 破坏性 / 协议 / 依赖

- **utils 破坏性（19.4.0~19.5.0）**：
  - 移除 `stderr-guard` 一整套 API，替换为 `terminal-output-guard`（`guardTerminalOutput`/`releaseTerminalOutput`/`setTerminalOutputRedirectTarget`/`isTerminalOutputGuarded`/`terminalOutputFd`）。
  - 移除 `@oh-my-pi/pi-utils/xml`（改用 `Bun.XML.parse`）——下游无该依赖，不受影响。
  - `prompt` 引擎由 Handlebars 子集改为严格 Jinja2 子集（`{% if %}`/`{% for %}`/`{{ v|filter }}`，移除 `registerHelper`/partials/`{{{ }}}`）；`TempDir.create` 语义变更；`getSessionOwnersDir()` 移除（daemon 改追踪 live ownership）。
- **wire 协议**：`SessionState` 增可选字段（不破坏老宿主，缺失即老行为）；`CompactionEntry` 增可选字段；`AgentProgress` 增 `currentToolCommands`/`recentTools[].commands`；`GuestFrame.fetch-transcript` 增可选 `file`/`atRecordStart`；`HostFrame.transcript` 增可选 `file`；TSP 增 `el` 种类与 `s` verb（`TSP_VERSION` 仍为 1，属增量词汇）。**均为向后兼容增量**。
- **daemon 协议**：`DaemonUpgradeRefusal`（`no-exe`/`not-newer`/`busy`）为新增；`upgrade` 返回联合类型收紧（老 daemon 无 `reason`，客户端按 `busy` 兜底）；`OMP_DAEMON_IDLE_EXIT_GRACE_MS` → `OMP_DAEMON_IDLE_GRACE_MS`（改名，文档化于 environment-variables）。`ProcSpec.window` 新增（Windows headed 进程不得 `windowsHide`）。
- **统计 schema**：`tool_approvals` 表 + `(session_file,tool_call_id)` 主键 + `aiu_nano`（可空）、`ROLLUP_VERSION`/`TRIGGER_VERSION` 提升 → 自动重建 rollup（下游自有 schema，需按此语义核对 NULL≠0 与审批合并，当前 `usageRollupCore`/`usageJournalCore`/`toolApprovalMergeCore` 已对齐）。
- **依赖**：上游新增 `perfSchema`（SQLite，daemon 汇聚）、`judgment/cache-worker`（worker 内 SQLite，避免阻塞事件循环）；下游无 `@oh-my-pi/*` 依赖，无 lock 变更。

---

## 6. 测试与验收

- **上游相关测试（供对标，不运行）**：`stats/test/{spotlight,spotlight-measures,parser-*,sync-serial,tool-approvals,ai-credits}.test.ts`；`wire` 无独立测；`utils/test/{terminal-output-guard,regex-jit,regex-literal-test,sqlite,stream,math-delimiters,json}.test.ts`；`browser-relay/test/{attachments,panel-transcript,panel-rpc-session}.test.ts`；`collab-web/test/{client,composer,tool-view,transcript}.test.ts`；`metaharness/test/tb-dataset.test.ts`。
- **下游验收建议（TDD/实机）**：
  - TC-08-1（P1-1）：构建含 `.venv` 的 Python 工程，`start:debug:ide` 打开后确认 pyright/pylance 诊断命中 venv 依赖（对比无 venv 时误诊）。
  - TC-08-2（P1-2）：协作 guest 在宿主压缩/重试中，UI 应能显示「压缩中/重试中」且 `.`/`c` 续跑按 `continueShortcuts`。
  - TC-08-3（P1-3）：以 sloppy `@@:open/@@:find/@@:rep` 编辑后，统计「变更文件」不把 `@@:` 历史行计入、归档补丁语法不被当操作。
  - TC-08-4（P1-4）：构造 daemon 启动持久失败（不可 bind/socket 权限），确认客户端退避、不产生 spawn 风暴（计数日志）。
  - TC-08-5（P1-5）：子代理后台 observe-only 作业运行时，主代理 yield 不被作废（#22457）；running 行显示 retry/shell step。
  - TC-08-6（P0-1 核验）：`local/` 工件树（pnpm 软链环）存在时会话扫描不 OOM、不重复计数、不越界。
- **纪律**：实机统一 `pnpm run start:debug:ide`，长时调试按 worktree 隔离；lint→typecheck→test 串行（本轨只读未执行）。

---

## 7. 风险与待决

- **待决 1（产品取舍）**：perf 后台 CPU profile（P1-6）与既有「看门狗采样」是否都要——两套采样并存会重复开销；建议先评估是否提供开发者性能面板再决定是否引入 `perf.db` 体系。**需 Sir 决策**。
- **待决 2（前后端口径）**：P1-3 sloppy 统计解析须与「编辑轨」确认 sloppy 是否作为下游默认编辑方言后再落，否则可能解析出空/错分类。
- **待决 3（协作协议增量）**：P1-2/P2 的 `continueShortcuts`/`isCompacting`/`isRetrying`/`richText`/transcript 文件身份，需与下游协作 `v3FrameCore` 帧版本协商，避免老终端不识别可选字段（当前为可选增量，风险低）。
- **待决 4（daemon 模块边界）**：`session-leases`/`perf`/`judgment`/`provider-slots` 是否迁入下游 `unified/modules.ts`，取决于是否推进 `omp mv` 协调、性能面板、判缓维护、订阅凭据泳道；当前下游 daemon 为自建 5 模块（agentMesh/browserRelay/disasm/mcp/speech）。
- **风险**：`utils` 多处破坏性（stderr-guard/xml/prompt/TempDir/getSessionOwnersDir）——下游无直接依赖，但若未来移植需整段替换而非补丁。
- **未验证**：全程只读，未运行 lint/typecheck/test/build；结论基于源码与 CHANGELOG 比对，非运行验证；下游落点为 grep 定位，未逐一读全文的模块（如 daemon `unified` 内部 retry 细节）需并行会话补验。

---

## 8. 建议摘要

- **数量统计**：P0 = 1（下游已规避，仅核验）；P1 = 6；P2/P3/N-A 表 24 行（P2 ≈ 11、P3 ≈ 5、N-A ≈ 8）。
- **Top P0**：stats 会话遍历符号链接 OOM（#22253）——下游 `sessionStoreScanner.ts:70` 两级+realpath 已结构性规避，登记核验、不阻塞。
- **Top P1**：
  1. LSP Python `.venv` 激活注入（`lspJsonRpcClient.ts`）缺失。
  2. `SessionState.continueShortcuts/isCompacting/isRetrying` 协作态缺失。
  3. stats sloppy 方言解析（`@@:` 历史误计），与编辑轨合流。
  4. daemon `start-failure` 退避缺失（防 spawn 风暴）。
  5. 异步 observe-only 不使子代理 yield 失效（#22457）+ retry/step 行对齐。
  6. 后台 CPU 采样 `perf.db`/`/perf` 体系缺失（待产品决策）。
- **破坏性要点**：utils 移除 `stderr-guard`/`xml`、`prompt` 改严格 Jinja2、`TempDir`/`getSessionOwnersDir` 变更；daemon `upgrade` 返回带 `reason`、`OMP_DAEMON_IDLE_GRACE_MS` 改名；wire/统计均为向后兼容增量（下游无 `@oh-my-pi/*` 依赖，影响有限）。
- **待决**：perf 采样是否双轨、sloppy 统计与编辑轨合流、协作可选字段帧版本协商、daemon 新模块是否迁入下游 `unified`。
