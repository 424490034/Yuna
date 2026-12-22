# IDE 对话工具调用导致窗口未响应：性能审计记录

> 日期：2026-12-22
> 代码基线：`3b305a8e7`（工作区中与本审计无关的未提交改动不计入）
> 状态：**静态代码审计，未做运行期采样**。除特别标注“已复核”的条目外，均为审查线索，需用第 5 节的打点方案确认后再决定修复。
> 主诉：在 IDE 对话中运行 bash 等工具时，IDE 前端窗口很容易显示“未响应”。

> 2026-12-22 更新：已按用户确认的方案 A 实施治本修复，落地对照见第 8 节；单元测试与类型检查结果见 [设计文档](../../superpowers/specs/2026-12-22-ide-chat-tool-ui-freeze-design.md) 与第 8 节。

## 1. 结论摘要

这不是单一原因，而是“主进程同步重活 + 渲染进程逐事件重算”的组合：

- `run_command` 这个工具本身的主链路有明显重活：命令执行前后对**整仓脏文件**做快照对账，并用 `electron-store` 同步写全部会话快照；它正好只在 bash 类工具上触发，能解释“为什么 bash 特别容易”。
- 工具调用还有一个**所有工具共用**的放大器：每次 `tool-call` 事件之前都无条件执行 `turnBuilder.serialize()`，把本轮已经累积的全部 parts 同步 `JSON.stringify` 一次；审批门为空时也一样（见 PERF-TOOL-04）。
- 长轮次里，每个 `tool_result` 都会让渲染层对本轮全部 live blocks 重算并重渲染，成本随本轮工具数、文本量增长（PERF-TOOL-02）；`tool_result` 事件本身对 read 类工具没有大小上限（PERF-TOOL-14）。
- 主进程被同步 JSON、diff、gzip、文件读写或 TypeScript 解析占住时，Windows 会因为 Electron 原生窗口消息循环没有及时响应而把窗口标成“未响应”；渲染主线程被长任务占住也会如此。两者症状相同，必须先区分再修（见第 4 节）。

## 2. 已知高风险点（本轮确认）

### PERF-TOOL-01 `run_command` 前后快照对账 + electron-store 全量同步写盘 — 主进程阻塞，高置信

- 入口：`src/main/utils/aiRuntime/ide/chat/ideChatService.ts:10875`（执行前 `captureShellGitState`）、`:10994-11017`（结束前必须等 `snapshotShellChanges()` 完成才 resolve 工具结果）。
- `src/main/utils/aiRuntime/ide/chat/agentSnapshotService.ts:347-370`：对 `git status --porcelain -z -uall` 枚举出的**所有脏文件**逐个读取并解码，与“本命令实际改了什么”无关。
- `agentSnapshotService.ts:468`：每个没有命令前基线的新脏文件都单独 `git show HEAD:<path>`，脏文件多时形成串行 git 子进程风暴。
- `agentSnapshotService.ts:70`、`:107-131`：`persistSession()` 经 `writeStore()` 调 `snapshotStore.set(...)`；`electron-store` 的 `set` 是同步的，会把**保留中的全部会话快照条目**（包含文件全文）重新 `JSON.stringify` 并原子写盘。落盘前有 `applySnapshotRetention` 治理，保留上限为 20 个会话 / 16MB，因此不是无限增长；但仍有“整包同步序列化 + 写盘”的成本，单次可达数 MB，最坏仍是秒级停顿。
- `agentSnapshotService.ts:463`：每次对账还会同步读取 store 并遍历其他会话的全部登记条目判断归属。
- 为什么特别影响 bash：这套钩子只在 `run_command` 路径执行；普通 `read_file`、`grep` 不触发。`echo hi` 也要付一次固定成本，改文件多/脏文件多/会话历史长会更重。
- 验证：打点 `captureShellGitState`、`recordShellWorkspaceSnapshots`、`persistSession`/`writeStore` 的耗时；对比“开/关快照钩子”跑同一命令；或把命令分到空仓库、干净仓库、含 50 个脏文件（其中一个 20MB）的仓库各跑一次。

### PERF-TOOL-02 长轮次工具结果触发渲染层全量 live blocks 重算 — 渲染阻塞，高置信

