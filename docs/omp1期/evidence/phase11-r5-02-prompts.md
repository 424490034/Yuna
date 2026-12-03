# R5-02 系统提示词 / 提示模板 / agent 指令文案差异分析

- 轮次：第十一轮 OMP 同步 · 第五轮（R5-02）
- 上游只读仓库：`D:\code\oh-my-pi`
- 对比基线：`v19.2.1` → `v19.4.0`（`v19.4.1` 未发布，不使用）
- 下游：`D:\code\me\yuan-platform`（分支 `vite`，worker 锁 `19.2.1`）
- 本文只做只读证据分析，不改业务代码、不提交、不改上游。
- 上游行号均指 `v19.4.0` 版本。

## 1. 结论摘要

1. **最大变化是模板引擎整体迁移，而不是文案重写。** 上游把提示模板从 Handlebars 语法（`{{#if}}` / `{{#each}}` / `{{#has}}` / 自定义 helper）迁移到自研 Jinja2 严格子集（`{% if %}` / `{% for %}` / `{% set %}` / `| filter` / `{% slot %}`）。引擎定义见 `packages/utils/src/template.ts:2`（"a strict subset of Jinja2 with renderer-owned layout"）。`prompts/system/` 下 69 个文件几乎全部是**等价语法改写**，语义未变。
2. **真正的行为语义变化集中在 10 处**：系统提示验证/交付纪律重写、edit 允许脚本做机械批量、task 子代理检查放宽、task 展示 agent tools、eval `sh()` 移除 `cwd`、bash 新增审批规则说明与 `o2ctl mcp mount`、project-prompt 追加段改 `{% slot append %}`、judge 新增 `box` 类型、新增多条运行时恢复/通知提示、删除 prompt perturbation 与 x-read。
3. **token 量小幅增长，局部显著。** 抽样的 12 个核心模板合计字符净增约 **+3745（≈+936 tokens）**；增幅最大的是 `bash.md`（+1315 字符，≈+329 tokens，来自审批规则与 MCP mount 说明）和 `system-prompt.md`（+938 字符，≈+234 tokens，来自验证/交付纪律扩写）。`project-prompt.md` 反而 **-203 字符**。全量 `prompts/**/*.md` 变更 **159 文件 / +1387 −1250 行（净 +137 行）**。
4. **回归风险中。** 模板引擎迁移带来空白折叠、undefined 严格抛错、helper→filter 的渲染差异，是所有模板的共性风险；`eval sh()` API 与子代理检查纪律属于可观测行为变化。文案本身大多是可安全移植的措辞优化。
5. **下游不能直接吸收上游 `.md`。** 下游有独立提示语料 `resources/builtin-prompts/`（88 个自有 key）、自有目录加载器 `builtinPromptCatalog.ts`、自有门控装配 `idePromptAssemblerCore.ts`，且技能模板仍用 Handlebars（`prompt/templates/skills/autoload.md:6`）。上游 Jinja2 模板与下游渲染器不兼容，只能**人工移植内容**。`agent.omp.core → agent.ide.core` 别名证明 `ide-core.md` 是上游核心的有意改写副本（`builtinPromptCatalog.ts:271`）。
6. 待决项 **7** 项（见 §6），均需 Sir 决策后落实施工，不在本轮动手。

## 2. 证据与命令

### 2.1 基线与标签确认

```powershell
git -C D:\code\oh-my-pi tag --list "v19.2.1" "v19.4.0" "v19.4.1"
git -C D:\code\oh-my-pi rev-parse v19.2.1 v19.4.0
# v19.2.1 -> b55cd1bb664d8ab46ddc77f2a34eb47555dbf1ac
# v19.4.0 -> b28a3d938dfc2dc51a94c4e068e7f5041f77379a
# v19.4.1 存在 tag，但按任务要求不使用
```

### 2.2 提示资源范围与规模

