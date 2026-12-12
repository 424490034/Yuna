# 第十二轮 OMP 同步 · G1 执行内核与工具面 · 遗漏扫描

> 上游：`D:\code\oh-my-pi`（HEAD `ec6b512c22` = v19.5.1+34）；下游：`D:\code\me\yuan-platform`（`vite`）。
> 区间：`2c974c4c29..HEAD`。交付目标 v19.5.1，`v19.5.1` 之后 34 提交仅登记。
> 范围：`packages/agent/**`、`coding-agent/src/{session,tools,edit,exec,modes,task,thread,atoms,internal-urls,subprocess,web,judgment,commit}/**`、`crates/{edit,ast,builtins,shell}/**`。
> 口径：本文件只登记**未进入 70 号 §2(P0)/§3(P1)** 的「OMP 有 / IDE 缺 / 逻辑可搬」新增候选；已登记者见 §5 去重。证据由 `git diff/log/show` 与下游 `grep -n` 实得，中文表述。
> 分级：P1=高价值能力/性能；P2=次要/可灰度；P3=记录/延后；N/A=不适用。

---

## 1. 概览

| 子域 | 新增候选数 | 关键提交 |
|---|---|---|
| 会话/存储（session） | 5 | `87f82365f5`（cold-store）、`c155733867`（foreign-tools）、`24249f543f`（agy 导入）、`ecb68eb148`/`33f7a57cdb`（request-trace）、`a7fd868d39`（live-project-move） |
| 工具面（tools） | 3 | `30c45fde80`/`70b843c766`（shell tape 分解）、`7ce9ffcfc7`（browser 表单/对话框/菜单/下载归因）、`3b348be726`（file-change-privacy） |
| 模式/UI（modes） | 2 | `520b7560a8`/`a37272ee7f`（`/tan` tangents）、`2250adfb07`（`--output-schema` headless） |
| 执行（exec）/read | 2 | `3b348be726`（file-change-privacy，与 tools 同源）、`4ff706c0e8`（read URL 整页渲染） |
| judgment / side-request | 2 | `28fb6bbfaa`（judgment cache worker）、`624ed6ed6e`（side-request 角色链） |
| **合计** | **≈14** | — |

> 说明：`crates/{builtins,shell}` 的绝大部分改动（新增 `setsid` 内置、warm Python 预取、`read -t`、MSYS 路径解析、proc/lsof/fd 等修复）属 **W0 crate 重导** 自动带入，见 §4 排除；`session/compaction/*`、`atoms/*`、`conversation-tree`、`lease-client`、`persistent-thinking`、`yield-driver`、`earlier-calls`、`shell-job-controller` 均已入 70 号，见 §5。

---

## 2. 新增候选表