- `src/renderer/packages/ide/src/features/yuna/hooks/useStreamingChat.ts:2036-2050`：每个 `tool_result` 都 `patchStream(s => s + marker)` 并 `upsertLiveBlocks(...)`。
- `src/renderer/packages/ide/src/features/yuna/utils/liveAgentBlocks.ts:700-731`：实时渲染每次遍历本轮**全部**块生成 `AssistantSegment[]`；ChatMarkdown 再对这些段落重新走 Markdown/代码块渲染路径。单个结果可能有几千到几万字，几十次工具调用后，事件次数 × 本轮总大小近似 O(n²)。
- 已记录的真实案例：`docs/omp1期/evidence/phase12-visual-checklist.md:257` —— “33 个 toolCalls + 约 100KB 上下文，流式期间渲染主线程长时间阻塞，CDP Runtime.enable 超时数分钟不恢复”。
- 验证：同一命令在“新建空会话”跑 vs 在“已有 30+ 工具调用”的长会话跑；前者也卡则查主进程，只有后者卡则优先查渲染层。用 Performance 面板录 long task 与 React 提交，看 `liveBlocksToAssistantSegments` / `markdown` 是否在采样里。

### PERF-TOOL-03 `run_command` 期间每个输出 chunk 都在主线程处理 — 主进程放大器，中高置信

- `ideChatService.ts:11063-11078`：每个 stdout/stderr chunk 依次进入 `TailBuffer`、溢出落盘 writer、`IdeJobStreamRecorder`，设置 `notify` 时还要逐块 `decodeShellOutput(chunk)`。
- `ideChatService.ts:11005-11017`：命令结束时还要把最多数 MB 的 stdout/stderr 整体解码、拼接、`truncateCommandOutput`。
- 高频输出（build、tsc、递归 grep）本身不会直接卡死窗口，但会造成大量小对象、字符串和 GC 压力，叠加 PERF-TOOL-01/04 的主线程停顿后更容易跨过 5 秒阈值。验证：`echo hi`、10 万行输出、1 小时定时输出的三组对照。

## 3. 其他工具调用的新增排查结果

标记说明：
- **已复核** = 本轮直接打开源码核对了调用链和行号；
- **审查线索** = 子代理审查给出的候选项，行号/触发条件还需运行期或人工确认。

### 3.1 主进程同步重活

