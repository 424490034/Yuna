# 第十一轮 R8-07：会话历史 / fork / 压缩 / 恢复 UI 排版 OMP→IDE 搬运设计

> 角色：第十一轮 OMP 同步第八轮（R8）探索代理 R8-07。
> 上游只读：`D:\code\oh-my-pi`，基线 `v19.2.1`，交付目标 `v19.4.0`（`v19.4.1` 未发版，禁用；本文行号取 `v19.4.0`）。
> 下游：`D:\code\me\yuan-platform`（分支 `vite`，工作区含其他会话改动）。**下游所有行号均取 `git show HEAD:<path>` / `git grep HEAD -- <path>`**，不采信工作区版本。
> 性质：**只读盘点 + 只写本文件**；未改业务代码、未提交、未安装/构建/测试、未改上游。
> 必读：66（同步清单）、67（并行计划）、68（剩余可搬运清单）、`phase11-r5-06`（会话存储）、`phase11-r6-06`（恢复/崩溃）、`phase11-r7-05`（Fork/记忆）、`phase11-r7-09`（成本/统计）、`phase11-deep-09`（RPC/UI）。
> 口径：`P` = 上游 19.2.1 已存在、下游移植遗漏；`Δ` = 19.2.1→19.4.0 新增；`N/A` = 架构不适用。价值/工作量沿用 68：S≤1 人日、M 2–4 人日、L≥1 周。

---

## 1. 结论摘要

1. **上游没有独立的「会话树/fork 树」图形 UI。** fork 在会话选择器里只以 **`Fork` 徽标 + 父会话标题 tooltip** 表达（`session-selector.tsx:642-643`）；分支历史在转录里以 **可折叠的 branch/compaction/handoff 摘要节点**表达（`summaries.tsx:30-194`），并非可视化树。下游 fork 后端已具备 `planForkSession`/`createForkSession`（`forkSessionCore.ts:143/202`），但列表层只渲染标题/时间/差异徽标，**缺 Fork 徽标、Current 徽标、会话生命周期状态徽标**。
2. **压缩摘要卡的「折叠锚线 + 徽标 + 展开正文」下游已高度对齐**：`CompactionDividerCard`（细线+方法徽标+前→后+查看压缩前）与 `CompactionNoticeCard`（锚线+徽标+摘要预览+死路告警+展开）已覆盖上游 `SummaryDivider` 的主体语义（`summaries.tsx:30-137` / `summary.ts:10-41`）。**真实差距是「方法标签值域口径」和「前后 token / 帧数说明」的细节一致性**，以及缺少「branch 摘要」与「handoff 摘要」两类折叠卡。
3. **恢复 UI 的排版下游已具备**：失败轮渲染为 `status==='failed'` 气泡（复用 error 样式）+ 重试入口 + `aborted` 中止标记（`AgentChatPanel.tsx:2325/2472-2501`），恢复正文由主进程写死（`restoreInterruptedTurnCore.ts:86-99`）；请求门「已中断：reason」也已有（`messages.zh-CN.ts:4709`）。**缺口是「已开始但未返回 → 结果未知」的措辞与三态语义**（依赖 R6-06 P0-03 的 `startedToolCallIds`），当前下游用保守文案，未区分「从未开始」与「已开始但结果丢失」。
4. **上游 `/clear` 保留尾是压缩边界语义（非 UI）**：`session-context.ts:592-610` 的 `retainedStart` 与 `compaction.ts:1615-1648` 的 `boundaryStart` 回看 `firstKeptEntryId`，即使中间有 `reset_boundary` 也覆盖 `/clear` 前的保留尾。下游**未找到 `/clear` 命令**（`git grep` 无命中），只有 budget 压缩的 `retainedFrom`（`chatContextCore.test.ts` 系列）；下游 UI 已有 `keptCount` 元数据但未展示。
5. **成本徽标上游比下游强一个维度**：上游 `billingSummary` 支持 `forkBaseline` 显示 `$本次 [旧花费]`、subagent `(+…)`、峰谷 `↑/↓`、premium `★N`、AIU `cr`、advisor 追加（`status/format.ts:81-140`）；下游 `ComposerCostPill` 只有「会话累计 + 本轮 + 四桶 + 缓存节省」（`ComposerCostPill.tsx:35-98`），**无 fork 基线、无 subagent/advisor 分账、无 AIU**。
6. **上下文仪表口径不同需显式映射**：上游状态栏等级阈值 `90%/500K`、`70%/270K`、`50%/150K`（`status/format.ts:18-22`），Session info 面板 meter 用 `warn 0.7 / bad 0.9`（`session-info.tsx:177`）；下游环形表用 `0.8 / 0.95`（`ComposerContextMeter.tsx:43-45`）、底栏条用 `90%`（`AgentChatUsageBar.tsx:51/73`）。**阈值不一致，是排版对齐的重点，不应盲目照搬**。
7. **共登记 18 项排版映射、10 项新可搬运候选，建议立即搬运 4 项**（前端低风险：Current/Fork 徽标、历史搜索命中片段、压缩前后对比统一、`/clear` 保留尾可见性）。

