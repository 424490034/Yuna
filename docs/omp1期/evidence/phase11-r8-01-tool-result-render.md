# 第十一轮 R8-01：工具结果渲染/排版 OMP→IDE 搬运设计

> 角色：第十一轮 OMP 同步第八轮（R8）探索代理 R8-01。
> 上游只读：`D:\code\oh-my-pi`，**交付目标 tag `v19.4.0`**（工作区 HEAD 为 `v19.4.1-636`，其中渲染层有 19.4.1 未发版增量，本文一律以 `git show v19.4.0:<path>` 取数，不采用 19.4.1）。
> 下游：`D:\code\me\yuan-platform`（分支 `vite`，工作区含其他会话未提交改动）。下游源码统一用 `git show HEAD:<path>` 只读核对。
> 性质：**只写本文件**；不改业务代码、不提交、不安装、不构建、不运行实例。
> 输入：`66`（P0/P1）、`67`（§4/§5）、`68`（§3）、`evidence/phase11-r5-01-tool-schemas.md`、`evidence/phase11-r7-01-mcp-autonomous-install.md`、下游 yuna 聊天渲染源码。
> 日期：2026-12-03。

---

## 1. 结论摘要

1. 上游工具结果渲染是**两层结构**：`src/ui/tools/*.tsx` 的 presenter 只产出语义 `ToolView`（head 事实 + body 节点 + preview/term 事实），`src/ui/styles/tools/*` 的 look 才决定边框、着色、行号、折叠和剪辑；`packages/tui` 的 `tool`/`diff`/`code` painter 提供通用绘制。因此可搬运的是**信息架构、字段顺序、阈值与文案**，不是 TUI 代码。
2. 上游 7 类工具各有专门的排版语义：bash（运行盒+尾部输出+foot 事实）、edit（按文件 diff 卡+诊断）、read（行号代码单元+markdown/图片）、grep（按文件分组树+匹配行）、glob（路径列表/芯片）、write（行号源码+图元 fence）、find/web_search（检索卡）。通用 fallback 只给参数摘要与原始输出。
3. **交付版本口径修正**：`bash` 的 `access`/`changes` 渲染**不在 v19.4.0**（v19.4.0 的 `BashDetails` 无这两个字段，见 `packages/coding-agent/src/ui/tools/bash.tsx:37-57`；它们来自 19.4.1 工作区增量）。66/67 把 `bash access/changes` 列为 P1，本轮必须以“19.4.1 才可用、W0 后另议”挂起，不能当作 19.4.0 交付项。
4. 下游已有较完整的专用卡：`AgentToolCard`（通用/未知工具）、`AgentEditCard`（file_edit）、`AgentDiffCard`（diff fence/ACP diff）、`AgentResultCard`（search/read/dir/plain 结果行）、`AgentCommandCard`（命令 fence）、`AgentChatTerminalCard`（ACP 终端）。差距集中在**上游的排版细节**：每工具耗时/超时/退出码、grep 分组树与上下文行、diff 逐词高亮与上下文语法高亮、统一截断/产物提示、多文件 edit 聚合、write 图元、find/web_search 专用卡。
5. 产出 **26 项排版映射**、**11 项未登记可搬运候选**、**建议立即 3 项**（bash footer 事实、diff 逐词+上下文高亮、截断/产物提示标准化）。本轮不实施。
6. 下游主题必须走 `features/yuna/styles/index.css` 的共享类与 `--void-*` 令牌；现有 `AgentDiffCard` 的硬编码 `rgba(10,10,14,0.92)`/阴影、`AgentToolCard` 的 emoji 图标与 `#ef4444` 兜底属既有偏离，新增/改版不得延续。

---

## 2. 上游渲染盘点（v19.4.0）

### 2.1 结构与通用规则

- presenter 契约：`ToolView` 只含 `head`/`label`/`body`/`tone`/`preview`/`open`/`folded`/`inline`/`tools`/`term`；head 固定为 `title/target/targetKind/lang/command/href/meta/badges/note/exit` 的顺序语义（`packages/coding-agent/src/ui/tools/contract.ts:40-82`）。
- 通用 tool painter：头行 = 状态字形 + 标题 + 目标 + meta（`·` 连接）+ badges（`[..]`）+ note + `exit N`；`frame:"inline"` 时头行 + 两格缩进 body，`card` 时把 head 放在上边框、body 放盒内（`packages/tui/src/term/painters/tool.ts:34-72`）。
- 折叠默认：view 未声明 preview 时，card 默认 10 行、inline 默认 `"none"`；`live && streamsBody` 时保持展开（`packages/coding-agent/src/ui/transcript/tool-block.tsx:570,697-742`）。
- 结果状态：`running/pending` 用 spinner，`error` 用错误字形，`cancelled` 用中止字形，完成按 tone 取 success/warning（`tool.ts:14-32`）。
- 通用 fallback：head 用 label + `argsSummaryChars(...,160)`，result 为原样 ANSI，空输出显示 `(no output)`（`packages/coding-agent/src/ui/tools/default.tsx:14-58`）。
- 结果文本拼接：仅 text block 以换行连接；图片转 `[Image: [mime] WxH]` 占位（`tool-block.tsx:131-148,540-544`）。

