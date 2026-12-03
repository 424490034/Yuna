# 第十一轮 R8-11：排版/UI 搬运总映射、去重排序与波次建议（收口）

> 角色：第十一轮 OMP 同步第八轮（R8）收口代理 R8-11。
> 上游只读：`D:\code\oh-my-pi`（v19.2.1 → 交付目标 **v19.4.0**；v19.4.1 未发版，禁用）。
> 下游：`D:\code\me\yuan-platform`（分支 `vite`，工作区含未提交改动；源码口径 `git show HEAD:`）。
> 性质：**只写本文档**；未改业务代码、未提交、未改上游、未安装/构建/跑测试。
> 输入：`evidence/phase11-r8-01..10-*.md`、`66`、`67`（§5/§9/§10）、`68`、`phase11-r6-05-error-taxonomy.md`、`phase11-r5-08-agent-loop.md`。
> 日期：2026-12-03。

---

## 1. 结论摘要

1. **总映射 164 项**：r8-01 工具结果 26、r8-02 会话/Markdown 20、r8-03 计划/待办 24、r8-04 审批/错误/通知 22、r8-05 设置 16、r8-06 MCP/浏览器/市场 14、r8-07 会话/fork/压缩 18、r8-08 状态/主题/键位 24。**r8-09（packages）与 r8-10（crates）为功能/逻辑再扫描，无排版映射项，只贡献候选，故不计入 164**。
2. **新候选 114 项**（r8-01 11 + r8-02 12 + r8-03 12 + r8-04 8 + r8-05 12 + r8-06 10 + r8-07 10 + r8-08 9 + r8-09 13 + r8-10 17）。**剔除与 68（R7）重复 3 项**（r8-06 A3=68 R7-06 C-04；r8-07 N4=68 R7-05 C03/R7-09 C-02；r8-08 N5=68 R7-09 C-01/02/03/04），**去重后 111 项**。另标注「已并入 66 P0/P1 主链」3 项（r8-04 C1、r8-07 N7、r8-01 N1/N4 的协议侧）不再单列为新功能。
3. **建议立即 46 项**（各轨自评「立即」汇总）；本收口按价值/风险/依赖排出 **Top 20 立即项**（§5）。
4. **主题硬约束成立**：所有新增 UI 只落 `features/yuna/**` + `styles/index.css`，只用 `--void-*` 与共享类；TS 侧颜色/字号/字重/间距/圆角走 `Color.ts`/`FontSize.ts`/`FontWeight.ts`/`Spacing.ts`/`Radius.ts`；禁内联、禁硬编码。**已发现 6 类令牌问题**（§4），须在对应 PR 内一并收敛，不得新增漂移。
5. **波次建议**：W0（worker 19.4.0 + Rust 工具链 + 夹具）为全部前置；纯前端/纯逻辑进 W1；需主进程补字段/事件/依赖的后端耦合项进 W2（条件）；19.4.1-only 与产品待决项进 W3（挂起）。PR 结构沿用 **67 §9/§10 的 16 PR（PR-00..PR-15）+ PR-16**。
6. **最大风险**：① 多轨共改 `index.css`/`theme-dark.css`/`AgentChatPanel`/`ChatMarkdown`/i18n；② 数据面不足会把排版做成孤儿/mock（bash 耗时、审批 segments、错误 kind、fork 基线、会话 status、retryState、MCP OAuth URL、a11y axe、插件 features）；③ 明暗双主题与字间距验收必须在独立 worktree 实机核对。

---

## 2. 总映射表（164 项）

> 列：ID | 领域 | OMP 设计要点（结构/顺序/密度/文案/截断） | 下游组件/共享类/令牌 | 差距 | 搬运设计 | 价值 | 工作量 | 波次 | 证据。
> 价值 P0/P1/P2/P3；工作量 S≤1 人日 / M 2–4 / L≥1 周；波次 W1=W0 后纯前端/逻辑、W2=需后端补字段/事件、W3=延后/待决、19.4.1=未发版挂起。

### 2.1 工具结果渲染（r8-01，26 项）

| ID | 领域 | OMP 设计要点 | 下游组件/类/令牌 | 差距 | 搬运设计 | 价值 | 工作量 | 波次 | 证据 |
|---|---|---|---|---|---|---|---|---|---|
| L01 | 工具结果 | 卡片外壳：状态字形+标题+目标+meta·badges·note·exit；card/inline 两形态 | `AgentToolCard`、`.ref-tool-card`、`--void-accent/--void-danger` | 状态仅 ✓/✗/spinner，无 warning/cancelled/timed-out tone | 引入 `pending/running/done/error/warning/cancelled`，左边框走 `--void-*` | P1 | S | W1 | r8-01§4-M1 |
| L02 | 工具结果 | head 字段顺序固定（title/target/lang/command/meta/badges/note/exit） | `summarizeArgs`+label | 无独立 meta/badges/note/exit 槽 | `AgentToolCard` 增 `meta[]/badges[]/note` 渲染槽 | P1 | S | W1 | r8-01§4-M2 |
| L03 | 工具结果 | 错误态：meta 追加「— 首行」，多行才展开全文 | `ref-tool-card-error-preview` | 首行预算 2000 字符，非 120 | 统一首行 gist ≤120，全文置展开区 | P2 | S | W1 | r8-01§4-M3 |
| L04 | 工具结果 | bash 命令行 dim `cd…&&ENV=…`+高亮 | 无专用 bash 卡 | 无 cd/env 前缀、无高亮 | 新 `AgentBashCard`，命令走 `--void-font-mono`+高亮 | P1 | M | W1 | r8-01§4-M4 |
| L05 | 工具结果 | bash 输出尾部 10 行、展开全文、截断方括号 | `AgentToolCard` result pre | 无尾部行数语义 | result 区按「尾部 10 行/全文」折叠 | P2 | S | W1 | r8-01§4-M5 |
| L06 | 工具结果 | foot 状态词 + `exit N` | 无 | 全缺 | 新增 foot 行 `Done/Failed/Cancelled/Timed out`+exit 徽标 | P1 | S | W2* | r8-01§4-M6 |
| L07 | 工具结果 | 耗时：live clock；完成 `elapsed/timeout`；clamped | 无（事件无 duration） | 全缺 | 主进程 `tool_result.durationMs`，无则渲染层估算 | P1 | S | W2 | r8-01§4-M7 |
| L08 | 工具结果 | 截断/artifact/最小化/job/service facts | 无 | 全缺 | 统一 foot facts（artifact 链接/minimized/job/service/PID） | P1 | S | W2 | r8-01§4-M8 |
| L09 | 工具结果 | read 编号代码：连续 start，跳号 lineNumbers(含 null) | `AgentResultCard kind='read'` | 缺跳号空槽/起始行 | `ActivityResultLine` 增 `lineNo:null` 渲染空槽 | P2 | S | W1 | r8-01§4-M9 |
| L10 | 工具结果 | read markdown/图片（含尺寸） | `AgentMediaAttachments`/`ChatMarkdown` | markdown read 无专用单元 | read 结果按 contentType 分流 Markdown 单元 | P2 | S | W1 | r8-01§4-M10 |
| L11 | 工具结果 | read 警告：resolved path/首行超限/截断 | 无 | 缺 | 头部/尾部用 `ref-tool-card-note` 追加 warning 行 | P2 | S | W2 | r8-01§4-M11 |
| L12 | 工具结果 | grep 头：pattern+in scope+N matches·M files+truncated | `AgentToolCard` 摘要 | 无计数/作用域/徽标 | grep 专用 head | P1 | S | W1 | r8-01§4-M12 |
| L13 | 工具结果 | grep 按文件分组：文件行+`*N│`匹配+` N│`上下文+语言高亮 | `AgentResultCard kind='search'`（平铺） | 无分组/上下文/高亮 | 新 `AgentGrepCard`（文件分组→行） | P1 | M | W2 | r8-01§4-M13 |
| L14 | 工具结果 | grep 折叠：2 文件/12 行；`… N more matches` | `AgentResultCard` 200px | 阈值不同、无文件级折叠 | 文件级折叠+行级 12 行 | P2 | S | W1 | r8-01§4-M14 |
| L15 | 工具结果 | glob ≤6 路径行否则芯片；折叠 8 | `AgentResultCard kind='dir'` | 无阈值/芯片 | 列表阈值 6+折叠 8+`ref-tool-card-chip` | P2 | S | W1 | r8-01§4-M15 |
| L16 | 工具结果 | glob 截断/超时/缺失 notes | 无 | 缺 | 统一 notes 行（warning 色） | P3 | S | W2 | r8-01§4-M16 |
| L17 | 工具结果 | write 行号源码+`N lines`+executable 徽标 | `AgentResultCard kind='read'` 可复用 | 无专用卡/徽标 | write 复用 read 单元+head 增徽标 | P2 | S | W1 | r8-01§4-M17 |
| L18 | 工具结果 | write 图元 fence（svg/mermaid/3D，折叠 26） | 无 | 缺 | 扩展名→图元节点+26 行折叠 | P2 | M | W2(条件) | r8-01§4-M18 |
| L19 | 工具结果 | edit 单文件：`+a −r`、折叠 8 hunks/40 行、余量文案 | `AgentEditCard`/`AgentDiffCard` | 无 hunk/行阈值 | 统一 hunk/行阈值+余量文案 | P1 | M | W1 | r8-01§4-M19 |
| L20 | 工具结果 | edit 多文件：每文件分节+`N more files pending…` | 多个 `AgentEditCard` | 无聚合/分节/pending | 新 `AgentEditGroupCard` | P1 | M | W2 | r8-01§4-M20 |
| L21 | 工具结果 | 删除/移动单行 `Delete path`/`Move path→new` | 无 | 缺 | op=delete/rename 走 inline 行 | P2 | S | W1 | r8-01§4-M21 |
| L22 | 工具结果 | 诊断：严重度排序、5 行+`+N more`、head 徽标 | 无 | 全缺 | 新 `DiagnosticsSection`（read/write/edit 共用） | P1 | M | W2 | r8-01§4-M22 |
| L23 | 工具结果 | diff 行号槽/上下文高亮/逐词 inverse/`…`/wrap | `AgentDiffCard`（整行色） | 缺逐词与上下文高亮 | 增 `wordRuns`+context 语言高亮，色走 `--void-git-added/deleted` | P1 | M | W1 | r8-01§4-M23 |
| L24 | 工具结果 | find：score 条/段落/passages/τ/tokens/$/elapsed | `AgentToolCard` 通用 | 全缺 | 新 `AgentFindCard`，`details` 透传 | P2 | M | W2 | r8-01§4-M24 |
| L25 | 工具结果 | web_search：provider·sources、model badge、sources 列表、usage | `AgentToolCard` 通用 | 全缺 | 新 `AgentWebSearchCard`，来源可点 | P2 | M | W2 | r8-01§4-M25 |
| L26 | 工具结果 | 通用 fallback：args 摘要 160+原始输出/`(no output)` | `AgentToolCard` | 摘要长度/空态文案略异 | 摘要对齐 160，空输出本地化 | P3 | S | W1 | r8-01§4-M26 |

