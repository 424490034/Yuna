# R8-02 会话/消息/Markdown 排版：OMP → IDE 搬运设计

- 轮次：第十一轮 OMP 同步 · 第八轮（R8-02）
- 上游（只读）：`D:\code\oh-my-pi`，交付目标 `v19.4.0`（`v19.4.1` 未发版，禁用）；本文行号均指 `v19.4.0`。
- 下游：`D:\code\me\yuan-platform`（分支 `vite`，工作区有未提交改动；本文只读，行号以 `HEAD` 为准）。
- 性质：**只写文档**；不改业务代码、不提交、不安装、不构建、不触碰上游工作区。
- 口径：`文件:行号` 为证据；未确认项单列在 §7.3，禁止臆测。

---

## 1. 结论摘要

1. **上游是终端 TUI 的“行（Row）渲染”模型，下游是 React/DOM 的消息流**。上游 `renderMarkdownFrame` 按宽度把 Markdown 渲染成定宽字符行（`packages/tui/src/text/markdown/render.ts:949`），排版决策（列宽、缩进、边框、稳定行前缀）与终端强绑定；**不能代码级搬运**，只能搬“结构决策”和可抽出的纯逻辑（表格收窄、流式收尾、thinking 折叠、噪声剔除、错误折叠）。
2. **下游已完成度和上游同源**：消息气泡（`UserMessageBubble`/`AssistantMessageBody`）、`ChatMarkdown`（`react-markdown` + `remark-gfm`）、块级增量缓存（`markdownBlockCache`）、三态思考块（`ComposerThoughtBlock`）、8 行错误折叠（`AgentErrorBubble`）、rAF 流式节流（`streamingStore`）、长会话窗口回收（`chatVirtualWindow`）、媒体附件（`MediaAttachmentView`）均已存在。**本轮大部分是“对齐 + 补缺”，不是重建**。
3. **真实缺口集中在 7 处**：代码块复制/语言标签、宽表格横向溢出、thinking 正文 prose-only 去围栏与注释噪声、流式未闭合链接/表格行的投机收尾、流式代码围栏增量稳定、思考 tok/s 徽标、错误气泡内的 Copy error / Switch model / recovered 提示。
4. 本文产出 **20 项排版映射**、**12 项新可搬运候选**，其中 **建议立即 6 项**（代码复制、语言标签、表格溢出、thinking prose-only、错误气泡增强、图片视口上限）。
5. **主题强约束**：新增 UI 一律落 `features/yuna/styles/index.css`，只用 `--void-*` 令牌与既有共享类；TS 侧颜色/字号/字重走 `src/renderer/src/styles/Color.ts`、`FontSize.ts`、`FontWeight.ts`；**禁止内联样式与硬编码颜色/字号/字重**（现有 `data-turn-focus-fill-px` 内联是历史例外，不得扩散）。

---

## 2. 上游排版盘点

上游 `packages/coding-agent` 的 `ui/transcript/messages/*` 定义消息节点，`ui/styles/messages/*` 定义终端绘制。核心是“消息角色 → 子节点序列 → 终端行”。

### 2.1 消息角色布局

- **user**：带填充背景的气泡卡片；图片缩略图在 Markdown 之上，底部右下角是 steered/reaction 徽标；工具体现在 `UserTools`（Copy / Edit & resend / 时间）。证据：`packages/coding-agent/src/ui/transcript/messages/user-message.tsx:39`（`UserMessageModel`）、`:48`（`synthetic`）、`:50`（`liveSteered`）、`:60`（`reaction`）、`:86`（`UserTools`）、`:96`（`copy-message`）、`:104`（`edit-turn`）、`:234`；绘制 `packages/coding-agent/src/ui/styles/messages/user.ts`（`bubbleMarkdown` / 上下填充行 / 徽标占顶行）。
- **assistant**：一个 `col`（角色 `omp.assistant`），子节点按顺序：Markdown 文本块 → thinking 折叠 section → 图片 → 工具结果图片 → 回合错误卡 → markers（served model / cache miss）→ `↺ rewound` → usage 行。证据：`packages/coding-agent/src/ui/transcript/messages/assistant-message.tsx:1-27`（文档头）、`:69`（`ERROR_PREVIEW_ROWS=8`）；绘制 `packages/coding-agent/src/ui/styles/messages/assistant.ts`（`paintAssistant`）。
- **notices / status**：`Notice`/`NoticeLine`（带 tone 的单行）、`StatusBlock`（彩色分段行）、`MessageNotice`（严重度卡片）、`TangentResult`（`/tan` 任务完成面包屑，19.4.0 新增）。证据：`packages/coding-agent/src/ui/transcript/messages/notices.tsx:61`、`:103`、`:128`、`:245`、`:336`。
- **历史折叠点（compaction/handoff/branch）**：可折叠 `SummaryDivider`，终端绘制居中带标签的细线。证据：`packages/coding-agent/src/ui/transcript/messages/summaries.tsx:30`；绘制 `packages/coding-agent/src/ui/styles/messages/summary.ts`。
- **framed 卡片（扩展/hook）**：圆角描边 + `customMessageBg` 填充 + 粗体标签 + Markdown 正文，折叠到首几行 + `…`。证据：`packages/coding-agent/src/ui/styles/messages/frame.ts`。