### 2.2 bash

| 维度 | 设计 | 证据（v19.4.0） |
|---|---|---|
| 调用态 | 运行盒顶部署命令行（`cd <dir> && ENV="…"` 为 dim 前缀，命令按 bash 高亮）；执行开始后 foot 显示运行态 | `packages/coding-agent/src/ui/tools/bash.tsx:204-230,440-471` |
| 结果态 | 同一运行盒：命令行 + 工具命令子卡 + `Output` 段（输出尾部）+ foot | `bash.tsx:472-561` |
| 输出剪辑 | 折叠默认尾部 10 行；展开显示全部；截断提示以方括号追加在输出下 | `bash.tsx:144-145,483,526-535`；`packages/coding-agent/src/ui/styles/tools/bash.ts:145-148` |
| 字段顺序 | head=`title,intent(command target),exit,note(timed out)`；foot=`live clock → wallTime/timeout → job → service(name/state/ready/PID) → artifact → minimized → exitCode` | `bash.tsx:256-379` |
| 状态词 | `Running/In background/Done/Failed/Cancelled/Timed out`；失败带非零 exit 时改为 `exit N` | `packages/coding-agent/src/ui/tools/run.tsx:29-36,63-68` |
| 耗时 | live clock 逐秒；完成后 `elapsed/total`（wallTime/timeout），超时时限被钳制会显示 `(requested X clamped)` | `bash.tsx:281-297,320-334`；`run.tsx:78-87` |
| 退出码 | 非零时 head 追加 error 色 `exit N`，foot 再以 error/success 徽标显示数字 | `bash.tsx:364-379,338-345` |
| 截断/产物 | `OutputMeta.truncation`→方括号 warning；`artifactId`→`spillUrl`；最小化→`git in→out` 字节对比 | `bash.tsx:335-337`；`run.tsx:41-47,165-185` |
| 错误态 | 边框取 error/warning，foot 状态 `Failed`/`Timed out` | `packages/coding-agent/src/ui/styles/tools/bash.ts:155-171` |
| 交互 | 运行盒整体可折叠；shell engine 可切换原始/分层/播放/检查视图 | `bash.tsx:381-435`；`tool-block.tsx` shell context |

> 19.4.0 的 `BashDetails` 只有 `meta/timeout*/wallTime*/exitCode/timedOut/cwd/cdSeparator/toolCommands/service/async`，**没有 access/changes**（`bash.tsx:37-57`）。

### 2.3 edit / apply_patch

| 维度 | 设计 | 证据（v19.4.0） |
|---|---|---|
| 头 | 单文件 `Edit · path:line · +a −r · → rename`；多文件 `Edit · N files · +a −r`；删除/纯移动为一行状态 | `packages/coding-agent/src/ui/tools/edit.tsx:321-362,654-700` |
| body | 每文件一张卡：流式 diff / 替换文本 / 多文件分节 / 结果 diff / 错误 / patch 错 / note / 诊断 | `edit.tsx:94-136,599-715` |
| 单文件折叠 | 保留 changed hunks ≤8、diff 行 ≤40；超出追加 `… (N more hunks, M more lines) [expand]` | `packages/coding-agent/src/ui/styles/tools/edit.ts:27-35,82-206` |
| 流式预览 | 仅显示最新 12 行（`… (content above)`）；替换文本前 6 行、每行 80 格 | `styles/tools/edit.ts:30-35,208-255` |
| 多文件 | 每文件一张堆叠卡（空行分隔）；未完成末尾 spinner `Edit: N more files pending…`；分节头 `path +a −r` | `edit.tsx:369-385,717-762`；`styles/tools/edit.ts:413-438` |
| 诊断 | 按严重度排序、`line:col message (source code)`，最多 5 行后 `+N more`；head 徽标 `N diagnostics` | `packages/coding-agent/src/ui/tools/file-common.tsx:109-188` |
| diff 呈现 | 交给 `diff` 节点：紧凑 diff 行号槽、上下文语法高亮、单删单增逐词 inverse、缩进 `·`/`→` | `edit.tsx:364-367`；`packages/tui/src/text/diff.ts:66-186` |
| 错误态 | 仅首行取 error 色；`patchError` 截到宽度；`checkoutNotice`/`notice` 以 dim note 展示 | `styles/tools/edit.ts:351-368`；`edit.tsx:639-651` |

### 2.4 read

| 维度 | 设计 | 证据（v19.4.0） |
|---|---|---|
| 头 | `Read path:sel`（相对 cwd，否则 `~`），可带 `corrected from …`、`summary: N elided spans`、`N conflicts` 徽标 | `packages/coding-agent/src/ui/tools/read.tsx:133-162` |
| 代码体 | 一个带行号的 `code` 块：连续行用 `start`，有跳号时传 `lineNumbers`（含 `null` 空槽）；按路径语言高亮 | `read.tsx:213-242,386-420` |
| markdown | `text/markdown` 且非 `raw` 时渲染为 Markdown 单元 | `read.tsx:244-252,394-396` |
| 图片 | 内联图片节点（含尺寸）+ 说明 + foot | `read.tsx:289-303,359-385` |
| 折叠 | code cell 默认 12 行，超出 `… N more lines [expand]` | `packages/coding-agent/src/ui/styles/tools/code-cell.ts:126-160` |
| 警告 | 解析路径、首行超限、截断/产物提示，方括号 warning 行 | `read.tsx:254-276`；`styles/tools/read.ts:53-84` |
| 错误态 | head meta 追加 `— 首行`（上限 120 字符）；多行错误才把全文放进 error body | `read.tsx:202-210,316-340` |