\* L06 状态词可前端先做，exit 数字依赖 tool_result 已有字段；标 W2 是因与 L07/L08 foot facts 同批。

### 2.2 会话/消息/Markdown（r8-02，20 项）

| ID | 领域 | OMP 设计要点 | 下游组件/类/令牌 | 差距 | 搬运设计 | 价值 | 工作量 | 波次 | 证据 |
|---|---|---|---|---|---|---|---|---|---|
| L27 | 会话 | 角色布局：user 气泡/assistant col/notice 状态行/summary 分割线 | `ref-msg-slot`、`UserMessageBubble`、`AssistantMessageBody`、`.ref-md-root` | notice/summary 无统一语义角色 | 保留 split+sticky；notice/summary 归并现有卡并补 `role/aria` | P2 | M | W1 | r8-02§4-1 |
| L28 | 会话 | user：图片→Markdown→徽标→工具行 | `UserMessageRich`、`TurnActionsBar` | 图片 chip、无 steered/reaction、copy/edit 在气泡外 | 保 chip+外置工具条；Copy/Edit 可悬浮进气泡 | P3 | S | W3 | r8-02§4-2 |
| L29 | 会话 | assistant 块顺序 text→thinking→image→error→marker→usage | `ChatMarkdown` 段顺序+`ref-msg-actions-row` | 无 served-model/cache-miss marker、无内嵌 usage | 保顺序；usage 由 `AgentChatUsageBar` 承担，不搬 marker | P3 | S | W3 | r8-02§4-3 |
| L30 | 会话 | thinking 折叠：live`Thinking…`+计时+tok/s，done`Thought for 12s` | `ComposerThoughtBlock` 三态 | 无 starburst、无 tok/s、无 hide | 保三态；补 tok/s（见 L32）；不搬 hide | P2 | S | W2 | r8-02§4-4 |
| L31 | 会话 | thinking 增量 fold+注释噪声+8192 退化 | `ComposerThoughtBlock` 全量 ReactMarkdown | 无增量 fold、无噪声剔除 | 抽 `thinkingDisplayCore` 纯函数接组件 | P1 | S | W1 | r8-02§4-5 |
| L32 | 会话 | 表格收窄 MAX_WORD=30+box grid+生长单元格 | `.ref-md-root table`（仅 width/overflow） | 无横向滚动容器、无生长单元格 | `table` 包 `ref-md-table-scroll`+列宽上限+流式末行 hold | P1 | S-M | W1 | r8-02§4-6 |
| L33 | 会话 | 代码块 codeFrame 发丝线+语言标签、literal 复制 | `.ref-md-root pre`+Shiki | 无语言标签/复制按钮 | pre 增语言头+Copy（复用 base CodeBlock） | P1 | S | W1 | r8-02§4-7 |
| L34 | 会话 | 列表/引用/标题/hr 上限 80/display math | `.ref-md-root ul/ol/h1-3/blockquote/hr` | 无 display math/latex | 保 CSS；不搬 math | P3 | S | W3 | r8-02§4-8 |
| L35 | 会话 | 链接 OSC8、`linkUrls` 后缀、相对/扩展协议 | `MarkdownAnchor` 外开 | 无` (href)`后缀、扩展协议不适用 | 保外开；href 后缀低价值暂不排期 | P3 | S | W3 | r8-02§4-9 |
| L36 | 会话 | 图片/媒体 100 列/20 行/视口 60% | `MediaAttachmentView` thumb 208×140 | 无视口自适应上限 | 加视口 60% 高度上限+thumb 常量 | P2 | S | W1 | r8-02§4-10 |
| L37 | 会话 | 流式：稳定头+投机收尾+表格 hold+代码围栏稳定 | `markdownBlockCache`+`TypewriterMd` | 无投机收尾/表格 hold | 新 `markdownStreamCore` 纯函数 | P2 | M | W2 | r8-02§4-11 |
| L38 | 会话 | 流式节流 rAF/追加/思考 tick | `streamingStore` rAF 合并 | 已对齐 | 无动作（对比参考） | — | — | — | r8-02§4-12 |
| L39 | 会话 | 错误卡：状态码 chip+Retry/Copy error/Switch model+8 行+abort+recovered | `AgentErrorBubble`+失败行 | 无 Copy error/Switch model/recovered、状态码未成 chip | 补 Copy error+recovered+状态码 chip（见 r8-04） | P1 | M | W2 | r8-02§4-13 |
| L40 | 会话 | 复制/折叠：copy answer/error、user copy/edit、framed/synthetic | `TurnActionsBar`、`SubAgentDigestCard` | 代码块无复制 | 补代码复制（同 L33） | P1 | S | W1 | r8-02§4-14 |
| L41 | 会话 | 截断：error 8 行；user 不截断；synthetic 单行 | user clamp 3 行；error 8 行 | user 截断更激进（有意） | 保持 3 行；阈值提常量 | P3 | S | W3 | r8-02§4-15 |
| L42 | 会话 | 通知：Notice/StatusBlock/MessageNotice/TangentResult | system event 标签、`StatusToastHost`、async job 卡 | 无统一 StatusBlock；`/tan` 无对应行 | 可选：后台任务完成行（已有 async job 卡） | P2 | M | W3 | r8-02§4-16 |
| L43 | 会话 | 摘要分割线 SummaryDivider | `CompactionDividerCard`/`CompactionNoticeCard` | 视觉一致性未核对 | 保持；明暗双主题实机核对 | P2 | S | W1 | r8-02§4-17 |
| L44 | 会话 | 空 prompt 不绘制 | hero 空态 `.ref-center--empty-agent` | 已有 hero | 无动作 | — | — | — | r8-02§4-18 |
| L45 | 会话 | 图片尺寸上限 100 列/20 行/视口 60% | thumb 208×140 | 无随视口变化 | 与 L36 合并 | P2 | S | W1 | r8-02§4-19 |
| L46 | 会话 | 流式未闭合围栏稳定前缀 | `AgentStreamingFenceCard` 骨架 | 无增量稳定 | 见 L37（代码围栏稳定） | P2 | M | W2 | r8-02§4-20 |

### 2.3 计划/待办/任务/进度（r8-03，24 项）

| ID | 领域 | OMP 设计要点 | 下游组件/类/令牌 | 差距 | 搬运设计 | 价值 | 工作量 | 波次 | 证据 |
|---|---|---|---|---|---|---|---|---|---|
| L47 | 计划 | 阶段→任务两层；非空阶段才渲染；active 判定 | `AgentBottomTodoPanel`（扁平）、`usePlanSystem` | 完全缺阶段 | 新增 `TodoPhase` 视图模型+`activeIndex` | P1 | M | W1 | r8-03§4-M1 |
| L48 | 计划 | 折叠窗口：active+后续 4 阶段；≤5 开放+最近 1 完成；`… n more` | `ref-bottom-todo-list-scroll` 全量 | 缺折叠/汇总 | 抽 `selectCollapsedTodos` 纯函数 | P1 | S | W1 | r8-03§4-M2 |
| L49 | 计划 | 四态 pending/in_progress/completed/abandoned | `AgentTodoItem`/`BottomTodoStatusItem` 三态 | 缺 abandoned | 扩四态；`TodoWrite` 保留 abandoned | P2 | S | W2 | r8-03§4-M3 |
| L50 | 计划 | 状态色：completed success/abandoned error/in_progress accent/pending dim | `ref-bottom-todo-*`、`--void-status-*` | 完成用 warning 黄（语义错位） | 状态→token 映射（success/danger/accent/fg-3） | P1 | S | W1 | r8-03§4-M4 |
| L51 | 计划 | 总进度 `closed/total`+progress 条+spine 填色 | 头部纯文本 | 缺进度条 | 头部加 `<progress>`+closed/total | P2 | S | W1 | r8-03§4-M5 |
| L52 | 计划 | 阶段编号 `I. 名称`（罗马） | 无 | 缺编号 | `formatPhaseDisplayName` 纯函数 | P3 | S | W1 | r8-03§4-M6 |
| L53 | 计划 | notes 角标 `+N` | 无 | 缺备注 | `TodoItem.notes?`+行尾 dim `+N` | P3 | S | W2 | r8-03§4-M7 |
| L54 | 计划 | 子代理描述匹配 pending→按 active 点亮 | `AgentSessionPanel` 无匹配 | 缺联动 | `todoMatchesAnyDescription` 纯函数（展示 only） | P2 | S | W1 | r8-03§4-M8 |
| L55 | 计划 | 完成删除线扫过动画（80ms，尊重 reduced-motion） | 静态 line-through | 缺动画 | 可选 P3：CSS keyframes/`data-struck` | P3 | S | W3 | r8-03§4-M9 |
| L56 | 计划 | 回合终态未完成提醒+中途 nudge | 无 | 缺提醒 | 条件项：纯核+主进程接线 | P1 | M-L | W2(条件) | r8-03§4-M10 |
| L57 | 计划 | HUD 显隐 dismissed/revealed+完成自动清除 | `bottomTodoVisibility` 门控 | 缺手动 hide/自动清除 | 复用门控+全 closed 自动清除 | P3 | S | W2 | r8-03§4-M11 |
| L58 | 计划 | Task 卡头：代理数+tally+background | `AgentSessionPanel` 头/`SubAgentDigestCard` | 缺聚合摘要/background | 次行加 `N running·N done·N failed`+badge | P2 | S | W1 | r8-03§4-M12 |
| L59 | 计划 | 子代理行 id/类型/model/thinking/stats/耗时 | `AgentSessionPanel` | 缺类型/model/请求/成本/工具数 | chips/头部补字段，缺省不占位 | P2 | M | W2 | r8-03§4-M13 |
| L60 | 计划 | 运行行：stage+当前工具+intent/args+>5s warning | liveOutput/liveThinking 走 ChatMarkdown | 缺当前工具行 | 次行/chips 下加当前工具+耗时>5s warning | P2 | S | W2 | r8-03§4-M14 |
| L61 | 计划 | 重试行 `retrying a/m`/rate-limited/gave up | 无 | 缺 | 条件项（需 retryState 数据） | P1 | M | W2(条件) | r8-03§4-M15 |
| L62 | 计划 | 嵌套任务树 depth 8/环检测/折叠 4/问题优先 | `parentAgentId/childAgentIds` 仅顶层 chips | 缺嵌套树 | `subagentTree` 纯构建+渲染 | P1 | M | W1 | r8-03§4-M16 |
| L63 | 计划 | 运行 tally/footer（aborted/succeeded/mergeFailed/failed/req/duration） | 无 | 缺 tally | 从快照统计，footer dim 文案 | P2 | S-M | W1 | r8-03§4-M17 |
| L64 | 计划 | 失败/取消/中止：aborted/abortReason/merge failed/error | `failed/stopped`+`lastError` | 部分缺中止原因/合并失败 | 映射 stopped→aborted 文案，无原因不臆造 | P2 | S | W2 | r8-03§4-M18 |
| L65 | 计划 | wait/job tiles：状态排序/tone/完成度环/clock/会话 | `AsyncJobsPanel`+widgetInputs | 缺排序/聚合/环/耗时 | `sortJobs`+`waitTitle` 纯函数+状态 tone 点 | P2 | S | W1 | r8-03§4-M19 |
| L66 | 计划 | 进度 HUD：label+18ch bar+tail | progressText/widget+循环条 | 缺统一行 | 抽通用 `ProgressLine`（styled-components） | P2 | S | W3 | r8-03§4-M20 |
| L67 | 计划 | Plan review：TOC+文档+批注+Approve/Refine+提交中 | `PlanReviewPanel`/`TeamPlanReviewPanel` | 缺 TOC/批注/分叉/提交骨架 | P2：先加 TOC+提交骨架，批注待产品 | P2 | M-L | W3 | r8-03§4-M21 |
| L68 | 计划 | 计划 todos：成员/顺序权威+执行态叠加 | `planParser`+`planTodoOverlay`（二态） | 缺 in_progress/阶段 | 保持成员源+执行态叠加，计划面可显 active | P3 | S | W2 | r8-03§4-M22 |
| L69 | 计划 | 章节切分/删除范围 | 无 | 缺章节模型 | `parsePlanSections`/`sectionDeletionSpan` 纯函数 | P3 | S | W3 | r8-03§4-M23 |
| L70 | 计划 | 通知：job notify 批次+wait 中断 | 无 wait 卡/无 Todo 提醒 | 缺通知面 | 条件项：先接 wait 中断/聚合标题 | P2 | M | W2(条件) | r8-03§4-M24 |

