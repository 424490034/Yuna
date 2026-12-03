# 第十一轮 OMP 同步 · 第八轮（R8）探索 · R8-03：计划/待办/任务/进度 排版搬运设计

> 角色：第十一轮 OMP 同步第八轮（R8）探索代理 R8-03。
> 上游只读：`D:\code\oh-my-pi`，基线 tag `v19.2.1`，交付目标 `v19.4.0`；本轮源码以分析 HEAD `2c974c4c`（`v19.4.1`，未发版）为准，均标注为「分析 HEAD」。
> 下游：`D:\code\me\yuan-platform`（分支 `vite`，工作区有未提交改动）。下游行号一律取 `git show HEAD:<path>`；`index.css` 行号亦按 HEAD 计。
> 性质：**只读盘点 + 只写本文件**；未改业务代码、未改上游、未安装/构建/提交。
> 关联：`66 §3/§4`、`67 §4/§9/§10`、`68 §3`、`phase11-r7-04-hooks-automation.md`、`phase11-r6-06-recovery-crash.md`。
> 日期：2026-12-03。

---

## 1. 结论摘要

1. **上游排版的核心是「阶段（phase）→ 任务（task）」的两层结构**：Todo HUD 折叠时只显示「当前阶段 + 最多 5 条开放任务 + 最近 1 条已完成上下文 + 后续 4 个阶段标题」，展开时显示全部；任务四态 `pending / in_progress / completed / abandoned`，并有子代理描述匹配点亮、备注计数、阶段罗马数字编号、完成删除线动画。证据：`packages/coding-agent/src/ui/dock/todo.tsx:33-258`、`src/tools/details/todo.ts:10-45,118-183,264-315`。
2. **下游 Todo 是「扁平三态列表」**：`AgentBottomTodoPanel` 只有 `pending / in_progress / completed`，无阶段、无 abandoned、无备注、无匹配点亮、无折叠窗口、无进度条；只有头部「共 N 项 / 已完成 X 项」。证据：`AgentBottomTodoPanel.tsx:11-16,45-46,68-161`、`bottomTodoVisibility.ts:8-50`。
3. **下游任务/子代理排版以「会话抽屉」为主**：`AgentSessionPanel` 有顶部任务 chips、状态图标/文案、耗时、input/output token、完成度进度条、wait/resume/close 入口；但没有 OMP 的嵌套任务树、运行 tally/footer、当前工具行、重试/限流行、成本/请求数统计。证据：`AgentSessionPanel.tsx:43-98,284-418`、`appended.css:42-134`、`agentSessionTypes.ts:41-82`。
4. **下游计划面已具备「计划文档 + todos + Build」主干**：`usePlanSystem` 负责计划解析、执行态叠加、持久化；`PlanReviewPanel`、`AgentRightSidebarPlanPanel`、`AgentChatAcpPlanCard`、`TeamPlanReviewPanel` 已覆盖多种计划卡；缺口是 OMP 的章节 TOC、行/引用级批注、Approve/Refine 分叉按钮、提交中骨架，以及「阶段」概念。证据：`usePlanSystem.ts:94-539`、`planParser.ts:28-257`、`planTodoOverlay.ts:31-61`、`PlanReviewPanel.tsx:47-193`、`AgentRightSidebar.tsx:163-380`、`AgentChatAcpPlanCard.tsx:76-99`。
5. **后台任务/进度下游已有可复用基座**：`AsyncJobsPanel` 有状态文案、时间、`progressText`、`widgetInputs`（含 meter/value/text）与取消入口；`ComposerLoopStatusBar` 有脉冲状态条；缺口是 OMP 的 job tile 排序、聚合标题（`waiting on 2 of 5`）、完成度环、失败/取消色调统一。证据：`AsyncJobsPanel.tsx:19-182`、`asyncJobTypes.ts:1-48`、`index.css:41907-42019`（HEAD）、`ComposerLoopStatusBar.tsx:30-108`。
6. **本轮给出 24 项排版映射、12 项新可搬运候选；建议立即搬运 6 项（另有 2 项 tweak 可随批）**。立即项集中在纯函数与低风险渲染：阶段窗口/折叠选择、子代理↔Todo 匹配、任务树构建、运行 tally、运行统计/耗时、job 状态排序与聚合标题。重试/限流文案、计划批注、Todo 提醒属条件项（需产品与数据源确认）。

---

## 2. 上游排版盘点（分析 HEAD）

> 说明：上游是终端 UI（TUI）+ 原生 TSP 节点两套渲染，但排版语义（层级、顺序、状态色、折叠规则、文案）是同一套；下游搬到 Web 时取「语义 + 视觉映射」，不搬终端字符画。

### 2.1 Todo HUD（dock，常驻于 composer 上方）