| ID | 风险 | 证据 | 置信度 | 状态 |
|---|---|---|---|---|
| PERF-TOOL-04 | 每次 `tool-call` 之前无条件 `turnBuilder.serialize()`，同步 `JSON.stringify` 本轮全部 parts；`pendingGateSink.refresh` 在没有挂起审批门时早退，但**实参在调用前已经求值**。长轮次下每个工具调用都重序列化全轮 → O(n²) 主进程阻塞。 | `ideChatService.ts:27821, 28619, 29296, 29526`；`chatRpc.ts:4153-4157`（早退）；`structuredAssistantCore.ts:732-757`（serialize）。read/read_file 结果没有持久化阈值，不会被提前裁剪。 | 高 | 已复核 |
| PERF-TOOL-05 | 子 agent 流式每收到一个 delta 就 `fs.appendFileSync` 同步写盘 + `mkdirSync`。长回答/思考是典型 O(n²) 同步写。每个 delta 另有增量文本 IPC（`delta` 仅带增量），live 全量快照另有 250ms 节流，不是逐 delta 全量推送。 | `ideChatService.ts:16178-16184`（同步 append 注入）、`:16211/16237/16294/16347`（各 delta 调用）；`subAgentTranscriptCore.ts:100-124`（每个 chunk 调 append）；全量 live 快照节流见 `chatRpc.ts:4318, 4363-4374, 4550-4567`。 | 高 | 已复核 |
| PERF-TOOL-06 | `write_file`/`edit_file` 成功后记变更日志：对前后全文算行级 diff，再对最多 8MB 的 before/after 做同步 sha256 与 `zlib.gzipSync`。队列只是异步包装，CPU 仍在主线程。 | `ideNativeTools.ts:1585-1597`（登记）；`chat/commit/changeJournalCore.ts:221-228`（lineDelta）、`:440-470`（sha256 + gzipSync）；`src/main/utils/aiRuntime/native/nativeDiffCore.ts` 的 Rust diff 同步调用。 | 高 | 已复核 |
| PERF-TOOL-07 | 写/改文件走 `writeTextFileAtomicSync`（encode + writeFileSync + chmod + rename 全同步）；随后 `guardFileSyntax` 同步 `ts.createSourceFile` 解析最大 2MB 的整份 TS，`.json` 没有大小上限。大文件编辑会连续两段阻塞。 | `ideChatService.ts:13610-13614`、`:13905`、`:13660`、`:13963`；`src/main/utils/aiRuntime/core/textEncoding.ts:359-390`；`editSyntaxGuardScriptCore.ts:77-84`、`:19`、`:112-118`。 | 高 | 已复核（调用点/核心） |
| PERF-TOOL-08 | 轮次结束按本轮每个被改文件读当前全文并同步 LCS diff 生成 `pendingAgentPatches`，把**全部补丁块**一次性放进 `done` 事件。单文件 LCS 有 1M cells 上限和前缀/后缀裁剪，但文件数 × 行数、事件总大小无总上限。 | `ideChatService.ts:30193-30198`（build）、`:30438-30443`（done 附带）；`agentSnapshotCore.ts:555-578`（buildUnifiedDiff 循环）、`:269-288`；`agentSnapshotService.ts:250-254`。 | 高 | 已复核（入口） |
| PERF-TOOL-09 | 工作区索引快照每次全量遍历/写入触发的子树刷新都会落盘；保存时同步 `serializeWorkspaceIndexSnapshot` + `Buffer.byteLength`，加载时对整文件同步 `JSON.parse`。上限 80,000 条 / 32MB，单次保存可达数百毫秒，且写入后刷新频繁触发。 | `workspaceFileIndexService.ts:746-756`（enqueue persist）、`:613-614`（refreshSubtree 后 persist）；`workspaceIndexSnapshotStore.ts:278-291`；`workspaceIndexSnapshotCore.ts` 的 32MB 上限；`ideChatService.ts:19260-19261` 的列表调用。 | 高（机制）；影响量级取决于项目规模 | 审查线索：已打开 store 的同步 save 段，其余调用点待复核 |
| PERF-TOOL-10 | `read_file`/`read` 带 `?q=` 的 JSON 查询：主进程先 `JSON.parse` 全文（2MB），再对结果做 pretty `JSON.stringify`、拼出全量输出，**最后**才截成 50KB。`?q=.` 会把整个大数组展开一遍。 | `ideNativeTools.ts:835-844`；`chat/tools/jsonQueryCore.ts:532-573, 619-638`；`chat/tools/jsonReadIntegration.ts:66-92`（截断在后）。 | 中高 | 已复核入口（jsonReadIntegration） |
| PERF-TOOL-11 | `find` 先并发读最多 20 个文件的 2MB 前缀，之后每个候选同步跑 `findWindows`/`splitFindLines` 评分；20 秒定时器只中止 rg 子进程，不中止这段 CPU。 | `chat/tools/findToolCore.ts:475-480, 519-540`。 | 中高 | 审查线索 |
| PERF-TOOL-12 | `glob` 枚举用 `maxFiles: Infinity` 及 `raceGlobEnumeration` 5 秒预算，但枚举完成后的 `filterGlobMatchesAll`（对全部候选跑 minimatch + `localeCompare` 排序）在预算外同步执行；候选多时 timeout 已无法阻止这段卡顿。 | `ideChatService.ts:8430-8436, 9930-9938`；`workspaceToolsCore.ts:252-262`；`globTimeoutNotice` 只负责提示。 | 中高 | 审查线索（已复核 `filterGlobMatchesAll` 调用点） |
| PERF-TOOL-13 | 批量 `web_fetch` 对每个页面同步跑 linkedom + Readability + Turndown 的 HTML 解析（单页 200KB 上限）；批量 `web_scrape` 先抓完最多 10 个完整页面，最后才按 2 万字符截断，单次结果可到约 1MB。 | `web_fetch` 实现 `src/main/utils/ai/tools/openclaw/web/providers/api/FetchProvider.ts` 的 `extractReadableContent`；`src/main/utils/aiRuntime/mcp/builtins/builtinTools/webScrapeTool.ts:45-57, 86-99`；调用方批量数组大小未限制。 | 中 | 审查线索 |

### 3.2 渲染层与其他放大器