### 2.4 审批/权限/错误/通知（r8-04，22 项）

| ID | 领域 | OMP 设计要点 | 下游组件/类/令牌 | 差距 | 搬运设计 | 价值 | 工作量 | 波次 | 证据 |
|---|---|---|---|---|---|---|---|---|---|
| L71 | 审批 | 骨架：标题→明细(≤8 行滚动)→选项→分隔线→动作行 | `ToolApprovalCard`、`.ref-tool-approval-inline*` | 按像素滚动非行数；无分隔线；标题固定 | 正文改行数上限+溢出提示；补分隔线；标题改调用首行 | P1 | S | W1 | r8-04§4.1-M1 |
| L72 | 审批 | 命令分段明细 `✓ cmd(allowed)` success/`? cmd(reason)` warning | 载荷无 segments；纯 pre | 主进程已算 critical 但未下发 | 载荷加只读 `segments[]`，pre 改行级 span | P1 | M | W2 | r8-04§4.1-M2 |
| L73 | 审批 | 选项顺序 remember→grant→once→session→deny | `ToolApprovalDraft` | 只有会话勾选/始终允许/拒绝/允许 | 对齐顺序/文案，grant 次按钮，always 与 session 区分 | P1 | S | W1 | r8-04§4.1-M3 |
| L74 | 审批 | 键位保护窗 500ms | `APPROVAL_SHORTCUT_ARM_MS=500` | 已一致（另有 IME 门控） | 无需搬运；补跨实现对拍测试 | — | — | — | r8-04§4.1-M4 |
| L75 | 审批 | 超时/倒计时标题`(Ns)`+到点 Deny | `useToolApprovalIdleTimeout` | 下游独立提示行、默认关、高风险排除（更严） | 保留下游；可选秒数并入标题 | P2 | S | W2 | r8-04§4.1-M5 |
| L76 | 审批 | 头信息 `Allow tool`/`Origin`/`Reason` | 载荷无 reason/origin | 无来源/原因层 | 载荷加 `reason/origin`，渲染副行 | P2 | S | W2 | r8-04§4.1-M6 |
| L77 | 审批 | 目录授权预览 `Folder: label—N entries`+列表+`… more` | `agentApprovalCore` 有受限目录 | 无授权范围可视化 | 新增预览块（仅目录 grant） | P2 | M | W2 | r8-04§4.1-M7 |
| L78 | 审批 | 危险操作提权 prompt+reason 展示 | 判定有、UI 无 reason | 用户看不到「为什么危险」 | 载荷下发 criticalReason+正文上方 warning notice | P1 | S | W2 | r8-04§4.1-M8 |
| L79 | 审批 | 权限档位词表 tier/mode | 两套词表并存 | 设置页/文案易混 | 只做展示词表映射+i18n，不改枚举/存储 | P2 | S | W2 | r8-04§4.1-M9 |
| L80 | 审批 | 恢复/降级门（上游仅 abort） | interrupted/interruptedReason/submitError | 下游已领先 | 不搬，补测试防回归 | — | — | — | r8-04§4.1-M10 |
| L81 | 错误 | 错误横幅：红规则线+标题+≤4 行+`+N more`+Dismiss+恢复按钮 | `AgentErrorBubble`+`index.css:5797` | 无标题/图标/规则线/Dismiss/恢复按钮 | 新增错误横幅共享组件 | P1 | M | W2 | r8-04§4.2-M11 |
| L82 | 错误 | 折叠阈值 4 行（横幅）/8 行（transcript） | `errorBubbleLines.ts` 8 行 | 两场景共用 8 行 | 按场景拆常量，导出纯函数 | P2 | S | W1 | r8-04§4.2-M12 |
| L83 | 错误 | 额度上限文案 `…resets in <dur>` | `translateChatError` 无额度专用 | 无额度/重置提示 | 主进程生成结构化提示+i18n 模板 | P1 | S | W2 | r8-04§4.2-M13 |
| L84 | 错误 | 重试进行态 `Retrying (a/max)`+原因+倒计时 | 仅 model_fallback toast | 无次数/退避/原因可视化 | 主进程补 `retry_started` 事件+composer 状态行 | P1 | M | W2 | r8-04§4.2-M14 |
| L85 | 错误 | 失败轮重试入口 Retry turn+provider 原文 | `AgentChatPanel` 图标按钮+HTTP/code | 差异在元信息格式/终态文案 | 对齐格式与终态文案，不引入长按菜单 | P2 | S | W1 | r8-04§4.2-M15 |
| L86 | 错误 | kind→文案/重试（位标志+细分原因） | 无 kind/copyKey 贯穿 | 渲染只读 raw | 按 R6-05 19 kind 落地，禁新词表（见 §4） | P0 | M | W1 | r8-04§4.2-M16 |
| L87 | 通知 | 通知行四 tone info/success/warning/error | 仅 ok 布尔 | 无 info/warning/图标/标签 | `StatusToastItem` 增 tone+icon，色映射 `--void-status-*` | P2 | S | W1 | r8-04§4.3-M17 |
| L88 | 通知 | 状态 toast TTL2400+Undo+单行+动作 accent | TTL/动作已对齐 | 无 sub/tone | 补 tone/sub，动作沿用 `.ref-status-toast__action` | P2 | S | W1 | r8-04§4.3-M18 |
| L89 | 通知 | 风暴控制：批窗 200ms/突发 30/回补 20s/单批 50/单行 400 | 替换式/无上限 | 无 dedupe/合并/上限 | toast 层加 dedupeKey+合并窗口+队列上限 | P1 | S-M | W2 | r8-04§4.3-M19 |
| L90 | 通知 | 后台任务 compact 行+输出通知卡+Matched too often | `AsyncJobAsideCard`/`AsyncJobsPanel` | 无 compact 多 job 行/无「匹配过频」/输出卡缺 | 复用类+新增 notifyStopped 警告行+N lines 计数 | P2 | M | W2 | r8-04§4.3-M20 |
| L91 | 通知 | 通知来源标注 system notice | `system-notice` 标签 | 已对齐 | 不搬，补测试 | — | — | — | r8-04§4.3-M21 |
| L92 | 通知 | 离开回顾 `※ recap` | 无对应 | 缺失（产品未定） | P2 可选 toast 变体，不新增视觉体系 | P3 | S | W3 | r8-04§4.3-M22 |

### 2.5 设置/配置/Profile（r8-05，16 项）