### 2.2 thinking / 推理块

- **流式态**：`Thinking…` + starburst 动画 + 计时器 + tok/s；**完成态**：`Thought for 12s`；`hideThinking` 只留 live head，`expandThinking` 保留展开；`proseOnlyThinking` 把围栏代码折叠成省略号。证据：`assistant-message.tsx:86`（`hideThinking`）、`:88`（`expandThinking`）、`:90`（`proseOnlyThinking`）、`:283`（`thoughtLabel`）；绘制 `assistant.ts`（PULSE 帧 `:44`、速度上限 `:46`）。
- **性能核心**：`formatThinkingForDisplay` 对“追加增量”做增量折叠，带 4 槽 MRU、`<!-- -->` 空注释噪声剔除、`MAX_RESUME_PARTIAL_BYTES=8192` 退化保护。证据：`packages/coding-agent/src/session/transcript/thinking-display.ts:171`、`:252`、`:338`。
- **tok/s 计量**：`ThinkingSpeedTracker`（3s 窗口平均、上限 200）与 `ThinkingRateMeter`（按 provider 累计 token 求增率）。证据：`packages/coding-agent/src/session/transcript/thinking-speed.ts:20`、`:57`。
- collab-web 侧是更朴素的 `ThinkingBlock`（点击展开、`redacted` 变体）。证据：`packages/collab-web/src/components/transcript/ThinkingBlock.tsx:5`。

### 2.3 Markdown 块（表格 / 代码 / 列表 / 链接 / 图片）

- **表格**：列宽按“自然宽 → 向最长单词收窄（`MAX_WORD=30`）→ 仍放不下就换行 → 低于每列 1 格则退化为源码”拟合；流式末行有“生长单元格”保持高度。证据：`packages/tui/src/text/markdown/table.ts:10`、`:127`；`render.ts` 的 `growingTable`；`packages/tui/src/text/markdown/stream.ts:278`（`growingTableCell`）。
- **代码块**：`codeFrame` 用虚线发丝线 + 语言标签替代字面 ``` 行；`codeIndent=0` 时正文与围栏行落到列 0，便于整段复制仍是 Markdown；高亮走 `highlightCode`。证据：`render.ts:98`（`codeFrame` 选项）、`:352`（`frameBar`）、`:363`（`renderCode`）。
- **列表 / 引用 / 标题 / 分隔线 / 数学**：列表挂行缩进、引用画左边框、标题分级（H1 加粗下划线）、分隔线宽度上限 `MAX_RULE=80`、display math 排版成行。证据：`render.ts:115`、`:254`、`:483`、`:504`、`:512`。
- **链接**：可选 OSC 8 超链接；`linkUrls` 在“标签≠href”时补 ` (href)`；宿主可控扩展协议链接。证据：`render.ts:41`（`MarkdownOptions`）与 `render.ts` 的 `linkUrls` / `drawsLinkUrls`；行内实现见 `packages/tui/src/text/markdown/inline.ts`。
- **图片 / 媒体**：内联图片默认最大 `100` 列、`20` 行，且受视口 `60%` 行高约束；工具结果图片与媒体路径合并展示。证据：`packages/coding-agent/src/ui/transcript/messages/image.tsx:52`、`:55`、`:70`（`resolveBounds` 视口 60%）；`assistant-message.tsx` 的 `toolResultMedia` 分支。

### 2.4 流式增量

- **稳定头 + 增量词法**：`renderMarkdownFrame` 返回 `{ rows, stable }`，把最后一块之前的 block 定为稳定前缀，只重渲染尾块；`settledCount` 判定可定稿的顶层 token。证据：`render.ts:693`（`MarkdownFrame`）、`:707`（`settledCount`）、`:949`。
- **投机收尾**：源是文档前缀时，未闭合链接补 `)`、未闭合数学补闭合符，使流式不闪断。证据：`stream.ts:253`（`speculativeStreamingSource`）。
- **表格整行 hold**：终端每帧都排整行，故在行未结束前暂缓最后一行表格。证据：`stream.ts:100`（`holdPartialTableRow`）。
- **孤立闭合围栏修复**：某些模型（Gemini）会输出无开头围栏的孤立 ```，`repairOrphanClosingFence` 在“明确富文档形态”下修复。证据：`stream.ts:317`。
- **流式代码围栏稳定前缀**：19.4.0 新增 `streamingFence`，已闭合的代码行可提前稳定。证据：`render.ts:420`。