```powershell
git -C D:\code\oh-my-pi diff --stat v19.2.1 v19.4.0 -- "packages/**/prompts/**" "packages/**/*.md" "*systemPrompt*" "*instructions*" "packages/**/templates/**"
# 251 files changed, 2919 insertions(+), 36286 deletions(-)
# 其中大额删除来自 packages/ai/src/prompts/perturbation-pool.json.txt（-33040 行）

git -C D:\code\oh-my-pi diff --stat v19.2.1 v19.4.0 -- packages/coding-agent/src/prompts/system/
# 69 files changed, 626 insertions(+), 622 deletions(-)  ← 几乎纯语法改写

git diff --numstat v19.2.1 v19.4.0 -- 'packages/coding-agent/src/prompts/**/*.md' 'packages/agent/src/compaction/prompts/*.md' 'packages/snapcompact/src/prompts/*.md'
# prompt-md files changed: 159  +1387  -1250  net 137 lines
```

### 2.3 模板引擎来源

```powershell
git -C D:\code\oh-my-pi show v19.4.0:packages/utils/src/template.ts | Select-Object -First 20
# Prompt template engine: a strict subset of Jinja2 with renderer-owned layout.
# {{ expr }} outputs a value, {% … %} is a statement (if/elif/else, for, set, filter, block, raw),
# {# … #} is a comment. Scope is lexical; there are no helpers, partials or HTML escaping.
# 两处刻意不同：严格值（undefined/null 输出即抛 TemplateError）；布局由渲染器拥有（空行折叠、插值不解析）。
```

### 2.4 字符量口径（`Measure-Object -Character`）

```powershell
$a=(git -C D:\code\oh-my-pi show "v19.2.1:$f" | Measure-Object -Character).Characters
$b=(git -C D:\code\oh-my-pi show "v19.4.0:$f" | Measure-Object -Character).Characters
```

| 文件 | v19.2.1 字符 | v19.4.0 字符 | 增减 | ≈tokens(÷4) |
|---|---:|---:|---:|---:|
| system/system-prompt.md | 16210 | 17148 | +938 | +234 |
| tools/task.md | 4615 | 4981 | +366 | +92 |
| system/subagent-system-prompt.md | 5065 | 5165 | +100 | +25 |
| system/plan-mode-active.md | 9540 | 9640 | +100 | +25 |
| system/project-prompt.md | 2854 | 2651 | −203 | −51 |
| system/custom-system-prompt.md | 1410 | 1461 | +51 | +13 |
| system/workflow-notice.md | 10169 | 10484 | +315 | +79 |
| tools/eval.md | 4689 | 5066 | +377 | +94 |
| tools/bash.md | 1536 | 2851 | +1315 | +329 |
| tools/todo.md | 1037 | 1347 | +310 | +78 |
| system/skill-notice.md | 505 | 570 | +65 | +16 |
| agents/frontmatter.md | 488 | 499 | +11 | +3 |

> 口径说明：`÷4` 为英文文本经验 token 估算；模板标签与中文会偏离，仅用于量级比较。

### 2.5 下游定位命令

```powershell
Get-ChildItem D:\code\me\yuan-platform\resources\builtin-prompts -Recurse -File   # 88 个自有提示文件
git -C D:\code\me\yuan-platform grep -n "builtin-prompts" -- "src/main/**"
git -C D:\code\me\yuan-platform grep -n "agent.ide.core" -- "src/main/utils/aiRuntime/ide/prompts/**"
```

## 3. 提示词分类明细

### 3.1 模板引擎迁移（全量共性）