| ID | 能力 | 上游落点/提交 | 下游现状 | 建议优先级 |
|---|---|---|---|---|
| G1-01 | **会话日志冷存储**：compacted-away 历史的 `content`/`details`/`providerPayload` 大字段落盘 spill，读时回载，重复未变复用副本；POSIX 打开即 unlink | `session/cold-store.ts`（A，`87f82365f5`） | **缺失**；仅有工具输出外置 `localSpillCore.ts:37`（`local://N.log`），非会话日志 | P1 |
| G1-02 | **浏览器工具增强**：表单填充（forms）、页面/Chrome 原生对话框、菜单路径点选、下载归因（download-attribution）与扣留下载（withheld）、交互式截图/Tern tab | `tools/browser/{forms,page-dialogs,chrome-dialogs,menu-path}.ts`、`relay/{download-attribution,withheld}.ts`（A，`7ce9ffcfc7` 等） | **缺失**；下游 `src/main/utils/ai/tools/ide/` 无对应表单/对话框/归因实现（可能归 G3，见 §4） | P1 |
| G1-03 | **导入会话工具翻译**：把 Claude/Codex/Antigravity 的外来工具名/参数/结果包络翻译成 OMP 自有工具（bash/read/write/edit/…），使转录按原生渲染、模型续跑用自有工具 | `session/foreign-tools.ts`（A，`c155733867`） | **缺失**；下游 `foreignSessionImportCore.ts:11` 只解析记录，无工具名映射 | P2 |
| G1-04 | **Antigravity(agy) CLI 会话导入**：读 SQLite/protobuf 的 agy 会话，复用 foreign-tools 翻译 | `session/agy-session-store.ts`（A，`24249f543f`） | **缺失**；下游 `foreignSessionDiscoveryService.ts` 仅 claude/codex | P2 |
| G1-05 | **主循环请求实时诊断**：每次 provider 请求建 `RequestTrace`，路由 response headers/原始帧/重试，沉默超时可判 stall 重发；SSE keep-alive 注释作连接 ping；运行时 `/debug` 针对被查看 agent | `session/request-trace.ts`（A，`ecb68eb148`/`33f7a57cdb`/`e26b204663`/`69909496ea`） | **缺失**；下游无 `requestTrace`/连接线 | P2 |
| G1-06 | **shell 调用 tape 分解**：把一次 `bash` 调用拆成实际运行的程序/内置（起止、成败），慢调用高亮；jobs 菜单展示正在执行的 shell step | `tools/shell-commands.ts`（A，`30c45fde80`）、`shell-viz.ts`/`shell-steps.ts`、`70b843c766` | **缺失**；下游 `async-job-delivery.ts` 仅投递 job 结果，无按程序分解 | P2 |
| G1-07 | **文件变更采集隐私边界**：native 采集按「位置」而非文件名规则排除敏感目录（凭据/daemon/日志/会话目录、托管根），并支持起始 worktree 之外的文本编辑记录 | `exec/file-change-privacy.ts`（A，`3b348be726`） | **缺失**；下游 `src/main` 无 fileChange 采集隐私层 | P2 |
| G1-08 | **`--output-schema` headless 结构化输出**：无头 print 运行注入 schema 约束最终 yield，含提醒阶梯/结束时重置 | `modes/...`、`2250adfb07`；`task/yield-driver` 配合 | **缺失**；下游仅有 AI SDK `outputSchema`（`toolTypes.ts:112`，语义不同） | P2 |
| G1-09 | **tangents（`/tan`）实时切向对话**：切向卡随运行停在转录尾部（in-flight 调用/最新行），命名后按 agent id 落卡；点击卡头把 composer 指向切向，回复以 display-only `tan-result` 行回主转录 | `modes/tangents.ts`（A，`520b7560a8`/`a37272ee7f`/`30655f50af`） | **缺失**；下游仅有一次性侧路 `/btw`（`btwTurnService.ts`），无多轮切向卡 | P2 |
| G1-10 | **运行中项目目录迁移（daemon 协调）**：freeze→rebind→commit 分相，重置 pause gate、重绑 journal/artifacts/session/settings/cwd | `session/{live-project-move,move-control,project-move-broker,project-move-writer}.ts`（A，`a7fd868d39`） | **部分**；70 号 §4 P2 已登记 `/move` `/wt`，daemon 分相协调为增量 | P2 |
| G1-11 | **read URL 整页渲染** | `tools/read.ts`（`4ff706c0e8`） | **部分/缺失**；下游 `ideUrlDispatch.ts` 走 URL 派发，未见整页渲染 | P3 |
| G1-12 | **judgment 缓存 worker 化**：归一化/压缩之外把缓存查询/写盘移出主线程（worker + worker-client + schema/migration/prune） | `judgment/cache-{worker,worker-client,schema,migration,prune}.ts`（A，`28fb6bbfaa`/`ccf7e1597b`） | **部分**；T02 P1 已登归一化+压缩+每问题 10000，worker 化为增量 | P3 |
| G1-13 | **side-request 角色链**：`widget`（job 卡/标题栏）/`tiny`（step 摘要）廉价模型调用，走会话凭据/成本门/离线策略/telemetry，按角色链逐个尝试 | `session/side-request.ts`（A，`624ed6ed6e`） | **部分具备**；下游 `sideChannelsCore.ts:27` 已有 `job-widget/job-caption` 分类，角色链实现需对拍 | P3 |
| G1-14 | **诊断转录（diagnostic-transcript）** | `session/diagnostic-transcript.ts`（A） | **缺失**；下游无对应 | P3 |

> 计数：**P1=2 / P2=8 / P3=4，合计 14**。

---

## 3. 重点项详述（Top 10）