| 维度 | 上游设计 | 证据 |
|---|---|---|
| 数据模型 | `TodoPhase{name,tasks}`；`TodoItem{content,status,details?,notes?}`；四态 `pending/in_progress/completed/abandoned` | `src/tools/details/todo.ts:10-28` |
| 窗口层级 | 只渲染非空阶段；`activeIndex`=第一个有未关闭任务的阶段，否则最后一个；折叠从 active 起，最多 1 + `FOLLOWING_STAGES(4)` 个阶段；展开显示全部 | `ui/dock/todo.tsx:88-143` |
| 阶段标题 | 多阶段时 `formatPhaseDisplayName`=`I. 名称`（罗马数字）；阶段后跟 dim ` · closed/total`；active 阶段标题 accent+strong，其余 muted | `ui/dock/todo.tsx:113-127,179-203`；`src/tools/details/todo.ts:301-303` |
| 任务行 | 折叠时 active 阶段最多 5 条；已完成任务在开放任务上方保留最近 1 条作为上下文；超出用 `… n more todos` 汇总；active 任务永不被窗口裁掉 | `ui/dock/todo.tsx:33-37,118-127`；`src/tools/details/todo.ts:200-276` |
| 状态色/图标 | completed：success + checked 图标 + 删除线；abandoned：error + 未选中框 + 删除线；in_progress 或子代理匹配：accent；pending：dim | `src/ui/styles/dock/todo.ts:35-51`；`ui/dock/todo.tsx:162-175` |
| 备注 | 任务有 notes 时追加 dim `+N` | `src/ui/styles/dock/todo.ts:28-33,40`；`ui/dock/todo.tsx:172-174` |
| 总进度 | `TODO` 标题 + `progress`（`closed/total` 标签）；终端把 spine/弯头/尾巴按整体完成度着色 | `ui/dock/todo.tsx:233-247`；`src/ui/styles/dock/todo.ts:106-146` |
| 折叠为状态行 | 终端高度 < 18 行时并入状态行：`TODO 2/5 · ☐ 下一任务` | `ui/dock/todo.tsx:36-37`；`src/ui/styles/dock/todo.ts:138-146` |
| 子代理匹配 | `descriptions`（运行中子代理描述）；pending 任务被描述匹配时按 active 渲染（只影响展示，不改状态） | `ui/dock/todo.tsx:49-50,102-103`；`src/tools/details/todo.ts:89-116` |
| 显隐 | `/todo expand`/`collapse`/`hide`；计划全部结束后自动清除；持久化 `todo_hud_state`（dismissed/revealed）按最新快照指纹绑定 | `ui/dock/todo.tsx:43-55`；`src/tools/todo.ts:154-254` |

### 2.2 Todo 工具结果卡

| 维度 | 上游设计 | 证据 |
|---|---|---|
| 呈现 | 结果是一张始终展开的 `checklist`（head 为 `closed/total`），按阶段分组 | `src/ui/tools/todo.tsx:1-13,157-196` |
| 状态映射 | `pending→pending`、`in_progress→active`、`completed→done`、`abandoned→dropped` | `src/ui/tools/todo.tsx:57-62` |
| 变更标记 | 计算本次触及的阶段（`touchedPhases`）与本次完成项（`struck`），终端做删除线扫过 | `src/ui/tools/todo.tsx:94-117,173-191` |
| 状态迁移 | `start` 只允许一个 in_progress，切换时把旧 in_progress 降回 pending；每次 apply 后 `normalizeInProgressTask` 自动把首个 pending 提升为 in_progress；`done→completed`、`drop→abandoned`、`rm/append/init` | `src/tools/todo.ts:125-140,465-506` |
| 完成转场 | 比较前后快照产出 `completedTasks`，供卡做删除线动画 | `src/tools/todo.ts:104-123,819-822` |
| 摘要文案 | `Remaining items (N)`、`Overall: X/Y done, Z open`、`Active phase i/n "name" (x/y)`、每任务 `[X]/[ ] (in progress)/(dropped)` | `src/tools/todo.ts:690-749` |

### 2.3 任务/子代理卡（task）

| 维度 | 上游设计 | 证据 |
|---|---|---|
| 头部 | `Task` + 代理数（`N agents`）或代理类型；结果态 tally 摘要 `N succeeded · N failed · N aborted · N req · 9.0s`；`background` 徽章 | `ui/tools/task.tsx:317-436` |
| 调用预览 | 每个 spawn 一行：`• 名称: 摘要 [类型] [N steps] [isolated]`，批次最多显示 4 个，其余 `… N more agents` | `ui/tools/task/rows.ts:254-274`；`ui/tools/task/model.ts:21-22,93-129` |
| 已结算行 | 状态图标（success/error/warning/aborted）+ id + 描述 + 类型徽章 + `[done|failed|aborted|merge failed|warning]` + 统计（工具数/请求/上下文%/成本）+ 耗时 | `ui/tools/task/rows.ts:173-187,608-750` |
| 运行行 | 状态图标 + id + 描述 + `[retrying]`/`[rate-limited]`/`[failed|aborted]` + 完成度 `%` + 统计；子行：stage、当前工具 + intent/args、运行超 5s 显示 warning 耗时；重试行 `retrying a/m in Xs: error`、`auto-retry gave up after N attempts: error` | `ui/tools/task/rows.ts:774-904` |
| 任务树 | `extractedToolData.task` 的嵌套快照递归渲染；深度上限 8；循环快照提示；折叠时保留问题优先 + 最快的 4 个；运行快照取最后 4 个 | `ui/tools/task/rows.ts:22-24,131-158,906-969` |
| 运行尾 | `⟦1 aborted · 3 succeeded · 1 merge failed · 1 failed · 18 req · 9.0s⟧` | `ui/tools/task/rows.ts:996-1012` |
| 结果元素 | 输出（JSON 摘要/树、文本前 3/12 行）、review verdict/findings、yield、patch/branch、error、缺 yield warning、abortReason | `ui/tools/task/rows.ts:408-577,608-750` |
| 卡容器 | 按结果着色的圆角框（pending/success/warning/error），失败/中止描边突出 | `src/ui/styles/tools/task.ts:1-16,64-90` |

### 2.4 子代理 HUD（dock）

| 维度 | 上游设计 | 证据 |
|---|---|---|
| 头部 | 加粗 accent `Subagents · N running`，右侧 agent-hub 键 | `ui/dock/subagents.tsx:1-19,186-201` |
| 条目 | `⟳ [model] Id ⟨type⟩: description`；无 description 时用 assignment 摘要；仅等待自身子代理/任务时 `⟳` 变 muted | `ui/dock/subagents.tsx:42-63,149-183` |
| 折叠 | 折叠最多 3 条；超出 `… n more — expand` / `… show less` | `ui/dock/subagents.tsx:79-92` |
| 实时预览 | 每行可带第二行当前工具调用：运行中 > 写入中 > 最近结束；运行超 5s 追加耗时 | `ui/dock/subagents.tsx:29-40,118-147` |

### 2.5 wait / 后台 job / 进度 HUD