- 语法映射：`{{#if X}}…{{/if}}` → `{% if X %}…{% endif %}`；`{{#each xs}}…{{/each}}` → `{% for x in xs %}…{% endfor %}`；`{{#has tools "read"}}` → `{% if "read" in tools %}`；`{{#when a "==" "b"}}` → `{% if a == "b" %}`；`{{#unless}}` → `{% if not %}`。
- helper 降级为 filter/内联：`{{join builtins ", "}}` → `{{ builtins | join(", ") }}`；`{{jsonStringify name}}` → `{{ name | tojson }}`；`{{renderYieldSchema outputSchema}}` → `{{ outputSchema | yield_schema }}`；`{{add @index 1}}` → `{{ loop.index }}`；`{{#list … join="…"}}` → `| join(...)` 或 `sep`。
- 新增语句：`{% set pathTools %}…{% endset %}`（`system/project-prompt.md:45`）、`{% slot inlineTopics %}` / `{% slot append %}`（`tools/eval.md`、`system/project-prompt.md:70`）、`{# 注释 #}`。
- 影响：语法等价，但渲染器规则不同——**输出 undefined/null 会抛错**、**标签独占空行被删除、连续空行折叠**。这会改变最终提示的排版与空白，属于全模板共性回归面。
- 证据：`packages/utils/src/template.ts:2`；`system/system-prompt.md` diff 首段；`system/project-prompt.md:45`、`:70`。
- **判定：低语义风险 / 中渲染风险。下游若继续 Handlebars，不需要也不应照搬语法。**

示例（`system/project-prompt.md` 尾部，`v19.4.0`）：
```text
45: {% set pathTools %}
46: {% for name in ["read", "grep", "glob", "edit"] if name in tools sep "/" %}`{{ toolRefs[name] }}`{% endfor %}
47: {% endset %}
48: Additional workspace directories. … {% if pathTools %}Use absolute paths under these roots to {{ pathTools }}. {% endif %}…
70: {% slot append %}
```

### 3.2 系统提示主模板 `system/system-prompt.md`

diff 主体是语法迁移，但夹带若干**实质纪律重写**：

| v19.4.0 行 | 变化 | 影响 |
|---|---|---|
| `:4` | "Correctness, then six-month maintainability. Delete dead weight; prefer boring design to needless abstraction." → "Correctness, then maintainability. Delete deadweight; prefer boring, but do not specialize endlessly either." | 弱化"六月维护期"措辞，新增"不要无限特化"倾向 |
| `:124` | edit 纪律改为 "Content-addressed file edits… Mechanical bulk or encoding transforms `edit` cannot express (one pattern across many files, line endings, encoding, whitespace): scripts allowed" | **从"禁止 sed/perl/python 编辑"放宽为：机械批量/编码/换行/空白转换允许脚本**，影响工具调用倾向 |
| `:209` | 验证段改为 "Work statically: investigate, plan, apply… Only once you think you're done, verify, then stop" | 把"edit 期间不跑检查"流程前移，措辞从 read/reason/edit 改为 investigate/plan/apply |
| `:213` | 新增 "**Edge cases the request names** … MUST run each one after your last edit, as a test, script, or CLI call; reasoning a case through is not running it." | **新增硬性验证要求**：请求点名的边界必须实跑，不能靠推理。显著增加验证动作 |
| `:231` | "Fix the root cause…" 从后段前移到 Verify 段 | 修复根因的时点更早，影响修复顺序 |
| `:237` | Cleanup 改为 "Docs/changelog only when documented or user-visible behavior changed: user terms, repo's own conventions; NEVER implementation details, work logs, session narratives." | **文档/变更日志门槛收紧**，减少无谓文档改动 |
| `:241` | Delivery 改为 "no symptom fixes… no defensive code for states that cannot occur (redundant validation, blanket retries, catch-alls)" | 明确禁止防御性冗余代码，影响代码风格 |

引文（`system-prompt.md:209-213`，节选）：
```text
209: Work statically: investigate, plan, apply. Run nothing while edits are still coming. Only once you think you're done, verify, then stop:
211: - **Change that keeps behavior** … the static check the project defines … is the whole verification. NEVER run tests for it.
212: - **Behavior change:** the command or test the request names; else the test files exercising the changed behavior.
213: - **Edge cases the request names** … MUST run each one after your last edit, as a test, script, or CLI call; reasoning a case through is not running it.
```

### 3.3 工具使用说明（tools/*）

