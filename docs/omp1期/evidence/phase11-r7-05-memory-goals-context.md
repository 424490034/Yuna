# 第十一轮 R7-05：记忆 / 目标 / 项目上下文 / 压缩残余 证据

> 角色：第十一轮 OMP 同步第七轮（R7）探索代理 R7-05。
> 上游只读：`D:\code\oh-my-pi`，基线 `v19.2.1`（`b55cd1bb`），交付目标 `v19.4.0`（`b28a3d93`）；分析 HEAD `2c974c4c`（tag `v19.4.1`，**未发版，仅用于版本归属核对**）。
> 下游：`D:\code\me\yuan-platform`（分支 `vite`，worker 锁 `19.2.1`）。工作区含其他会话改动，本文件不触碰业务代码。
> 性质：**只读盘点 + 只写本文件**；未改上游/下游业务代码，未提交，未运行 build/test/install。
> 口径：`Δ` = `v19.2.1 → v19.4.0` 实际新增/变更；`P` = 上游 `v19.2.1` 已存在、下游移植遗漏或未接线（非本轮 delta，但本次盘点的真实缺口）。
> 证据格式：`上游包/文件:行号` 或 `下游 src 相对路径:行号`；所有行号取自 tag `v19.4.0` 或当前下游工作区。

---

## 1. 结论摘要

1. 本轮共登记 **14 个候选**（记忆 5、目标 2、项目上下文 3、压缩残余 2、fork/迁移 2），其中建议 **立即搬运 3 个**：目标续跑无进展抑制（C01）、Fork 计费基线（C03）、上下文笔记本自动注入（C09）。
2. **目标模式并非本轮新增**：`packages/coding-agent/src/goals/**` 在 `v19.2.1` 与 `v19.4.0` 零 diff；下游 `ide/goals/**` 已做 1:1 移植，但漏掉了上游的「续跑无进展指纹」与「记账串行化」两条语义（C01/C02，类型 `P`）。
3. **记忆主链存在架构分叉**：上游是 mnemopi SQLite/向量/FTS 体系，下游是 JSON bank + FTS5/BM25 + Weibull 衰减。上游 19.4.0 的 mnemopi 加固（rowid/NULL id、嵌入超长重裁剪、批次二分）**不可直搬**（C08，N/A）；真正可搬的是写入队列发布序（C05）、记忆模型不写 prompt cache（C06）、子代理记忆指令（C07）与 fork 记忆起点（C04）。
4. **项目上下文下游「有核心、未接线」**：`workspaceAncestorContextCore/WorkspaceAncestorWalkCore` 已实现祖先 walk-up、additive extra、depth 排序与包含去重，但生产只在 `workspaceRoot` 读根级（`ideChatService.ts:5641/5705-5713/6665`），`prepareAgentUserTurn` 的 `ancestorContext` 选项未被传入（`agentMessagePrepCore.ts:996-999`）。同时下游仍广覆盖 `.cursorrules/.clinerules/.github/copilot-instructions.md/.gemini/GEMINI.md` 等（`ideChatService.ts:5705-5727`），与上游 19.4.0 的发现源收敛方向相反（C11/C13）。
5. **压缩残余的真实缺口是恢复边界**：上下文笔记本只作为工具存在、未自动注入模型上下文（C09）；`CompactionEntry` 缺 `providerReplayThroughEntryId`/`preserveData`，无法表达 native/remote 压缩「已覆盖到哪条 entry」的恢复边界（C10）。`/clear` 前保留尾（R4-P1-7）已登记，本文不重复设计。
6. **版本口径修正（关键）**：`phase11-07` 基于 HEAD `19.4.1` 登记的 P2 记忆项（回溯预览居中 `ba091d29f1`、睡眠巩固原文保全 `4c1dfac2dd`、`embedQuery` 有界等待 `a5ab49a80e`）**均不在 `v19.4.0`**（`git merge-base --is-ancestor` 为假，只在 `v19.4.1`）。本轮交付目标为 19.4.0，这些项应标「等发版」，不得计入本轮搬运面。

---

## 2. 上游能力盘点

### 2.1 记忆（mnemopi / memories / memory-backend / hindsight）