### 2.5 引用 / 附件

- 用户侧把图片、文件、技能、模型提及渲染成 chip；附件按位置对应 `[Image #N]` 标记。证据：`user-message.tsx:39-75`（`images` / `imageLinks` / `skillPath` / `magicKeywords`）。
- Markdown 引用式链接由 `linkDefinitions` 整篇解析，跨块引用不会失效（这也是下游块拆分需要“禁用拆分”的场景，见 §3.2）。

### 2.6 复制 / 折叠 / 长消息截断

- **复制**：assistant 的 turn hold 菜单有 `Copy reply`（只拼文本块）与 `Copy error`；user 有 `Copy message`。证据：`assistant-message.tsx` 的 `onAction`（`copy-answer`/`copy-error`）、`user-message.tsx:96`/`:213`。
- **折叠**：thinking 折叠、framed 卡片折到 `collapseAfterLines` + `…`、`synthetic` 输入折叠成一行 summary。证据：`frame.ts`（`collapseAfterLines`）、`user-message.tsx`（`SyntheticMessage`）。
- **截断**：错误保留 8 行 + `… +N more lines`；user 气泡不截断（整段可滚动历史）。证据：`assistant.ts:69`（`errorRows`）、`assistant-message.tsx:667`。

### 2.7 错误 / 通知 / 摘要

- **回合错误**：`Error: …` 卡（状态码 chip + 消息 + Retry / Copy error / Switch model），中止标签，恢复重试 section。证据：`assistant-message.tsx:257`（`errorParts`）、`assistant.ts:69`（`errorRows`）。
- **服务端错误解析**：首行 `500 upstream overloaded` 提取 3 位状态码，去重“下一行是上一行更详细重复”的行。证据：`assistant-message.tsx:257`。
- **摘要分割线**：见 §2.1。

---

## 3. 下游现状

### 3.1 消息列表

- 面板 `AgentChatPanel` 在 `hasConversation` 时渲染 `.ref-messages` → `.ref-messages-track`，逐行（`ref-msg-slot`）渲染；无对话时消息轨道不渲染，空态由 `.ref-center--empty-agent` + hero/composer 承担。证据：`src/renderer/packages/ide/src/features/yuna/components/panel/AgentChatPanel.tsx:3343-3382`（`messagesEl`）、`:3353`（top sentinel）；`styles/index.css:4064-4078`（`--empty-agent` / `hero-spacer` / `command-stack`）。
- user 行：`UserMessageBubble` + `TurnActionsBar`；assistant 行：`AssistantMessageBody` 内 `ChatMarkdown`，之后 `ref-msg-actions-row`（朗读/侧问/审阅），失败轮有独立重试行与 aborted 标签。证据：`AgentChatPanel.tsx:2277`（UserMessageBubble）、`:2391`（ChatMarkdown）、`:2426`（actions row）、`:2472`（失败重试）、`:2501`（aborted）、`:2505`（system event）。
- 布局/密度：slot 最大宽 `720px`；track 间距 `20/22px`；sticky 用户气泡；左侧轮次时间轴；行级 `content-visibility` 惰性布局与向上懒加载。证据：`styles/index.css:4528`（slot 720）、`:4335`（track gap 20/22）、`:4493`（`--lazy`）、`:4568`（sticky）；`utils/chatVirtualWindow.ts:7`（最多挂载 120 行）、`:31`、`:43`。

### 3.2 Markdown 渲染