| ID | 领域 | OMP 设计要点 | 下游组件/类/令牌 | 差距 | 搬运设计 | 价值 | 工作量 | 波次 | 证据 |
|---|---|---|---|---|---|---|---|---|---|
| L93 | 设置 | 分页 Tab+label+lead 导语 | 16 一级 nav+子 Tab | 层级不同、无 lead | 每面板首行补 `ref-settings-lead` | P3 | S | W3 | r8-05§4-M1 |
| L94 | 设置 | TAB_GROUPS 显式分区顺序 | `ref-settings-section/subhead/card` | 有分区样式、无顺序常量 | 新增 `settingsSectionOrder.ts` | P3 | M | W3 | r8-05§4-M2 |
| L95 | 设置 | 字段行 label+hint+控件 | `ref-settings-field-*` | 有骨架、异体 hint | 抽 `<SettingsField>`，收敛异体 hint | P2 | M | W1 | r8-05§4-M3 |
| L96 | 设置 | 控件按类型自动选 | 手写 toggle/VoidSelect/input | 无类型分发 | 抽 `SettingsFieldControl` | P3 | M | W3 | r8-05§4-M4 |
| L97 | 设置 | 已改标记+默认值标签 | 无 | 完全缺失 | 字段右侧 `ref-settings-badge`「已改·默认 X」 | P2 | S | W1 | r8-05§4-M5 |
| L98 | 设置 | 每页已修改计数徽标 | 无 | 完全缺失 | nav 行 `ref-settings-nav-badge` | P2 | S | W1 | r8-05§4-M6 |
| L99 | 设置 | 高危设置 warning 字形+文案 | 无专用类 | 完全缺失 | 新增 `ref-settings-field-warning`（`--void-danger`） | P2 | S | W1 | r8-05§4-M7 |
| L100 | 设置 | env 覆盖说明后缀 | catalog 有 env、UI 无 | 缺展示 | 字段 desc 后 `ref-settings-env-badge`（$NAME） | P2 | S | W1 | r8-05§4-M8 |
| L101 | 设置 | provenance 来源层展示 | 后端有 `PROVENANCE_LABELS`、UI 无 | 后端有、UI 无 | 字段 `ref-settings-source`+新 RPC | P1 | M | W2 | r8-05§4-M9 |
| L102 | 设置 | 作用域写层 runtime/overlay/project/global+unset | `settingsRpc` scope+store user/project/path | 后端有、UI 固定 global | 字段级 scope 选择器+写层 | P1 | M | W2 | r8-05§4-M10 |
| L103 | 设置 | 默认值恢复（空串/unset） | unset 能力有、UI 无 | 缺入口 | 字段尾「恢复默认」+`settings:reset` | P1 | S | W1 | r8-05§4-M11 |
| L104 | 设置 | 实时校验：非法值回退+警告 | `is-error`/`--error` 样式有 | UI 不接错误 | 保存/失焦校验，写 `ref-settings-field-hint.is-error` | P1 | M | W2 | r8-05§4-M12 |
| L105 | 设置 | 保存即时写+面板状态真实 | 关闭时全量+失败仅 console | 反馈弱、易误以为已存 | 保存状态条/toast+保存中禁用关闭 | P1 | S | W1 | r8-05§4-M13 |
| L106 | 设置 | 全局设置搜索（fuzzy 按页分组） | 无 | 完全缺失 | `ref-settings-search`+跨面板 fuzzy 过滤 | P2 | M | W3 | r8-05§4-M14 |
| L107 | 设置 | 凭证掩码 `••••••••` | credential+`<redacted>` | 基本对齐、缺统一 | 控件按 credential 渲染掩码+显示切换 | P2 | S | W1 | r8-05§4-M15 |
| L108 | 设置 | 多选 ordered 支持重排 | 部分手写重排 | 能力分散 | 抽 `SettingsMultiSelect`（ordered 位置箭标） | P3 | M | W3 | r8-05§4-M16 |

### 2.6 MCP/浏览器/技能市场（r8-06，14 项）

| ID | 领域 | OMP 设计要点 | 下游组件/类/令牌 | 差距 | 搬运设计 | 价值 | 工作量 | 波次 | 证据 |
|---|---|---|---|---|---|---|---|---|---|
| L109 | MCP | 向导外壳：圆角框+分步+阶段条 n/6 | `SettingsMcpPanel` 抽屉、`.ref-settings-agent-card` | 无阶段条/分步 | 添加抽屉顶部加 6 段阶段条（accent/success/muted） | P2 | M | W2(条件) | r8-06§4-M1 |
| L110 | MCP | 输入步：标题+lead+placeholder+secret 掩码+行内错误 | 现有表单字段 | 有字段无「步进」/键提示 | 复用现有字段，标题/desc 用共享类 | P2 | S | W2 | r8-06§4-M2 |
| L111 | MCP | 选择步：图标+标签+描述+tag+选中游标 | transport 用 VoidSelect | 下拉无图标/描述 | 保下拉；可选卡片 `.ref-mcp-wizard-choice` | P3 | S | W3 | r8-06§4-M3 |
| L112 | MCP | 异步状态行 busy/ok/warn/error 图标+色 | `StatusBadge`+`.ref-mcp-status-*` | 状态徽标有、缺检查清单多行 | 复用状态语义+多状态列表 | P2 | S | W2 | r8-06§4-M4 |
| L113 | MCP | 审查摘要 kv 行（Name/Transport/Command/URL/Auth/Scope） | 编辑表单无 review 段 | 缺确认摘要 | 保存前加 review 段（`ref-settings-git-field`） | P2 | S | W2 | r8-06§4-M5 |
| L114 | MCP | OAuth 授权块：主 URL+click+Copy URL+本地 launch+headless+超时 | `McpServerAuthActions` 仅按钮+message | 无 URL 展示/复制/提示 | 新 `.ref-mcp-auth-block`；需后端回传 authorizationUrl/launchUrl | P1 | M | W2(条件) | r8-06§4-M6 |
| L115 | MCP | 工具结果 head+args+JSON 树+折叠 4/12+`(no output)` | 聊天域工具渲染 | 属聊天域，非设置 | 不纳入设置；独立聊天轨按工具卡令牌 | P3 | S | W3 | r8-06§4-M7 |
| L116 | 市场 | 插件选择器 badges(version/installed/scope)+marketplace 列+空态 | `MarketGridCard`+`.ref-market-*` | 下游已更丰富 | 保留网格；installed/scope/version 统一 `.ref-market-badge` | P3 | S | W3 | r8-06§4-M8 |
| L117 | 市场 | 插件列表项 `[npm]/[marketplace][scope]`+version+features+shadowed | `SettingsPluginsPanel` 已装卡 | 缺 feature 计数/shadowed | 补 Badge `features n/n`、`shadowed by X` | P2 | S | W2 | r8-06§4-M9 |
| L118 | 市场 | 插件详情/config enum/boolean/input/secret | 无逐插件设置编辑 | 缺 config 编辑器 | 视后端 schema 决定；复用 `.ref-settings-*` | P3 | M | W3 | r8-06§4-M10 |
| L119 | 市场 | 技能调用卡 chip+行数+draft+prompt 折叠 | 聊天域 skill 消息 | 属聊天域 | N/A（不纳入设置） | P3 | S | W3 | r8-06§4-M11 |
| L120 | 浏览器 | 转录浏览器 frame/比例滚动条 | React 聊天/转录域 | 终端原语，React 无对应 | N/A（用原生滚动容器） | — | — | — | r8-06§4-M12 |
| L121 | 浏览器 | a11y 审计结果：counts+严重度行+节点目标+incomplete+截断 | `src/main` 零命中 | 完全缺 | 新 `.ref-mcp-a11y-*` 卡（counts/节点≤10/helpUrl） | P2 | M | W2(条件) | r8-06§4-M13 |
| L122 | 浏览器 | relay/浏览器状态灯+文案+步骤+版本/迁移+回滚 | `BrowserRelayGuideCard`+`.ref-settings-relay-*` | 基本对齐 | 仅文案对齐，不新增结构 | P3 | S | W3 | r8-06§4-M14 |

### 2.7 会话历史/fork/压缩/恢复（r8-07，18 项）

| ID | 领域 | OMP 设计要点 | 下游组件/类/令牌 | 差距 | 搬运设计 | 价值 | 工作量 | 波次 | 证据 |
|---|---|---|---|---|---|---|---|---|---|
| L123 | 会话 | 会话行=标题+副标题+右侧 facts(age/size) | `ThreadItem`/`AgentSidebarThreadItem` | 无 size/age 并列 facts | facts 并入 `ref-thread-row-stats`，命中片段挂 subtitleFallback | P2 | S | W1 | r8-07§4-M1 |
| L124 | 会话 | 状态徽标 Current/Pinned/Interrupted/Error/Aborted/Fork | `ThreadItem` 仅 pin | 缺徽标；`ThreadInfo` 无 status/forkedFrom | Current=currentId；Fork=header.forkedFrom 上浮；状态徽标待后端 | P1 | M | W1/W2 | r8-07§4-M2 |
| L125 | 会话 | 置顶优先+项目分组（组标题=path+数量） | 工作区分组+今日/归档 | 无「按项目 cwd 分组+计数」 | 保工作区分组；组头补数量徽标 | P3 | S | W3 | r8-07§4-M3 |
| L126 | 会话 | 历史搜索 literal+模糊+命中片段+accent 高亮 | `threadSearch`+snippet | 无模糊、无高亮、无首条回退 | 片段分词高亮（accent span），模糊次轮 | P2 | S | W1 | r8-07§4-M4 |
| L127 | 会话 | Fork 徽标+父会话标题 tooltip | 无 | 完全不标识 fork 来源 | `ThreadInfo` 增 `forkedFromThreadId`；行内 Fork 徽标 | P1 | S | W1 | r8-07§4-M5 |
| L128 | 压缩 | 压缩折叠 section（细线+方法标签+前→后+展开提示） | `CompactionDividerCard` | 已实现、缺展开提示/方法·前→后统一 | 保留组件，对齐文案 | P2 | S | W1 | r8-07§4-M6 |
| L129 | 压缩 | 方法值域 remote/soft/handoff/snapcompact/shake/compacted | `compactionDividerView`+i18n | 已对齐 | 无需搬运 | — | — | — | r8-07§4-M7 |
| L130 | 压缩 | 展开正文 `Compacted from X to Y`+帧数+警告 | `CompactionNoticeCard` | 无帧数说明、正文 pre 非 md | 补 snapcompact 帧数；正文按需走 ChatMarkdown | P2 | S | W1 | r8-07§4-M8 |
| L131 | 压缩 | 分支摘要折叠卡 Branch summarized | 无 | 缺 branch 摘要卡 | 新 `BranchSummaryCard`（复用 `ref-msg-compaction`） | P2 | S-M | W3(待确认) | r8-07§4-M9 |
| L132 | 压缩 | Handoff 摘要折叠卡 | 有 handoff 方法标签、无独立卡 | 缺独立 handoff 卡 | 若有 handoff entry 复用 CompactionNoticeCard，否则登记 | P3 | S | W3 | r8-07§4-M10 |
| L133 | 恢复 | 恢复失败气泡+重试入口+aborted 标记 | `ref-msg-failed-row`/`ref-msg-retry-btn`/`ref-msg-aborted-tag` | 已对齐、缺「结果未知」分支 | 保留，补三态措辞（L134） | P2 | S | W1 | r8-07§4-M11 |
| L134 | 恢复 | 已开始未返回→结果未知，请核实后再重试 | 统一「已恢复部分产出」 | 缺 startedToolCallIds 三态 | 待 P0-03：started 追加「结果未知」 | P0 | M-L | W2 | r8-07§4-M12 |
| L135 | 恢复 | 请求门「已中断：reason」灰态/可续跑 | `AgentFirstChunkGateDialog` | 已对齐 | 无需搬运 | — | — | — | r8-07§4-M13 |
| L136 | 状态 | 上下文等级 50/70/90% 与 token 双阈值 | `ComposerContextMeter`(0.8/0.95)、`AgentChatUsageBar`(90%) | 三套阈值不一致 | 统一 warning70/danger90 或保 0.8/0.95 但环形与底栏同源 | P2 | S | W1 | r8-07§4-M14 |
| L137 | 状态 | 上下文文案 `25.0%/200K`/`182,440/1M 18%` | ComposerContextMeter/UsageBar | 格式不同 | 环 tooltip 用 used/max(百分比)，不新增格式化函数 | P3 | S | W1 | r8-07§4-M15 |
| L138 | 状态 | 成本徽标 $/subagent/峰谷/premium/AIU/fork[旧] | `ComposerCostPill`（累计/本轮/四桶/节省） | 无 fork 基线/subagent/advisor/AIU/峰谷 | 先补 fork 基线（依赖 C03），再 subagent/AIU（R7-09） | P1 | M | W2 | r8-07§4-M16 |
| L139 | 状态 | Session info 面板（身份+上下文 meter+Messages/Tokens/Cost） | 下游无等价面板 | 缺 | 次轮新增只读 `SessionInfoPanel`（ThemeModal+ref-settings） | P2 | M-L | W3 | r8-07§4-M17 |
| L140 | 压缩 | `/clear` 保留尾（压缩点后保留原文） | `retainedFrom`；`keptCount` 未展示 | 下游无 /clear、keptCount 未呈现 | 徽标/正文显示「保留原文 N 条」 | P2 | S | W1 | r8-07§4-M18 |