| 能力面 | 上游落点与行为 | 版本 |
|---|---|---|
| 记忆后端抽象 | `memory-backend/types.ts:90` 的 `taskDepth`；`:124-133` 的 `buildDeveloperInstructions(..., taskDepth?)`；`:136-143` 注释说明子代理读 `taskDepth` 而非自有状态 | P（19.2.1 已有） |
| 子代理记忆指令 | `mnemopi/backend.ts:128` 按 `taskDepth > 0` 分支；`:161-166` 子代理与 alias fork 渲染不同指令 | P |
| 记忆抽取/巩固请求 | `memories/index.ts:811` `MEMORY_CACHE_RETENTION="none"`；`:1235` 传入 `cacheRetention`（一次性请求不写前缀缓存） | Δ |
| 工作记忆裁剪 | `mnemopi/core/beam/store.ts:237-246` 按 `rowid` 裁剪，`id TEXT PRIMARY KEY` 可为 NULL；`:250-295` NULL id 的 FTS 行单独清理；`:392-403` 非文本/NULL id 行跳过并限量记录 | Δ |
| 嵌入模型重建 | `store.ts:570-586` 用 `NOT EXISTS` 反连接（不用 `NOT IN`，避免 NULL 使全集失效） | Δ |
| 托管嵌入健壮性 | `mnemopi/core/embeddings.ts:434-487` 服务端拒超长输入时重裁剪/批次二分，`MIN_REFIT_CHARS=256`；`:532` 超时随字符数缩放 | Δ |
| 记忆写入 outbox | `hindsight/outbox.ts:33-38` `sequence` 发布序；`:377-419` `nextSequence`/`byPublication`（同 mtime 也按发布序） | Δ |
| 回溯查询上限 | `hindsight/content.ts:152` `HINDSIGHT_RECALL_MAX_QUERY_TOKENS=500`；`:176` `truncateRecallQuery`；`state.ts:570-574/614-618` 两处调用 | Δ |
| fork 记忆起点 | `hindsight/transcript.ts:18-25` `retentionStart`：跳过 `/tan` fork 复制进来的父 transcript | P |
| 记忆调用缓存 | 同上 `memories/index.ts:811/1235` | Δ |

### 2.2 目标（goals）

`packages/coding-agent/src/goals/**` 在 `v19.2.1` 与 `v19.4.0` **无任何 diff**，属于存量能力：

- `goals/state.ts:54-72` `goalContinuationActivity(messages)`：对 assistant toolCall 与 toolResult 做稳定序列化摘要，作为「本轮是否有进展」的指纹。
- `modes/interactive-mode.ts:4080-4091`：仅在「本轮是 goal continuation」时比较 activity；空或与上一轮相同 → `#goalSuppressNextContinuation=true`，避免无进展自动续跑；非 continuation 轮重新武装。
- `modes/interactive-mode.ts:2666-2695` 调度器：`.goal.continuationModes` 含 `interactive`、非 loop、非 plan、非 suppress、续跑就绪、composer 空才 800ms 后提交；定时器触发时再次校验，失败则丢弃本 tick，等下一次 `agent_end`。
- `modes/rpc/rpc-goal.ts:389-397` RPC 侧同一 activity 抑制语义。
- `goals/runtime.ts:127-180` `#accountingTail`/`#withAccounting` 串行化所有记账变更；`:256/:299/:376/:398-485` 的 abort、budget、create/resume/pause/drop/complete 全部在锁内。
- `goals/runtime.ts:158-200` token 增量口径：`input + cacheWrite + output` 正增量，排除 `cacheRead`；`guardedGoalTokenDelta` 注释说明与 codex-rs 的差异。

### 2.3 项目上下文（AGENTS.md / .omp / .claude / at-import）

- `discovery/helpers.ts:972-982` `getProjectDiscoveryCeilings()`：home、tmpdir、`/tmp`、`/var/tmp` 永远是发现天花板，项目发现不得越过。
- `discovery/builtin.ts:85-125` 祖先 walk 与 `findNearestProjectConfigDir`；`:313` 注释「home 是用户配置根，永远不是项目」。
- `discovery/agents-md.ts` 独立 `AGENTS.md` 提供者（priority 10）；`claude-md.ts` 独立 `CLAUDE.md`。
- `capability/context-file.ts:13-47` 上下文文件 key：user 一份、project 每个 depth 一份；`additive` 文件不占 depth 槽。
- `discovery/custom-context-files.ts:29-43` `includeAgentDir = provenance !== "project"`：项目级 `contextFiles.extra` 不得从用户 agent 目录拉同名文件；`:94-113` 只在允许时读用户目录。
- `discovery/at-imports.ts:67-68` 新增调用方 `readFile` 注入（复用发现缓存）；`:90-96` `Expansion` 统一 depth/home/readFile/budget。
- `discovery/index.ts` 移除 `cline/cursor/gemini/github/vscode/windsurf` provider；`coding-agent/CHANGELOG.md:112`「Project discovery is limited to supported MCP servers, skills, commands, and `.claude/CLAUDE.md`」。
- 上游上下文文件仍支持 `@path` 导入、深度上限、扩展预算、循环/缺失/围栏处理（`at-imports.ts`）。

### 2.4 压缩产物 / fork / branch / `/clear`