- `ChatMarkdown` 使用 `react-markdown` + `remark-gfm`；自定义组件覆盖 `a`（外开浏览器）、`ul`/`ol`/`li`（过滤不可见节点）、`hr`、`pre`（dynamic-ui 围栏分流、代码内 URL 互链、大代码块 Shiki worker）。证据：`ChatMarkdown.tsx:276`（`markdownComponents`）、`:258`（`MarkdownAnchor`）、`:167`（Shiki 阈值 2000 字符）、`:170`（防抖 220ms）、`:198`（`ShikiCodeFence`）。
- **块级增量 + 缓存**：`markdownBlockCache` 只消费追加增量，已定稿块按“源文本 + 明暗主题”复用节点，LRU 上限 500；引用式链接命中则禁用拆分整体渲染。证据：`utils/markdownBlockCache.ts:12`、`:162`（`advanceMarkdownBlocks`）、`:196`（LRU）、`:216`（`resolveMarkdownFrame`）。
- **流式组件**：`TypewriterMd` 做打字机 + 增量块；未闭合围栏走 `AgentStreamingFenceCard`。证据：`ChatMarkdown.tsx:690`；`components/panel/AgentStreamingFenceCard.tsx`（文件存在）。
- **Markdown 样式**：`.ref-md-root` 统一正文/标题/列表/引用/表格/代码/链接。证据：`styles/index.css:5774`（根）、`:5834-5872`（标题/列表/hr）、`:5876`（pre）、`:5892`/`:5898`（code/行内 code）、`:5940-5984`（表格）、`:5987`（blockquote）。

### 3.3 thinking

- `ComposerThoughtBlock` 三态 `preview | expanded | collapsed`：preview 默认限量滚动并粘底，expanded 不限高，collapsed 只留 head；`followingToolLikeWork` 时自动收成 summary（用户手动 toggle 后不再覆盖）；done 显示 token 用量。证据：`components/panel/ComposerThoughtBlock.tsx:17`（状态）、`:38`（组件）、`:142`（toggle）、`:73-81`（自动折叠）。
- 高度：preview `max-height:140px`，通用 reasoning `max-height:236px`，expanded `none`。证据：`styles/index.css:5578`、`:5581`、`:5609-5616`。
- 正文走 `ReactMarkdown`，另用 `stripDynamicUiFences` 剥离可视化围栏草稿。证据：`ComposerThoughtBlock.tsx` 的 `reasoningBody` / `stripDynamicUiFences`（widgetBlockUtils）。
- 实时思考经 `streamingStore` 的 `streamingThinking` / `thinkingTick` 通道进入。证据：`utils/streamingStore.ts:93`、`:130-146`。

### 3.4 流式

- `streamingStore` 用 `useSyncExternalStore` + `requestAnimationFrame` 合并写入（committed/pending 双快照），避免每 delta 重渲染；有 `flush()` 供流结束同步清空。证据：`utils/streamingStore.ts:61`（flush）、`:93`（store）、`:130`（hooks）。
- `LiveAssistantTail` 独立订阅 streamingStore，按 delta 只重渲染自身；`ChatMarkdown` 有 `typewriter`/`showAgentWorking`/`liveAgentBlocksState` 分支。证据：`components/panel/LiveAssistantTail.tsx:1`、`:70-72`、`:149`、`:218`。

### 3.5 附件 / 图片 / 媒体

- 用户消息 parts：`text / file_ref / image_ref / command / skill_invoke / knowledge_base_ref / knowledge_item_ref / model_mention_ref`，持久化优先级与 wire 文本互转。证据：`utils/messageParts.ts:72-80`、`:122`（`segmentsToParts`）、`:197`（`partsToSegments`）。
- 渲染：`UserMessageRich` 渲染 chip 与文本；文本区 `-webkit-line-clamp: 3` 截断。证据：`components/panel/UserMessageRich.tsx:29`；`styles/index.css:5244-5253`。
- 媒体：`AgentMediaAttachments` → `MediaAttachmentView`：图片缩略图 `max-width:208px; max-height:140px`；音频/视频内联 `<audio>/<video controls>`；不可读降级芯片。证据：`components/panel/media/AgentMediaAttachments.tsx:44`；`components/panel/media/MediaAttachmentView.tsx:74`（image）、`:113`（audio/video）；`styles/index.css:45692`（thumb）、`:45717`（thumb-img）。

### 3.6 错误 / 折叠 / 截断 / 空态