### 2.8 状态/主题令牌/快捷键/布局（r8-08，24 项）

| ID | 领域 | OMP 设计要点 | 下游组件/类/令牌 | 差距 | 搬运设计 | 价值 | 工作量 | 波次 | 证据 |
|---|---|---|---|---|---|---|---|---|---|
| L141 | 状态 | statusLineBg 独立底色 | `--void-bg-0`/`--surface-panel-bg` | 无独立状态条底色 | 状态条用 `--surface-panel-bg-soft`+`--void-border-soft`，不新增底色 | P3 | S | W3 | r8-08§4-M1 |
| L142 | 主题 | accent | `--void-accent-cool`/`--void-ring`/`Color.Primary` | 一致 | 主强调统一 `--void-ring`，悬停 `--void-accent-cool` | — | — | — | r8-08§4-M2 |
| L143 | 主题 | 模型色 | `--void-accent-assist` | 无模型专属色相 | 模型 pill 用 `--void-accent-assist` | P3 | S | W2 | r8-08§4-M3 |
| L144 | 主题 | path 色 | `--void-fg-1`/`--void-accent-cool` | path 无专用色 | 路径段 `--void-fg-1`，悬停 `--void-fg-0` | P3 | S | W3 | r8-08§4-M4 |
| L145 | 主题 | git clean 色 | `--void-git-added` | 语义吻合、色值略偏绿 | 干净态用 `--void-git-added` | P3 | S | W3 | r8-08§4-M5 |
| L146 | 主题 | git dirty 色 | `--void-git-modified` | 一致 | 脏态用 `--void-git-modified` | — | — | — | r8-08§4-M6 |
| L147 | 主题 | staged/dirty/untracked 三计数 | `--void-status-success`/`--void-git-modified`/`--void-git-untracked` | 计数三色未落地为独立段 | staged→success、unstaged→modified、untracked→untracked | P2 | S | W2 | r8-08§4-M7 |
| L148 | 主题 | context 色 | 环阈值色 | 无 context 专属色 | 沿用环阈值色，文案色 `--void-fg-2` | P3 | S | W3 | r8-08§4-M8 |
| L149 | 主题 | spend/output/cost 色 | `--void-fg-2`/`--void-status-orange`/`--void-accent-warm` | 成本/输出无区分色 | cost→`--void-status-orange`，token→`--void-fg-2` | P3 | S | W3 | r8-08§4-M9 |
| L150 | 主题 | subagents→accent | `--void-accent-assist` | 一致语义 | 子代理徽标 `--void-accent-assist` | P3 | S | W3 | r8-08§4-M10 |
| L151 | 主题 | success/error/warning | `--void-status-success/warning/danger` | error 键名下移 danger；**dark 重复定义** | 先收敛重复令牌再映射 error→danger（§4） | P1 | S | W1 | r8-08§4-M11 |
| L152 | 主题 | thinking 8 级+thinkingColor | `--void-thought-meta/body/detail`+accent-assist | 无 8 级思考色 | 思考等级用 thought 三色+accent-assist | P3 | S | W3 | r8-08§4-M12 |
| L153 | 主题 | toolDiff added/removed/context | `--void-git-added/deleted`+`--void-fg-2` | 一致 | 直接复用 git 三色 | — | — | — | r8-08§4-M13 |
| L154 | 布局 | spaceRows xs/sm→1、md→2、lg→3 | `Spacing`（XS4/SM8/MD12/LG16） | 单位不同 | 文档级映射（1 行≈XS/SM…），不改 UI | P3 | S | W3 | r8-08§4-M14 |
| L155 | 布局 | 终端 cell 字号 | `FontSize` 10–40px | 无对应、13 级 | 状态条沿用 Small/SmallMedium/Medium | P3 | S | W3 | r8-08§4-M15 |
| L156 | 布局 | SGR strong/faint | `FontWeight` 400/500/600/700 | 语义近似 | 标题 SemiBold、正文 Regular、弱化用 fg-3 | P3 | S | W3 | r8-08§4-M16 |
| L157 | 布局 | box glyph/边框 | `Radius` 6/8/10/12/9999+`--radius-*` | 方框 vs 圆角 | 卡片 XLarge、面板 Large、控件 Small、胶囊 Full | P3 | S | W3 | r8-08§4-M17 |
| L158 | 状态 | contextLevel 百分比+token 绝对档取先到 | `ComposerContextMeter` 仅 0.8/0.95 | 上游双口径、下游仅比例 | 引入 token 绝对档+百分比取先到，保留压缩阈值满格 | P2 | S | W1 | r8-08§4-M18 |
| L159 | 状态 | billingSummary 订阅/子代理/峰谷/premium/AIU/fork | `ComposerCostPill` 四桶 | 无订阅/分叉/AIU/premium/时段、无 unknown≠0 | 先补 unknown≠0 与 session/turn 组合；订阅/AIU 条件 | P2 | M | W2 | r8-08§4-M19 |
| L160 | 状态 | token/速率格式 K/M 单源 | `formatTokenCountShort` vs `formatTokenCount` | 双实现、locale/去零行为不同 | 单源化 `tokenFormat`（K/M+可选去 .0），rate 用 `tok/s` | P2 | S | W1 | r8-08§4-M20 |
| L161 | 键位 | 统一动作目录 app.*/tui.* | `P0_KEYBINDINGS`+`TERMINAL_HOTKEY_IDS` | 分散两套、无统一目录 | 可选：抽统一动作 id 目录，各持键表 | P3 | M | W3 | r8-08§4-M21 |
| L162 | 键位 | canonicalKeyId 归一化（顺序/别名/符号） | `normalizeKeyEvent`（meta/顺序不同） | meta vs super、大小写/符号/别名未归一 | 统一 canonical 函数，保留 meta→super 别名映射 | P1 | S | W1 | r8-08§4-M22 |
| L163 | 键位 | 冲突检测 KeybindingConflict+claims | 无 | 无冲突检测 | claims map+`conflicts()` 用于终端/编辑器设置页 | P1 | S | W1 | r8-08§4-M23 |
| L164 | 键位 | 平台感知键帽 formatKey/formatKeys | 硬编码 `Ctrl+K W`+`getKeystrokeName` | 无 macOS 符号/无 canonical 顺序/无空绑定 | 新增 `formatKeyHint(key,platform)` 统一调用 | P2 | S | W1 | r8-08§4-M24 |

> 统计：总映射 **164 项**；其中「已一致/无动作」10 项（L38/L44/L74/L80/L91/L129/L135/L142/L146/L153），其余 154 项存在差距需搬运。

---

## 3. 设计系统与令牌规则

> 依据 AGENTS.md「yuna 主题一致性」与十份证据共同落点。

### 3.1 强制分层

1. **样式归属**：所有新增/改版视觉**只追加**到 `src/renderer/packages/ide/src/features/yuna/styles/index.css`；不得在 `features/yuna` 外另起样式文件承载 yuna UI。
2. **令牌**：颜色 `--void-bg-0..3`/`--void-fg-0..3`/`--void-border(-soft)`/`--void-accent(-soft/-cool/-assist/-warm)`/`--void-ring`/`--void-status-*`/`--void-git-added|deleted|modified|untracked`/`--void-thought-*`/`--void-danger`；圆角 `--void-radius-xs..xl`；字号 `--void-font-size-*`；字重 `--void-font-weight-*`；等宽 `--void-font-mono`（r8-01§3.3、r8-05§6.1、r8-08§3.1）。
3. **TS 令牌**：styled-components 与 TS 取色/字号/字重/间距/圆角必须走 `src/renderer/src/styles/Color.ts`、`FontSize.ts`、`FontWeight.ts`、`Spacing.ts`、`Radius.ts`（r8-05§6.1、r8-08§3.1）。
4. **共享类复用优先级**：
   - 工具/聊天：`ref-tool-card*` → `ref-agent-diff-card*` → `ref-edit-card*` → `ref-result-card*` → `ref-msg-compaction*`（r8-01§6.1、r8-07§6.1）。
   - 设置：`ref-settings-panel` → `ref-settings-section/subhead` → `ref-settings-agent-card` → `ref-settings-field(-row/-title/-desc/-hint)` → `ref-settings-git-field`（r8-05§6.1）。
   - MCP/市场：`.ref-mcp-server-row`/`.ref-mcp-status*`/`.ref-market-*`/`.ref-settings-plugins-*`/`.ref-settings-relay-*`（r8-06§6.1）。
   - 状态：`.ref-thread-*`/`.ref-agent-thread-*`/`.ref-cost-pill*`/`.ref-composer-context-meter*`（r8-07§6.1、r8-08§3.2）。