- `agent/compaction/entries.ts:34-62`：`CompactionEntry` 含 `firstKeptEntryId`、`tokensBefore`、`providerReplayThroughEntryId?`、`details?`、`preserveData?`；`BranchSummaryEntry` 含 `fromId`、`summary`、`details?`。
- `coding-agent/session/session-context.ts:592-610`：`retainedStart` 统一计算——本地/Anthropic 用 `firstKeptEntryId`；`providerReplayThroughEntryId` 快照；remote replacement 时改从替换历史起点；并修正 `firstKeptIdx < compactionIdx` 的边界。
- `session/session-context.ts:480-487`、`:749-775`：上下文笔记本（context notebook）按自身 journal 位置注入，而非固定 index 0；后续写笔记不改变更早消息字节，保住 provider 前缀缓存；Anthropic compaction 块必须最先，笔记在 summary 后、不拆 assistant/toolResult。
- `session/context-notes.ts:1-60`：`CONTEXT_NOTES_ENTRY_TYPE`、16 KiB 上限、`getContextNotes` 在最近 `reset_boundary` 后取最新有效修订、`renderContextNotes`。
- `agent/compaction/compaction.ts:1615-1648`：下一次压缩的 `boundaryStart` 会回看 `previousCompaction.firstKeptEntryId`（即使中间有 `reset_boundary`），覆盖 `/clear` 前保留尾；native 走 `providerReplayThroughEntryId` 与快照。
- `session/session-handoff.ts`：handoff 生成有超时与取消；`coding-agent/CHANGELOG.md` 记录 handoff 超时/后台化（`handoffTimeoutSeconds`）。
- `session/session-entries.ts:106-139`：`inheritedThroughEntryId?`、`forkBaseline?: SessionSpend`；`SessionSpend = { own, subagents, aiu? }`。
- `session/session-spend.ts:14-38`：`sessionSpend` 拆分 own/subagents；`spendSinceFork` 减去 baseline，永不为负。
- `ui/status/format.ts:73-123`：`forkBaseline` 在状态栏显示为 `$0.42 [$3.10]`（本次花费 + 括号旧花费）。
- `stats/parser.ts:679-743`、`stats/aggregator.ts:277`：reset fork 的 inherited 前缀归父，不在子会话重复计费。
- `session/cwd-rescope.ts:33-52`、`hindsight/backend.ts:221-247`：跨项目 move/resume 时重绑记忆与项目作用域；只有「移动前记忆确实在跑」才拒绝移动，否则记忆关闭 + 警告继续。

### 2.5 版本归属核对（本轮关键）

| 提交 | 内容 | 在 19.4.0 | 在 19.4.1 |
|---|---|---|---|
| `ba091d29f1` | 回溯预览按查询居中 | 否 | 是 |
| `4c1dfac2dd` | 睡眠巩固保留原始证据 | 否 | 是 |
| `a5ab49a80e` | 首轮回溯等待有界 + `embedQuery` | 否 | 是 |
| `586294f160` | 压缩覆盖 `/clear` 前保留尾 | 是 | 是 |
| `c2c79dddb3` / `912e862709` | 上下文笔记本 journal 位置 / discarded notebook 在 summary 后 | 是 | 是 |
| `7ec130f963` | fork 成本从零 + 括号旧花费 | 是 | 是 |
| `136094e77f` | Hindsight outbox 按发布序投递 | 是 | 是 |
| `3793cc819b` | 记忆抽取/巩固不写 prompt cache | 是 | 是 |

> `phase11-07` 用 HEAD `19.4.1` 盘点，导致 3 个记忆 P2 项被误计入「本轮可搬运」。本文件明确将其剔出 19.4.0 交付面。

---

## 3. 下游现状