| 维度 | 上游设计 | 证据 |
|---|---|---|
| job 状态 | `running/completed/failed/cancelled`；排序 running→failed→cancelled→completed，同状态时长降序 | `ui/tools/wait.tsx:48-71` |
| 聚合标题 | `waiting on N jobs` / `waiting on R of N jobs` / `N jobs settled` / `N running agents · no jobs`；附 `X done/Y failed/Z cancelled` | `ui/tools/wait.tsx:100-109,207-227` |
| tile | 状态点（running 脉冲）、名称、id、完成度环、clock、当前 widget 图/表、stage；task 类型 tile 可打开该子代理会话 | `ui/tools/jobs/widget.tsx:50-82,497-568` |
| wait 中断 | `Wait interrupted by message` | `ui/tools/wait.tsx:191-197` |
| 进度 HUD | 右对齐一行：dim 标签 + 18ch 进度条（可不确定）+ 尾部（`12/40 · $0.031 · 2 failed`、`1.2 MB / 9.8 MB`、`ready`、运行时长） | `ui/dock/progress.tsx:1-17,137-185` |

### 2.6 计划审阅（plan review）

| 维度 | 上游设计 | 证据 |
|---|---|---|
| 布局 | 大号居中 sheet；左 Contents（章节列表，含批注数 `✎N`）+ 右文档；文档可编辑/可批注；底部 decision dock | `ui/overlays/panels/plan-review.tsx:26-38,56-171,263-340` |
| 章节 | 按 ATX 标题切分，preamble=level 0；`sectionDeletionSpan` 删除标题及其子节 | `ui/overlays/panels/plan-sections.ts:1-57` |
| 批注 | 行/整节/引用三种目标；批注可编辑/删除；提交时拼成 refinement feedback；按引用+内容哈希回放 | `ui/overlays/panels/plan-review-model.ts:93-118,394-561,1276-1331` |
| 决策 dock | 主按钮 `Approve`，有反馈变 `Refine`；分叉菜单列出全部审批选项；模型滑杆；Save/Cancel | `ui/overlays/panels/plan-review.tsx:108-171` |
| 提交中 | 提交后 dock 变 spinner `… — submitting…` + 说明文字 | `ui/overlays/panels/plan-review.tsx:305-328` |
| 计划模式状态 | `PlanModeState{enabled,planFilePath,workflow,reentry}` | `src/plan-mode/state.ts:1-6` |

### 2.7 提醒 / 通知

| 维度 | 上游设计 | 证据 |
|---|---|---|
| Todo 完成提醒 | 回合终态仍有未完成项时发 `todo_reminder` 事件 + `<system-reminder>`，最多 N 次；用户提问中/有后台唤醒源时跳过 | `src/session/todo-tracker.ts:254-348` |
| 中途提醒 | 变更类工具（bash/eval/edit/write/ast_edit）累计 N 次未更新 todo 时发隐藏 nudge，支持 off/capped/backoff | `src/session/todo-tracker.ts:24-40,350-388` |
| 服务通知 | daemon 服务日志经 `OutputNotifier` 批次化（本域非排版主项） | `phase11-r7-04-hooks-automation.md:87-88,197` |

---

## 3. 下游现状（`git show HEAD`）

### 3.1 底部 Todo 面板（`AgentBottomTodoPanel`）

- 类型只有三态：`status: 'pending' | 'in_progress' | 'completed'`，无 `abandoned`、无 `notes`、无阶段；`activeForm` 仅用于 in_progress 文案替换。证据：`AgentBottomTodoPanel.tsx:11-16`。
- 头部统计只有 `doneCount / todos.length`，文案 `agent.todoBottomPanel.summary`「共 N 项任务，已完成 X 项」；无进度条、无 `… n more`。证据：`AgentBottomTodoPanel.tsx:45-46,139-144`、`i18n/messages.zh-CN.ts:5032`。
- 列表为扁平 `todos.map`，逐项复选框/svg 或 spinner；展开/折叠与 pushup/overlay 布局由父组件锁定。证据：`AgentBottomTodoPanel.tsx:48-116`。
- 列表容器使用内联 `listStyle`（`position:absolute;left/right/bottom`）——违反「禁止内联样式」，且样式分散在 `index.css:7966-8144`。证据：`AgentBottomTodoPanel.tsx:48-66`。
- 显示门控：`awaitingReply && 非空 && !awaitingUserAction && 存在未完成`；退场先 `data-leaving` 跑 220ms 再卸载。证据：`bottomTodoVisibility.ts:8-50`、`AgentChatPanel.tsx:1264-1324`。
- 数据来源：优先 live blocks，其次最近 assistant 的 `TodoWrite` 快照（`extractLastTodosFromContent`）。证据：`AgentChatPanel.tsx:1235-1251`、`agentChatSegments.ts:2330-2380`。
- 注意：`extractLastTodosFromContent` 的归一化仅保留 `pending/in_progress/completed`（`agentChatSegments.ts:2330-2350`），因此即使上游/模型给 `abandoned` 也会被丢弃或回落。

### 3.2 计划面（Plan）