1. **G1-01 会话日志冷存储（P1）**：`ColdStore.stow` 把不再入上下文的大字段（几百次压缩后可达 GB）移到 append-only spill，访问器透明回载——直接缓解长会话内存膨胀/OOM。落点 `session/cold-store.ts`。风险：需与下游会话 JSONL 序列化、`SessionManager` 快照/clone 共享语义对齐（上游注释明确「store 存活随任一 entry 引用」）。
2. **G1-02 浏览器工具增强（P1）**：`forms`（483 行）、`page-dialogs`/`chrome-dialogs`（原生弹窗接管）、`menu-path`（逐级菜单点选）、`download-attribution`（下载归属）+ `withheld`（扣留下载），是 browser agent 从「能点」到「能填表/能接弹窗/能管下载」的能力跃迁。落点集中 `tools/browser/**`。风险：与 `packages/browser-relay`（G3）边界重叠，需先定归属避免双写；Windows 原生进程控制依赖 W0（P0-13 `chromium`）。
3. **G1-03 导入会话工具翻译（P2）**：`ForeignToolTranslator` 把 `Bash/exec_command/run_command`→`bash`、`file_path`/`CommandLine` 等参数与 `Exit code N`/`N\t` 结果包络翻译为 OMP 工具，使导入转录原生渲染且模型续跑用自有工具；无对应工具保外名。下游导入（claude/codex）当前会留外来工具名。风险：翻译矩阵需覆盖各 CLI 版本，避免误译。
4. **G1-04 agy 会话导入（P2）**：`agy-session-store.ts`（869 行）读 Antigravity CLI 的 SQLite/protobuf 会话并复用 G1-03 翻译。下游仅 Claude/Codex 导入。风险：依赖 `openSqliteReader` 与 catalog compat（`collapseVariantId`），需与 B2 的 SQLite reader 改动合流。
5. **G1-05 请求实时诊断/连接线（P2）**：`RequestTrace` 记录 headers/原始帧/重试与长沉默，能把「请求挂起」判定为 stall 并自动重发；SSE keep-alive 注释转为 ping。对「接口长时间 pending」类排障价值高（与下游连接池纪律互补）。风险：stream hook 侵入主链路，需保证关闭时零开销。
6. **G1-06 shell tape 分解 + jobs 菜单（P2）**：`shell-commands.ts` 从 trace 取每次调用实际运行的程序/内置、起止与成败，≥5s 高亮，jobs 菜单显示正在执行的 step。属可观测/UI 价值，与 P0-04 受跟踪 job 配套。风险：依赖 worker 的 `ShellTrace` wire（`pi-wire`），需随 W0 面同步。
7. **G1-07 文件变更隐私边界（P2）**：`getFileChangePrivacy` 按路径位置（凭据/daemon/日志/sessions/托管根）排除采集，并记录起始 worktree 之外的文本编辑。安全/隐私向，建议随 natives `changes` 能力（W0）一并落。风险：路径枚举须与下游 `.yuna`/usrData 布局一致。
8. **G1-08 `--output-schema` headless（P2）**：无头 print 运行的结构化最终输出（schema 校验 + 提醒阶梯 + 结束重置）。下游 headless 通道较成熟（`headlessTurnPolicy.ts`），移植面清晰。风险：与下游 yield/schemaMode 语义需统一。
9. **G1-09 tangents `/tan`（P2）**：多轮切向对话卡（in-flight 内容驻留转录尾部、命名、点击转 composer、结果 display-only 回填），较下游 `/btw`（一次性、不入主史）更完整。风险：属 TUI/交互（T09）范畴，需按 yuna 视觉重做。
10. **G1-10 运行中项目迁移（P2）**：`freeze→rebind→commit` 分相、`AgentPauseGate.hold()`、journal/artifacts/session/settings/cwd 重绑，保证迁移期写入一致。风险：与 T01 daemon 租约、§4 `/move` 已登记项合并设计，避免重复。

---

## 4. N/A 与排除