| 能力面 | 下游落点 | 现状 | 证据 |
|---|---|---|---|
| 上下文计量 | `renderer/.../contextMeterFormat.ts` | 有；窗口/阈值/输出/图片/结构消息估算，与 `computeCompactTokenLimit` 同源 | `contextMeterFormat.ts:28-81`、`:390-431` |
| 压缩阈值 | `ide/chat/modelCompactionThresholdCore.ts` | 有档位（32K/128K/standard）与显式覆盖；无 690K 封顶（P0-07 已登记） | `modelCompactionThresholdCore.ts:154-158` |
| 压缩预算/折叠 | `compactionBudgetCore.ts`、`compactionGuardCore.ts`、`contextOverflowFallbackCore.ts` | 有保留尾 20K、usage 锚、溢出回退；P0-09 分窗折叠另案 | `compactionBudgetCore.ts:10`、`:93-140` |
| 压缩回放 | `compactionReplayCore.ts`、`nativeCompaction/*` | 有签名摘要回放与 provider 兼容判断；无 `providerReplayThroughEntryId` 恢复边界 | `compactionReplayCore.ts:43-86` |
| 上下文条目 | `contextEntries/types.ts` | `CompactionContextEntry` 只有 `summary`/`firstKeptEntryId`/`line`/`method`，无 `retainedPrompts`/`preserveData` | `contextEntries/types.ts:109-125` |
| 会话持久化 | `ide/session/sessionEntriesCore.ts`、`sessionJsonlCore.ts` | 下游自有 `kind`+`v=1` JSONL；`CompactionEntry` 无 `providerReplayThroughEntryId`；`BranchSummaryEntry` 只有 `summary` | `sessionEntriesCore.ts:67-83`、`:97-102`；R5-06 §6.2 |
| 会话视图 | `sessionContextCore.ts` | `deriveCurrentView` 按 `firstKeptEntryId` 折叠、`branch_summary` 按 parentId 折叠、`reset_boundary` 清空；无笔记本注入 | `sessionContextCore.ts:116-178` |
| 上下文笔记本 | `contextNotesCore.ts`、`contextNotesHost.ts` | 有存储/读取/分段/16 KiB 上限与工具面；无模型上下文自动注入 | `contextNotesCore.ts:91-117`；`ideChatService.ts:13256-13302` |
| 项目规则 | `ideChatService.ts loadWorkspaceRules` | 只读 `workspaceRoot` 根级；仍加载 cursor/clinerules/copilot/gemini/codex 等 legacy 源；根级规则走 frontmatter/alwaysApply 桶 | `ideChatService.ts:5641-5754`、`:6663-6665` |
| 项目上下文祖先 walk | `workspaceAncestorContextCore.ts`、`workspaceAncestorWalkCore.ts`、`workspaceAncestorPathCore.ts` | Core 完整（scope 去重、depth 排序、包含去重、additive extra、primary checkout、home 边界）；生产未接线 | `workspaceAncestorContextCore.ts:87-113`；`workspaceAncestorWalkCore.ts:81-157`；`workspaceAncestorPathCore.ts:86-102`；`agentMessagePrepCore.ts:894-928`、`:996-999` |
| 上下文文件去重 | `prompt/contextFiles.ts` | 与上游同构：scope key、additive、depth 排序、包含去重、rule 去重 | `contextFiles.ts:37-59`、`:135-152` |
| 记忆后端 | `ide/memory/*`、`core/memory/*` | 有 local/mnemopi/off 后端、JSON bank、FTS5/BM25、Weibull 衰减、recall gate/selection/consolidation/rewrite/eviction/global scope；无向量嵌入 | `ide/memory/localBackend.ts:30-121`、`weibullDecay.ts:16-80`、`recallSelectCore.ts:175-205`、`core/memory/MemoryService.ts:1-130` |
| 记忆指令 | `ide/memory/memoryBackendTypes.ts`、`memoryRuntimeCore.ts` | `StartOptions` 有 `taskDepth`，但 `buildDeveloperInstructions` 签名无 `taskDepth`，运行时只传 3 参；`mnemopiBackend` 返回 undefined | `memoryBackendTypes.ts:114`、`:136-143`；`memoryRuntimeCore.ts:43-48`；`mnemopiBackend.ts:187` |
| 记忆写入队列 | `decisionDeltaQueue.ts`、`decisionOutboxStore.ts` | 有 outbox/lock/quarantine/backoff/TTL；列出与 drain 未使用发布序，只按 `delta.ts` 排序 | `decisionDeltaQueue.ts:191-205`；`decisionOutboxStore.ts:52-92` |
| 目标模式 | `ide/goals/*` | 1:1 移植 GoalModeRuntime/Store/Host/Tool/Prompts/Commands；缺 activity 指纹与记账串行化 | `goalModeRuntime.ts:53-495`；`goalContinuation.ts:25-107`；`goalModeHost.ts:82-115` |
| Fork 会话 | `forkSessionCore.ts` | 复制 root→锚点 entries，去掉 `model_usage.activeLeafId`；无 fork 花费基线/继承前缀 | `forkSessionCore.ts:120-127`、`:186-192` |
| 成本归因 | `ide/stats/costAttributionCore.ts`、`usageLedgerCore.ts` | 按模型/会话/用途聚合 token/cost；无 fork baseline 语义 | `costAttributionCore.ts:14-75`；`usageLedgerCore.ts:81-116` |
| 记忆/决策任务 | `memoryTurnCore.ts`、`memoryExtractionCore.ts`、`memoryConsolidationCore.ts` | 有抽取源裁剪、脱敏、巩固/重写；未声明记忆请求 `cacheRetention` | `memoryExtractionCore.ts:14-78`；`memoryTurnCore.ts:90` |

---

## 4. 可搬运候选

> 类型：`Δ` = 19.4.0 新增；`P` = 存量移植遗漏/未接线。工作量：S≈<1 天、M≈1-3 天、L≈>3 天（仅相对量级）。

### 4.1 目标（Goals）

| ID | 能力 | 上游证据 | 下游缺口 | 可搬 | 价值 | 量 | 风险 | 依赖 | 建议 | 落点 | 测试 |
|---|---|---|---|---|---|---|---|---|---|---|---|
| C01 | 目标自动续跑无进展抑制（turn activity 指纹） | P；`goals/state.ts:54-72`；`modes/interactive-mode.ts:4080-4091`；`modes/rpc/rpc-goal.ts:389-397` | `goalContinuation.ts:25-38` 只判 active/running/pending/suppress；无 `pendingContinuationTurns` 与 activity 指纹，同一无进展轮会持续续跑 | 高 | 高（防循环/烧钱） | S | 误停合法长任务；空工具轮被判无进展 | 需与 `chatRpc` continuation 派发同改 | **立即** | `ide/goals/goalContinuation.ts`、`ideChatService` continuation、`goalModeCore.ts` | 空/相同 activity 停止；不同 activity 继续；host prompt 重新武装；等待后台子代理不续跑 |
| C02 | 目标记账串行化（`#accountingTail`） | P；`goals/runtime.ts:127-180`、`:256/299/376/398-485` | `goalModeRuntime.ts:53-495` 无 accountingTail；`flushUsage`/`onBudgetMutated`/`onTaskAborted` 可并发交错覆盖 token/预算 | 高 | 中（预算准确） | S | 串行化延迟工具完成回调；重入 | 与 C01 同文件 | 随 C01 | `ide/goals/goalModeRuntime.ts` | 并发 flush + budget mutate 不丢 token；abort 期间只发一次 budget steer |