- `usePlanSystem`：解析 `# Plan:` 文档、`## To-dos` 复选/步骤、执行态 `TodoWrite` 叠加、计划文件持久化、Build 模型与已执行键。证据：`usePlanSystem.ts:94-539`。
- `ParsedPlan.todos` 只有 `pending | completed` 二态；`overlayPlanTodoStatuses` 把执行态 `in_progress` 折叠为 `pending`（计划面只显示完成/未完成）。证据：`planParser.ts:28-39`、`planTodoOverlay.ts:19-61`。
- `PlanReviewPanel`：标题/概述/文件路径、完整计划折叠、todos 折叠列表（可勾选）、Build 按钮；无章节 TOC、无行级批注、无 Approve/Refine 分叉、无提交中骨架。证据：`PlanReviewPanel.tsx:21-193`。
- 右侧 Plan 面板（`AgentRightSidebarPlanPanel`）：计划文档（`ChatMarkdown`）+ todos 列表 + 新增待办草稿 + Build/已构建 chip；无进度条。证据：`AgentRightSidebar.tsx:163-380`、`index.css:15484-15701`（HEAD）。
- ACP 计划卡（`AgentChatAcpPlanCard`）：只读条目，勾选圈/进行中圆点/完成删除线，复用 todo 视觉语言；无阶段、无进度。证据：`AgentChatAcpPlanCard.tsx:1-99`。
- 团队计划审阅（`TeamPlanReviewPanel`）：预检结论徽章、专家任务卡、反馈输入、拒绝/批准；与 PlanReviewPanel 共用 `ref-plan-review-*` 类。证据：`TeamPlanReviewPanel.tsx:64-192`。
- 计划 todos 样式：`ref-plan-todo`、`is-done`、`is-active`；完成勾选色用 `--void-status-warning`（黄色），与 OMP 的 success（绿）不一致；active 用 accent + 斜体。证据：`index.css:28534-28594`（HEAD）。

### 3.3 子代理/任务状态（`AgentSessionPanel`）

- 生命周期状态：`running | waiting_input | completed | failed | stopped | closed`；状态图标 `IconSync/IconPause/IconCheckCircle/IconCloseSmall/IconStop/IconArchive`；状态文案 i18n。证据：`AgentSessionPanel.tsx:43-80`、`agentSessionTypes.ts:6-12`、`i18n/messages.zh-CN.ts:4552-4557`。
- 头部两行：标题 + 状态图标；次行状态文案 + 只读徽章 + input/output usage + 耗时；运行且有 `completionPercent` 时显示原生 `<progress>` + 百分比。证据：`AgentSessionPanel.tsx:284-383`。
- 任务导航 chips：仅当顶层子任务 >1 时横向展示；每项状态图标 + 标题 + 运行百分比。证据：`AgentSessionPanel.tsx:134-150,385-418`。
- 操作：打开 transcript、wait、resume、close；运行中/等待输入可 wait/close，终态可 resume；`busyAction` 防重复。证据：`AgentSessionPanel.tsx:203-266,338-380`。
- 进度条样式：64×6px，底色 `--void-accent-soft`，进度 `--void-accent`；chip 选中 `--void-accent-soft` + accent 边。证据：`appended.css:42-134`（HEAD）。
- 子代理摘要卡（`SubAgentDigestCard`）只是「父级复述」折叠条，不是实时任务树：标题 + 展开/收起 + `<pre>` 原文。证据：`SubAgentDigestCard.tsx:1-44`。
- 快照已有 `parentAgentId`、`parentToolCallId`、`childAgentIds`、`startedAt/updatedAt`、`usage`、`completionPercent`、`lastError`，足以构建任务树与耗时/统计。证据：`agentSessionTypes.ts:41-82`。

### 3.4 后台任务 / 进度

- `AsyncJobsPanel`：状态文案 running/completed/failed/cancelled；行内类型 + 标题 + 状态 + 开始/结束时间 + `progressText` + `widgetInputs` + 展开/取消；运行中才有取消。证据：`AsyncJobsPanel.tsx:19-30,88-182`。
- `AsyncJobSnapshot` 已有 `startTime/endTime/progressText/widgetInputs/truncated/delivered`，但无统一 `durationMs`/`completionPercent` 字段（由 `progressText`/widget 承载）。证据：`asyncJobTypes.ts:22-48`。
- 进度 widget 已有 meter/value/text 的 CSS（`ref-async-job-widget-meter` 等）。证据：`index.css:41907-42019`（HEAD）。
- `ComposerLoopStatusBar`：composer 上方细条，脉冲成功色点 + `循环运行中 · N/上限轮` + 停止按钮，`stopping` 防重复。证据：`ComposerLoopStatusBar.tsx:30-108`。

### 3.5 通知

- 下游未见 Todo 完成提醒 / 中途 nudge / `todo_reminder` 等价物；`reminder` 命中均为 OneBot/宠物/会话日志等无关模块。证据：本仓库检索结果（`OneBotFeatureFields.tsx`、`dateCwdJournalCore.ts` 等），无 `todo_reminder`。
- 交互门/审批/恢复态的提示已有（`gateResumeCore` 等），非本轮排版主项。证据：`phase11-r6-06-recovery-crash.md:135-143,360-364`。

---

## 4. 排版映射表（OMP → 下游）

> 列含义：层级/顺序/状态色/图标/文案/折叠 → 下游组件与令牌 → 差距 → 搬运设计。