- **bash.md（+1315 字符，最大单项）**：
  - 新增审批规则说明 `bash.patterns`：列出强制弹窗的字符/展开（未加引号的 `| ; & < > ( ) {a,b} #`、`$` 展开、反引号、`!`/`time` 前缀、命令名 glob），并说明一行 `&&` 字面命令链的例外（`tools/bash.md:11`）。
  - 新增 MCP 会话挂载命令 `o2ctl mcp mount/unmount/status/reconnect/list`（`tools/bash.md:23-24`）。
  - 移除 `cd` 建议（改为不再显式提 `cd`），影响 shell 使用措辞。
  - 影响：**审批/安全约束说明显著增强**；工具调用更倾向拆分为并行调用而非管道/循环/重定向。
- **eval.md（+377 字符）**：
  - `sh(command, cwd?, timeout?)` → `sh(command, timeout?)`，并明确 "each call starts in the session cwd"（`tools/eval.md:29,31,42,43`）。**这是 API 级破坏性变化**（传 `cwd` 的调用方需改）。
  - judge/completion 命名改为 `{% if py and js %}` 双实现说明；`inlineTopics` 改用 `{% slot %}`。
- **todo.md（+310 字符）**：新增参数与示例（`op` + `list/items/task/phase`，禁止 `tasks` 字段），降低调用格式错误。
- **task.md（+366 字符）**：见 §3.4。
- **新增 `tools/gitlab.md`（24 行）**：`glab` op 包装（projects/MR/discussions/search/pipeline/worktree），并要求 GitLab 托管文件必须用 `file_read`，禁止 `curl`/原始 `glab api`（`tools/gitlab.md` 全文）。
- **新增 `tools/ask-booldeck-invalid.md`（20 行）**：`<booldeck>` 错误提示与示例，属 ask 工具的错误恢复文案。
- **其余工具**（read/write/grep/glob/read-sources）：纯语法迁移，语义不变（`tools/read.md`、`tools/grep.md`、`tools/glob.md`、`tools/write.md`）。

### 3.4 子代理提示（system/subagent-*, tools/task*, agents/*）

- `tools/task.md:92`：**子代理检查纪律放宽**。
  - 旧："Every task MUST skip build/lint/tests/formatters mid-flight; run once afterward."
  - 新："Tasks NEVER run full builds or whole test suites mid-flight; you run those once at the join. A check scoped to the task's own files that finishes in seconds is fine."
  - 影响：子代理现在**允许跑本文件范围内、几秒内完成的检查**，不再一刀切禁止。
- `tools/task.md:97`：Available Agents 列表新增 `{% if agent.tools %} (tools: {{ agent.tools | join(", ") }}){% endif %}`，向主代理暴露每个子代理可用工具集，影响派发决策。
- `system/subagent-system-prompt.md`：纯语法迁移（structured/workPoolYield/输出 schema 段结构不变），字符仅 +100。
- `agents/scout.md:48`：新增"任务要求的方法你无法执行（命令/git/build/test/LSP）时，必须在 `summary` 明说并停止该线，禁止用更弱方法冒充结果"。
- `agents/scout.md:66`：read-only 约束加强为 "You have no shell: you cannot run git, builds, tests, or any other command."
- `agents/frontmatter.md:3-24`：`{{jsonStringify x}}` → `{{ x | tojson }}`，纯语法。
- `system/subagent-step.md` / `subagent-completion-probe.md` / `subagent-yield-reminder.md` / `tools/task-follow-up.md` / `task-summary.md`：纯语法迁移；`task-summary.md` 新增 `model` / `fallback` 属性输出（diff 首行），影响结果卡展示字段。
- `system/restored-subagents.md`（新增）：OMP 重启后告知"cut-off task 子代理将以相同 id 后台续跑，禁止重新 spawn，必要时 `wait`"。

### 3.5 压缩/摘要提示（compaction / compress / snapcompact）