### 2.5 grep

| 维度 | 设计 | 证据（v19.4.0） |
|---|---|---|
| 头 | `Grep "pattern" in scope · N matches · M files`；flag 差异 `case:insensitive/gitignore:false/skip:N`；truncated 徽标 | `packages/coding-agent/src/ui/tools/grep.tsx:79-105,242-248` |
| 分组 | 解析 `#` 文件头与 `*N│` 匹配行 / ` N│` 上下文行，按文件成组；单文件无头时补文件行 | `grep.tsx:107-153`；`packages/coding-agent/src/ui/styles/tools/grouped-output.ts` |
| 高亮 | 每个文件按语言高亮；匹配行保留 `*N│` 槽；上下文行 dim | `styles/tools/grep.ts:26-68` |
| 折叠 | 结果侧只列前 2 个文件、body 预览 12 行；TUI 折叠 6 行/展开 24 行，折叠时丢弃上下文行并 `… N more matches` | `grep.tsx:62-65,245-257`；`styles/tools/grep.ts:19-21,115-142` |
| 空/错误 | `0 matches` warning；错误走 inline error（首行 meta + 多行 body） | `grep.tsx:214-232`；`search-common.tsx:100-120` |
| notes | `skipped missing: …`、`binary matches: N file(s)`、`… N more files` | `grep.tsx:155-162,255-258` |

### 2.6 glob

| 维度 | 设计 | 证据（v19.4.0） |
|---|---|---|
| 头 | `Glob <pattern> · N files · in scope`；`limit:N` 作为调用 meta | `packages/coding-agent/src/ui/tools/glob.tsx:73-179` |
| 列表 | ≤6 个文件用路径行（文件/目录图标），更多用可换行芯片；折叠 body 8 行 | `glob.tsx:45-48,190-207`；`styles/tools/glob.ts:14-15` |
| 截断 | `limit N results` / `line limit` / `${truncatedBy} limit` + `Read local://<id>.log` 合并为 `truncated: …` note；timedOut note | `glob.tsx:181-188,262-274` |
| 空/错误 | `No files found`（超时 `No matches before timeout (scan incomplete)`）warning；错误独立行 | `glob.tsx:232-288` |

### 2.7 write

| 维度 | 设计 | 证据（v19.4.0） |
|---|---|---|
| 头 | `Write path · N lines`；可执行 `executable` 徽标；诊断徽标 | `packages/coding-agent/src/ui/tools/write.tsx:438-452` |
| 代码体 | 带行号源码（流式时跟尾部 12 行，结果折叠前 6 行，超出 `… N more lines`） | `styles/tools/write.ts:27-39,58-93` |
| 图元 | `.svg/.mmd/.mermaid/.obj/.ply/.wrl/.vrml/.x3dv/.stl/.gltf/.usda/.usd` 以上方图元 + 下方源码，折叠 26 行 | `write.tsx:78-92,410-436,73-76` |
| 诊断 | 同 edit 的 `DiagnosticsSection` | `write.tsx:442-443,535-536` |
| URL 写 | `agent://`（IRC）/`proc://`/`cfg://` 各自卡片：收件人/回执树、进程状态、配置 previous→value | `write.tsx:167-391`；`styles/tools/write.ts:166-340` |
| 错误态 | 首行 `Error:` 去前缀、截 110 格、错误色；框 tint error | `styles/tools/write.ts:52-56,129-150` |

### 2.8 find（语义搜索）

| 维度 | 设计 | 证据（v19.4.0） |
|---|---|---|
| 头 | `Find "query" · N hits · M files · in scope · facts`；warnings 追加 warning 色 | `packages/coding-agent/src/ui/tools/find.tsx:123-135,202-266` |
| 命中 | 每命中：6 格 score 条 + `0.00` + 路径 + `N lines judged[, partial]`；段落带 `:start-end 0.90 code` 分支 | `find.tsx:109-178`；`styles/tools/find.ts:23-71` |
| 折叠 | 命中 ≤5，每命中只 1 段；展开 3 段；body 预览 12 行；`N more hits` | `find.tsx:75-80,257-260` |
| 统计 | `files read · τ 0.20 · N tokens · $0.0000 · 1.2s`；失败 `x/y requests failed`；超时 `verified/passages` | `find.tsx:201-213,250-256` |
| 空 | 可展示 lexical fallback（未语义判分）并 warning | `find.tsx:221-248` |

### 2.9 web_search