| # | OMP 设计（分析 HEAD） | 下游组件/类/令牌 | 差距 | 搬运设计 |
|---|---|---|---|---|
| M1 | 阶段→任务两层；非空阶段才渲染；active 阶段判定 | `AgentBottomTodoPanel`（扁平）、`usePlanSystem.agentPlanTodos`（扁平） | 完全缺阶段 | 新增 `TodoPhase` 视图模型：从计划阶段或 TodoWrite 分组派生；`activeIndex` 取首个有开放任务的阶段 |
| M2 | 折叠窗口：active + 后续 4 阶段；active 开放任务 ≤5；最近 1 条已完成上下文；`… n more` | `ref-bottom-todo-list-scroll` 全量滚动（无窗口） | 缺折叠/汇总 | 抽 `selectCollapsedTodos` 纯函数；底部面板折叠态用窗口，展开态全量；保留 `isLeaving` 动画 |
| M3 | 四态 `pending/in_progress/completed/abandoned` | `AgentTodoItem` 三态（`:11-16`）、`BottomTodoStatusItem` 三态（`bottomTodoVisibility.ts:8-11`） | 缺 abandoned | 扩为四态；`isClosedTodo` 统一 completed+abandoned；解析 `TodoWrite` 时保留 abandoned |
| M4 | 状态色/图标：completed success 删除线勾；abandoned error 删除线叉；in_progress/matched accent；pending dim | `ref-bottom-todo-*`、`ref-plan-todo*`、`--void-status-warning/success/danger`、`--void-accent`、`--void-fg-3` | 未完成色语义错位（完成用 warning 黄）；缺 abandoned | 建立状态→token 映射：completed=`--void-status-success`、abandoned=`--void-status-danger`、active=`--void-accent`、pending=`--void-fg-3`；图标复用 `IconCheckCircle/IconSync` |
| M5 | 总进度：`closed/total` + progress 条 + spine 整体填色 | 头部纯文本；计划面板 `plan.review.todo` 文本；无底部进度条 | 缺进度条 | 头部右侧加 `<progress>`（`--void-accent-soft` 底 / `--void-accent` 值）+ `closed/total`；参考 `appended.css:42-76` |
| M6 | 阶段编号 `I. 名称`（罗马） | 无 | 缺编号 | `formatPhaseDisplayName`（纯函数，罗马数字 1-6+ 回退阿拉伯） |
| M7 | notes 角标 `+N` | 无 | 缺备注 | `TodoItem.notes?: string[]`；行尾 dim `+N`；不参与匹配/持久化身份 |
| M8 | 运行中子代理描述匹配 pending 任务 → 按 active 点亮（展示 only） | `AgentSessionPanel` 有运行子任务；无匹配 | 缺联动 | `todoMatchesAnyDescription` 纯函数（归一化、最小重叠 6）；数据源 = 顶层 running 子任务 `title`；只改展示 |
| M9 | 完成删除线扫过动画（hold 2 + reveal 12 帧，80ms） | 仅 CSS 静态 `line-through` | 缺动画 | 可选 P3：CSS keyframes/`data-struck` 标记；尊重 `prefers-reduced-motion`（已有先例 `index.css:7959-7964`） |
| M10 | 回合终态未完成提醒 + 中途 nudge | 无 | 缺提醒 | 条件项：纯核（未完成检测/是否等待用户/是否有唤醒源）+ 主进程接线；先做纯函数与测试 |
| M11 | HUD 显隐 dismissed/revealed + 计划完成自动清除 | 已有 `bottomTodoVisibility` 门控与退场 | 缺手动 hide/自动清除 | 复用现有门控，新增「全部 closed 后自动清除」；不引入新持久化（或按计划指纹） |
| M12 | Task 卡头：代理数 + tally + background | `AgentSessionPanel` 头（标题/状态）、`SubAgentDigestCard`（原复述） | 缺聚合摘要/background | 头部次行加 `N running · N done · N failed`；background 徽章 |
| M13 | 子代理行：id/类型徽章/model/thinking/stats/耗时 | `AgentSessionPanel` 状态图标+标题+百分比+usage+elapsed | 缺类型/model/请求/成本/工具数 | 在 chips/头部补充 `subagentType`、model（若有）、`usage`、耗时；数值缺省不占位 |
| M14 | 运行行：stage + 当前工具 + intent/args + >5s warning | `liveOutput/liveThinking` 走 ChatMarkdown，无结构化当前工具行 | 缺当前工具行 | 在头部次行或 chips 下加「当前工具 · intent · 耗时」；耗时>5s 用 `--void-status-warning` |
| M15 | 重试行：`retrying a/m in Xs: err` / `rate-limited` / `auto-retry gave up` | 无 | 缺重试呈现 | 条件项：需确认下游快照是否有 retryState/retryFailure（当前 `AgentSessionSnapshotAgent` 无）；有则加徽章+子行 |
| M16 | 嵌套任务树：深度 8、循环提示、折叠 4、问题优先、finished first | `parentAgentId/childAgentIds` 存在，但 UI 仅顶层 chips | 缺嵌套树 | 由 `parentAgentId`/`childAgentIds` 构建树；深度上限 8、环检测；折叠保留失败优先 + 最快 |
| M17 | 运行 tally/footer：aborted/succeeded/mergeFailed/failed/req/duration | 无 | 缺 tally | 从快照统计 `status/lastError` 与耗时；footer 用 dim 文案，失败/中止用 error/warning |
| M18 | 失败/取消/中止呈现：aborted、abortReason、merge failed、error 行 | `failed/stopped` 状态 + `lastError` | 部分缺「中止原因/合并失败」 | 映射 `stopped→aborted` 文案；`lastError` 结构化展示；无 abortReason 不臆造 |
| M19 | wait/job tiles：状态排序、tone、完成度环、clock、console、task→会话 | `AsyncJobsPanel` 行 + widgetInputs + 取消 | 缺排序/聚合/环/耗时 | `sortJobs` + `waitTitle` 纯函数；行首加状态 tone 点；meter 复用 `ref-async-job-widget-meter` |
| M20 | 进度 HUD：label + 18ch bar + tail | `AsyncJobsPanel` progressText/widget；`ComposerLoopStatusBar` | 缺统一「标签+条+尾」行 | 抽通用 `ProgressLine`（styled-components，用 FontSize/Spacing/Radius + `--void-*`） |
| M21 | Plan review：TOC + 文档 + 批注 + Approve/Refine 分叉 + 模型滑杆 + Save/Cancel + 提交中 | `PlanReviewPanel`（标题/概述/全文档/todos/Build）、`TeamPlanReviewPanel`、`AgentRightSidebarPlanPanel` | 缺 TOC/批注/分叉/提交骨架 | P2：先加章节 TOC + 提交中骨架；批注与分叉需产品确认 |
| M22 | 计划 todos：成员/顺序权威 + 执行态叠加 | `planParser` + `planTodoOverlay` 已实现（二态） | 缺 in_progress/阶段 | 保持「计划为成员源、执行态叠加」；计划面可新增 active 展示（不改成员） |
| M23 | 计划章节切分/删除范围 | 无 | 缺章节模型 | `parsePlanSections`/`sectionDeletionSpan` 纯函数；供 TOC/删除使用 |
| M24 | 通知：job notify 批次、wait 中断 | 无 wait 卡；无 Todo 提醒 | 缺通知面 | 条件项：先接 wait 中断/聚合标题；notify 批次属主进程（R7-04） |