- 错误气泡：`AgentErrorBubble` 超 8 行折叠为可见 + `… +N more lines`，点击展开；纯函数 `splitErrorBubbleLines`。证据：`components/panel/AgentErrorBubble.tsx:19`；`components/panel/errorBubbleLines.ts:8`、`:25`。
- 失败轮元信息（HTTP code / error code）+ Retry 按钮、aborted 标签、system event 标签。证据：`AgentChatPanel.tsx:2472-2505`。
- 空态：hero 空态（§3.1），消息轨道不渲染空占位。
- 长会话：最多挂载 120 行 / 视口 5 倍高度 + 800px，带滞回。证据：`utils/chatVirtualWindow.ts:7-10`、`:43`。

---

## 4. 排版映射表

> “差距”= 下游相对上游设计缺什么；“搬运设计”给结构/顺序/密度/截断/交互落点。上游为终端行模型，除纯逻辑外均做语义映射。

| # | OMP 设计（证据） | 下游组件/类/令牌 | 差距 | 搬运设计 |
|---|---|---|---|---|
| 1 | 角色布局：user=填充气泡、assistant=col 顺序块、notice=状态行、summary=分割线（`user-message.tsx:39`、`assistant-message.tsx:1-27`、`notices.tsx:61/128`、`summaries.tsx:30`） | `ref-msg-slot--user/--assistant`、`UserMessageBubble`、`AssistantMessageBody`、`.ref-md-root`（`index.css:4528`、`AgentChatPanel.tsx:2277/2391`） | 下游有 preflight/outcome 拆分、sticky、时间轴，比上游更复杂；notice/summary 无统一语义角色 | 不搬上游线性布局；保留 split+sticky；把上游 notice/summary 语义归并到现有 `CompactionDividerCard`/`SubAgentDigestCard`，统一加 `role`/`aria` |
| 2 | user 气泡：图片→Markdown→徽标→工具行（copy/edit/time）（`user-message.tsx:86-104/234`） | `UserMessageRich`、`TurnActionsBar`（`UserMessageRich.tsx:29`、`TurnActionsBar.tsx:34`） | 图片以 chip 呈现；无 steered/reaction 徽标；copy/edit 在气泡外 | 保持 chip + 气泡外工具条；可选把 Copy/Edit 悬浮进气泡复用 `TurnActionsBar`；不搬 reaction（无该语义） |
| 3 | assistant 块顺序 text→thinking→image→error→marker→usage（`assistant-message.tsx:1-27`） | `ChatMarkdown` 段顺序（markdown/thinking_group/diff/command/file_edit/tool_call/plan_todo）+ `ref-msg-actions-row`（`ChatMarkdown.tsx:1169` 等、`AgentChatPanel.tsx:2426`） | 无 served-model/cache-miss marker、无内嵌 usage 行 | 保留下游顺序；usage 已由 `AgentChatUsageBar` 承担；不搬 marker（无对应域） |
| 4 | thinking 折叠：live `Thinking…`+计时+tok/s，done `Thought for 12s`；hide/expand（`assistant-message.tsx:86/88/90/283`） | `ComposerThoughtBlock` 三态 + `thought.thinking`/`thought.for`（`ComposerThoughtBlock.tsx:17/38/142`） | 无 starburst、无 tok/s、无 hide 快捷键 | 保留三态；补 tok/s（见 C8）；不搬 hide（下游折叠已覆盖） |
| 5 | thinking 增量 fold + 注释噪声 + 8192 退化（`thinking-display.ts:171/252/338`） | `ComposerThoughtBlock` 每次全量 `ReactMarkdown`（`ComposerThoughtBlock.tsx` reasoningBody） | 无增量 fold、无 `<!-- -->` 噪声剔除 | 抽纯函数 `thinkingDisplayCore`：先剔注释噪声，再做 fence 感知折叠；组件接结果（C6） |
| 6 | 表格收窄 `MAX_WORD=30` + box grid + 生长单元格（`table.ts:10/127`、`stream.ts:278`） | `.ref-md-root table` 仅 `width:100%;overflow:hidden`（`index.css:5940`） | 无横向滚动容器；长内容可能溢出/挤压；无生长单元格 | 给 `table` 组件包 `ref-md-table-scroll` 横向滚动 + 列宽上限；流式末行 hold（C3/C5） |
| 7 | 代码块 `codeFrame` 发丝线+语言标签、literal 复制（`render.ts:98/352/363`） | `.ref-md-root pre`（`index.css:5876`）+ 大块 Shiki（`ChatMarkdown.tsx:167/198`） | 无语言标签、无复制按钮 | 在 `pre` 增加语言头与 Copy 按钮，复用 base `CodeBlock` 的复制逻辑（C1/C2）；Shiki 保留 |
| 8 | 列表挂行、引用边框、标题分级、hr 上限 80、display math（`render.ts:115/254/483/504/512`） | `.ref-md-root ul/ol/li/h1-3/blockquote/hr`（`index.css:5834-5872/5987`） | 无 display math / latex | 保持 CSS；不搬 math（下游无 latex 依赖） |
| 9 | 链接 OSC8、`linkUrls` 后缀、相对链接解析、扩展协议（`render.ts:41` + inline） | `MarkdownAnchor` 外开浏览器（`ChatMarkdown.tsx:258/276`）、代码内 URL 互链（`ChatMarkdown.tsx` pre 分支） | 无 ` (href)` 后缀；扩展协议不适用 | 保持外开；可选显示 href 后缀（低价值，暂不排期） |
| 10 | 图片/媒体：100 列 / 20 行 / 视口 60%；工具结果图与 media 路径（`image.tsx:52/55/70`） | `MediaAttachmentView` thumb `208×140`、`AgentMediaAttachments`（`MediaAttachmentView.tsx:74/113`、`AgentMediaAttachments.tsx:44`） | 无视口自适应上限；无大小上限随窗口变化 | 加“视口 60% 高度”上限 + thumb 上限常量（C11）；保留 mediaPath/displayTargets |
| 11 | 流式：稳定头 + 增量词法 + 投机收尾 + 表格 hold + 代码围栏稳定（`render.ts:693/707/420`、`stream.ts:100/253`） | `markdownBlockCache` + `TypewriterMd`（`markdownBlockCache.ts:162/216`、`ChatMarkdown.tsx:690`） | 无投机收尾、无表格行 hold、开放围栏留在 liveTail 每帧重解析 | 新增 `markdownStreamCore` 纯函数：投机收尾 + 表格 hold；代码围栏稳定（C4/C5/C9） |
| 12 | 流式节流：rAF / 追加 / 思考 tick | `streamingStore` rAF 合并（`streamingStore.ts:61/93`） | 已对齐 | 仅作对比参考，无动作 |
| 13 | 错误卡：状态码 chip + 消息 + Retry/Copy error/Switch model + 8 行折叠 + abort + recovered（`assistant-message.tsx:69/257`、`assistant.ts:69`） | `AgentErrorBubble` 8 行折叠 + 失败行 HTTP code/Retry + aborted 标签（`AgentErrorBubble.tsx:19`、`errorBubbleLines.ts:8`、`AgentChatPanel.tsx:2472/2501`） | 无 Copy error / Switch model（气泡内）、无 recovered-retry 提示、状态码未独立成 chip | 补 Copy error；可选 recovered 提示与状态码 chip（C10） |
| 14 | 复制/折叠：copy answer/copy error、user copy/edit、framed/synthetic 折叠 | `TurnActionsBar`（copy/edit/retry/continue/rewind/fork）、`SubAgentDigestCard` | 代码块无复制；copy answer 已具备 | 补代码复制（C1）；保持 turn actions |
| 15 | 截断：error 8 行；user 不截断；synthetic 单行 summary | user clamp 3 行（`index.css:5244-5253`）；error 8 行；`SubAgentDigestCard` 折叠 | 下游 user 截断更激进（有意） | 保留下游 3 行；仅把阈值提为常量便于统一（非必须） |
| 16 | 通知：Notice/StatusBlock/MessageNotice/TangentResult（`notices.tsx:61/103/128/245/336`） | system event 标签、`StatusToastHost`、`CompactionNoticeCard`、async job 卡（`AgentChatPanel.tsx:2505`） | 无统一 StatusBlock；`/tan` 结果无对应行 | 可选：用 `TangentResult` 风格做后台任务完成行（已有 async job 卡，价值中） |
| 17 | 摘要分割线 `SummaryDivider`（`summaries.tsx:30`、`styles/summary.ts`） | `CompactionDividerCard`、`CompactionNoticeCard`（文件存在） | 视觉一致性未核对 | 保持；实机明暗双主题核对（§7.3） |
| 18 | 空态：空 prompt 不绘制（`styles/user.ts` 文档头） | hero 空态 `.ref-center--empty-agent`（`index.css:4064-4078`） | 下游有 hero 空态 | 无动作 |
| 19 | 图片尺寸上限 100 列/20 行/视口 60%（`image.tsx:52/55/70`） | thumb `208×140`（`index.css:45717`） | 无随视口变化 | 与 #10 合并实现（C11） |
| 20 | 流式未闭合围栏稳定前缀（`render.ts:420`） | `AgentStreamingFenceCard` 骨架（文件存在）；开放围栏在 liveTail 重解析 | 无增量稳定 | 见 C9 |