### 4.2 记忆 / Fork

| ID | 能力 | 上游证据 | 下游缺口 | 可搬 | 价值 | 量 | 风险 | 依赖 | 建议 | 落点 | 测试 |
|---|---|---|---|---|---|---|---|---|---|---|---|
| C03 | Fork 计费基线（`inheritedThroughEntryId`/`forkBaseline`/`spendSinceFork`；状态栏 `$本次 [旧]`） | Δ；`session/session-entries.ts:106-139`；`session/session-spend.ts:14-38`；`ui/status/format.ts:73-123`；`CHANGELOG.md:34` | `forkSessionCore.ts:120-127/186-192` 原样复制 entries（含 `model_usage`）；`sessionEntriesCore.ts:31-33` 只有 usage；无基线/继承前缀；成本展示/统计无 fork 语义 | 中高 | 高（用户可见计费正确） | M | 旧会话无 baseline；AIU unknown；统计双计细节需实测 | `forkSessionCore`、`sessionEntriesCore`、成本面板/统计 | **立即**（G-06 核心） | 同上 + `costAttributionCore`/`usageStatsService` | fork 后 own 从 0；显示 `[旧花费]`；父调用留父；旧会话零漂移 |
| C04 | Fork 记忆保留起点（跳过被复制的父 transcript） | P；`hindsight/transcript.ts:18-25`；`CHANGELOG.md:338` | `forkSessionCore.ts:186-192` 复制全部 entries；记忆保留触发无 fork 边界标记/起点 | 中 | 中（重复记忆/成本） | S-M | 旧 fork 无 marker；下游无 hindsight 后端时需等价边界 | `forkSessionCore` + 记忆保留触发 | 次轮 | `forkSessionCore`、`memoryTurnCore`/`decisionDeltaQueue` | fork 只 retain 后置轮；不重复父记忆；无 marker 回退 |
| C05 | 记忆写入 outbox 发布序（`sequence`） | Δ；`hindsight/outbox.ts:33-38`、`:377-419`；`CHANGELOG.md` | `decisionDeltaQueue.ts:191-205` 只按 `delta.ts` 分组排序；drain 用 readdir 顺序；同毫秒/同 mtime 无确定序 | 高 | 中（记忆更新顺序） | S | 旧文件无 sequence；时钟回拨；上限 | `decisionOutboxCore/Store/Queue` | 次轮 | 同上 | 同 ts/同 mtime 按发布序；旧文件先出；sequence 超界拒绝 |
| C06 | 记忆模型调用不写 prompt cache（`cacheRetention:"none"`） | Δ；`memories/index.ts:811`、`:1235`；`CHANGELOG.md` | 下游记忆抽取/巩固未声明 `cacheRetention`；Anthropic OAuth 默认可能走 1h 缓存写 | 高 | 中（成本） | S | 若前缀复用则失去缓存收益；上游判 one-shot | 记忆模型调用层 | 次轮 | `memoryTurnCore`/记忆 completion | 记忆 completion 带 `none`；无 cache write 计费；不影响主链 |
| C07 | 子代理记忆指令变体（`taskDepth`） | P；`memory-backend/types.ts:90`、`:124-133`；`mnemopi/backend.ts:128`、`:161-166` | `memoryBackendTypes.ts:114` 有 `taskDepth`，但 `buildDeveloperInstructions`（`:136-143`）签名无此参；`memoryRuntimeCore.ts:48` 只传 3 参；`mnemopiBackend.ts:187` 返回 undefined，local backend 对子代理注入同一 MEMORY.md | 中 | 中（上下文隔离） | S-M | 子代理记忆能力下降；产品语义 | `subAgentContextRuleCore`/`ideChatService` | 次轮 | `memoryBackendTypes`、`memoryRuntimeCore`、`mnemopiBackend`/`localBackend` | `taskDepth>0` 走子代理指令；顶层不变；local 作用域正确 |
| C08 | Mnemopi 存储/嵌入加固（rowid/NULL id、NOT EXISTS、超长重裁剪、批次二分、超时缩放） | Δ；`mnemopi/core/beam/store.ts:237-295`、`:570-586`；`mnemopi/core/embeddings.ts:434-487`、`:532` | 下游记忆为 JSON bank + FTS5/BM25，无向量嵌入/mnemopi schema；`MemoryService` 的 `id` 为 NOT NULL | 低（架构不同） | 低-中（仅策略借鉴） | M-L | 为对齐引入第二套存储 | 无 | **N/A**（只登记原则：NULL/非文本行不得阻塞；批处理单条失败隔离） | 不适用 | 不适用 |

### 4.3 项目上下文