5. **禁止项**：禁内联 `style=`（历史例外 `data-turn-focus-fill-px`/`ChatMarkdown paddingBottom` 不得扩散）、禁硬编码 `#hex`/`rgba`/`px` 字号/字重数字、禁用其他模块私有主题对象（如 `codeCliTheme`）顶替 `--void-*`（r8-01§6.1、r8-02§6、r8-04§7.3、r8-05§6.3、r8-06§6、r8-07§6.1）。
6. **弹层**：Modal/Drawer 必须 `getContainer` 挂到当前窗口/设置浮层根，禁 `document.body`（AGENTS Modal 规则；r8-06§7.1-5）。
7. **i18n**：新增文案必须走 `useI18n`/`t()`，同步 `messages.zh-CN.ts` 与 `messages.en.ts`；禁裸中英文（r8-01§6.1、r8-04§7.3）。
8. **交互节流**：所有触发后端请求/状态变更的按钮在请求期 loading/禁用；复制按钮 2s 复位；展开/折叠防重复（r8-02§6、r8-06§6.2）。

### 3.2 结构映射（终端 → React 语义）

- 上游 row/col/spacer/frame/scrollbar/box glyph 属 TUI-only，**只搬信息层级与状态语义**，不搬绘制原语（r8-06§2/§6、r8-08§6）。
- 密度：上游 `spaceRows` 是终端行数刻度，非 IDE 密度预设；仅记录 `TspSpace→Spacing` 映射（r8-08§4-M14）。
- 主题：上游 `statusLine*`/`thinking*`/`diff` 语义映射到 `--void-*`，**不新增专用主题对象**（r8-08§8）。

---

## 4. 令牌问题与修复

> 以下均为证据已确认的既有偏离，须在对应 PR 内一并收敛；**新增代码禁止延续**。

| # | 问题 | 位置（HEAD） | 来源 | 修复建议 |
|---|---|---|---|---|
| T1 | `--void-status-success`/`--void-status-warning` 各定义两次，后者覆盖前者 | `features/yuna/styles/theme-dark.css:21/36`、`:22/38` | r8-08§3.1/R1 | 删除重复定义，保留唯一值；测试断言取实际生效值后再映射 L151 |
| T2 | 设置开关硬编码绿色/白 | `index.css:26416`（`#22c55e`）、`:26429`（`#fff`） | r8-05§6.3 | `is-on`→`var(--void-accent)`；knob→`var(--void-bg-0)` 或新增 knob 令牌 |
| T3 | MCP/插件徽标硬编码色 | `index.css:30744`（`rgba(248,113,113)`）、`:23406`（`#22c55e`）、`:23412`（`#f59e0b`） | r8-06§6.1 注意 | delete→`--void-danger`；success→`--void-status-success`；warn→`--void-status-warning` |
| T4 | toast 硬编码 rgba（sub-agent/update/save） | `index.css:32428-32457`、`:32382-32399`、`:32460-32511` | r8-04§7.1-R2 | 改 `--void-status-success/danger/accent` + `--void-status-*-soft`（随 L89） |
| T5 | 完成态颜色语义错位 | `index.css:28549-28551`（`ref-plan-todo.is-done` 用 warning 黄）、`:8102-8104`（`ref-bottom-todo-item.is-done` 用 accent） | r8-03§6.1/§7.2 | 统一 completed=`--void-status-success`、abandoned=`--void-status-danger`、active=`--void-accent`、pending=`--void-fg-3`（L50） |
| T6 | diff 卡硬编码深底/阴影 + `--surface-*` 混用 | `index.css:7543-7775`、`AgentDiffCard` 的 `rgba(10,10,14,0.92)` | r8-01§3.3/§6.3 | 迁移到 `--void-bg-*`/`--void-border-soft`，明暗双主题核对 |
| T7 | 工具卡 emoji 图标 + `#ef4444` 兜底 | `AgentToolCard` | r8-01§6.3 | 图标统一走 `components/common/icons`，危险色 `--void-danger` |
| T8 | 底部 Todo 内联 `listStyle` | `AgentBottomTodoPanel.tsx:48-66` | r8-03§3.1/§6.4 | 改 `data-mode` + CSS 类，去内联 |
| T9 | token 格式双实现 | `acpUsage.ts:40` 与 `contextMeterFormat.ts:102` | r8-08§4-M20/R2 | 单源化 `tokenFormat`（先加对拍 Jest 再迁移调用面） |
| T10 | 结果卡虚拟行内联 style | `AgentResultCard` renderVirtualRows | r8-01§6.3 | 改 CSS 变量/类，去内联 |

---

## 5. 去重后的 Top 20 立即项

> 选择原则：P0/P1 优先、依赖少、可独立灰度；已剔除与 68 重复项；标注所属映射/候选与 PR 落点。

| 排名 | 候选 | 能力 | 价值 | 量 | 波次 | 关联映射 | PR 落点 |
|---:|---|---|---|---|---|---|---|
| 1 | r8-04 C1 | 错误 kind→文案/重试（复用 R6-05 19 kind，禁新词表） | P0 | M | W1 | L86 | PR-02/PR-05 |
| 2 | r8-10 N08 | 进程树终止/回收原语（去 `taskkill`） | P1 | S | W1 | — | PR-10/PR-15 |
| 3 | r8-09 C-01 | PTY 终端能力查询应答（DA/DSR/OSC） | P1 | S | W1 | — | PR-11 |
| 4 | r8-04 C4 | 额度/限流文案+重置提示 | P1 | S | W2 | L83 | PR-02/PR-05 |
| 5 | r8-04 C3 | 审批作用域文案/顺序对齐 | P1 | S | W1 | L73 | PR-08/PR-09 |
| 6 | r8-04 C2 | bash 分段审批明细（✓/?+reason+criticalReason） | P1 | M | W2 | L72/L78 | PR-08/PR-09 |
| 7 | r8-08 N2 | 键位规范化+冲突检测 | P1 | S | W1 | L162/L163 | PR-09/PR-11 |
| 8 | r8-08 N4 | 上下文分级语义（百分比+token 绝对档） | P2 | S | W1 | L158/L136 | PR-09 |
| 9 | r8-08 N7 | token/速率格式单源化 | P2 | S | W1 | L160 | PR-09/PR-11 |
| 10 | r8-03 C01 | Todo 阶段窗口/折叠选择 | P1 | S | W1 | L47/L48 | PR-09 |
| 11 | r8-03 C02 | 子代理↔Todo 匹配点亮 | P2 | S | W1 | L54 | PR-09 |
| 12 | r8-05 C1 | provenance 来源展示 | P1 | M | W2 | L101 | PR-06 |
| 13 | r8-05 C3 | 默认值恢复 | P1 | S | W1 | L103 | PR-06 |
| 14 | r8-05 C9 | 保存反馈（toast+loading 禁用） | P1 | S | W1 | L105 | PR-06 |
| 15 | r8-07 N1 | 会话列表 Current/Fork 徽标+父标题 tooltip | P1 | S | W1 | L124/L127 | PR-09 |
| 16 | r8-07 N6 | 压缩前后对比/方法/帧数统一 | P2 | S | W1 | L128/L130 | PR-09 |
| 17 | r8-06 A6 | 来源/范围/冲突徽标统一 | P2 | S | W1 | L117 | PR-03/PR-09 |
| 18 | r8-01 N1 | bash foot 状态/耗时/exit | P1 | S | W2 | L06/L07 | PR-09 |
| 19 | r8-02 C1 | 代码块一键复制 | P1 | S | W1 | L33/L40 | PR-09 |
| 20 | r8-09 C-03 | 容错/流式 JSON 解析（工具参数修复子集） | P1/P2 | M | W1 | — | PR-11 |

> 备选（紧随 Top20）：r8-10 N01 hunk 校验、r8-09 C-06 多 provider 图片 token 计费、r8-03 C04 子代理任务树、r8-02 C6 thinking prose-only、r8-08 N3 平台感知键帽。

---

## 6. 领域分组清单（114 项，去重后 111）

> 标记：`[68 重复→删]` 表示与 68 重复已剔除；`[主链]` 表示已并入 66 P0/P1，不再当新功能单列；其余为新增/保留候选。

### 6.1 工具结果渲染（r8-01，11）
N1 bash foot 状态/耗时/exit（P1,S,W2）；N2 diff 逐词+上下文高亮（P1,S-M,W1）；N3 diff 折叠阈值 8h/40l（P1,S-M,W1）；N4 截断/产物提示标准化（P1,S,W2）；N5 grep 按文件分组树（P1,M,W2）；N6 glob 列表阈值+芯片（P2,S,W1）；N7 write 图元 fence（P2,M,W2 条件）；N8 多文件 edit 聚合+pending（P1,M,W2）；N9 find 语义搜索卡（P2,M,W2）；N10 web_search 来源/usage 卡（P2,M,W2）；N11 工具级复制（P3,S,W3）。

### 6.2 会话/Markdown（r8-02，12）
C1 代码块复制（P1,S,立即）；C2 代码块语言标签（P2,S,立即）；C3 宽表格横向滚动+列宽上限（P1,S-M,立即）；C4 流式投机收尾（P2,M,次批）；C5 流式表格 hold+生长单元格（P2,M,次批）；C6 thinking prose-only+注释噪声（P1,S,立即）；C7 thinking 完成自动收单行（P2,S,次批）；C8 思考 tok/s 徽标（P2,M,次批）；C9 流式代码围栏增量稳定（P2,M,次批）；C10 错误气泡 Copy error/Switch model/recovered（P1,M,立即）；C11 图片/媒体视口上限（P2,S,立即）；C12 表格/代码块无障碍 role+键盘（P2,S,次批）。