- **`crates/{builtins,shell}` 增量（N/A，随 W0 重导带入）**：新增 `setsid` 内置（`crates/shell/src/tools/setsid.rs`）、warm Python 预取（`sys/spawn/unix/warm*`、`host/python.rs`）、`read -t` 用例、MSYS 路径统一、`proc_snapshot/pkill/pgrep/pidwait/top/fd/fswatch/entr/watchexec/direnv/flock` 等修复。下游 `rust/ide/crates/{builtins,shell}` 已含全部内置文件，改动由 `scripts/ide-rust/import-upstream.ts` 在 **P0-13 重导** 时自动带入，不单列为候选。
- **`crates/{edit,ast}`（N/A）**：`sloppy` 解析/hashline/fuzzy/notebook 属 P0-05 编辑方言；`crates/ast` 仅 doc-comment 修正。归 P0-05/W0。
- **`tools/browser/*` 的纯修复部分**：抽帧/console-capture/network 等修复随 G1-02 一并；如判定浏览器整体归 G3，则 G1-02 整体移交 G3。
- **web/search provider 增强（N/A，归 G2）**：Exa lite/highlights、Parallel GA 端点、web provider 覆盖开关、`webSearchExclude` 加固——属 packages/ai 传输与 provider，G2 覆盖；本文件不重复。
- **已具备项（核验，不入候选）**：
  - `provider_refusal` 拒绝标记：下游 `providerRefusalCore.ts`/`providerRefusalHost.ts`/`providerRefusalRecordCore.ts` 已同构落盘（`PROVIDER_REFUSAL_ENTRY_TYPE`）。
  - 工具审批「命名目标」：下游 `core/tools/approvalTargets.ts:191` + `searchApprovalTargets.ts` 已具备。
  - `video_read`：下游已有 MCP builtin（`mcp/builtins/videoVision/`），且 §6 已按「登记不搬」处理。
- **明显 TUI/交互（归 T09/G5，不在 G1 候选表）**：Esc 撤回未应答轮、composer 内联斜杠、子代理共享上下文查看、thinking `∞`、用户气泡播放视频/录音。

---

## 5. 与 70 号去重说明

以下 G1 范围内的高价值项**已登记**，本文件不重复：

- **P0**：bash 删 `async`+受跟踪 job（P0-04，含 `exec/shell-job-controller.ts`）、编辑默认 `sloppy @@:`（P0-05）、`git://status/log/diff/show`+`read rev`→`git://show`（P0-06，含 `read.ts` 主体、`internal-urls/**`）、同批工具 effect 依赖排序（P0-01，含 `tools/earlier-calls.ts`）、自动重试 saga 取消（P0-02）、reasoning 拒答有界重试（P0-03）。
- **P1**：rewind/branch/tree 会话树（含 `session/conversation-tree.ts`）、yield 共享驱动（含 `task/yield-driver.ts`）、TTSR、RichText atom 协议（`atoms/*`）、会话写盘 daemon 租约（`session/lease-client.ts`/`lease-worker.ts`）、`plan` 去 paused / `AgentPauseGate.hold()`、`read` 外来范围→内联选择器、judgment 缓存归一化+压缩+每问题 10000（`judgment/cache-*` 的归一化/压缩部分）、commit `allowEmpty`+draft 32M、web reader accept-encoding、`history://current` 查询、`proc:// streams` 目录、Windows Git Bash 路径。
- **P1/T07**：compaction `smolscan`/`spotlight`/`idle-gate`/`registry`/`shake`（`session/compaction/*`、`shake-delta.ts`）。
- **P1/T09**：persistent thinking（`session/persistent-thinking.ts`）、thinking 合并。
- **§4 P2**：`/move` `/wt`（G1-10 为其 daemon 协调增量）。
- **§6 已登记不搬**：native audio + `video_read`（`70a428cdf5`）。

> 结论：G1-01/02/03/04/05/06/07/08/09 为 §2/§3 完全未覆盖的新增；G1-10/12/13 为已登记项的**增量/核对**；G1-11/14 为次要新增。

---

## 6. 建议摘要

- **立即（P1，2 项）**：G1-01 会话日志冷存储（长会话内存/OOM，独立可落）；G1-02 浏览器工具增强（先定 G1/G3 归属）。
- **延后（P2，8 项）**：G1-03/04（导入翻译 + agy）、G1-05（请求诊断）、G1-06（shell tape）、G1-07（变更隐私，随 W0）、G1-08（output-schema）、G1-09（`/tan`，随 T09）、G1-10（项目迁移，并入 `/move`）。
- **记录/核验（P3，4 项）**：G1-11（read 整页）、G1-12（judgment worker，核对 T02 落实程度）、G1-13（side-request 角色链，与 `sideChannelsCore` 对拍）、G1-14（诊断转录）。
- **排除（N/A）**：`crates/{builtins,shell,edit,ast}`（W0 重导/P0-05）、web/search provider（G2）、`provider_refusal`/审批命名/video_read（已具备/已登记）。
- **待决**：① G1-02 浏览器工具归属 G1 或 G3；② G1-01 冷存储是否随 W0 与会话 JSONL 序列化一并改；③ G1-09 `/tan` 是否纳入 T09 交互。