---

## 2. 上游排版盘点

上游是终端 UI（`@oh-my-pi/pi-tui`），排版以「行 / 分段 spans / 折叠 section」表达，**不是 CSS 组件**。以下按任务要求的六个切面盘点。

### 2.1 会话列表 / 历史（`session-selector.tsx`）

- **入口标题**：`Resume Session (current folder | all projects)`，Tab 切换范围（`session-selector.tsx:742`；`Resume Session` 单标题在 `:810`）。
- **行标签**：`sessionLabel()` = 标题 → 首条消息单行 → id（`:104`）；截断用 `truncateToWidth`。
- **行 facts**：右侧 `when`（`pickerAge`，`now/5m/3h/2d/…`，`format.ts:8`）+ `size`（`formatBytes`）（`:650`）。
- **匹配片段**：搜索命中时在行下方渲染 `detail`（命中 passage，带 accent 高亮 spans），支持「首条消息前边界剥离」（`:604-631`）。
- **状态徽标（关键）**（`:637-643`）：
  - `Current`（accent）
  - `Pinned`（默认 tone）
  - `Interrupted`（warning）
  - `Error`（error）
  - `Aborted`（muted）
  - `Fork`（title = `Forked from “<父会话标题>”`）
- **排序/分组**：`pinnedFirst` 置顶优先；`projectSections` 按 cwd 分组，组标题 `shortenPath(cwd)` + 数量（`:581-600`）。
- **空态**：`No sessions yet` / `No sessions in this folder yet`（`:886` 附近）。
- **视图模型字段**：`SessionSelectorStatus = complete|interrupted|aborted|error|pending|unknown`（`modes/view-model/overlays/session-selector.ts:5`）；entry 含 `path/id/cwd/title/modified/size/firstMessage/allMessagesText/status?/parentSessionPath?`（`:8-25`）。

### 2.2 Fork / branch（无树，靠徽标 + 摘要节点）

- 会话选择器只有 `Fork` 徽标与父标题 tooltip（见 2.1），**无父子层级缩进、无树形连线**。
- 分支历史在转录中以 `BranchSummaryBlock` 呈现：「Branch summarized / branch」折叠 section，正文 `**Branch summary**\n\n<summary>`（`summaries.tsx:178-193`）。
- 纯文本转录序列化把分支/压缩降为单行：`[branch] from <fromId>: <summary>`、`[compaction] <summary>`（`session-history-format.ts:540/543`）。
- 子代理/advisor/guest 转录在独立 viewer 打开（`agent-transcript-viewer-model.ts`），带 `running/idle/parked/aborted` 状态（`:36`）。

### 2.3 压缩摘要卡片（`summaries.tsx` + `summary.ts`）

- **折叠 section**：role `omp.compaction` / `omp.handoff` / `omp.branch`，`collapsible`（`summaries.tsx:30-45`；`summary.ts:41`）。
- **标题方法值域**（`summaries.tsx:64-71`）：`remote→remote-compacted`、`soft→soft-compacted`、`handoff→handed-off`、`snapcompact→snap-compacted`、`shake→shaken`，未知/旧记录回落 `compacted`。
- **标题组成**：`Method · <before> → <after> tokens`（`tokensAfter` 有且 `tokensBefore>0` 才显示量级），有 warning 追加警示图标（`:100-116`）。
- **caption**：`Summary · N snapcompact frames attached` 或 `Summary of the earlier conversation`（`:113-117`）。
- **展开正文**：`compactionDetail()` = `**Compacted from X to Y tokens**` + ` Warning: …` + `\n\n<summary>` + `_N snapcompact frames attached_`（`:72-89`）。
- **终端视觉**（`summary.ts:10-40`）：居中横向细线 + 方法标签 + 展开提示（`sep.dot + expandKey`），展开后填充框（`customMessageBg`）显示 markdown。
- **handoff / branch**：`Handed off` 折叠块解析 `<handoff-context>`（`:141-176`）；`Branch summarized` 折叠块（`:178-193`）。

### 2.4 恢复 / 中断提示

- **工具已开始但未返回**：上游 `createInterruptedToolResults`（`session/exit-diagnostics.ts:343`）为已 started 的调用合成 "outcome unknown" 结果，模型基于未知结果作答；**禁止重放副作用**（R6-06 §S2/I2）。恢复文案要求「结果未知（应用在工具返回前退出），请核实后再决定是否重试」（R6-06 §6.3）。
- **子代理复活**：上游把被切断的 `task` 复活为后台 job，并以 `restored-subagents` 隐藏通知「go on from where they stopped」（`agent-session.ts:233`、R6-06 §S13）。**下游明确不移植该主动续跑语义**。
- **请求门**：恢复态卡允许响应后续跑；子代理/团队门降级灰态（R6-06 §S12）。