### 6.3 计划/待办/子代理（r8-03，12）
C01 Todo 阶段窗口/折叠（高,S,立即）；C02 子代理↔Todo 匹配（中,S,立即）；C03 Todo 四态+状态迁移（中,S,条件；改共享类型需 Sir 同意）；C04 子代理任务树（高,M,立即）；C05 运行 tally/失败归因（中,S-M,立即）；C06 运行统计与耗时（中,S/M,立即）；C07 重试/限流文案（高,M,条件待数据）；C08 计划章节/批注（中,M-L,P2 条件）；C09 Job/async 状态排序+聚合标题（中,S,立即）；C10 通用进度行（中低,S,tweak）；C11 Todo 提醒纯核（高,M-L,条件产品）；C12 阶段编号/备注角标（低,S,tweak）。

### 6.4 审批/错误/通知（r8-04，8）
C1 错误 kind→文案/重试（P0,M,立即）`[主链 R6-05 已定义→C1 只做展示接线]`；C2 bash 分段审批明细（P1,M,立即）；C3 审批作用域文案/顺序（P1,S,立即）；C4 额度/限流文案+重置（P1,S,立即）；C5 重试进行态退避提示（P1,M,次批）；C6 通知 tone/图标+去重/合并/突发上限（P1,S-M,次批）；C7 错误横幅恢复动作+随下条 Dismiss（P1,M,次批）；C8 后台任务 compact 行+输出通知卡（P2,M,后续）。

### 6.5 设置（r8-05，12）
C1 provenance 来源展示（P1,M,立即）；C2 scope 切换（P1,M,W1）；C3 默认值恢复（P1,S,立即）；C4 已改计数+已改标记（P2,S,立即）；C5 全局设置搜索（P2,M,W1）；C6 实时校验提示（P1,M,立即）；C7 风险 warning 提示（P2,S,立即）；C8 env 覆盖提示（P2,S,立即）；C9 保存反馈（P1,S,立即）；C10 profile 切换（P2,L,延后/待决）；C11 分区顺序常量+目录驱动字段（P2,L,次轮）；C12 多选有序重排（P3,M,次轮）。

### 6.6 MCP/浏览器/技能市场（r8-06，10）
A1 MCP 添加阶段条+审查摘要（P2,M,条件 W2）；A2 OAuth 授权信息块（P1,M,条件 W2）；A3 a11y 审计结果卡（P2,M,条件 W2）**`[68 重复：=R7-06 C-04 →删]`**；A4 MCP 工具启用/自动批准开关（P2,M,条件 W2）；A5 插件 feature 计数/shadowed-by（P2,S,条件 W2）；A6 来源/范围/冲突徽标统一（P2,S,立即）；A7 工具结果 `(no output)`/`N more lines`（P3,S,延后 W3）；A8 市场空态分层文案（P2,S,立即）；A9 安装进度阶段文案+回滚（P3,S,立即）；A10 relay v2/legacyMigration 文案（P3,S,延后 W3）。**去重后 9 项。**

### 6.7 会话/fork/压缩/恢复（r8-07，10）
N1 会话列表 Current/Fork 徽标+父标题 tooltip（P1,S,立即）；N2 生命周期状态徽标 Interrupted/Error/Aborted（P1,M,待后端）；N3 历史搜索命中片段高亮+首条回退（P2,S,立即）；N4 Fork 计费基线 `$本次 [旧花费]`（P1,M,待 C03）**`[68 重复：=R7-05 C03/R7-09 C-02 →删]`**；N5 Fork 记忆保留起点（P2,S-M,次轮）；N6 压缩前后对比+方法+帧数统一（P2,S,立即）；N7 恢复「结果未知」文案+startedToolCallIds（P0,M-L,待 P0-03）`[主链 P0-03]`；N8 /clear 保留尾+keptCount 展示（P2,S,立即评估）；N9 Session info 面板（P2,M-L,次轮）；N10 分支摘要折叠卡（P2,S-M,待确认）。**去重后 9 项。**

### 6.8 状态/主题/键位（r8-08，9）
N1 状态段宽度降级（P2,S-M,后续）；N2 键位规范化+冲突检测（P1,S,立即）；N3 平台感知键帽（P2,S,立即）；N4 上下文分级语义（P2,S,立即）；N5 计费汇总组合（P2,M,后续）**`[68 重复：=R7-09 C-01/02/03/04 →删]`**；N6 状态段目录+预设/自定义（P2,M,后续）；N7 token/速率格式单源化（P2,S,立即）；N8 状态事实去抖节奏（P1,M,后续）；N9 密度刻度映射（P3,S,记录）。**去重后 8 项。**

### 6.9 packages 逻辑（r8-09，13，均已内部去重）
C-01 PTY 能力应答（P1,S,立即）；C-02 路径树折叠格式化（P2,S,立即）；C-03 容错/流式 JSON（P1/P2,M,立即子集）；C-04 自然语言时间解析（P1,M,立即评估）；C-05 查询同义词扩展（P2,S,立即同 PR）；C-06 多 provider 图片 token 计费（P1/P2,M,立即子集）；C-07 compat 算法子集（P2,M,条件）；C-08 思考能力探测缓存（P3,M-L,延后）；C-09 动作 GIF 录制（P3,M,延后）；C-10 跨扩展 iframe 中和（P3,S-M,条件）；C-11 下载配对（P3,S,待决/N-A）；C-12 编辑基准 hunks/verify（P3,S-M,延后）；C-13 纯 JS 归档解码（P3,L,延后/不做）。

### 6.10 crates/Rust 逻辑（r8-10，16 主 + 1 边界）
N01 hunk 选择校验（P2,S,立即）；N02 VCS 元数据原语 detach/repoInfo/clone（P2,S,立即）；N03 pdfToMarkdown（P2,S/M,立即对拍）；N04 fuzzyFind（P2,S,W1 增量）；N05 listWorkspace（P2,S/M,W1 增量）；N06 DirectoryWatcher（P2,S,W1 增量）；N07 iso 家族（P2/P3,M,条件）；N08 killTree/killProcessFamily/reapChild（P1,S,立即）；N09 向量检索/相似度/MMR（P2/P3,S,W2 增量）；N10 TextPredictor（P3,M/L,延后）；N11 PhononTts/AudioCapture/Playback（P3,L,延后）；N12 Mermaid→ASCII（P3,S,延后）；N13 builtins 命令名集合（P3,S,延后/按需）；N14 Jujutsu/多后端（P3,M,不立项/登记）；N15 listProcessesWithEnvPrefix/spawnBreakaway（P3,S,W0 后/19.4.0）；N16 snapcompact 原生渲染（P3,S,W0 后/19.4.0）；N17 MessageCounter（P2,M,W0 后 shadow/19.4.0，边界）。

---

## 7. 波次 / PR 映射

### 7.1 波次定义

| 波次 | 内容 | 前置 |
|---|---|---|
| W0 | worker 19.2.1→19.4.0 + catalog 重生成；Rust 工具链固化；测试夹具（假 MCP/OAuth 回调/临时 SQLite/tokenizer mock） | 无（串行前置） |
| W1 | 纯前端/纯逻辑、无新后端字段的立即项 | W0 |
| W2 | 需主进程补字段/事件/依赖（duration、approval segments、error kind 透传、fork baseline、session status、retryState、MCP OAuth URL、a11y axe、plugin features、settings provenance RPC） | W0 + 对应后端 PR |
| W3 | 条件/产品待决/低价值记录项（profile、Session info、GIF、归档解码等） | 拍板 |
| 19.4.1 | 未发版挂起（bash access/changes；N15/N16/N17 属 19.4.0 非 19.4.1，W0 后可评估；`ShellDeadline`/`TouchSession`/`hasSeccompTracking`/`resolveTouchScope` 明确不可做） | 发版后再议 |

### 7.2 PR 映射（PR-00..PR-16，含 67 §9/§10 的 16 PR）

> 合并顺序沿用 67 §5：W0 → 08 → 01-core → 05 → 06 → 01-wiring → 04 → 07 → 03 → 02 → 09 → 10 → 11，PR-13/14/15 由 R6 新增，PR-16 由 R7 新增（排 PR-08 之后）。

| PR | 轨道 | 主要内容 | 类型 | 波次/依赖 | R8 关联 |
|---|---|---|---|---|---|
| PR-00 | 00 集成 | 集成分支、夹具、门禁 | 纯逻辑/基建 | W0 前置 | 全部 |
| PR-01 | 08-infra | SQLite/stats/relay 退避/Retry-After | 后端+纯逻辑 | W1（依赖 W0） | L89 部分 |
| PR-02 | 01-core | 恢复/重试/循环/压缩编排 | 纯逻辑（主进程） | W1（W0→core） | L86/L134 |
| PR-03 | 05-ai | usage/thinking duration/overflow/限流 | 纯逻辑 | W1（依赖 PR-02） | L30/L159 |
| PR-04 | 06-catalog | provider 身份键/thinking 阶梯/价格 | 纯逻辑+数据 | W1（依赖 W0 catalog） | L143/L151 |
| PR-05 | 01-wiring | `ideChatService` 接线 | 后端接线 | W1（依赖 PR-02） | L86/L83 |
| PR-06 | 04-provider | 压缩阈值/OAuth/summary 设置 | 后端+设置 | W1 | L101/L102/L103/L104/L105（settings 侧） |
| PR-07 | 07-agent-memory | 摘要分窗折叠/retained | 后端 | W1 | L56/L140 |
| PR-08 | 03-ext-mcp | MCP 传输/MRTR/授权 | 后端 | W1 | L72/L73/L78/L114 |
| PR-09 | 02-tools | catalog/job/edit/bash 渲染 | UI+少量逻辑 | W1 | L01–L26、L47–L70、L123–L140、L158–L164 |
| PR-10 | 09-peripheral | native/relay/SDK | native | W0/W1（依赖 PR-00） | N08/N15/N16 |
| PR-11 | 10-delivery | 版本单一来源/冒烟/LSP P0-13 | 交付+后端 | W1 | C-01/N02/N07 |
| PR-12 | 11-rust | R1 diff（nodeServer 封装） | native+逻辑 | W2 | L23（diff 逐词可接 Rust） |
| PR-13 | LSP（R6 新增） | tsserver 退出识别 | 后端 | W1 | — |
| PR-14 | MCP 媒体/grant（R6 新增） | 媒体 blob/resource_link+grant entry/issuer | 后端 | W1（依赖 PR-08） | L77 |
| PR-15 | native 能力（R6 新增） | analyzeBashApproval/MessageCounter 等 | native | W0 后（19.4.0）/19.4.1 部分挂起 | N08/N17 |
| PR-16 | MCP 自主安装（R7/67§10） | builtin MCP server（方案 B） | 后端+UI | W1 后（依赖 PR-08+PR-00） | L109/L113（向导/审批档） |