- `packages/agent/src/compaction/prompts/anthropic-compaction-instructions.md`、`handoff-document.md`：纯语法迁移。
- `packages/coding-agent/src/compress/prompts/{system,request,review}.md`：
  - `request.md` / `review.md` 用 `{{ source | tagged("source", nonce) }}` / `{{ draft | tagged("draft", nonce) }}` 取代手写 `<source-{{nonce}}>` 包裹，**由 filter 统一生成 nonce 标签**，语义等价但减少模板拼接错误。
  - `system.md` 的"模板语法保护"说明从 Handlebars 示例 `{{var}}`/`{{#if x}}`/`{{{raw}}}` 改为 Jinja 示例 `{{ var }}`/`{% if x %}`/`{# note #}`（`compress/prompts/system.md`），属于压缩器自身必须保留的模板语法清单。
- `packages/snapcompact/src/prompts/snapcompact-summary.md`：大段语法迁移（`@index`/`@last` → `loop.index`/`loop.last`），`{{!-- --}}` → `{# #}`；新增 `FILES` / `HISTORY` 分节换行，注释仍提示与 `snapcompact.ts` 的 `FILES_SECTION_HEAD`/`HISTORY_SECTION_HEAD` 对齐。
- `packages/snapcompact/src/prompts/file-operations.md`：`{{#xml "files"}}` → 字面 `<files>` 标签。
- 影响：压缩/摘要输出结构不变；风险主要在渲染空白与 nonce 标签包裹方式。

### 3.6 计划/任务提示（plan / project / auto-parallel / goals）

- `system/plan-mode-active.md`（+100 字符）：纯语法迁移，`{{#when}}`→`{% if … == %}`，对 propose/ask/scout 分支逻辑保留。
- `system/plan-mode-approved.md`：`{{#has tools "todo"}}`→`{% if "todo" in tools %}`，语义不变。
- `system/project-prompt.md`（−203 字符）：
  - 环境列表 `{{#list environment prefix="- "}}` 改为 `{% for %}`。
  - 追加段 `{{#if appendPrompt}}{{appendPrompt}}{{/if}}` 改为 `{% slot append %}`（`:70`）——**追加机制从变量改成 slot 占位**。
  - `<critical>` 验证要求同步收紧：新增 "plus each edge case the request names"，"A reply … MUST name the checks you ran … and their results"（`:65`）。与 §3.2 的验证纪律一致。
- `system/workflow-notice.md`（+315 字符）：语法迁移 + judge 问题类型新增 `box`（"where a target is in an attached image"）。
- `system/auto-parallel.md`：语法迁移（`{{len subtasks}}`→`{{ subtasks | length }}`，`{{add @index 1}}`→`{{ loop.index }}`）。
- `system/goals/*`、`plan-mode-compact-instructions.md`、`prewalk-checklist.md`：小改，基本语法迁移。

### 3.7 技能加载提示（skills / skill-notice / legacy-pi）

- `system/skill-notice.md`：语法迁移（added/updated/removed 三组列表）。
- `skills/autoload.md`、`skills/user-invocation.md`：`{{#if userArgs}}`→`{% if userArgs %}`，语义不变。
- `extensibility/legacy-pi-available-skills.md`：`{{#if readTool}}…{{else if bashTool}}…` → `{% elif %}`，`<available_skills>` 结构不变。
- 影响：仅渲染层；技能索引/加载纪律文本未变。

### 3.8 错误恢复 / 运行时通知提示

- **新增** `system/mcp-instructions-notice.md`（15 行）：MCP server instructions 变更时增量通告，含 "Server-controlled and may not be verified" 与撤回列表。
- **新增** `system/python-memory-notice.md`（10 行）：Python eval kernel 闲置清理 `functools` 缓存 / GC 提示，或建议 `reset: true` 并避免无界 `lru_cache`。
- **新增** `system/restored-subagents.md`（8 行）：见 §3.4。
- **新增** `system/unresolved-tool-call-loop-redirect.md`（8 行）：连续调用不存在工具时的中断文案（`Your last {{count}} turns called only tools that do not exist`）。
- **改写** `system/tool-call-loop-redirect.md`：从"identical arguments 连续 N 次"改为"call pattern repeated for N consecutive turns"，措辞更宽（不再要求参数完全一致才判定循环）。
- **改写** `system/leftover-processes.md`：新增"继承的 session tag 不代表所有权，禁止收养/杀死其他工具的自管守护进程；有清理风险就上报"；`nohup` 进程说明改为"已能存活，不需注册"。
- **改写** `tools/isolation-error.md`：`{{#when kind "==" ...}}` → `{% if/elif %}`，语义等价。
- `system/mnemopi-instructions.md:9`：把"已完成轮次自动落memory"改为按 `autoRetain` 分支：开启/关闭两种明确文案，**关闭时提醒只保留显式 `retain` 的记忆**。
- 影响：错误恢复路径更具体；MCP/子代理/工具循环三类中断的引导文本增强。