### 2.5 `/clear` 保留尾

- 上游压缩边界计算 `retainedStart`（`session-context.ts:592-610`）统一本地/Anthropic 的 `firstKeptEntryId` 与 `providerReplayThroughEntryId` 快照；下一次压缩 `boundaryStart` 回看 `previousCompaction.firstKeptEntryId`，即使中间有 `reset_boundary`，从而覆盖 `/clear` 前的保留尾（`agent/compaction/compaction.ts:1615-1648`，见 R7-05 §2.4）。
- 该行为是**压缩边界语义**，UI 侧体现为「压缩点之后仍保留一段原文」。

### 2.6 成本 / 上下文徽标

- **上下文等级**（`status/format.ts:18-22`）：`error ≥90% 或 500K`、`purple ≥70% 或 270K`、`warning ≥50% 或 150K`；`formatContextUsage` = `25.0%/200K`（`:54-57`）。
- **账单摘要**（`status/format.ts:81-140`）：单位一次打印，subagent `(+0.30)`，峰谷 `↑/↓`，premium `★ N`，AIU `<n> cr`，**fork 基线 `[旧花费 旧AIU]`**（`:113-120`），advisor 追加 `+ <amount>`。`forkBaseline` 语义来自 `sessionSpend`/`spendSinceFork`（`session/session-spend.ts:14/23`）。
- **Session info 面板**（`session-info.tsx`）：身份字段（ID/File/Local 可复制）+ **上下文 meter**（`Context window 182,440 / 1M  18%`，bar 阈值 `warn 0.7 / bad 0.9`，`:155-179`）+ 统计列（Messages/Tokens/Cost，`StatColumns` 双列自适应）+ Provider/MCP 列表。

---

## 3. 下游现状

### 3.1 会话历史列表

- **组件**：`AgentLeftSidebar`（工作区分组，`ref-left-agent-nest`）+ `ThreadItem`/`AgentSidebarThreadItem` + `threadRowUi`。
- **行结构**（`ThreadItem.tsx:121-160`）：lead 图标 + 标题（`ref-thread-row-title`）+ 副标题（`formatThreadRowSubtitle`）+ 文件/Token 统计（`ref-thread-stat--files/-tokens`）+ 右侧 pin/rename/delete 操作。
- **Agent 侧栏行**（`AgentSidebarThreadItem.tsx:92-150`）：`isWorking`（本地流式或服务端 awaiting）、`showUnread`、三点脉冲「正在回复」、未读圆点、相对时间（`formatRelativeTime` `:9-20`）。
- **标题/副标题**（`threadRowUi.tsx:17-70`）：占位 `???` 回退、草稿前缀、已编辑文件 `+add −del · N files`。
- **搜索**（`AppMainWorkspace.tsx:2310-2404`）：`threadSearch` 本地按 title/subtitle 过滤，再经 `threads:searchHistory` 拉**正文命中片段**挂到 `subtitleFallback`（`snippetById`），最后按 `isToday` 分今日/归档。
- **数据模型**（`types/threadTypes.ts` `ThreadInfo`）：`id/title/updatedAt/isAwaitingReply/hasAgentDiff/additions/deletions/filePaths/fileCount/tokenUsage/fileStateCount/pinned/parentThreadId`。**没有 `status`（interrupted/error/aborted），没有 `forkedFrom`（仅 header 内部有）。**

### 3.2 Fork / 回退

- **后端**（`forkSessionCore.ts`）：`planForkSession`（`:143`）回溯 parent 链、清 `activeLeafId`（`copyEntryForFork` `:120`）；`createForkSession`（`:202`）写 header `forkedFrom:{sessionId,entryId}`（`:216`）。
- **渲染层**：`RewindPanel.tsx` 只是会话内消息缩略回退（不是 fork 树）；`ThreadInfo` 无 fork 来源字段，列表**不显示 Fork 徽标**。
- **无 fork 成本基线**：fork 复制 entries（含 `model_usage`），`sessionEntriesCore` 无 `forkBaseline`/`inheritedThroughEntryId`（R7-05 §3、R7-09 §3.2）。

### 3.3 压缩摘要