| 维度 | 设计 | 证据（v19.4.0） |
|---|---|---|
| 头 | `Web search query`；meta=`provider · N sources`；model 作 badge（title 带 provider/auth/usage） | `packages/coding-agent/src/ui/tools/web-search.tsx:142-149,229-233` |
| 答案 | Markdown 答案；无答案时列出 source 摘录（≤折叠行数） | `web-search.tsx:108-120,234-240` |
| 来源 | 每源：域名首字母 badge + 链接标题 + `domain · age`，`age` 空则用 `publishedDate` | `web-search.tsx:58-91,217-261` |
| 用量 | `in/out/total/search` 文本作 title；`providerLine`=`model @ provider (auth)` | `web-search.tsx:151-159,204-209` |
| 错误/空 | error tone + error text；无源 warning + `No sources returned` | `web-search.tsx:173-203,234-265` |

### 2.10 diff（`diff` 节点 / TSP diff）

- 输入可为 compact diff 或 unified diff；`@@` 优先 unified，否则 compact（`packages/tui/src/term/painters/diff.ts:13-28`）。
- 行号槽至少 3 位；重复行号留空；removed/added 各自颜色，context 用 muted diff 色并可按语言高亮；单删单增做逐词 inverse；缩进用 `·`/`→` 显示；gap 行画 `…`；按宽度换行且续行保留槽（`packages/tui/src/text/diff.ts:5-15,58-94,105-213`）。
- hunks：compact diff 遇到空行/`…`/行号跳变切 hunk，无变化丢弃；unified 跳过文件头与 `\ No newline`（`diff.ts:215-308`）。

### 2.11 交互与耗时/成本

- 折叠/展开由 transcript 的全局 expand 状态与卡片本地 fold 共同决定，`streamsBody` 的 live 卡保持展开（`tool-block.tsx:690-742`）。
- 工具级“复制/重试”只是 `ToolView.tools` 的一个挂点，内置 presenter 均未设置；实际复制/重试在整轮 assistant 消息层（`contract.ts:76`；`packages/coding-agent/src/ui/transcript/messages/assistant-message.tsx:629-640,966-967`）。
- 通用卡不显示耗时；只有 concise 行显示 `took/age`，bash 显示自己的 live clock（`packages/coding-agent/src/ui/styles/tools/block.ts:124-139`；`bash.tsx:281-297`）。
- 工具结果**没有单价/成本字段**；成本只在 find 的 `$` 统计与会话级 usage 中出现。

---

## 3. 下游现状（git show HEAD）

### 3.1 事件与分段链路

1. 主进程 `ideChatService` 发出全量流事件：`tool_call`（`name/args(JSON string)/toolCallId`）、`tool_progress`（`name/phase`）、`tool_result`（`name/result/success/toolCallId/mediaPath/displayTargets/toolCommands`）；工具失败也走 `tool_result` + `success:false`（`src/main/utils/aiRuntime/ide/chat/ideChatService.ts:25057,25140,25192`；恢复轮 `:25572,25626,25660`；子代理透传 `:14937,14991`）。
2. 渲染层 `useStreamingChat` 把事件写成 assistant 文本标记：`<tool_call tool="…">args</tool_call>` 与 `<tool_result tool="…" success="…">…</tool_result>`，并同步 `upsertLiveBlocks`；**结果在标记层被截断到 3000 字符**（`src/renderer/packages/ide/src/features/yuna/hooks/useStreamingChat.ts:1747-1818`，截断处 `:1813`）。
3. `agentChatSegments` 解析标记生成段：`tool_call`、`file_edit`、`activity`、`activity_group`；同时把 markdown 的 ```diff / ```bash 类短命令围栏转成 `diff`/`command` 段（`src/renderer/packages/ide/src/features/yuna/utils/agentChatSegments.ts:37,61,98,327-332,1012,1185,1289,1394`）。
4. `ChatMarkdown` 按段类型选组件：`diff→AgentDiffCard`、`command→AgentCommandCard`、`file_edit→AgentEditCard`、`activity/tool_call→ActivityLine/AgentToolCard`、`activity_group→AgentActivityGroup`（`src/renderer/packages/ide/src/features/yuna/components/panel/ChatMarkdown.tsx:1036-1168`）。

### 3.2 组件清单与现状

| 组件 | 职责 | 现状/阈值 | 证据 |
|---|---|---|---|
| `AgentToolCard` | 通用工具卡 | 图标表 + `summarizeArgs` 单行摘要；失败首行预览；展开后 args/result；结果折叠 2000 字符 | `AgentToolCard.tsx:10,41,116-126,168-240` |
| `AgentEditCard` | file_edit 内联卡 | 文件名 + `+a/-d`；逐行 `+/-` 预览；真实 diff 优先只保留增删行；折叠头部按 220px；流式固定末 22 行 | `AgentEditCard.tsx:31-35,35-72,142-155` |
| `AgentDiffCard` | diff fence/ACP diff | unified diff 行分类着色；≥96KiB 下 worker 解析；折叠按 240px 像素预算；标题点击打开文件并定位首个 hunk | `AgentDiffCard.tsx:13,45,68-73,155` |
| `AgentResultCard` | read/search/dir/plain 结果行 | 搜索行可点文件+行号；read 行带行号槽；Monaco colorize（idle/可视区）；折叠 200px/≤56 行；≥100 行虚拟滚动 | `AgentResultCard.tsx:23-27,53,186,202` |
| `AgentCommandCard` | 命令 fence | 语言标签 + `<pre>` + Run 按钮 | `AgentCommandCard.tsx` |
| `AgentActivityGroup` | 连续 activity 合并 | 摘要 + 折叠；内嵌 AgentResultCard | `AgentActivityGroup.tsx:30-56,283` |
| `AgentChatTerminalCard` | ACP 终端/内容 | execute 默认收起首行，`max-height 2.4em/320px`；非终端 content `max-height 240px` | `AgentChatTerminalCard.tsx:96-131` |
| `ChatMarkdown` | 段路由 | 见 3.1；preflight 内活动组会被摊平 | `ChatMarkdown.tsx:1036-1168` |