| ID | 风险 | 证据 | 置信度 | 状态 |
|---|---|---|---|---|
| PERF-TOOL-14 | `tool_result` 事件把 `persisted.resultText` 原样发给窗口；run_command 超过 3 万字会改成预览，但 **read/read_file 的持久化阈值是 null**，不截断。多 MB 的结果要经过 IPC JSON 序列化/反序列化，再进 React 状态。 | `ideChatService.ts:27931-27942`；`toolResultPersistenceTargetCore.ts:28-31`（read 类 threshold null）；渲染侧 `useStreamingChat.ts` 对 streaming 副本虽有 3000 字截断，但事件载荷本身已全量到达。 | 中高 | 已复核 |
| PERF-TOOL-15 | 编辑器内终端（不是独立终端窗）的 PTY 数据订阅对每条 IPC 消息直接 `term.write(data)`，没有 batching/flow control；独立终端窗已有 `createTerminalWriteBatcher`。agent 的 `terminal` 工具在该会话输出洪水时，xterm 解析/渲染会挤占渲染主线程。 | `components/editor/pty/ptyTerminalSessionWiring.ts:81-97`；`terminalSessionService.ts:44-48, 180-199, 266-279, 514-531`；独立终端已有 batching。 | 中高（需同会话可见时） | 已复核 editor 直写段 |
| PERF-TOOL-16 | `useAsyncJobs` 在**任何** `async_job_update` 都重新拉取完整 job 快照；主进程构建快照会完整读取并解码每条最多 512KB 的流缓冲（widget 只用末尾 4000 字）。任务多/输出大时是会重复发生的 IPC + 主进程 CPU。 | `useAsyncJobs.ts:107-112, 34-65`；`asyncJobRpc.ts:181-209`；`asyncJobSnapshotCore.ts:99-118`；`asyncJobManagerCore.ts` 的 512KB/stream 上限。 | 中高 | 审查线索 |
| PERF-TOOL-17 | 其他有界但仍在主线程的放大器：grep 对 rg `--json` 每行解析（含每个 scanned 文件一个 begin 事件）；Bun worker→主进程的 JSONL 帧上限 64MB，整帧同步 `JSON.parse`；read 结果 `clampNativeReadProjection` 先 `split('\n').map` 处理全文再截 50KB。 | `ideChatService.ts:10108-10226`；`searchRgCore.ts:499-567`；`ideNativeTools.ts:153-168`（clamp）；`src/main/utils/ai/tools/ide/protocol.ts:574` 与 `IdeToolJsonlParser.push`。 | 中 | 审查线索 |

### 3.3 已缓解、不应误报为缺陷的项

- read 类输出限制：50KB / 3000 行 / 单列 512B；grep 2000 命中、30 秒 + 10 秒收尾；`find` 有结果上限（这些限制不等于 CPU 零成本：截断前仍可能先处理全文，见 PERF-TOOL-10/17）。
- `edit` 模糊匹配阶梯有上限（200 行模式、2 万窗口、20 万比较、512 起点）；magic edit 已优先走 worker 原生路径并异步写临时文件。
- 大 diff 的**解析**在 ≥96KB 时走 worker、有 4MB 回退截断；但解析后的 `computeDiffWordHighlights`、`foldDiffContext` 等仍同步跑在渲染层（另一条渲染放大器，待验证）。
- 独立终端窗的写入已做批处理与 flow control；终端环形缓冲有 256KB 上限（只降低量级，不代表无成本）。
- `pendingGateSink.refresh` 的落盘刷新有 800ms 节流、挂起门记录有 256KB 上限；`liveTurnSnapshot` 对片段与工具文本有内部上限；后台任务 journal 是有界异步写。
- 审批门记录、聊天快照已有异步/节流持久化（`chatSnapshotPersist`），不要与 PERF-TOOL-01 的 `electron-store` 同步写混为一谈。

## 4. “未响应”的判定路径

1. **只有当前 IDE 对话窗卡**：优先渲染进程（PERF-TOOL-02/14/15、diff 卡渲染）。
2. **IDE 所有窗口/主窗口一起卡**：优先 Electron 主进程事件循环（PERF-TOOL-01/04/05/06/07/08/09/10/11/12/13）。
3. **卡住时任务管理器看**：Electron 主进程 CPU 高，还是 IDE renderer CPU 高；若都低而内存/换页高，查 GC/内存压力。
4. **用命令类型做正交对照**：
   - `echo hi` 在全新短会话也卡 → 快照固定成本 / 通用序列化；
   - 只有长会话、多工具轮次卡 → 渲染层；
   - 只有大文件 write/edit 卡 → PERF-TOOL-06/07；
   - 只有大输出命令卡 → PERF-TOOL-03/14；
   - 只有子 agent 流式卡 → PERF-TOOL-05；
   - 只有同会话 editor terminal 可见时卡 → PERF-TOOL-15。