- **分隔线**（`CompactionDividerCard.tsx:38-210`）：`ref-msg` 细线 + 徽标（方法标签 · 前→后/释放）+ 「查看压缩前」入口；窄面板断点 `420px` 降级短文案；方法归一 `compactionDividerView.ts:5-…`（`soft/handoff/snapcompact/shake/remote/compacted`）。
- **折叠卡**（`CompactionNoticeCard.tsx:17-90`）：`ref-msg-compaction` + 锚线（虚线+圆点+标题+徽标）+ 收起态摘要预览 + `deadEndWarning` 常驻告警 + 展开正文 `<pre>`；徽标按 `level` 分 `badge/badgeFreed/badgeTrimmed/superseded`（i18n `messages.zh-CN.ts:4501-4527`）。
- **方法标签 i18n**：`agent.compactionDivider.method.{soft,handoff,snapcompact,shake,remote,compacted}`（`:4511-4516`），与上游值域一致。
- **缺**：branch 摘要折叠卡、handoff 摘要折叠卡；`keptCount` 未在徽标展示（仅 meta）。

### 3.4 恢复 / 中断

- **核**（`restoreInterruptedTurnCore.ts`）：24h 窗口（`:43`）、`buildInterruptedTurnMessage` → `status:'failed'`，无产出时正文 `（中断轮未产出可读文本）\n\n[本轮因应用退出中断，已恢复部分产出]`（`:86-99`）、`buildUnfinishedTailMessage` 尾部兜底（`:123`）。
- **渲染**（`AgentChatPanel.tsx`）：`isFailedPartial`（`:2325`）→ 失败气泡 + 错误元信息 + 重试按钮 `ref-msg-retry-btn`（`:2472-2499`）；`aborted` → `ref-msg-aborted-tag`「已中止，部分产出已保留」（`:2501`，i18n `:1505`）。
- **请求门**：「已中断：{{reason}}」（`messages.zh-CN.ts:4709`），用于 `ToolApprovalCard`/`AskFormDialog`/`PlanQuestionDialog` 等（`AgentFirstChunkGateDialog.tsx:74` 等）。
- **子代理**：重启 `running/waiting_input → failed`，`result='应用重启导致任务中断'`（R6-06 引 `subAgentCore.ts:732`）。
- **缺三态**：无法区分「从未开始」与「已开始但结果丢失」（R6-06 §S1/S2），当前用保守失败文案统一处理。

### 3.5 上下文仪表 / 成本徽标

- **环形表**（`ComposerContextMeter.tsx`）：以压缩阈值为满格，`ratio≥0.95` 红、`≥0.8` 黄（`:43-45`），tooltip 附 `compactedThisTurn` 释放量（`:59-72`）与置信度 `pendingAuthoritative/confidence`（`:68-…`）。
- **底栏条**（`AgentChatUsageBar.tsx`）：`Primary` 渐变填充，`≥90%` 转危险色（`:51/73`）。
- **成本 pill**（`ComposerCostPill.tsx:35-98`）：`费用 $x.xx` + 展开本轮/缓存命中/输入/缓存写/输出/节省；无 fork 基线、无 subagent/advisor、无 AIU。
- **阈值三套**：环形 `0.8/0.95`、底栏 `90%`、上游 `50/70/90%`（或 `0.7/0.9` meter）——见 §7 风险。

---

## 4. 排版映射表

> 说明：OMP 为终端排版（行/spans/折叠 section），下游为 React/styled-components。搬运 = **语义与视觉层级映射**，不照搬终端绘制代码。令牌一律 `--void-*` + yuna 共享类。