### 3.9 删除项

- **`packages/ai/src/prompts/perturbation.ts`（−417 行）+ `perturbation-pool.json.txt`（−33040 行）删除**：该机制是"按 install id 从改写池中挑选每句措辞，做提示词扰动以区分不同安装"。`v19.4.0` 仅在 CHANGELOG 提及，源码/池已删除。影响：**不再有 per-install 提示改写**，提示字节更稳定。
- **`packages/coding-agent/src/prompts/system/x-read.md`（−37 行）删除**：原 X/Twitter 专用抓取提示（`x_thread_fetch` / `x_user_search` / `x_keyword_search`）。`v19.4.0` 中 X 读取改由 `packages/coding-agent/src/tools/fetch.ts:241` 的 `resolveXReader` 承担。影响：从"prompt 驱动工具链"转为 fetch 内部实现。
- 其他：`tools/isolation-summary.md`（118 行级改动）、`system/background-tan-dispatch.md`（6 行级改动）等属特性收敛，详见 `git diff`。

## 4. 行为影响评估

| # | 变化 | 工具调用倾向 | 输出格式 | token | 审批/安全 | 回归风险 | 依据 |
|---|---|---|---|---|---|---|---|
| 1 | 模板引擎 Handlebars→Jinja2 子集 | 无 | 空白/换行可能变；undefined 抛错 | 略降（helper 更紧凑） | 无 | **中**（渲染差异） | `template.ts:2` |
| 2 | 验证纪律：edge cases 必须实跑 | **增加验证调用** | 交付说明须列检查项 | +234（system） | 无 | 中（流程变长） | `system-prompt.md:209-213` |
| 3 | edit 允许机械批量脚本 | 允许脚本化批量变换 | 无 | 无 | 无 | 低-中（误用风险） | `system-prompt.md:124` |
| 4 | docs/changelog 门槛收紧 | 减少文档动作 | 无 | 无 | 无 | 低 | `system-prompt.md:237` |
| 5 | 子代理允许秒级局部检查 | 子代理更多自检 | 无 | 无 | 无 | 低-中 | `tools/task.md:92` |
| 6 | agents 列表显示 tools | 派发更精准 | 列表变长 | 少量 | 无 | 低 | `tools/task.md:97` |
| 7 | eval `sh()` 去 `cwd` | 调用签名变化 | 无 | +94（eval） | 无 | **中**（API 破坏） | `tools/eval.md:29,42` |
| 8 | bash 审批规则说明 | 倾向拆分/并行，少管道 | 无 | +329 | **增强（更明确）** | 低 | `tools/bash.md:11` |
| 9 | bash 新增 `o2ctl mcp mount` | 新增 MCP 挂载途径 | 无 | 同上 | 中（新入口） | 低 | `tools/bash.md:23` |
| 10 | judge 新增 `box` 类型 | 视觉定位走 judge | 无 | +79（workflow） | 无 | 低 | `eval-judge.md:31` |
| 11 | project 追加段改 slot | 无 | 追加段拼装方式变 | −51 | 无 | 低 | `project-prompt.md:70` |
| 12 | 新增恢复/通知提示 | 中断后按提示续跑 | 无 | 小幅 | 安全提示增强 | 低 | §3.8 |
| 13 | 删除 perturbation | 无 | 提示更稳定 | 不再注入变体 | 无 | 低 | §3.9 |
| 14 | 删除 x-read | X 读取改 fetch | 无 | 无 | 无 | 低 | `fetch.ts:241` |