## 5. 运行期取证方案（先做，再决定修哪里）

- **主进程事件循环延迟**：临时用 `perf_hooks.monitorEventLoopDelay({ resolution: 10 })` 记录 P99/最大值，或直接在 `pushIdeChatEvent`、`finish()` 的 `snapshotShellChanges`、`persistSession`、`writeStore`、`turnBuilder.serialize` 前后打 `performance.now()` 差值（超过 100ms 记一条日志）。
- **渲染层长任务**：在 IDE 窗口用 `PerformanceObserver({ entryTypes: ['longtask'] })` 记录持续 >100ms 的任务与起始时间；同时用 Chrome DevTools Performance 录一次“卡住—恢复”，看 Main 线程栈里是 React 提交、Markdown 渲染，还是 IPC 消息反序列化。
- **IPC 字节数与事件频率**：在 `pushIdeChatEvent` 发送前记录 `JSON.stringify(payload).length`（或 `webContents.send` 大小）与 payload.type；重点看 `tool_result`/`done`/`pendingAgentPatches`。
- **对照实验**：短会话 vs 长会话；干净仓库 vs 多脏文件仓库；`echo hi` vs 改 1 个文件 vs 改 100 个文件；普通 read 结果 vs 5MB read 结果；独立终端 vs 编辑器内终端。
- 产出：一张“事件 → 主进程耗时 / 渲染耗时”的火焰图或至少一组 P95 数字，再动手改，避免提前做无关优化。

## 6. 建议修复顺序（本轮不改代码，待确认）

1. **先去掉无条件的全轮序列化**：`tool-call` 前仅当确有 pending gate 时才 `serialize`，或用增量快照；同时排查子代理同步 `appendFileSync`（PT-04/05）。
2. **收敛同步写盘**：变更日志的 diff+sha+gzip 和写文件的原子写迁到 worker/异步；语法守卫降级为异步后台任务或按文件大小跳过（PT-06/07）。
3. **快照路径**：把 `electron-store` 全量同步写改为按线程增量持久化或异步；`run_command` 的快照对账只处理本命令实际改动文件、排除大文件/二进制/生成目录并加总字节预算；`git show` 批量化（PT-01）。
4. **限制噪音**：`tool_result` 在 IPC 入口即按显示预算截断；对同轮多个结果合帧；收窄 live blocks 只重渲染变化块（PT-02/14）。
5. **次要放大器按数据排序处理**：终端写入批处理/流控、async job 快照缓存与去重、glob/find 同步后处理让出事件循环（PT-15/16/12/11）。
6. **再次运行验收**：用第 5 节同一组对照实验验证 P95 下降，且无功能回退；回归测试覆盖快照落盘、工具结果截断、终端输出与长轮次渲染。

## 7. 未覆盖 / 后续排查

- MCP 工具定义与列表下发、技能/插件目录全量扫描、工具定义缓存失效的开销。
- CUA/桌面控制、浏览器截图与 AX 大树获取、`browser` 工具高分辨率图像的传输/解码。
- 文件 watcher 在 bash 批量改动后触发 explorer/git diff/LSP/诊断刷新与快照对账叠加的复合风暴（本次仅列为放大器，未确认节流是否充分）。
- advisor/review、自动重试、压缩/摘要任务在主进程上的同步计算。
- 真实的 Windows“未响应”复现日志与其时间线对齐（需要一次现场采样）。

## 8. 修复落地对照（2026-12-22，方案 A）

参考 DSH 的「异步化、合批写、有界载荷、增量序列化」：