### 3.3 下游样式落点

- 工具卡：`.ref-tool-card*`（`styles/index.css:4939-5093`），已使用 `--void-border-soft/--void-bg-1/2/--void-fg-0..3/--void-accent/--void-danger`。
- 结果卡：`.ref-result-card*`（`index.css:7279-7540`），行高亮与折叠 chrome。
- diff 卡：`.ref-agent-diff-card*`（`index.css:7543-7775`），使用了 `--void-*` 但也有硬编码 `rgba(10,10,14,0.92)` 与阴影；折叠态用 `--surface-*` 渐变。
- 命令卡：`.ref-agent-command-card`（`index.css:7776` 起）。
- edit 卡：`.ref-edit-card*`（`index.css:29273` 起），流式内滚、220px 折叠、动画高度。
- 令牌：`--void-radius-xs/sm/md/lg/xl`、`--void-font-size-xs/sm/md`、`--void-git-added/deleted`、`--void-fg-0..3`、`--void-bg-0..3`、`--void-border-soft`、`--void-accent`、`--void-danger`、`--void-font-mono`（`index.css:5-14,91,108-109`）。
- styled-components 侧另有 `styles/Color.ts`、`FontSize.ts`、`FontWeight.ts`（ACP 卡在用，例如 `AgentChatTerminalCard.tsx` 引用 `FontFamily/FontSize/FontWeight/Radius/Spacing`）。

### 3.4 主要差距（相对 OMP）

1. 无工具级耗时/超时/退出码；`tool_result` 事件也不携带 duration，主进程 `latencyToolStages` 未下发（`ideChatService.ts:25128-25133` 仅内部结算）。
2. 无 grep 的“按文件分组 + 上下文行 + 分支树”视图；`AgentResultCard kind='search'` 是逐行平铺（`AgentResultCard.tsx:117-140`）。
3. 无 diff 的逐词高亮与上下文语法高亮；`AgentDiffCard` 只做整行 add/del/meta/hunk 着色（`AgentDiffCard.tsx` 行分类映射）。
4. 截断提示不统一：标记层 3000 字符、工具卡 2000 字符、结果卡 200px 像素预算，且缺 OMP 的 artifact/`local://` 指针。
5. 多文件 edit 是多个 `file_edit` 段分别成卡，无“+N more files pending”聚合与每文件分节头。
6. write 无图元 fence；glob 无“≤6 行/否则芯片”与折叠阈值；find/web_search 落入通用卡。
7. 工具级复制/重试缺（仅整轮 TurnActionsBar）。

---

## 4. 排版映射表（26 项）

> 说明：上游为 v19.4.0；下游为 `HEAD`。差距列只描述“缺什么”，搬运设计列给出不写代码的落地建议。