---

## 5. 新可搬运候选

> 价值：P1 高 / P2 中；工作量：S ≤1 人日、M 2–4 人日；“建议”=是否建议立即。落点仅列文件/模块，不含实现。

| 编号 | 候选 | 价值 | 工作量 | 风险 | 建议 | 落点 | 测试 |
|---|---|---|---|---|---|---|---|
| C1 | 代码块一键复制（围栏） | P1 | S | 低（复用 base `CodeBlock` 复制逻辑） | **立即** | `ChatMarkdown.tsx` `markdownComponents.pre` + 新 `ChatCodeFence`；`index.css` 用 `--void-*` | Jest 渲染 + 点击复制调用 |
| C2 | 代码块语言标签/头部 | P2 | S | 低 | **立即** | 同 C1 | snapshot + 无语言降级 |
| C3 | 宽表格横向滚动 + 列宽上限 | P1 | S–M | 中（`table` 包 wrapper 影响既有样式/选择器） | **立即** | `markdownComponents.table` + `.ref-md-table-scroll`；`index.css` | DOM 结构 + 溢出场景 |
| C4 | 流式投机收尾（未闭合链接/行内数学补全） | P2 | M | 中（错误补全会误导，需严格边界） | 次批 | 新 `utils/markdownStreamCore.ts` | 纯函数：链接/转义/代码内不误判 |
| C5 | 流式表格整行 hold + 生长单元格 | P2 | M | 中（与 `markdownBlockCache` 块拆分交互） | 次批 | `markdownStreamCore` + `markdownBlockCache` | 纯函数 + soak |
| C6 | thinking 正文 prose-only 去围栏 + 注释噪声剔除 | P1 | S | 低 | **立即** | 新 `utils/thinkingDisplayCore.ts` + `ComposerThoughtBlock` | 纯函数：围栏/注释/空块 |
| C7 | thinking 完成自动收成单行（对齐 `followingToolLikeWork`） | P2 | S | 低（组件已有自动收，补“完成即收”） | 次批 | `ComposerThoughtBlock` | 组件行为（手动 toggle 不被覆盖） |
| C8 | 思考 tok/s 徽标 | P2 | M | 中（需 reasoning token 增量来源） | 次批 | `ComposerThoughtBlock` + `streamingStore` | 计量纯函数（窗口/上限） |
| C9 | 流式代码围栏增量稳定（已闭合行提前定稿） | P2 | M | 中（高亮状态需按行累积） | 次批 | `markdownBlockCache`（允许 fenceOpen 内已闭合行晋升） | soak/perf 回归 |
| C10 | 错误气泡 Copy error / Switch model / recovered 提示 | P1 | M | 中（动作接线与轮次动作去重） | **立即** | `AgentErrorBubble` + `AgentChatPanel` 失败行 | 组件 + 动作调用 |
| C11 | 图片/媒体视口上限（60% 高）+ thumb 上限常量 | P2 | S | 低 | **立即** | `MediaAttachmentView` + `index.css` | 尺寸边界 + 视口变化 |
| C12 | 表格/代码块无障碍 role 与键盘（滚动区可聚焦、拷贝按钮 aria） | P2 | S | 低 | 次批 | `ChatMarkdown` | a11y 断言 |