| 审计项 | 落地内容 | 代码位置 |
|---|---|---|
| PERF-TOOL-04 | `PendingGateSink` 新增 `hasPending(threadId)`；四处 `tool-call` 前仅当存在挂起门且 `turnBuilder.hasUnserializedChanges()` 时才 `serialize()`，无门不再整轮 `JSON.stringify` | `gateResumeCore.ts`、`chatRpc.ts`、`structuredAssistantCore.ts`、`ideChatService.ts` |
| PERF-TOOL-05 | 子代理 transcript 改 200ms 定时 + 64KB 阈值合批、串行异步写；失败保留缓冲重试；回合结束/退出前排空 flush | `subAgentTranscriptCore.ts`、`ideChatService.ts`、`chatRpc.ts`、`main.ts` |
| PERF-TOOL-06 | 变更日志的行增量 diff、sha256 摘要、gzip 压缩下沉独立 eval worker（原生 diff 加载失败自动整块替换）；worker 不可用/超时回退主线程；保留原 `changes.jsonl` 与 `blobs/` 格式 | `commit/changeJournalComputeWorkerCore.ts`、`commit/changeJournalCore.ts` |
| PERF-TOOL-07 | `write_file`/`edit_file` 原子写改异步 `writeTextFileAtomic`；写后语法检查（TS/JS/JSON 解析）下沉 worker（真实 TS 解析、区间/基线差集、超时/失败降级括号启发式） | `ideChatService.ts`、`editSyntaxGuardWorkerCore.ts`、`editSyntaxGuardWorkerSource.ts`、`editSyntaxGuardFrameCore.ts` |
| PERF-TOOL-08 | `buildPendingPatches` 增加总字符预算 40 万，超预算保留已生成部分并停止继续同步 LCS 计算；done 事件载荷有界 | `agentSnapshotCore.ts`、`agentSnapshotService.ts` |
| PERF-TOOL-01 | `run_command` 执行前快照捕获不再阻塞命令启动、结束不再阻塞工具结果返回（后台对账）；轮次收尾生成补丁前按线程等待已结束命令的对账完成；快照写入改 250ms 合批 + 串行异步队列，绕过 `electron-store/conf` 的同步整文件读写，改为内存缓存 + 直接异步原子写快照 JSON，失败保留重试；退出前 `flushAgentSnapshotService` 兜底；脏文件过滤 `node_modules/dist/.git` 等生成目录、二进制/锁文件、单文件 >1MB、最多 2000 条 | `ideChatService.ts`、`agentSnapshotService.ts`、`main.ts` |
| PERF-TOOL-14 | IPC 出口统一显示截断：`pushIdeChatEvent` 仅对发往窗口的 `tool_result.result` 保留头 20%/尾 80% 共 3 万字符 + 省略说明并标 `displayTruncated`，原始载荷/会话记录/模型上下文不受影响 | `ideChatService.ts`（`boundToolResultForDisplay`）、`ipcTypes.ts` |
| PERF-TOOL-15 | 编辑器内终端接线复用 `createTerminalWriteBatcher`，按帧合并 PTY 输出后再 `term.write`，清理时释放 | `ptyTerminalSessionWiring.ts` |

**本轮未纳入实现的审计项（保留为后续优化）**：PERF-TOOL-02 的渲染逐事件批处理（现有 `AgentToolCard` 已 `memo` + 块对象缓存已缓解）、PERF-TOOL-03 输出采集双份拷贝进一步压缩、PERF-TOOL-09 工作区索引快照异步化、PERF-TOOL-10/11/12/13 查询/抓取后处理下沉、PERF-TOOL-16 async job 快照去重、PERF-TOOL-17 通用 grep/JSONL 解析优化。它们属于次要放大器，未在本次验证范围。

**验证**：
- `tsgo --noEmit -p tsconfig.main.json`、`tsgo --noEmit -p tsconfig.renderer.json` 通过。
- 定向 Jest：`agentSnapshotService.test.ts`、`agentSnapshotCore.test.ts`、`structuredAssistantPerf.test.ts`、`subAgentTranscriptCore.test.ts`、`syntaxGuardWorker.test.ts`、`changeJournalCore.test.ts`、`changeJournalComputeWorker.test.ts`、`ideChatPushThreadEvent.test.ts` 全部通过。
- 实机验收记录见第 9 节（单实例真实模型对话、bash 大输出与写/改文件路径，基于运行期 PerformanceObserver / 主进程事件循环延迟探针；未做同机修复前后对照基线）。


## 9. 实机验收记录（2026-12-22）

**环境**：当前源码构建的隔离调试实例：Vite `PORT=3137`，Electron renderer CDP `9343`，main Inspector `9341`；`YUNA_DEBUG_USER_DATA` 指向由本机已有配置 JSON + 插件目录拷贝出的临时目录（测试后删除），不改动生产用户数据。模型：`glm-5.3-flash`，智能体模式、总是执行。测试期间未改源码。