| ID | 能力 | 上游证据 | 下游缺口 | 可搬 | 价值 | 量 | 风险 | 依赖 | 建议 | 落点 | 测试 |
|---|---|---|---|---|---|---|---|---|---|---|---|
| C11 | 祖先 walk-up 接线 + home/tmp 天花板（monorepo AGENTS/RULES 继承） | P；`discovery/helpers.ts:972-982`；`discovery/builtin.ts:85-125`、`:313`；`agents-md.ts` | `workspaceAncestorContextCore.ts:87-113` 与 `walkCore.ts:81-157` 已实现；但生产只在 `workspaceRoot` 读根级（`ideChatService.ts:5641/5705-5713/6665`），`ancestorContext` 未传入（`agentMessagePrepCore.ts:996-999`） | 高 | 高（项目规范继承） | S-M | 行为变化：突然加载父级规则；home/tmp 误载；与根级重复 | `ideChatService` prep 接线；reader cache | **立即评估**（先接线 + 天花板 + 测试） | `ideChatService`、`agentMessagePrepCore`、`workspaceAncestorPathCore` | 子目录向上到 repoRoot；home/tmp 停止；depth 顺序；containment 去重；根级不重复 |
| C12 | `contextFiles.extra` 用户目录来源门禁 | P；`discovery/custom-context-files.ts:29-43`、`:94-113` | `workspaceAncestorContextCore.ts:95-98` 将 extra 加入 user 文件集；`walkCore.ts:132-157` 始终读 `userDirs`，无 provenance 判断 | 中 | 中高（隔离/安全） | S | 破坏既有用户额外文件；需 settings provenance API | `settings.provenance` | **立即评估**（安全） | `workspaceAncestorContextCore`/`walkCore` + settings | project extra 不读 `~/.yuna`；user extra 仍生效；项目不能拉 `config.yml` |
| C13 | 项目发现源收敛（移除 Gemini/Copilot/Cursor/Windsurf/VS Code/Cline） | Δ；`discovery/index.ts` diff；`CHANGELOG.md:112` | `ideChatService.ts:5705-5727` 仍读 `.cursorrules`、`.clinerules`、`.github/copilot-instructions.md`、`.gemini/GEMINI.md`、`.codex/AGENTS.md`、`.cursor/rules`、`.windsurf/rules`、`.opencode/rules` | 低（与第九期 57 号广覆盖冲突） | 中（一致/信任） | S（删除） | 用户既有规则失效；与广覆盖方向冲突 | 产品决策 | **待决**（只吸收信任分级/显式 opt-in） | `ideChatService.loadWorkspaceRules` | 默认仅 AGENTS/CLAUDE/.claude；legacy 需显式开启；迁移提示 |

### 4.4 压缩残余 / 迁移

| ID | 能力 | 上游证据 | 下游缺口 | 可搬 | 价值 | 量 | 风险 | 依赖 | 建议 | 落点 | 测试 |
|---|---|---|---|---|---|---|---|---|---|---|---|
| C09 | 上下文笔记本按 journal 位置自动注入模型上下文 | P+Δ；`session/session-context.ts:480-487`、`:749-775`；`session/context-notes.ts:1-60`；`c2c79dddb3`/`912e862709` | `contextNotesCore.ts:91-117` 只做存储/分段；`contextNotesHost.ts` 只桥接；模型上下文构建无自动注入（`readContextNotes` 仅出现在 `chatRpc` 工具） | 中 | 高（长会话记忆 + 前缀缓存） | M | 前缀缓存抖动；Anthropic compaction 折叠；旧数据 | `sessionContextCore`/`buildContext`、`contextEntries`、prompt 组装 | **立即**（先测试后接） | `sessionContextCore`、`contextEntries/buildContext`、`contextNotesCore` | 按 journal 位置插入；后续写笔记不改变前文；summary 后笔记；不拆 assistant/toolResult；`/clear` 后归档笔记不注入 |
| C10 | Native/remote 压缩恢复边界（`providerReplayThroughEntryId`、空 `firstKept` 快照、remote replacement、reset 交错） | Δ+P；`agent/compaction/entries.ts:38-41`；`session/session-context.ts:592-610`；`agent/compaction/compaction.ts:1615-1648` | `sessionEntriesCore.ts:67-83` 无 `providerReplayThroughEntryId`/`preserveData`；`sessionContextCore.ts:126-146` 只按 `firstKeptEntryId`；`compactionReplayCore.ts:43-86` 只处理签名回放 | 中 | 高（压缩后不丢/不重放） | M | 与 P0-09/远端压缩、Anthropic 空 `firstKept`、v1 会话可选字段 | P0-09 远端压缩落地；会话 schema 加法 | **P0-09 后立即** | `sessionEntriesCore`、`sessionContextCore`、`compactionReplayCore` | replayThrough + kept tail；空 firstKept 快照；remote replacement；reset 交错；旧文件零漂移 |
| C14 | CWD 迁移记忆/项目重绑（只有移动前记忆在跑才拒绝） | Δ；`session/cwd-rescope.ts:33-52`；`hindsight/backend.ts:221-247`；`1627127acd`/`aaaaac613d` | 下游未找到跨项目 move/resume 的记忆重绑路径（`ide/session` 有 fork/continuation，无 cwd rescope） | 低-中 | 中（若支持跨项目 resume） | M-L | 产品未定；会话迁移复杂；回滚态 | 产品决策 | **待决** | 会话生命周期/工作区切换 | 目标记忆失败时带警告提交；回滚源目录；不 dispose 会话 |