### 7.3 R8 立即项按 PR 分配（摘要）

- **PR-09（主承载 UI）**：L01/L19/L23/L26、L47/L48/L50/L51/L52/L54/L58/L62/L63/L65、L73/L82/L85/L87/L88、L95/L97/L98/L99/L100/L103/L107、L123/L124/L126/L127/L128/L130/L133/L136/L137/L140、L158/L160/L162/L163/L164 中的纯前端部分。
- **PR-02/05/06/08（后端依赖）**：L06/L07/L08/L11/L13/L20/L22/L72/L76/L78/L81/L83/L84/L89/L101/L102/L104/L114/L138，须与后端同批避免孤儿。
- **PR-10/11/12/15（native/Rust）**：N08、C-01、N02、N07，以及后期 N03/N04/N05/N06/N17。

---

## 8. 冲突与风险

### 8.1 同一组件/令牌被多轨触及

| 共享点 | 涉及轨 | 风险 | 处置 |
|---|---|---|---|
| `features/yuna/styles/index.css` | 全部 UI 轨追加 | 重复类/覆盖/冲突 | 按区段追加，禁止改他人类；合并前 `git diff --check`+冲突矩阵（67 §5） |
| `theme-dark.css`/`theme-light.css` | r8-05/r8-08 | T1 重复令牌、明暗不一致 | 先收敛 T1，再映射 L151；明暗双写同 PR |
| `AgentChatPanel.tsx` | r8-02/r8-04/r8-07 | 消息/审批/错误/恢复同文件 | 拆出子组件，PR 认领避免三方冲突 |
| `ChatMarkdown.tsx` | r8-01/r8-02 | 段路由与 Markdown 组件 | L31/L32/L33/L37 限定 `markdownComponents`，不重写路由 |
| `AgentToolCard/AgentDiffCard/AgentResultCard` | r8-01 | 多映射落同一卡 | L01–L26 同 PR 内统一阈值/状态机 |
| `ComposerContextMeter/ComposerCostPill` | r8-07/r8-08 | 上下文/成本口径 | L136/L158 与 L138/L159 同源；先定唯一阈值 |
| `SettingsMcpPanel.tsx` | r8-05/r8-06 | 设置与 MCP 共文件 | 只追加类/子组件，不重构表单主干 |
| `i18n/messages.{zh-CN,en}.ts` | 全部 | 双写冲突、key 漂移 | 每 PR 只加本域 key；合并前对拍 zh/en 键集 |

### 8.2 CSS 类冲突

- `table` 包裹层（L32）会影响既有 `.ref-md-root table` 选择器（th/td/tbody hover），须限定作用域（r8-02§7.1-2）。
- `ref-tool-card` 扩展（L01）不得覆盖既有 `ref-result-card`/`ref-edit-card` 的同名属性。
- `ref-settings-toggle` 令牌整改（T2）会影响全局开关视觉，需回归设置页。

### 8.3 主题明暗双修

- 所有新增颜色必须同时在 `:root`（暗）与 `data-color-scheme='light'` 段可解析（r8-04§7.3）。
- 交付前明暗双主题实机核对对比度与字间距（r8-02§7、r8-05§8）。

### 8.4 i18n 双写

- 新增文案 key 必须 zh-CN 与 en 同批；禁止裸中英文（r8-01§6.1、r8-04§7.3）。
- `messages.*.ts` 本地其他会话有改动，新增前先确认无重复 key（r8-06§7.1-4）。

### 8.5 数据面/孤儿风险（最高）

- 以下排版若不做后端，会退化为 mock/占位（违反规则）：bash 耗时/artifact（L07/L08）、审批 segments/criticalReason（L72/L78）、错误 kind 透传（L86）、fork 基线（L138）、会话 status（L124）、retryState（L61/L84）、MCP OAuth URL（L114）、a11y axe（L121）、插件 features/shadowed（L117）、settings provenance RPC（L101）。**必须与后端同批或明确挂起**。
- 恢复三态（L134）未落 P0-03 前，禁止用「看起来能跑」替代 `startedToolCallIds` 状态机（r8-07§7.1-5）。

### 8.6 版本/协议风险

- `bash access/changes` **不在 19.4.0**（19.4.1 未发版），本轮挂起（r8-01§7-1）。
- `MessageCounter`/N15/N16 属 19.4.0（W0 后评估）；`ShellDeadline`/`TouchSession`/`hasSeccompTracking`/`resolveTouchScope` 属 HEAD-only，**明确不可做**（r8-10§5.2）。
- 上游 TUI 绘制原语一律不搬（r8-06§6、r8-08§6）。

### 8.7 交互节流与验收

- 所有触发后端请求的按钮 loading/禁用；展开/折叠/复制防重复（AGENTS 交互节流；r8-02§6、r8-06§6.2）。
- 性能：grep 分组、逐词 diff、诊断排序、任务树、表格流式不得在 render 内做 O(n) 解析，沿用 worker/虚拟列表/预计算（r8-01§7-6、r8-02§7.1-3、r8-03§7.2-4）。

---

## 9. 验收清单

> 每个 UI PR 合并前须逐条确认；实机须在独立 git worktree + `pnpm start:debug*` 实例（AGENTS dev worktree 隔离）。

### 9.1 视觉/主题

- [ ] 明暗双主题均实机打开，关键页面对比度达标。
- [ ] 无内联 `style=`（除已登记的 `data-turn-focus-fill-px`/`ChatMarkdown paddingBottom` 历史例外）。
- [ ] 无硬编码 `#hex`/`rgba`/`px` 字号/字重数字（`pnpm run rules:check` + 人工 grep）。
- [ ] 所有颜色/字号/字重/间距/圆角走 `--void-*` 或 `Color/FontSize/FontWeight/Spacing/Radius`。
- [ ] 字间距/行间距不粘连（卡片标题 14/600、行标题 13/600、描述 12/fg-3）。

### 9.2 结构/内容

- [ ] 无空白区块、无重复标题/卡片/字段/徽标/消息。
- [ ] 折叠/展开阈值与余量文案正确（diff 8h/40l、grep 2 文件/12 行、error 4/8 行、edit pending）。
- [ ] 列表渲染均有稳定 key；虚拟化/worker 生效。
- [ ] 徽标不重复、不粘连（source/scope/conflict/status）。

### 9.3 关键页面路径（逐页核对）

- [ ] yuna 聊天面板：工具卡（bash/edit/diff/read/grep/glob/write/find/web_search）与错误气泡（`AgentChatPanel`/`ChatMarkdown`）。
- [ ] 计划/待办：底部 Todo 面板、计划审阅/右侧计划面板、子代理抽屉、后台任务面板。
- [ ] 审批/通知：`ToolApprovalCard`、错误横幅、`StatusToastHost`。
- [ ] 设置：General/Models/Agents/Tools/phase7 等面板字段（provenance/默认恢复/校验/保存反馈）。
- [ ] MCP/市场/浏览器：`SettingsMcpPanel`、`MarketPanel` 四 tab、`SettingsPluginsPanel`、`SettingsBrowserPanel`、relay 卡。
- [ ] 会话：左侧会话列表（Current/Fork/状态徽标）、压缩分隔/折叠卡、恢复失败轮。
- [ ] 状态区：model pill/上下文环/成本 pill/git 分支行/目标/循环条。

### 9.4 交互/请求

- [ ] 所有请求按钮 loading/禁用；失败有可见反馈（非仅 console）。
- [ ] 复制/展开/折叠防重复触发；复制按钮 2s 复位。
- [ ] Modal/Drawer `getContainer` 到窗口/设置根，禁 `document.body`。
- [ ] i18n zh-CN/en 键同批、无裸文案。

### 9.5 回归/测试

- [ ] 受影响 Jest 通过；纯函数（阈值/排序/归一化/分级）表驱动用例。
- [ ] `pnpm run typecheck`、`pnpm run lint -- <改动文件>`、`pnpm run rules:check` 通过。
- [ ] 合并回归锚点对齐 R3-05 基线（157 套件/1584 用例，不新增失败）。

---

## 10. 结论

1. **总映射 164 项、新候选 114 项（去重后 111）、建议立即 46 项、Top20 见 §5**。R8 的价值不在「重建 UI」，而在把上游的信息架构、字段顺序、折叠阈值、状态语义、文案与令牌映射补齐到下游 yuna 现有六类工具卡/消息流/计划面/设置面/市场面上。
2. **落地顺序建议**：先做 W1 纯前端/纯逻辑（键位规范化/冲突、上下文分级、token 单源、Todo 阶段窗口、子代理匹配、会话徽标、压缩对比、代码复制、审批作用域、设置默认恢复/保存反馈、徽标统一）；再随后端补 W2（bash 耗时/exit、审批 segments、错误 kind 展示、额度文案、重试态、provenance/scope、fork 基线、MCP OAuth、a11y、插件 features）；19.4.1-only 与产品待决项挂 W3。
3. **设计系统必须前置收敛**：T1 主题令牌重复、T2/T3/T4 硬编码、T5 完成色语义错位、T6/T7/T10 内联/私色，须在对应 PR 内一并整改，禁止新增漂移。
4. **最高风险是数据面与多轨并改**：所有需后端字段的排版候选必须与后端同批，禁止孤儿/mock；`index.css`/主题/`AgentChatPanel`/`ChatMarkdown`/i18n 需按冲突矩阵认领，合并前后做明暗双主题实机验收。

---

*证据边界：本文仅汇总 r8-01..10 与 66/67/68 的只读结论；未运行构建/测试/安装，未修改业务代码、上游仓库或其他文档。引用一律以源文件与 `文件:行号` 为准，未确认项随各源 §7 单列。*