> 说明：代码围栏内 URL 互链（`splitCodeTextByUrlParts`）与 `MarkdownAnchor` 外开已具备，不列为候选；`@`提及/fleet chip 属上游 Agent Hub 域，下游无对应，**N/A**。

---

## 6. 主题/组件落点

- **样式**：所有新增视觉只追加到 `src/renderer/packages/ide/src/features/yuna/styles/index.css`，只用 `--void-*` 令牌（如 `--void-border-soft`、`--void-bg-1`、`--void-fg-2`、`--void-radius-sm/md` 等，见 `styles/tokens.css`）与既有共享类（`ref-md-root`、`ref-msg-media-*`、`ref-turn-actions*`）。证据：`index.css:5940`（表格）、`:5876`（pre）、`:45692/45717`（媒体）。
- **颜色/字号/字重**：TS 侧取值走 `src/renderer/src/styles/Color.ts`、`FontSize.ts`、`FontWeight.ts`（三者均存在）。禁止在组件内硬编码 `#hex` / `px` 字号 / `font-weight` 数字（现有 CSS 中的 px 属既有约定，新增应优先令牌）。
- **禁内联样式**：`ChatMarkdown` / `AgentChatPanel` 现有 `style={{ paddingBottom }}` 属历史填充高度例外（`ChatMarkdown.tsx:917-918`、`AgentChatPanel.tsx:2382`），**新增代码不得扩散**，改用 class 或 CSS 变量。
- **组件放置**：`ChatMarkdown` 的子组件放 `features/yuna/components/panel/`（如 `ChatCodeFence.tsx`），纯逻辑放 `features/yuna/utils/`（如 `markdownStreamCore.ts`、`thinkingDisplayCore.ts`）；遵循每文件 ≤250 行、单一职责。
- **交互节流**：复制/展开等点击动作按项目规则做进行中禁用/防抖（复制按钮 2s 复位，参考 base `CodeBlock` 的 `COPY_RESET_DELAY`）；流式相关沿用 `streamingStore` 的 rAF 合并。
- **明暗双主题**：交付前必须在明暗两套主题实机核对表格/代码块/thinking/错误卡间距与对比度。