**综合判断**：文案层面大多为等价改写或措辞优化，**不构成功能回归**；需重点关注的是模板引擎渲染差异（#1）和 `eval sh()` 去 `cwd`（#7），以及验证纪律（#2）对下游流程成本的影响。

## 5. 下游影响与动作

### 5.1 下游提示体系现状（证据）

- 下游是**独立提示语料**，不是消费上游 `.md`：
  - `resources/builtin-prompts/` 共 **88** 个 `.md`，按 `agent|auxchain|delegation|delivery|memory|mode|persona|plan|runtime|subagent|team|tool|urlscheme` 分类。
  - 加载/覆盖：`src/main/utils/aiRuntime/ide/prompts/builtinPromptCatalog.ts:65`（`BUNDLED_PROMPTS_DIR = join('builtin-prompts')`），用户覆盖键如 `agent.system.base`、`agent.ide.core`。
  - 别名：`builtinPromptCatalog.ts:271` `'agent.omp.core': 'agent.ide.core'`，说明 `ide-core.md` 是上游核心的有意改写副本（当前 version 13）。
  - 装配：`src/main/utils/aiRuntime/ide/chat/idePromptAssemblerCore.ts` 按节门控（`SECTION_GATE`：`Exploration`/`Delegation`/`Command Channels`/`AST`，`:26-33`；`Tool Policy` 子节 `Search routing`，`:36-39`），并按 `toolNames` 裁剪 `Specialized Tools` bullet（`:42-74`）。
  - 块级组装：`src/main/utils/aiRuntime/prompt/systemPromptAssembly.ts`（稳定段/易变段/轮次块，预算断路）。
  - 技能模板仍是 **Handlebars**：`prompt/templates/skills/autoload.md:6`、`user-invocation.md:9`（`{{#if userArgs}}`）。
- 结论：**上游提示文本的运行时路径与下游完全解耦**。下游不同步上游模板文件，而是维护自己的版本化文案；升级 OMP worker 不会自动改变下游 system prompt。

### 5.2 逐项映射与建议策略

| 上游变化 | 下游对应位置 | 建议策略 |
|---|---|---|
| 模板引擎迁移（§3.1） | 下游仍 Handlebars；`builtinPromptCatalog` 不做模板渲染（正文直出） | **不移植语法**；若移植内容，按下游 Handlebars/纯文本改写 |
| 系统提示验证/交付纪律（§3.2） | `resources/builtin-prompts/agent/ide-core.md`（`# Delivery`/`# Verify` 节）、`agent/system-base.md` | **人工评估后合并措辞**；`edge cases MUST run` 与下游 AGENTS.md 的"功能实现"规则可能冲突，需仲裁 |
| edit 允许机械批量脚本（§3.2） | `ide-core.md` 工具纪律节 | 需决策：下游 AGENTS.md 明确"页面代码优先 edit"，不应放宽到 sed/python |
| task 子代理检查（§3.4） | `resources/builtin-prompts/runtime/exec-subagent-system.md`、`subagent/base.md` | 可同步"允许秒级局部检查"；与下游"子代理跳过 build/lint"规则需对齐 |
| task agents 显示 tools（§3.4） | 无直接对应（下游 TaskCreate 描述） | 可选：在任务工具说明中暴露子代理工具集 |
| eval `sh()` 去 cwd（§3.3） | 下游 worker 19.2.1 仍支持 `cwd`；下游 prompt 未引用 eval `sh` | **保留**，升级 worker 到 19.4.0 时再评估；当前无动作 |
| bash 审批规则 + MCP mount（§3.3） | `resources/builtin-prompts/tool/*`���IDE bash 说明）、MCP 运行时 `src/main/utils/aiRuntime/mcp/**` | 审批文案可借鉴；`o2ctl mcp mount` 属上游 CLI，下游自有 MCP 管理，**保留自有** |
| judge `box`（§3.6） | 无对应 | 可选能力，不阻塞 |
| project 追加段 `{% slot append %}`（§3.6） | `systemPromptAssembly.ts:89` `composeAppendPrompt`（`<generated-append>`/`<user-append>`） | **保留下游机制**；slot 是上游渲染器概念，下游不适用 |
| 新增恢复/通知提示（§3.8） | `runtime/subagent-yield-reminder.md`、MCP 运行时、Python 服务 | 可选择性移植"restored-subagents / mcp-instructions / python-memory"文案到对应运行时 |
| 删除 perturbation（§3.9） | 下游无引用 | **无需动作**；确认无 `OMP_PROMPT_PERTURBATION` 依赖即可 |
| 删除 x-read（§3.9） | 下游无对应 | **无需动作**；X 读取不在下游范围 |