---

## 5. 与已登记压缩项的边界

| 已登记项 | 归属 | 本文边界 |
|---|---|---|
| P0-07 默认压缩阈值 690K 封顶 | `modelCompactionThresholdCore.ts` | 不设计阈值；C 系列不涉及 `DEFAULT_THRESHOLD_CEILING_TOKENS`。上下文计量只作为既有设施引用。 |
| P0-09 摘要分窗折叠 + 预算对齐 | `summaryWindowBudgetCore`/压缩主链 | C10 是**恢复边界**（replay through/kept tail），不是摘要折叠/预算；C09 是笔记注入，不是摘要生成。两者都在 P0-09 之后才能安全落地，避免同时改压缩主链。 |
| P0-12 SQLite 幂等 schema / stats 并发 init | `utils`/`stats` | C08 明确 N/A：下游记忆不是 mnemopi SQLite 体系；若未来引入，归 P0-12 的 schema 原语，不在本文重复。 |
| `retainedPrompts`（P1，硬阻塞 `attribution`） | 01/07 | 不在本文候选。C09 是 context notebook，不是 retainedPrompts；C10 也不引入 `retainedPrompts`。retainedPrompts 仍需先补 `IdeChatHistoryItem.attribution/synthetic`（R3-02 §6.1）。 |
| R4-P1-7 压缩覆盖 `/clear` 前保留尾 | 66 §2.3、压缩链 | 已登记、已设计在压缩准备边界（上游 `compaction.ts:1615-1648`）。C10 只复用其 `boundaryStart` 语义，不重复设计；C09 只处理 `/clear` 后笔记归档可见性。 |
| G-03 `inheritToolDescriptions`/`normalizedTools`（fork 复用父 prompt cache） | R6-11 §3 | C03 只做**计费基线**，不做工具描述继承；G-03 仍归 01/07 原登记。 |
| G-04 token 计数器泄漏/远程压缩含图/重复计数 | R6-11 §3 | 不在本文；归 P0-09/计数轨。 |
| G-06 `stats` `/tan` clone 归因到原会话 | R6-11 §3 | C03 覆盖「fork 后本次花费从零 + 括号旧花费 + 父调用留父」；**统计侧全量 clone 归因仍由 G-06 负责**，避免重复改 `stats`。 |
| `handoffTimeoutSeconds` / handoff 后台化 | 66 §3、67 04.3 | 不在本文候选；`handoffPipelineCore.ts` 暂无 timeout/后台字段，沿用已登记项。 |
| snapcompact 单字体回退 / `silver16-bw→cjk16-bw` | 66 §3/§4、W0 | 随 worker 19.4.0 的 `@oh-my-pi/snapcompact` 自动生效，不手工移植；仅在 W0 冒烟验证。 |
| 记忆回溯预览居中 / 睡眠巩固原文保全 / `embedQuery` | phase11-07 P2 | **19.4.1-only**，本轮 19.4.0 不搬；等发版后再纳入。 |

---

## 6. 排序建议

| 顺序 | 候选 | 波次 | 理由 |
|---|---|---|---|
| 1 | C01 目标续跑无进展抑制 | Wave A 立即 | 纯函数 + 调度状态，防循环烧钱；与 C02 同文件，可一并提交 |
| 2 | C03 Fork 计费基线 | Wave A 立即 | 用户可见计费正确，G-06 核心；字段可选，旧会话零漂移 |
| 3 | C09 上下文笔记本自动注入 | Wave A 立即 | 已登记未设计；先补注入与缓存稳定性测试，再接生产 |
| 4 | C10 Native/remote 压缩恢复边界 | Wave B（P0-09 后） | 与压缩主链强耦合，必须先有远端压缩落地 |
| 5 | C05 记忆写入发布序 | Wave B | 小改动、独立；先补旧文件兼容 |
| 6 | C06 记忆模型不写缓存 | Wave B | 成本优化；需实测 provider 默认缓存行为 |
| 7 | C11 项目祖先接线 + 天花板 | Wave B/C（安全评估） | 价值高但行为变化大；先做开关与测试 |
| 8 | C12 extra 用户目录门禁 | Wave B/C（安全评估） | 安全隔离；需 settings provenance |
| 9 | C02 目标记账串行化 | 随 C01 | 与 C01 同文件，合并提交 |
| 10 | C04 Fork 记忆保留起点 | Wave C | 依赖 fork 边界标记；无 hindsight 时需等价语义 |
| 11 | C07 子代理记忆指令 | Wave C | 产品语义待确认 |
| 12 | C14 CWD 迁移记忆重绑 | Wave C/待决 | 下游是否支持跨项目 resume 未确认 |
| 13 | C13 发现源收敛 | 待决 | 与第九期广覆盖方向冲突，只吸收信任分级 |
| 14 | C08 Mnemopi 加固 | N/A | 架构不同，只登记原则 |