---

## 5. 新可搬运候选（价值/工作量/风险/建议/落点/测试）

> 口径：`L`=纯逻辑；`U`=需 UI；`P`=需平台/主进程数据；价值 P0=正确性/安全、P1=高价值、P2=次要；工作量 S≤1 人日、M=2–4 人日、L≥1 周。**未确认的数据源在 §7 单列**。

| ID | 能力 | 上游证据 | 下游缺口 | 价值 | 工作量 | 风险 | 建议 | 落点 | 测试 |
|---|---|---|---|---|---|---|---|---|---|
| C01 | **Todo 阶段窗口/折叠选择**（`todoWindow`/`activeIndex`/`selectCollapsedTodos`/`isClosedTodo`） | `ui/dock/todo.tsx:88-143`；`src/tools/details/todo.ts:118-183,200-276` | 底部面板全量扁平列表 | 高 | S | 低（纯函数） | **立即** | 新建 `features/yuna/utils/todoWindow.ts`；`AgentBottomTodoPanel` 消费 | 窗口边界（active/后续4/≤5+1/summary）、全 closed 回退、空阶段过滤、active 不被裁 |
| C02 | **子代理↔Todo 匹配点亮**（归一化 + 最小重叠 6，展示只读） | `src/tools/details/todo.ts:55-116` | 无联动 | 中 | S | 低 | **立即** | `utils/todoMatch.ts`；`AgentSessionPanel` 提供 running titles | 精确/子串/大小写/标点归一；短词不过配；不改 todo 状态 |
| C03 | **Todo 四态 + 状态迁移**（abandoned、自动推进 in_progress、completedTransitions） | `src/tools/details/todo.ts:10-11,121-123`；`src/tools/todo.ts:104-140,465-506` | 三态、无 abandoned、无自动推进 | 中 | S | 中（改共享类型需 Sir 同意） | 条件 | `AgentTodoItem`/`BottomTodoStatusItem` 扩四态；解析保留 abandoned | 四态映射、闭集合、自动推进、完成转场 |
| C04 | **子代理任务树构建/排版**（parent→child、depth 8、cycle、finished-first、折叠问题优先） | `ui/tools/task/rows.ts:22-24,131-158,906-969`；`ui/dock/subagents.tsx:79-92`；`agent-hub-model.ts:189-291` | 仅顶层 chips | 高 | M | 中（环/深度/顺序） | **立即** | `utils/subagentTree.ts`（纯构建）+ `AgentSessionPanel` 渲染 | 树结构、环检测、深度截断、排序、折叠保留失败/最快 |
| C05 | **运行 tally / 失败归因**（`runTally`/`resultOutcome`/mergeFailed） | `ui/tools/task/model.ts:160-216`；`ui/tools/task/rows.ts:996-1012` | 无 tally/footer | 中 | S–M | 低 | **立即** | `utils/subagentTally.ts`；头部次行/footer | succeeded/failed/aborted/mergeFailed/requests 计数与排序 |
| C06 | **运行统计与耗时**（tools/requests/context/cost/duration；当前工具 >5s warning） | `ui/tools/task/rows.ts:221-247,774-904`；`ui/dock/subagents.tsx:118-147` | 仅 usage+elapsed | 中 | S（耗时已有）/M（统计） | 低–中（字段缺失） | **立即**（先耗时/当前工具） | `AgentSessionPanel` 头部/子行；`formatElapsedMs` 复用 | 耗时格式、>5s 阈值、缺字段不占位 |
| C07 | **重试/限流文案与入口**（retrying attempt/max + wait；rate-limited；auto-retry gave up） | `ui/tools/task/rows.ts:789-798,853-863` | 无 | 高 | M | 中（数据源未确认） | 条件（待数据） | `AgentSessionPanel` 徽章+子行；主进程补 retryState | 重试中/已放弃/限流三态文案；仅运行中显示 |
| C08 | **计划章节/批注搬运**（`parsePlanSections`/`sectionDeletionSpan`/annotation carry by quote+hash） | `ui/overlays/panels/plan-sections.ts:1-57`；`plan-review-model.ts:394-561,1276-1331` | 无 TOC/批注 | 中 | M–L | 中（编辑器交互） | P2（条件） | `utils/planSections.ts` + `PlanReviewPanel` TOC/批注 | 章节切分/删除范围/批注回放/内容哈希失配 |
| C09 | **Job/async 状态排序 + 聚合标题**（`sortJobs`/`waitTitle`/状态 tone） | `ui/tools/wait.tsx:48-109,207-227` | 行按到达顺序、无聚合标题 | 中 | S | 低（纯函数） | **立即** | `utils/asyncJobStatus.ts`；`AsyncJobsPanel` 头部/排序 | 排序、聚合标题、三色 tone、空/全终态 |
| C10 | **通用进度行**（label + bar + tail） | `ui/dock/progress.tsx:137-185` | 分散的 progressText/meter | 中低 | S | 低 | tweak（随批） | `components/common/ProgressLine`（styled-components） | 有/无 bar、确定/不确定、tail 截断 |
| C11 | **Todo 提醒纯核**（未完成检测/等待用户/唤醒源/计数） | `src/session/todo-tracker.ts:254-388` | 无 | 高 | M–L | 中（行为/产品） | 条件（产品拍板） | 主进程 hooks/reminder；纯核先行 | 未完成列表、等待输入跳过、背景唤醒跳过、次数上限 |
| C12 | **阶段编号/备注角标**（罗马数字、`+N`） | `src/tools/details/todo.ts:28-33,301-303`；`ui/dock/todo.tsx:172-174` | 无 | 低 | S | 低 | tweak（随批） | `utils/todoDisplay.ts`；底部/计划面板 | 1/4/9/多阶段；notes 计数；超长回退 |