| ID | OMP 设计（层级/排版/文案） | 上游证据 | 下游组件 / 类 / 令牌 | 差距 | 搬运设计 |
|---|---|---|---|---|---|
| M1 | 会话行 = 标题 + 副标题 + 右侧 facts（age/size） | `session-selector.tsx:104/650`；`picker/format.ts:8-19` | `ThreadItem.tsx:121-160`（`ref-thread-row-title` + subtitle + stats）；`AgentSidebarThreadItem.tsx:150`（相对时间） | 下游用相对时间；无 size/age 并列 facts；无副标题匹配片段位 | 保留现有行结构；`facts` 以「相对时间 + token」并入 `ref-thread-row-stats`，不新增列；命中片段挂 `subtitleFallback`（已有） |
| M2 | 会话状态徽标 Current/Pinned/Interrupted/Error/Aborted/Fork | `session-selector.tsx:637-643` | `ThreadItem.tsx`（仅 pin 按钮 is-pinned）；`AgentSidebarThreadItem.tsx:92-150`（working/unread） | 缺 Current/Fork/Interrupted/Error/Aborted 徽标；`ThreadInfo` 无 `status`/`forkedFrom` | Current=`currentId` 直接判定；Fork=`header.forkedFrom` 上浮到 `ThreadInfo`；状态徽标待后端补 `status`。复用 `.ref-msg-aside-badge` 色调口径 |
| M3 | 置顶优先 + 项目分组（组标题=路径 basename + 数量） | `session-selector.tsx:581-600`（`projectSections`/`pinnedFirst`） | `AgentLeftSidebar`（工作区分组 + 今日/归档）；pinned 已有 | 下游分组维度=工作区/今日；无「按项目 cwd 分组 + 计数」；pinned 排序需确认 | 保留工作区分组；组头补数量徽标（复用 `ref-thread-stat`）；不引入上游 cwd 分组以免与工作区树冲突 |
| M4 | 历史搜索：literal 优先 + 模糊兜底 + prompt 命中片段 + accent 高亮 | `session-selector.tsx:604-631`；`view-model/overlays/session-selector.ts:28-…`（`SessionSearch`） | `AppMainWorkspace.tsx:2310-2404`（title/subtitle 过滤 + `threads:searchHistory` snippet） | 下游只有本地 title/subtitle 过滤 + 正文片段，无模糊、无命中高亮、无「首条消息」回退 | 在 `threadSearch` 过滤上补「片段高亮」（对 snippet 分词包 `<mark>`/accent span）；模糊排序可作为次轮；不新增搜索入口 |
| M5 | Fork 徽标 + 父会话标题 tooltip | `session-selector.tsx:642-643` | 无 | 下游列表完全不标识 fork 来源 | `ThreadInfo` 增 `forkedFromThreadId`；行内渲染 `Fork` 徽标，`title`=`从「<父标题>」分叉`；父标题从线程列表查表 |
| M6 | 压缩折叠 section（细线 + 方法标签 + 前→后 + 展开提示） | `summaries.tsx:30-45/100-137`；`summary.ts:10-40` | `CompactionDividerCard.tsx:107-210`（细线+徽标+查看压缩前） | 已实现；缺「展开提示」文案与「方法 · 前→后」统一 | 保留组件；方法与量级文案对齐 `agent.compactionDivider.*`；不新增视觉 |
| M7 | 压缩方法值域（remote/soft/handoff/snapcompact/shake/compacted） | `summaries.tsx:64-71` | `compactionDividerView.ts:5-…`；i18n `messages.zh-CN.ts:4511-4516` | 已对齐 | 无需搬运；补齐 `handoff/branch` 摘要卡时复用同一值域 |
| M8 | 压缩展开正文 `Compacted from X to Y tokens` + 帧数说明 + 警告 | `summaries.tsx:72-89/113-117` | `CompactionNoticeCard.tsx:17-90`（badge + displaySummary + deadEndWarning） | 下游徽标用「移出条数/释放 token」；无「帧数（snapcompact）说明」；正文 `<pre>` 非 markdown | 折叠卡补「帧数」说明（当 `snapcompact` 且 images>0）；正文若为 markdown 改走 `ChatMarkdown`（按需，避免回归） |
| M9 | 分支摘要折叠卡（Branch summarized） | `summaries.tsx:178-193`；`session-history-format.ts:540` | 无（下游 `branch_summary` 只折叠、无卡片） | 缺 branch 摘要卡 | 新增 `BranchSummaryCard`，复用 `ref-msg-compaction` 视觉与折叠交互；文案「分支摘要 / `[branch] from …`」 |
| M10 | Handoff 摘要折叠卡 | `summaries.tsx:141-176` | 下游有 handoff 压缩方法标签，但无独立 handoff 卡 | 缺 handoff 卡（可并入 compaction） | 若下游已有 handoff 压缩 entry，复用 CompactionNoticeCard；否则登记 |
| M11 | 恢复失败气泡 + 重试入口 + aborted 标记 | 主进程 `restoreInterruptedTurnCore.ts:86-99`；`AgentChatPanel.tsx:2325/2472-2501` | 已实现（`ref-msg-failed-row`/`ref-msg-retry-btn`/`ref-msg-aborted-tag`） | 已对齐；缺「结果未知」文案分支 | 保留；补 M12 的三态措辞 |
| M12 | 「已开始但未返回 → 结果未知，请核实后再重试」 | `exit-diagnostics.ts:343`；R6-06 §6.3 | 下游统一「已恢复部分产出」；无三态 | 缺 `startedToolCallIds` 与「结果未知」文案 | 待 P0-03 落地：恢复占位对 started 调用追加「结果未知」，不与「未开始可重放」混淆 |
| M13 | 请求门「已中断：reason」灰态/可续跑 | R6-06 §S12；`messages.zh-CN.ts:4709` | `AgentFirstChunkGateDialog.tsx:74` 等 | 已对齐 | 无需搬运 |
| M14 | 上下文等级（50/70/90% 与 token 双阈值） | `status/format.ts:18-22`；`session-info.tsx:177` | `ComposerContextMeter.tsx:43-45`（0.8/0.95）；`AgentChatUsageBar.tsx:51/73`（90%） | **三套阈值不一致** | 统一为「warning 70 / danger 90」或保留下游 0.8/0.95 并加注释说明；至少让环形与底栏同源，禁止双轨 |
| M15 | 上下文文案 `25.0%/200K` / `182,440 / 1M  18%` | `status/format.ts:54-57`；`session-info.tsx:161-170` | `ComposerContextMeter`（`formatTokenCountShort`）；`AgentChatUsageBar`（`usedTotal`） | 文案格式不同（百分比位数/千分位） | 环 tooltip 用「used/max(百分比)」；不新增第二套格式化函数 |
| M16 | 成本徽标（$、subagent `(+…)`、峰谷、premium、AIU、fork `[旧]`） | `status/format.ts:81-140` | `ComposerCostPill.tsx:35-98`（累计/本轮/四桶/节省） | 无 fork 基线/subagent/advisor/AIU/峰谷 | 分阶段：先补 fork 基线 `[旧花费]`（依赖 C03），再补 subagent/AIU（依赖 R7-09 C-01） |
| M17 | Session info 面板（身份 + 上下文 meter + Messages/Tokens/Cost 双列） | `session-info.tsx:96-179/344` | 下游无等价 `/session` 信息面板 | 缺 | 次轮：新增只读 `SessionInfoPanel`，复用 `ThemeModal` + `ref-settings-*` 卡片排版 |
| M18 | `/clear` 保留尾（压缩点后仍保留原文） | `session-context.ts:592-610`；`compaction.ts:1615-1648` | budget 压缩 `retainedFrom`；`CompactionNoticeCard` 有 `keptCount` meta 但未展示 | 下游无 `/clear`；`keptCount` 未呈现 | 徽标/正文显示「保留原文 N 条」；若未来支持 `/clear`，复用压缩边界语义，不新建 UI |