---

## 7. 风险与待决

### 7.1 已确认风险

1. **C01 误停**：`goalContinuationActivity` 只统计 toolCall/toolResult；纯文本轮或空工具轮会被判无进展。必须保留「host prompt 重新武装」与混合轮重置（上游 `interactive-mode.ts:4080-4091`）。
2. **C03 旧数据/统计双计**：下游 fork 复制 `model_usage` entries；新增 baseline 后必须让展示与统计一致，否则旧 fork（无 baseline）与新 fork 两套口径并存。统计侧全量 clone 归因仍由 G-06 负责。
3. **C09 前缀缓存**：笔记必须按 journal 位置插入；任何插入点变化都会使后续消息字节变化，导致 provider prefix cache 失效。需断言「后续写笔记不改前文」。
4. **C09 Anthropic compaction**：compaction summary 必须最先，笔记在 summary 后且不拆 assistant/toolResult（上游 `session-context.ts:749-775`）。
5. **C10 与 P0-09 冲突**：同一压缩主链，必须先落远端压缩/摘要折叠，再补 `providerReplayThroughEntryId` 与 `boundaryStart`，避免双改。
6. **C11 行为变化**：祖先接线会突然把父目录规则注入 prompt；必须先加开关、home/tmp 天花板与包含去重测试。
7. **C12 破坏兼容**：限制 extra 从用户目录读取会改变既有「用户级额外上下文文件」行为，需产品确认与设置迁移提示。
8. **C13 用户规则失效**：删除 `.cursorrules/.clinerules/.github/...` 会让既有仓库规则静默消失；需迁移提示/显式开关。
9. **C05 迁移**：旧 outbox 文件无 `sequence`，必须按「旧文件先、mtime 次之」兼容；`sequence` 上限与时钟回拨需测试。
10. **C06 缓存收益**：只对一次性记忆请求成立；若下游复用同一记忆前缀做多次巩固，需重新评估。

### 7.2 未确认 / 待决

1. **19.4.1-only 记忆项**：`ba091d29f1`/`4c1dfac2dd`/`a5ab49a80e` 不在 19.4.0，等发版；`phase11-07` 的 P2 归属需在 66/67 中加版本注记。
2. **下游统计是否真的双计 fork**：本文只确认「fork 复制 `model_usage` + 无 baseline」；实际 `usageStatsService`/`costAttributionCore` 是否按会话重算，未运行验证（待落点实测）。
3. **`extraNames` 是否可来自项目配置**：下游 `agentMessagePrepCore.ts:869` 只接收 `extraNames?`，来源与 provenance 未在本文确认；C12 的利用路径需 settings 侧核实。
4. **祖先 walk 是否故意不接线**：下游已有 Core 但生产未用；可能是产品刻意只读 workspace 根，也可能是遗漏，需产品确认（C11）。
5. **下游是否支持跨项目 move/resume**：未找到 `cwd-rescope` 等价路径；C14 仅在支持该流程时成立。
6. **handoff 后台模式**：上游 `/compact handoff` 为后台模式（`compact-modes.ts`），下游 `compactModesCore.ts:9` 只有 soft/remote/snapcompact；`handoffTimeoutSeconds` 已登记，后台化未登记，需产品决定。
7. **snapcompact 单字体**：随 W0 19.4.0 外部包升级自动生效；需在 W0 冒烟确认「字符覆盖不足时 `?` 回退/文本回退」不破坏下游读者视图。

---

## 8. 结论

- **目标模式**：上游为存量能力，下游已 1:1 移植；真正缺口是 C01 无进展抑制与 C02 记账串行化，建议立即补齐，避免长目标空转与预算覆盖。
- **记忆**：下游架构与 mnemopi 分叉，19.4.0 的 SQLite/向量加固不直搬；可搬的是写入发布序（C05）、记忆请求不写缓存（C06）、子代理指令（C07）与 fork 记忆起点（C04）。C03 是 G-06 的核心计费语义，建议立即。
- **项目上下文**：下游 Core 完整但生产未接线，且仍保留上游已收敛的 legacy 发现源；优先接祖先 walk + home/tmp 天花板（C11）与 extra 用户目录门禁（C12），发现源收敛（C13）交产品决策。
- **压缩残余**：上下文笔记本自动注入（C09）与 native/remote 恢复边界（C10）是真实缺口；`/clear` 保留尾、`retainedPrompts`、690K、分窗折叠均按既有归属处理，本文不重复设计。
- **版本口径**：`phase11-07` 基于 19.4.1 的 3 个记忆 P2 项不属于 19.4.0；本轮只按 19.4.0 交付面登记，避免把未发版能力计入搬运。

---

*证据边界：本文件仅做只读 `git show/grep/diff` 与下游源码核对；未运行构建、测试、安装，未修改业务代码，未提交。下游工作区存在其他会话改动，行号以当前工作区为准。*