**方法**：经真实页面内容输入框发送自然语言请求（不指定工具名），由模型自行选择和调用工具；在渲染进程注入 `PerformanceObserver('longtask')` 与 rAF 帧间隔探针，在主进程经 Inspector 注入 `perf_hooks.monitorEventLoopDelay({resolution:10})` 直方图，对话过程与结束后读取。所有数值为该次实机窗口的观测值，不是修复前后对照基准。

| 场景 | 真实模型请求与实际工具调用 | UI 观测结果 | 探针数据 |
|---|---|---|---|
| 基础命令 | 请求统计当前工作区 git 改动文件数 → `run_command`: `git status --short` | 回复“已修改 15 / 未跟踪 7 / 合计 22 个改动文件”，与 `git status --short` 实际一致；工具卡展开可见（[截图](evidence/2026-12-22-real-ide-git-status.png)） | 本轮未装主进程探针；渲染 longtask=0、帧间隔>100ms 计数=0 |
| 大输出（一） | 请求输出 1..50000 每行一个 → 模型自行选用 `seq 1 50000 \| tail -1` | 完整回复最后一行 50000；窗口无卡死 | 渲染 longtask=0、帧间隔>100ms=0（本轮工具实际经 tail 输出较小，不构成大载荷验证） |
| 大输出（二） | 请求完整输出 1..8000、禁止管道截短 → `run_command`: `seq 1 8000` | 完整回复最后一行 8000；过程可见思考计时与工具执行状态持续刷新 | 渲染 longtask=0、帧间隔>100ms=0 |
| 大输出（三） | 请求完整输出 1..18000、禁止管道/分页/截短 → `run_command`: `seq 1 18000` | 完整回复最后一行 18000，未出现未响应；仅用约 2s 完成最终轮（[截图](evidence/2026-12-22-real-ide-large-output.png)） | 渲染 longtask=0、帧间隔>100ms=0；主进程事件循环延迟：样本 2232（窗口约 35.7s，含模型等待），mean 15.98ms，p50 15.57ms，p95 16.44ms，p99 28.30ms，max 228.20ms |
| 写/改文件 | 请求创建临时 `_ui_fix_probe.ts` 先写 `export const uiFixProbe = 1;` 再改为 `export const uiFixProbe = 42;` → 真实写入 + 编辑工具调用（界面出现“已写入 / 已编辑”diff 卡） | 文件实际内容为 `export const uiFixProbe = 42;`；界面同步显示新增 `+2` 与修改 `+1/-1` diff（[截图](evidence/2026-12-22-real-ide-write-edit.png)）；测试后该临时文件已删除 | 渲染 longtask=1（62ms，低于明显卡顿级），帧间隔>100ms=0；主进程事件循环延迟：样本 5418（窗口约 76.9s），mean 14.19ms，p50 13.66ms，p95 17.09ms，p99 66.62ms，max 401.60ms |

**结论**：真实模型在本仓执行多轮 bash（最高 18000 行直接输出）以及写入/编辑文件期间，IDE 窗口保持响应，未观察到“未响应”或窗口冻结；渲染帧间隔无 >100ms 的断档，主进程 p99 事件循环延迟 28-67ms。写/改文件路径出现一次 62ms 渲染长任务和主进程 max 401.6ms 单次峰值，仍低于造成窗口无响应的秒级阻塞，建议在更长多工具会话中继续采样。

**环境附注**：调试日志中观察到来自临时拷贝用户数据的插件 peer 符号链接 `EEXIST` 提示，以及每轮 `[cordis] session/created listener failed` 告警（本轮新增代码未涉及该链路）；这是既有调试/插件环境噪声，未影响上述对话与工具执行结果，但未在本轮消解。

**清理**：调试 Electron、Vite 与后台任务已按本次启动的 PID 树终止；端口 3137/9343/9341 已确认释放；临时用户数据目录与调试日志输出已删除；临时 `_ui_fix_probe.ts` 已删除，未遗留除本任务源码与文档外的文件。

## 10. 二轮实机采样与修复（2026-12-23，vite 分支）

> 目标：在 `vite` 分支实机采样，按采样发现继续修复。环境同上：隔离端口 `PORT=3147`、CDP `9353`、Inspector `9351`，临时用户数据目录复制自本机已有配置（含 5.4MB `ide-yuna-agent-snapshots.json`），每轮新建对话，模型 `glm-5.3-flash`。采样脚本通过 CDP `Runtime.evaluate` 读取页面、模拟真实输入；主进程经 Inspector 注入 `monitorEventLoopDelay({resolution:10})`；渲染层 `PerformanceObserver('longtask')` + rAF gap>100ms。