**映射项数：18。**

---

## 5. 新可搬运候选

> 价值/工作量/风险按 68 口径；「建议」区分「立即」（前端低风险、无未发版后端依赖）与「待后端/次轮」。

| ID | 能力 | 上游证据 | 下游缺口 | 价值 | 量 | 风险 | 建议 | 落点 | 测试 |
|---|---|---|---|---|---|---|---|---|---|
| N1 | 会话列表 `Current`/`Fork` 徽标 + 父会话 tooltip | `session-selector.tsx:637-643` | `ThreadItem` 只有 pin；无 current/fork 标识（数据可得：`currentId`、`header.forkedFrom`） | P1（可发现性） | S | 低（纯前端；forkedFrom 需上浮字段） | **立即** | `ThreadInfo` 增 `forkedFromThreadId?`；`threadRowUi` 渲染徽标；父标题查线程列表 | 当前行显示 Current；fork 行显示 Fork + 正确父标题；普通行无徽标；明暗双主题 |
| N2 | 会话列表生命周期状态徽标 `Interrupted/Error/Aborted` | `session-selector.tsx:639-641`；`view-model/overlays/session-selector.ts:5` | `ThreadInfo` 无 `status` | P1（恢复可发现） | M | 中（需主进程会话状态上浮；与 R6-06 I8 一致，禁止误报运行态） | 待后端 | `ThreadInfo` 增 `status?`；主进程会话索引输出 status；`threadRowUi` 渲染徽标 | interrupted/error/aborted 各色调；完成态不显示；恢复后不显示「运行中」 |
| N3 | 会话历史搜索命中片段高亮 + 首条消息回退 | `session-selector.tsx:604-631` | 下游 `threadSearch` 已有 snippet，无高亮/首条回退 | P2 | S | 低（纯渲染） | **立即** | `AgentSidebarThreadItem`/`ThreadItem` 副标题对 snippet 分词高亮（accent span） | 命中词高亮；无 snippet 时回退 subtitleFallback；无重复行 |
| N4 | Fork 计费基线标注 `$本次 [旧花费]` | `status/format.ts:73/113-120`；`session-spend.ts:14/23`；R7-05 C03 | `forkSessionCore` 无 baseline；成本 pill 无旧花费 | P1（计费正确） | M | 中（旧会话无 baseline；统计双计，需 G-06 协调） | 待 C03 | `sessionEntriesCore` 可选 `forkBaseline/inheritedThroughEntryId`；`ComposerCostPill` 增 `[旧]` | fork 后 own 从 0；显示旧花费；父调用留父；旧会话零漂移 |
| N5 | Fork 记忆保留起点标记 | `hindsight/transcript.ts:18-25`；R7-05 C04 | `forkSessionCore` 复制全部 entries，无记忆边界 | P2 | S-M | 中（旧 fork 无 marker） | 次轮 | `forkSessionCore` 写边界；记忆保留触发读起点 | 只 retain 后置轮；不重复父记忆；无 marker 回退 |
| N6 | 压缩前后对比 + 方法标签 + 帧数说明统一 | `summaries.tsx:64-89/100-117` | DividerCard 有前→后；NoticeCard 用「移出条数/释放」且无帧数 | P2（可读性） | S | 低（已有组件，改文案/字段） | **立即** | `CompactionDividerCard`/`CompactionNoticeCard` + i18n | 方法标签值域一致；前→后有/无后两种形态；snapcompact 帧数说明；死路告警不变 |
| N7 | 恢复「结果未知（可能已执行）」文案 + `startedToolCallIds` | `exit-diagnostics.ts:343`；R6-06 §S2/§6.3 | 无 started 状态；保守统一失败文案 | P0（副作用安全） | M-L | 高（副作用重放；需 P0-03 状态机） | 待 P0-03 | `restoreInterruptedTurnCore` + 检查点 v2；`AgentChatPanel` 失败气泡措辞 | started 不重放 + 合成结果未知；未 started 可重放；settled 复用；文案无「仍在运行」 |
| N8 | `/clear` 保留尾边界 + `keptCount` 展示 | `session-context.ts:592-610`；`compaction.ts:1615-1648`；R4-P1-7 | 无 `/clear`；`keptCount` 未展示 | P2（防丢上下文） | S | 低（仅展示现有 meta） | **立即评估** | `CompactionNoticeCard`/Divider 徽标显示保留条数；未来 `/clear` 复用边界 | 保留条数正确；压缩点后原文可见；无 `/clear` 时零改动 |
| N9 | Session info 面板（身份 + 上下文 meter + 统计列） | `session-info.tsx:96-179/344` | 下游无 `/session` 信息面板 | P2 | M-L | 中（新面板；需身份/统计聚合） | 次轮 | 新增 `SessionInfoPanel`（`ThemeModal` + `ref-settings-*`） | 身份可复制；meter 阈值与 N6/M14 一致；统计列无空白 |
| N10 | 分支摘要折叠卡（Branch summarized） | `summaries.tsx:178-193`；`session-history-format.ts:540` | 无 branch 摘要卡 | P2 | S-M | 中（下游 branch 是否落库为可展示 entry 待确认） | 待确认 | 新增 `BranchSummaryCard`（复用 `ref-msg-compaction`） | branch 单行 `[branch] from <fromId>`；折叠展开；无重复 |