| # | OMP 设计（区块/顺序/文案/密度/截断） | 下游组件/类/令牌 | 差距 | 搬运设计 |
|---|---|---|---|---|
| M1 | 卡片外壳：状态字形 + 标题 + 目标 + meta·badges·note·exit；card/inline 两形态 | `AgentToolCard` `.ref-tool-card`；状态左边框 `--void-accent/--void-danger` | 有外壳，但状态仅 ✓/✗/spinner，无 warning/cancelled/timed-out tone | 引入 `status: pending/running/done/error/warning/cancelled`；左边框与字色走 `--void-fg-2/--void-accent/--void-danger` |
| M2 | head 字段顺序固定 | `summarizeArgs` 单行摘要 + label | 无独立 meta/badges/note/exit 位 | 给 `AgentToolCard` 增加 `meta[]/badges[]/note` 渲染槽，顺序对齐 `tool.ts:35-49` |
| M3 | 错误态：meta 追加 `— 首行`，多行才展开全文 | 失败自动展开 + `ref-tool-card-error-preview` 首行 | 首行预算 2000 字符，非 120；无“仅多行才 body”规则 | 统一首行 gist ≤120 字符；全文放入展开区 |
| M4 | bash 命令行：dim `cd … && ENV=…` + 高亮命令 | `AgentToolCard` 的 args pre / 无专用 bash 卡 | 无 cd/env 前缀、无高亮 | 新增 `AgentBashCard`（或扩展 AgentToolCard）；命令行走 `--void-font-mono` + 语言高亮 |
| M5 | bash 输出尾部 10 行，展开全文；截断方括号 | `AgentToolCard` result pre（2000 字符） | 无尾部行数语义 | result 区按“尾部 10 行/全文”折叠；字符护栏保留但提示改行数 |
| M6 | foot 状态词 + `exit N` | 无 | 全缺 | 新增 foot 行：`Done/Failed/Cancelled/Timed out` + exit 徽标 |
| M7 | 耗时：live clock；完成 `elapsed/timeout`；requested clamped | 无 | 全缺（事件无 duration） | 主进程 `tool_result` 增 `durationMs`；无则渲染层按 `tool_call`→`tool_result` 时间差估算 |
| M8 | 截断/artifact/最小化/job/service facts | 无 | 全缺 | 统一 foot facts：artifact 链接、minimized 字节、job、service/PID |
| M9 | read 编号代码：连续 start，跳号 lineNumbers（含 null） | `AgentResultCard kind='read'` 行号槽 | 仅逐行行号竖线，缺跳号空槽/起始行 | `ActivityResultLine` 增可选 `lineNo:null` 语义；渲染空格槽 |
| M10 | read markdown / 图片（尺寸） | `AgentMediaAttachments` / ChatMarkdown | 已有媒体，但 markdown read 无专用单元 | read 结果按 contentType 分流 Markdown 单元 |
| M11 | read 警告：resolved path/首行超限/截断 | 无 | 缺 | 结果头部/尾部用 `ref-tool-card-note` 类追加 warning 行 |
| M12 | grep 头：pattern + `in scope` + `N matches · M files` + truncated | `AgentToolCard` 摘要 | 无计数/作用域/徽标 | grep 专用 head：pattern 高亮 + scope + 计数 |
| M13 | grep 按文件分组：文件行 + `*N│` 匹配 + ` N│` 上下文 + 文件语言高亮 | `AgentResultCard kind='search'`（平铺） | 无分组/上下文/高亮语义 | 新增 `AgentGrepCard`：文件分组 → 行；匹配行强调，上下文 dim |
| M14 | grep 折叠：2 文件/12 行；TUI 6/24 行；`… N more matches` | `AgentResultCard` 200px 折叠 | 阈值不同且无文件级折叠 | 文件级折叠（前 2 文件）+ 行级 12 行；余量文案统一 |
| M15 | glob：≤6 路径行，否则芯片；折叠 8 | `AgentResultCard kind='dir'` 平铺 | 无阈值/芯片 | glob 走列表阈值（6）+ 折叠 8；芯片用 `ref-tool-card-chip` |
| M16 | glob 截断/超时/缺失 notes | 无 | 缺 | 统一 notes 行（warning 色） |
| M17 | write：行号源码 + `N lines` + executable 徽标 | `AgentResultCard kind='read'` 可复用 | write 无专用卡/徽标 | write 复用 read 代码单元；head 增 `N lines` 与 `executable` 徽标 |
| M18 | write 图元 fence（svg/mermaid/3D，折叠 26） | 无 | 缺 | 检测扩展名 → 图元节点（Markdown/mermaid/SVG）+ 26 行折叠 |
| M19 | edit 单文件：`+a −r`、diff 折叠 8 hunks/40 行、`… (N more …)` | `AgentEditCard`（220px，仅增删行）；`AgentDiffCard`（240px） | 无 hunk/行阈值与余量文案 | 统一为 hunk/行阈值；余量文案 `… (N more hunks, M more lines)` |
| M20 | edit 多文件：每文件分节 + `+a −r`；`N more files pending…` | 多个 `AgentEditCard` | 无聚合/分节/pending | 新增 `AgentEditGroupCard`：分节头 + 聚合统计 + pending spinner |
| M21 | 删除/移动单行 `Delete path` / `Move path → new` | 无（file_edit 仅增删预览） | 缺 | op=delete/rename 时走 inline 行，不渲染 diff |
| M22 | 诊断：严重度排序、5 行 `+N more`、head 徽标 | 无 | 全缺 | 新增 `DiagnosticsSection`（read/write/edit 共用），severity→`--void-danger/--void-warning/--void-fg-2` |
| M23 | diff：行号槽/上下文高亮/逐词 inverse/`…`/wrap | `AgentDiffCard`（整行色） | 缺逐词与上下文高亮 | diff 行渲染增 `wordRuns`（1:1 替换）与按路径语言高亮 context；颜色用 `--void-git-added/deleted` |
| M24 | find：score 条/score/段落/passages/τ/tokens/$/elapsed | `AgentToolCard` 通用 | 全缺 | 新增 `AgentFindCard`；`$` 与 elapsed 由 `details` 透传 |
| M25 | web_search：provider·sources、model badge、sources 列表、usage | `AgentToolCard` 通用 | 全缺 | 新增 `AgentWebSearchCard`；来源行可点，usage 作 title |
| M26 | 通用 fallback：args 摘要 160 + 原始输出/`(no output)` | `AgentToolCard`（摘要 + result） | 基本对齐；摘要长度/空输出文案略异 | 摘要预算对齐 160；空输出显示 `(no output)` 或本地化等价 |

---

## 5. 新可搬运候选（尚未登记）

> 依据：66/67 已登记 `edit notice/checkoutNotice`、`glob limit`、`write 截断投影`、`bash notify/timeout`；下面为**未单独登记**的排版逻辑。`bash access/changes` 已登记但属 19.4.1，不在此表重复。