### 10.1 第一轮采样发现

| 场景 | 主进程 ELD（样本 / mean / p95 / p99 / max） | 渲染 longtask / 帧间隔>100ms |
|---|---|---|
| 空闲基线 12s | 768 / 15.60ms / 16.31ms / 16.67ms / 31.15ms | 0 / 0 |
| 简单 bash（`git status --short`） | 3384 / 15.72ms / 17.87ms / 31.06ms / 296.48ms | 0 / 0 |
| 写/改文件 | 3024 / 15.74ms / 16.38ms / 22.10ms / 414.19ms | 0 / 0 |

补充：CPU Profile（`--inspect` `Profiler.start/stop`）在简单 bash 轮次里显示主进程阻塞热点集中在 `electron-store/conf` 的 `_validate`（约 268ms 自身耗时，读取 5.4MB 快照整包 JSON 的同步校验）与 `json5` 的 `beforePropertyName`（约 266ms，经 `config-delivery.readFileConfig` 反复解析 OpenClaw 配置文件）。事件循环滞后探针记录到单次 249ms、228ms 峰值；GC 仅 15ms，非主因。

### 10.2 采样后的修复

1. **快照存储去掉 `electron-store/conf` 同步整文件路径**（`src/main/utils/aiRuntime/ide/chat/agentSnapshotService.ts`）：
   - 不再构造/调用 `electron-store`（其构造和 `.get` 都会同步读整文件并做 AJV 校验，`.set` 同步原子写）。
   - 改用 `app.getPath('userData')/ide-yuna-agent-snapshots.json`（与旧文件名/格式兼容），模块加载期异步预载到内存；首次同步读取仅在预载未完成时兜底（`readFileSync` + `JSON.parse`，不再逐次 AJV 校验）。
   - 持久化改为内存权威副本 + 250ms 合批 + 异步原子写（同目录临时文件 + rename），退出前 flush。
   - 新增 `persistSnapshotStoreFile` 纯写文件测试（`agentSnapshotStoreFile.test.ts`）。
2. **OpenClaw 配置读取缓存**（`src/main/utils/openclaw/gateway/config-delivery.ts`）：
   - `readFileConfig` 增加基于 `path + mtimeMs + size` 的解析缓存，命中时返回 `structuredClone` 副本；文件被替换/删除后缓存失效；写入成功后清空缓存。
   - 避免同一配置文件被并发/轮询反复 `JSON5.parse` 占用主线程；新增缓存回归测试（`configDeliveryCache.test.ts`）。

### 10.3 修复后复测

| 场景 | 主进程 ELD（样本 / mean / p95 / p99 / max） | 渲染 longtask / 帧间隔>100ms |
|---|---|---|
| 空闲基线 12s | 769 / 15.67ms / 16.38ms / 16.74ms / 34.60ms | 0 / 0 |
| 简单 bash | 2309 / 15.71ms / 17.63ms / 32.05ms / 267.65ms | 0 / 0 |
| 写/改文件 | 4872 / 15.77ms / 16.36ms / 22.76ms / 224.26ms | 0 / 0 |
| 简单 bash（再次 CPU Profile 轮次） | 1651 / 16.04ms / 16.33ms / 21.27ms / 346.29ms | 0 / 0 |

修复后 CPU Profile 热点列表中已不再出现 `_validate` 与 `json5 beforePropertyName`；写/改文件轮次 p99 由 22.10ms（首轮采样为 66.62ms）保持低位且 max 由 414ms 降到约 224ms。仍有单次 224–346ms 事件循环峰值（三次运行离散），追踪到的剩余热点较分散（Node HTTP parser、工作区索引/路径树构建、代码计数等），未再出现 `electron-store`/JSON5 解析热点，也未观察到窗口未响应；这些剩余长尾登记为后续优化项。

### 10.4 验证与清理

- 类型检查：`tsgo --noEmit -p tsconfig.main.json`、`tsconfig.renderer.json` 通过。
- Jest：10 个套件 89 个用例全部通过（含新增 `agentSnapshotStoreFile.test.ts`、`configDeliveryCache.test.ts`）。
- 改动文件 lint 与规则校验见本轮完成输出。
- 调试 Electron/Vite 进程、隔离临时 userData 与日志输出在验证后清理，`_perf_probe_2.ts` 已由采样脚本删除；未改动生产用户数据。