**候选统计**：12 项；建议立即 **6 项**（C01、C02、C04、C05、C06、C09）；tweak 随批 2 项（C10、C12）；条件/待决 4 项（C03、C07、C08、C11）。

---

## 6. 主题/组件落点

### 6.1 主题令牌（强制）

- 颜色只用 `--void-*`：状态用 `--void-status-success` / `--void-status-danger` / `--void-status-warning`；强调 `--void-accent` / `--void-accent-soft`；文字 `--void-fg-0..3`；背景 `--void-bg-0..2`；边 `--void-border` / `--void-border-soft`；滚动条 `--void-scrollbar-thumb*`。证据：`styles/index.css:103-107,174-178`（HEAD）、`styles/tokens.css`。
- `src/renderer` 下样式强制走 `src/renderer/src/styles/Color.ts` / `FontSize.ts` / `FontWeight.ts`；yuna 下优先共享类与 `--void-*` 令牌。证据：`AGENTS.md`「样式」「yuna 主题一致性」。
- 现有不一致需登记：`ref-plan-todo.is-done` 用 `--void-status-warning`（`index.css:28549-28551` HEAD），与 OMP completed=success 冲突；`ref-bottom-todo-item.is-done` 用 accent（`index.css:8102-8104` HEAD）。建议统一为 success，但**改共享类需 Sir 同意**（§7）。

### 6.2 组件/类复用

| 用途 | 复用/新增 | 说明 |
|---|---|---|
| 底部 Todo | 复用 `ref-bottom-todo-*`（`index.css:7966-8144` HEAD）；新增 `data-phase` / `data-status` 不新增色值 | 保持 pushup/overlay 与退场动画 |
| 计划 todos | 复用 `ref-plan-todo` / `ref-agent-plan-doc-*`（`index.css:15484-15701,28534-28594` HEAD） | 计划面与对话面统一勾选/删除线 |
| 子代理 chips | 复用 `ref-agent-session-agent-row*`（`appended.css:78-134` HEAD） | 补状态 tone/百分比/progress |
| 进度条 | 复用 `progress` + `--void-accent-soft/--void-accent`（`appended.css:42-76` HEAD） | 统一 6px/圆角；或抽 `ProgressLine` |
| 图标 | 复用 `components/common/icons`：`IconCheckCircle/IconSync/IconPause/IconStop/IconCloseSmall/IconArchive` | 与生命周期状态一一对应 |
| 状态行 | 复用 `ComposerLoopStatusBar` 的 Bar/PulseDot/StopButton 范式 | 新增条不另造外观 |
| 模态 | 计划审阅/批注沿用 `ThemeModal` 范式；禁止 antd 默认裸用 | 挂载到当前窗口容器 `containerId` |

### 6.3 字号/字重/间距

- 卡片标题 14px/600、列表行标题 13px/600、描述 12px/`--void-fg-3`、行内标签 12px/`--void-fg-2`、区块间距 12px、字段行 6px（AGENTS yuna 规范）。
- 现状参考：底部 todo 头 12px/500、行 12.5px（`index.css:7976-7977,8077` HEAD）；计划头 12px/700 大写（`index.css:15621-15627` HEAD）；子代理 chip 12px（`appended.css:119-122` HEAD）。新增样式须取 FontSize/FontWeight 或既有共享类值。

### 6.4 禁止项

- 禁止内联样式（`AgentBottomTodoPanel.tsx:48-51,62-66` 的 `listStyle` 应改为 `data-mode` CSS）。
- 禁止硬编码色值/字号/字重；禁止用其他模块私有主题对象（如 `codeCliTheme`）顶替 `--void-*`。
- 禁止 mock/占位；新增渲染需接真实 `TodoWrite`/计划/子代理快照。

---

## 7. 风险与待决

### 7.1 未确认（本轮静态只读，需实现前核对）

1. **下游是否存在子代理 retryState / retryFailure 数据**：`AgentSessionSnapshotAgent`（`agentSessionTypes.ts:41-82`）无该字段，C07 需先确认主进程是否已有重试快照；无则需新增数据面（主进程）。
2. **`aborted`（中止）与 `mergeFailed`（合并失败）在下游快照的判定**：目前只有 `failed/stopped` 与 `lastError`（`AgentSessionPanel.tsx:43-59`），OMP 的 aborted/merge failed 语义无直接对应；需确认映射口径。
3. **计划阶段**：下游计划 todos 是扁平（`planParser.ts:28-39`），C01 的「阶段」来自计划章节还是 `TodoWrite` 分组需产品拍板；若计划无阶段，需新增分组约定（如 `## To-dos/<phase>`）。
4. **Todo 提醒是否属于本轮范围**：C11 涉及模型续跑与计费，需与 P0-09/P0-05 及 R7-04 的自动重试计数分离（`phase11-r7-04-hooks-automation.md:228-230`）。
5. **共享类型/共享类改动授权**：`AgentTodoItem`、`BottomTodoStatusItem` 与 `ref-plan-todo`/`ref-bottom-todo-*` 是否可改，需 Sir 明确（规则要求涉及多处复用需询问）。
6. **计划批注的持久化位置**：OMP 用 `PlanReviewAnnotationState`（`plan-review-overlay.ts:1-19`）；下游是否复用计划文件旁车或线程存储，未确认。
7. **notification 面**：下游无 `todo_reminder`；wait 中断/聚合标题可先做，but 通知通道（主进程）未核对。
8. **`abandoned` 是否需要在计划面也呈现**：计划面目前二态（`planParser.ts:31`），是否引入「放弃」需产品决定。

### 7.2 主要风险