**候选数：10；建议立即：4（N1/N3/N6/N8）。**

---

## 6. 主题 / 组件落点

### 6.1 yuna 主题约束（强制）

- **颜色**：一律 `--void-*` 令牌；禁止硬编码。压缩卡已有 `color-mix(in srgb, var(--void-accent) 10%, transparent)` 淡底（`CompactionDividerCard.tsx:59`），状态色用 `var(--void-status-error)`/`var(--void-git-modified)`/`var(--void-git-deleted)`/`var(--void-fg-2)`/`var(--void-border-soft)`/`var(--void-ring)`。
- **尺度**：字号走 `FontSize`、字重走 `FontWeight`、圆角走 `Radius`、间距走 `Spacing`（`CompactionDividerCard.tsx:1-36` 已示范）；禁止内联样式。
- **样式归属**：新样式追加到 `src/renderer/packages/ide/src/features/yuna/styles/index.css`，优先复用既有共享类：`ref-msg-compaction*`、`ref-msg-aside-badge*`、`ref-msg-aside-chevron`、`ref-agent-thread-*`、`ref-thread-*`、`ref-composer-context-meter*`、`ref-cost-pill*`。
- **组件**：优先 `src/renderer/src/components`；弹层沿用 `ThemeModal` 范式；Modal 挂载到当前窗口容器（`getContainer`），禁止 `document.body`。

### 6.2 具体落点

| 候选 | 组件/文件 | 复用的类/令牌 | 备注 |
|---|---|---|---|
| N1/N2/N3 | `components/shell/ThreadItem.tsx`、`AgentSidebarThreadItem.tsx`、`threadRowUi.tsx` | `.ref-thread-row-*`、`.ref-agent-thread-*`、`.ref-msg-aside-badge` | 徽标走行内 `<span>`，不新增列；样式追加 `index.css` |
| N6/N8 | `components/panel/CompactionDividerCard.tsx`、`CompactionNoticeCard.tsx`、`compactionDividerView.ts`、i18n | `.ref-msg-compaction*`、`.ref-msg-aside-badge*`、`--void-accent`/`--void-fg-2` | 只改文案/字段展示，不新造外观 |
| N4/M16 | `components/panel/ComposerCostPill.tsx`、`hooks/useThreadCost`、主进程 `sessionEntriesCore`/`forkSessionCore` | `.ref-cost-pill*` | 后端字段可选、版本门控；UI 仅展示 |
| N7 | `main/.../restoreInterruptedTurnCore.ts`、`chatRpc.ts`、`AgentChatPanel.tsx` | `ref-msg-failed-row`、`ref-msg-error-meta` | 依赖检查点 v2；文案不出现「运行中/仍在执行」 |
| N9 | 新增 `SessionInfoPanel` | `ThemeModal` + `ref-settings-*` 卡片 | 上下文 meter 阈值与 M14 统一 |
| N10 | 新增 `BranchSummaryCard` | `.ref-msg-compaction` 复用 | 待确认 branch 落库形态 |