| ID | 候选 | 上游证据 | 价值 | 工作量 | 风险 | 建议波次 | 落点 | 测试 |
|---|---|---|---|---|---|---|---|---|
| N1 | bash foot 状态词/耗时/超时/exit | `bash.tsx:256-379`；`run.tsx:29-89` | P1 | S | 事件缺 duration，需主进程补字段 | W1 | `AgentToolCard`/新 `AgentBashCard` + `tool_result.durationMs` | Jest：状态机/exit/时限钳制文案 |
| N2 | diff 逐词 inverse + context 语法高亮 | `text/diff.ts:66-186` | P1 | S–M | Monaco 主题映射与 SSR/性能 | W1 | `AgentDiffCard` 行渲染 | Jest：1:1 替换、缩进、context |
| N3 | diff 折叠阈值（8 hunks/40 行 + 余量） | `styles/tools/edit.ts:27-35,82-206` | P1 | S–M | 与现有 240px 预算并存需统一 | W1 | `AgentDiffCard`/`AgentEditCard` | Jest：阈值边界、余量文案 |
| N4 | 截断/产物提示标准化（方括号 warning + artifact 链接） | `bash.tsx:335-337`；`search-common.tsx:125-143` | P1 | S | 需主进程透传 artifactId | W1 | `ref-tool-card-note` + `StatsFoot` | Jest：truncation/artifact/空态 |
| N5 | grep 按文件分组树 + 上下文行 | `grep.tsx:107-266`；`styles/tools/grep.ts` | P1 | M | 平铺→分组改动面较大 | W2 | 新 `AgentGrepCard` + 解析器 | Jest：`path:line:content`、上下文、折叠 |
| N6 | glob 列表阈值 + 芯片换行 | `glob.tsx:45-48,190-207` | P2 | S | 目录/文件图标映射 | W2 | `AgentResultCard` dir/新 `AgentGlobCard` | Jest：6/7 边界、折叠 8 |
| N7 | write 图元 fence | `write.tsx:78-92,410-436`；`styles/tools/write.ts:27-39` | P2 | M | mermaid/SVG 渲染与安全 | W2（条件） | `AgentWriteCard` + 图元路由 | Jest：扩展名/闭合/折叠 26 |
| N8 | 多文件 edit 聚合 + pending | `edit.tsx:369-385,717-762` | P1 | M | 分段器需合并相邻 file_edit | W1–W2 | 新 `AgentEditGroupCard` | Jest：聚合统计、pending、错误文件 |
| N9 | find 语义搜索卡 | `find.tsx:109-288` | P2 | M | 需 details 透传 hits/stats | W2 | 新 `AgentFindCard` | Jest：score 条、空/lexical、cost |
| N10 | web_search 来源/usage 卡 | `web-search.tsx:142-279` | P2 | M | 需 details.response 透传 | W2 | 新 `AgentWebSearchCard` | Jest：source/age/usage/无答案 |
| N11 | 工具级复制（可选重试）动作 | `contract.ts:76`（`tools` 挂点） | P3 | S | 内置 presenter 未用，收益有限 | W3 | `ref-tool-card-header` 右侧动作 | Jest：copy 文本、无副作用 |

---

## 6. 主题与组件落点

### 6.1 强制约束（yuna 主题）

- 新增/改版样式**只追加到** `src/renderer/packages/ide/src/features/yuna/styles/index.css`，只使用 `--void-*` 令牌（颜色、圆角 `--void-radius-*`、字号 `--void-font-size-*`、间距），禁止内联样式与硬编码值（AGENTS.md「yuna 主题一致性」）。
- `features/yuna` 内的 styled-components（如 ACP 卡）继续用 `styles/Color.ts`/`FontSize.ts`/`FontWeight.ts`/`Radius.ts`/`Spacing.ts`；非 styled-components 的聊天卡统一走 CSS 类 + `--void-*`。
- 新增文案必须经 `useI18n`/`t()`，禁止裸中文/英文硬编码在组件里。
- 结构复用优先级：`ref-tool-card*`（通用卡）→ `ref-agent-diff-card*`（diff）→ `ref-edit-card*`（编辑）→ `ref-result-card*`（结果行）；不得到处另起一套视觉。

### 6.2 建议的组件/类落点

| 目标 | 组件 | 复用类/新增类 | 令牌 |
|---|---|---|---|
| bash 运行盒 | `AgentBashCard`（新） | `ref-tool-card` + `ref-tool-card-run`/`ref-tool-card-foot` | `--void-font-mono`、`--void-bg-2`、`--void-git-added/deleted`、`--void-danger` |
| grep 分组 | `AgentGrepCard`（新） | `ref-tool-card` + `ref-tool-tree`/`ref-tool-match` | `--void-fg-2/3`、`--void-accent` |
| glob 列表 | `AgentGlobCard`（新）或结果卡扩展 | `ref-tool-list`/`ref-tool-chip` | `--void-radius-sm`、`--void-bg-2` |
| write 源码/图元 | `AgentWriteCard`（新） | `ref-result-card-line--read` 复用 + `ref-tool-figure` | `--void-font-mono`、`--void-radius-lg` |
| edit 聚合 | `AgentEditGroupCard`（新） | `ref-edit-card` + `ref-edit-group` | `--void-border-soft`、`--void-git-added/deleted` |
| 诊断 | `DiagnosticsSection`（新，read/write/edit 共用） | `ref-tool-diagnostics` | `--void-danger`、`--void-warning`、`--void-fg-2` |
| find/web_search | `AgentFindCard` / `AgentWebSearchCard`（新） | `ref-tool-card` + `ref-tool-score`/`ref-tool-source` | `--void-accent`、`--void-fg-2/3`、`--void-radius-sm` |