1. **状态语义错位**：现有完成色用 warning（`index.css:28549-28551` HEAD）、底部用 accent（`index.css:8102-8104` HEAD），直接改可能影响现有视觉与明暗主题；需统一并回归两套主题。
2. **共享组件回流**：`AgentBottomTodoPanel` 被 `AgentChatPanel` 多处装配（`AgentChatPanel.tsx:3559-3566`），改折叠/窗口需保证 `isLeaving`、pushup/overlay、贴底锁定不回归。
3. **数据面不足**：任务树/统计/重试若只有 UI 无真实数据，会退化为 mock（违反规则）；必须先确认快照字段或新增主进程数据。
4. **性能**：任务树递归与 Todo 匹配在流式高频更新下可能重复计算；纯函数需缓存（参考 `normalizedTodoCache`，`src/tools/details/todo.ts:61-76`）并避免每帧重建。
5. **yuna 主题一致性**：新增样式若自造外观会违反 AGENTS；必须复用共享类与 `--void-*`。
6. **计划面交互回归**：`PlanReviewPanel` 的 Build、todos 勾选、`planReviewIsBuilt` 与持久化链路较紧（`usePlanSystem.ts:305-379`），加 TOC/批注不得绕过既有保存。

---

## 8. 结论

- **上游排版精华**：阶段化 Todo（active 窗口 + 折叠摘要 + 四态 + 子代理匹配 + 备注/编号/进度条/完成动画）、子代理任务树（嵌套 + tally + 当前工具 + 重试/限流）、计划审阅（TOC + 批注 + Approve/Refine + 提交骨架）、wait/job 聚合（排序 + tile + 聚合标题）。
- **下游主干已具备**：底部 Todo（三态扁平 + 显隐门控 + 退场动画）、计划面（解析/叠加/持久化/Build）、子代理抽屉（状态/耗时/用量/完成度/操作）、后台任务面板（状态/进度/取消）、循环状态条。
- **差距集中在「阶段/树/统计/进度/批注」**，且多为可纯函数化的排版逻辑，搬运风险总体低。
- **建议立即 6 项**：C01 阶段窗口、C02 子代理匹配、C04 任务树、C05 tally、C06 运行统计/耗时、C09 job 排序与聚合标题；这 6 项均能在不改变主进程协议的前提下，用现有 `TodoWrite`/计划/子代理快照数据落地，并补齐单测。
- 条件/待决项（C03/C07/C08/C11）与所有「未确认」必须先与 Sir 确认数据源、产品口径与共享类型授权后再编码。

---

## 9. 证据索引（本轮引用）

| 域 | 文件:行号 |
|---|---|
| Todo HUD | `packages/coding-agent/src/ui/dock/todo.tsx:33-258`；`src/ui/styles/dock/todo.ts:28-146`；`src/tools/details/todo.ts:10-45,55-116,118-183,200-276,301-315` |
| Todo 工具 | `src/tools/todo.ts:104-140,154-254,465-506,690-749`；`src/ui/tools/todo.tsx:57-62,94-117,144-197` |
| Task/子代理 | `src/ui/tools/task.tsx:241-436`；`src/ui/tools/task/model.ts:21-24,93-216`；`src/ui/tools/task/rows.ts:22-24,131-158,173-187,221-274,608-750,774-904,906-1012`；`src/ui/dock/subagents.tsx:42-92,118-201`；`src/ui/styles/tools/task.ts:1-90` |
| wait/job/进度 | `src/ui/tools/wait.tsx:48-109,191-227`；`src/ui/tools/jobs/widget.tsx:50-82,497-568`；`src/ui/dock/progress.tsx:137-185` |
| 计划审阅 | `src/ui/overlays/panels/plan-review.tsx:26-171,263-340`；`plan-review-model.ts:93-118,394-561,1276-1331`；`plan-sections.ts:1-57`；`plan-review-overlay.ts:1-19`；`src/plan-mode/state.ts:1-6` |
| 提醒/矩阵 | `src/session/todo-tracker.ts:24-40,254-388`；`docs/omp1期/evidence/phase11-r7-04-hooks-automation.md:87-88,197,228-230` |
| 下游 Todo | `features/yuna/components/panel/AgentBottomTodoPanel.tsx:11-16,45-161`；`utils/bottomTodoVisibility.ts:8-50`；`components/panel/AgentChatPanel.tsx:1235-1251,1264-1324,3559-3566`；`utils/agentChatSegments.ts:2330-2380` |
| 下游计划 | `hooks/usePlanSystem.ts:94-539`；`utils/planParser.ts:28-39,167-257`；`utils/planTodoOverlay.ts:19-61`；`components/panel/PlanReviewPanel.tsx:21-193`；`components/sidebar/AgentRightSidebar.tsx:163-380`；`components/panel/AgentChatAcpPlanCard.tsx:76-99`；`components/panel/TeamPlanReviewPanel.tsx:64-192` |
| 下游子代理 | `components/panel/AgentSessionPanel.tsx:43-80,134-150,203-266,284-418`；`components/panel/SubAgentDigestCard.tsx:1-44`；`types/agentSessionTypes.ts:6-12,41-82` |
| 下游后台任务 | `components/asyncJobs/AsyncJobsPanel.tsx:19-30,88-182`；`types/asyncJobTypes.ts:1-48`；`components/panel/ComposerLoopStatusBar.tsx:30-108` |
| 下游样式 | `features/yuna/styles/index.css:103-107,174-178,7959-8144,15484-15701,28534-28594,35080-35097,41907-42019`（HEAD）；`features/yuna/styles/appended.css:42-134`（HEAD） |
| 下游 i18n | `features/yuna/i18n/messages.zh-CN.ts:4552-4557,4583-4584,5031-5032,5113-5115` |

---

*证据边界：本轮仅静态只读比对上游分析 HEAD `2c974c4c`（交付目标 v19.4.0）与下游 `git show HEAD`；未运行构建/测试/安装，未修改业务代码或上游仓库。下游工作区存在其他会话改动，本文件不触碰。*