---

## 7. 风险与待决

### 7.1 已确认风险

1. **上下文阈值三套不一致（中）**：环形 `0.8/0.95`、底栏 `90%`、上游 `50/70/90%`（状态栏）与 `0.7/0.9`（info meter）。搬运若盲目照抄上游会造成「同一会话两个危险阈值」；须先定唯一口径（M14）。
2. **会话状态徽标依赖后端（中）**：`ThreadInfo` 无 `status`，`Interrupted/Error/Aborted` 需主进程会话索引上浮；且必须遵守 R6-06 I8「不误报运行态」，恢复后不得显示「运行中」。
3. **Fork 徽标父标题解析（低）**：`forkedFrom` 只在 session header 内（`forkSessionCore.ts:216`），需上浮到 `ThreadInfo` 并在跨工作区列表查父标题；父会话被删除时需回退显示文件名。
4. **Fork 计费双计（中）**：`forkBaseline` 为可选新字段，旧会话无基线；统计侧全量 clone 归因仍归 G-06，UI 先补展示不解决统计双计（R7-05 §7.1、R7-09 §7.1）。
5. **恢复三态副作用（高）**：N7 未落地前，下游无法区分「未开始」与「已开始未返回」；不得以「看起来能跑」替代 `startedToolCallIds` 状态机（R6-06 §8.1）。
6. **branch/handoff 摘要卡前提未证（中）**：下游 `branch_summary` 是否作为可展示 entry 渲染、handoff 是否独立 entry，本文未在渲染层确认，需实现前核实（N10 标「待确认」）。
7. **历史搜索命中高亮范围（低）**：snippet 来自 `threads:searchHistory`，仅覆盖正文命中；本地 title/subtitle 命中无 snippet，高亮仅对 snippet 生效，需避免「高亮缺失=搜索失效」的误读。

### 7.2 未确认 / 待决（禁止臆测）

1. **U1**：会话列表是否引入上游 `SessionSelectorStatus`（complete/interrupted/aborted/error/pending/unknown）全集，还是只做 error/aborted/interrupted 三态？需产品定调与主进程状态源。
2. **U2**：fork 成本基线是否与 G-06 统计归因同批实现（避免展示在列表、统计在库两套口径）？见 N4/C03。
3. **U3**：`/clear` 是否是本轮目标命令？下游当前无该命令，N8 只做「保留条数可见性」；若引入 `/clear`，须复用压缩边界语义并补测试。
4. **U4**：branch/handoff 摘要卡是否在本轮范围（需先确认下游 entry 渲染形态）。
5. **U5**：上下文阈值统一口径（70/90 还是 80/95），以及是否与 `computeCompactTokenLimit` 的刻度严格同源。
6. **U6**：`v19.4.1` 未发版，本文所有上游行号取 `v19.4.0`；若后续升至 19.4.1 需复核 fork/压缩 UI 是否变化。

---

## 8. 结论

- **上游会话/fork/压缩/恢复 UI 的本质是「列表徽标 + 折叠摘要节点 + 状态文案」，没有树形图形**；下游会话列表、压缩折叠卡、恢复失败气泡的骨架已对齐，真正的差距集中在**状态徽标、fork 基线、恢复三态措辞、历史搜索高亮、上下文阈值统一**五点。
- **建议立即 4 项（N1/N3/N6/N8）均为前端低风险、无未发版后端依赖**，可先合入对应 PR 并先写失败用例；N2/N4/N7 明确依赖后端（会话状态、fork 基线、`startedToolCallIds`），必须待主链（C03/P0-03/G-06）落地后再接，禁止倒挂实现。
- **主题/组件遵守 yuna 约束**：复用 `.ref-msg-*`/`.ref-agent-thread-*`/`.ref-cost-pill*` 与 `--void-*` 令牌，新样式只追加 `features/yuna/styles/index.css`，禁止内联样式与硬编码颜色。
- **验收口径**：明暗双主题实机核对——列表徽标不粘连、压缩卡前后 token/方法/帧数一致、恢复文案无「运行中」、上下文仪表单一阈值、无空白/重复卡片。

---

*证据边界：本文仅只读核对上游 `v19.4.0` 与下游 `HEAD`（`git show`/`git grep`）；未运行构建/测试/安装，未修改业务代码、上游或其他文档。下游工作区存在其他会话改动，行号一律以 `HEAD` 为准。*