### 6.3 组件拆分建议（后续实施，不在本轮）

- 每个新卡 ≤250 行；解析（grep/find/web_search/diff 行分类）放 `utils/`，时间/折叠状态放 `hooks/`，类型放 `types/`。
- 复用现有 `unifiedDiffLines.classifyUnifiedDiffLines`（`src/renderer/packages/ide/src/features/yuna/utils/unifiedDiffLines.ts:44,92`）做行分类；逐词 diff 可在渲染层用轻量 LCS 或后续接 Rust `diffWords`。
- 虚拟滚动沿用 `AgentResultCard` 的 `@tanstack/react-virtual`；长 diff 的 worker 解析沿用 `AgentDiffCard` 的 `agentRenderWorkerClient`。
- 现有硬编码需在改版时顺手收敛：`AgentDiffCard` 的 `rgba(10,10,14,0.92)`/阴影、`AgentToolCard` 的 emoji 与 `#ef4444` 兜底、`AgentResultCard` 虚拟行内联 style（`AgentResultCard.tsx` renderVirtualRows）。本轮只登记。

---

## 7. 风险与待决

1. **版本口径**：`bash access/changes` 不在 v19.4.0；66/67 的 P1 需改为“19.4.1 未发版，挂起”。同理 `wait/vibe` 等 19.4.1 增量不在本轮。
2. **耗时缺口**：`tool_result` 事件无 `durationMs`；主进程有 `latencyToolStages` 结算但未下发（`ideChatService.ts:25128-25133`）。方案 A：主进程增字段；方案 B：渲染层按 `tool_call`/`tool_result` 到达时间估算（对历史回放不准）。建议 A，B 作为 fallback。
3. **双重截断**：标记层 3000 字符 + 工具卡 2000 字符；OMP 用 artifact 保留全文。搬运前需决定“折叠阈值”与“全文获取”是否走 artifact/`local://`，否则长输出仍不可回看。
4. **主题偏离**：diff 卡已有硬编码深色背景与 `--surface-*`；迁移到 `--void-*` 需明暗双主题实机核对（字间距/行距不得粘连）。
5. **Markdown/diff fence 语义**：下游把任意 ```diff 围栏与 `isUnifiedDiffBody` 转成 diff 卡（`agentChatSegments.ts:327-332`）；需确认模型输出中的普通代码围栏不会被误判为 diff。
6. **性能**：grep 分组、逐词 diff、诊断排序均在渲染路径；须沿用 worker/虚拟列表/预计算，禁止在 render 内做 O(n) 解析。
7. **交互节流**：展开/折叠、打开文件、复制等按钮需防重复触发；请求期间 loading（AGENTS.md 交互节流）。
8. **测试**：强制 Jest；新增卡需覆盖空态/错误态/超长/边界阈值；本轮不建测试，仅登记。
9. **【未确认】** 上游 `v19.4.0` 与工作区 HEAD 的渲染差异已尽量用 tag 取数；但 `text/diff.ts` 在 19.4.1 有 LRU/大文件优化，19.4.0 无，性能结论以 19.4.0 为准。
10. **【未确认】** 下游是否存在其他聊天入口（旧 AI 页）独立渲染工具结果；本文只覆盖 `features/yuna`。旧页 `features/ai/pages` 可能有另一套卡片，需后续单独核对。

---

## 8. 结论

- 上游工具结果渲染的可搬运价值主要在**信息架构与阈值**：head 字段顺序、bash foot 事实、read 行号/警告、grep 分组树、glob/ write/ edit 的折叠与余量文案、diff 行号槽/逐词/上下文高亮、find/web_search 专用卡。
- 下游 yuna 已有 `AgentToolCard`/`AgentEditCard`/`AgentDiffCard`/`AgentResultCard`/`AgentCommandCard`/`AgentChatTerminalCard` 六类落点，缺的是**细节语义**而非载体；因此搬运以“扩展/新增卡 + 复用 `--void-*` 类”为主，风险可控。
- **建议立即 3 项**：N1（bash foot 状态/耗时/exit）、N2（diff 逐词+上下文高亮）、N4（截断/产物提示标准化）。它们价值高、工作量 S、可独立灰度；N3/N5/N8 作为第二批。
- **本轮不实施**；不修改业务代码、不提交。待 Sir 确认后再纳入 67 §9 的 W1/W2 任务卡。

---

*证据边界：上游仅 `git show v19.4.0:<path>` 只读取证；下游仅 `git show HEAD:<path>` 只读核对。未运行 build/test/install，未改上游或下游业务代码。*