---

## 7. 风险与待决

### 7.1 主要风险

1. **渲染器语义差异**：上游自研词法/行渲染，下游 `react-markdown` + `remark-gfm`；投机收尾、表格收窄等算法不能照搬，只能移植“决策”并做等价对拍，否则会出现与上游不一致的边界（如 HTML 块、孤立围栏）。
2. **`table` wrapper 回归**：`markdownComponents` 未覆盖 `table`，新增包裹层会影响既有 `.ref-md-root table` 选择器（如 `th/td` 内边距、`tbody tr:hover`），需限定作用域。
3. **流式性能**：开放围栏/表格进 liveTail 每帧重解析是现有结构；若不引入稳定头，长代码块流式会 O(n²)，C9 必须先补 soak 基线。
4. **错误动作去重**：C10 的 Copy error / Switch model 需与 `TurnActionsBar` 既有 copy/retry 去重，避免双入口与重复请求。
5. **无障碍**：新增滚动容器/复制按钮需 `role`/`tabIndex`/`aria-label`，否则键盘用户不可达。

### 7.2 待决（需 Sir/产品拍板）

- C6 prose-only 是否默认开启（上游默认 true；下游思考块可能希望保留代码）。
- C10 气泡内是否内置 Switch model（可能与会话级模型选择冲突）。
- C8 是否引入 tok/s（上游有 provider 增量才显示，需确认下游 reasoning token 可得性）。
- C3 表格横向滚动 vs 收窄换行的产品偏好（上游收窄、下游浏览器自动布局）。

### 7.3 未确认项（单列，不臆测）

1. 上游 `ui/shell/transcript.tsx` 的最终消息顺序未逐行核对（`git grep` 未在该文件命中 `AssistantMessageBlock` 等符号）；角色布局结论来自各 message 组件与 styles 文档头，未以 shell 组装顺序二次确认。
2. `CompactionDividerCard`/`CompactionNoticeCard` 与上游 `SummaryDivider` 的视觉一致性未实机核对。
3. 下游 `react-markdown` 对 GFM 表格 `align` 的实际输出与 CSS `th[align]` 规则匹配情况未实测（CSS 已备 `:5964-5972`）。
4. base `CodeBlock`（含复制）当前是否被其他聊天路径复用未完全枚举；C1 复用前需确认无样式耦合。
5. `thinking` 的 tok/s 数据源（`reasoningTokens`）在下游 IPC 类型中是否可用未确认。

---

## 8. 结论

- 上游会话/消息/Markdown 排版是**终端行渲染**，下游是 **React/DOM 消息流**；本轮价值在“**语义对齐 + 纯逻辑补缺**”，而非移植上游代码。
- 下游已覆盖消息气泡、ChatMarkdown、块级增量缓存、三态思考、8 行错误折叠、rAF 流式、虚拟窗口、媒体附件；**真正缺口是代码复制/语言标签、宽表格溢出、thinking prose-only/噪声、投机流式、表格 hold、tok/s、错误气泡增强**。
- 产出 **20 项映射**、**12 项候选**、**建议立即 6 项**（C1/C2/C3/C6/C10/C11）。
- 所有新增 UI 遵守 yuna 主题约束（`index.css` + `--void-*` + `Color/FontSize/FontWeight`，禁内联/硬编码），并补齐 Jest 纯函数/组件测试与明暗双主题实机验收。