### 5.3 动作建议（不含实现）

1. **不整包吸收 `prompts/**`**：语法不兼容，且下游是自有语料；只做"变化清单 → 人工改写"。
2. **优先移植低风险文案**：`scout` 的"方法不可用须明说"、`leftover-processes` 的"守护进程所有权"、`tool-call-loop-redirect` 的"pattern 重复"措辞。
3. **高影响项留待 Sir 决策**：验证纪律（edge cases）、edit 脚本放宽、子代理检查放宽（见 §6）。
4. **模板引擎是否对齐**作为独立技术选题评估，不与本次文案同步混做。

## 6. 风险与待决

| 编号 | 待决项 | 风险/背景 | 建议 |
|---|---|---|---|
| D1 | 下游是否引入上游 Jinja2 子集引擎 | 下游模板（Handlebars）与上游不兼容；引入需改 `builtinPromptCatalog`/技能模板渲染 | 建议**不引入**，保持 Handlebars；作为独立选题 |
| D2 | "edge cases MUST run" 是否落入 `ide-core.md` | 会增加验证调用/时延，且与下游"功能实现/验收"规则重叠 | 建议**部分采纳**：仅对"请求点名边界"强制 |
| D3 | edit 允许 sed/perl/python 做机械批量 | 与下游 AGENTS.md"页面代码强制 edit、禁止内联"存在张力 | 建议**不采纳**宽放，保留下游 edit 纪律 |
| D4 | 子代理允许秒级局部检查 | 与下游"子代理跳过 build/lint/test"规则不一致 | 建议**对齐为"允许本文件范围秒级检查"**，需确认 |
| D5 | eval `sh()` 去 `cwd` 的迁移时点 | worker 仍 19.2.1；升级 19.4.0 后若下游 eval 调用传 `cwd` 会失效 | 升级前 grep 下游 eval `sh(` 调用点，登记迁移 |
| D6 | x-read 删除后的 X 读取策略 | 下游是否需要 X 抓取能力未确认 | 若需要，走 fetch `resolveXReader` 等价实现 |
| D7 | perturbation 删除的下游影响 | 下游未发现 `OMP_PROMPT_PERTURBATION` 引用 | 标记"无依赖"，升级后回归确认提示字节稳定性 |

## 7. 结论

- 上游 `v19.2.1 → v19.4.0` 的提示词差异**以模板引擎迁移为主（Handlebars → Jinja2 严格子集）**，69 个 `prompts/system/` 文件基本是等价语法改写；真正语义变化约 **10 处**，集中在验证/交付纪律、edit 脚本放宽、子代理检查放宽、`eval sh()` 去 `cwd`、bash 审批与 MCP mount、judge `box`、project `slot`、新增恢复通知、删除 perturbation 与 x-read。
- token 侧总体小幅增长：抽样核心模板净增 **≈+3745 字符（≈+936 tokens）**，`bash.md`（+329 tok）与 `system-prompt.md`（+234 tok）贡献最大；`project-prompt.md` 净减。
- 下游提示体系**自持且解耦**（`resources/builtin-prompts/` 88 文件 + `builtinPromptCatalog` + `idePromptAssemblerCore`，技能模板仍 Handlebars），不能直接吸收上游 Jinja2 模板；应"按清单人工改写内容"。
- 待决 **7** 项，均需 Sir 决策；本轮不动代码。
