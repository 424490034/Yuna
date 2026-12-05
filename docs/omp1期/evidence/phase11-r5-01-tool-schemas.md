# Phase 11 · R5-01 工具 schema 全量差异分析（v19.2.1 → v19.4.0）

> 上游只读：`D:\code\oh-my-pi`；基线 `v19.2.1`，目标 `v19.4.0`（`v19.4.1` 未发布，不采用）。
> 下游：`D:\code\me\yuan-platform`（分支 `vite`）。本轮仅出文档，未改任何业务代码、未提交、未触碰上游。
> 工具实现目录确认：`packages/coding-agent/src/tools/`（另有 `packages/coding-agent/src/task/`、`packages/coding-agent/src/web/search/` 承载 `task`/`web_search` 工具）。

---

## 1. 结论摘要

1. **bash 参数删除了 `cwd`**：19.2.1 四个 bash schema 变体与 `BashToolInput` 都有 `cwd?`；19.4.0 全部移除，改为执行器“提升命令前导 `cd`”。这是本轮唯一影响调用契约的破坏性参数变更。
2. **bash 的 `notify` 两个版本都存在**，不是 19.4.0 新增；“bash 在 19.4.0 有 notify、无 cwd”这一已知点中，`无 cwd` 成立，`notify 为新增` 不成立（两版均有）。
3. **bash timeout 描述**为 `timeout in seconds; 0 disables the command deadline; nonzero values are clamped to 1-3600`，由 `TOOL_TIMEOUTS.bash.min/max`（1/3600）插值生成，描述内**无工具级 `maxTimeout` 字面量**；`maxTimeout` 仅在 eval 描述里以“Configured tools.maxTimeout”形式出现。已知点成立。
4. **glob 的 `limit` 上界被从 schema 移除**：`1 <= number.integer <= 200` → `number.integer >= 1`；运行时 `Math.min(limit, MAX_LIMIT=200)` 钳制并在结果里回报 `requested`。属放宽校验，非破坏性。
5. **browser 工具 action 枚举新增 `act`/`expect`**，并新增参数 `intent?`/`condition?`/`fill?`/`select?`/`threshold?`/`dry_run?`；受新设置 `act.enabled`（auto/on/off）门控。纯增量，非破坏性。
6. **computer 工具 action 联合新增 `act`/`expect` 两个分支**，新增 `window`/`intent`/`type?`/`setValue?`/`threshold?`/`dry_run?` 与 `window`/`condition`/`threshold?`；同样受 `act.enabled` 门控。纯增量。
7. **checkpoint/rewind、read/write/edit、ast_edit/ast_grep、grep/find、todo/think、task、web_search、memory 系列、resolve、security_scan、vibe/wait、image_gen、debug、ask、context_notes 的参数 schema 均未变**（大量改动是内部重构/文件拆分）。
8. **tts 的 `text` 上界**由字面量 `15000` 改为常量 `TTS_TOOL_MAX_TEXT_LENGTH = 15_000`，数值等价，无实际变化。
9. **跨切面风险**：`prompts/tools/*.md` 的模板引擎由 Handlebars（`{{#if}}`）改为 Liquid（`{% if %}`），60 个 prompt 文件共 `+663/-543` 行。若下游复用/解析上游 prompt 文本，这是隐性破坏。
10. 下游需同步的落点集中在 4 个文件：`ide-tool-catalog.json`、`runCommandSchemaCore.ts`、`capabilityToolCatalog.ts`、`defaultSettingsCatalogCore.ts`。

---

## 2. 证据与命令

所有命令均在只读上游执行，未安装依赖、未改动工作区。

### 2.1 目录与规模

```powershell
git -C D:\code\oh-my-pi tag --list "v19.*" | Select-String "v19.2.1|v19.4"
# v19.2.1 / v19.4.0 / v19.4.1

git -C D:\code\oh-my-pi diff --stat v19.2.1 v19.4.0 -- packages/coding-agent/src/tools | Select-Object -Last 1
#  211 files changed, 20238 insertions(+), 20183 deletions(-)

git -C D:\code\oh-my-pi diff --stat v19.2.1 v19.4.0 -- packages/coding-agent/src/prompts/tools | Select-Object -Last 1
#  60 files changed, 663 insertions(+), 543 deletions(-)
```

工具目录顶层实现（截取，共 200+ 文件）：

```
packages/coding-agent/src/tools/{bash,read,write,glob,grep,ast-edit,ast-grep,todo,think,
  learn,manage-skill,memory-*,settings,tts,vibe,wait,image-gen,run-code,resolve,
  security-scan,computer,browser,debug,eval,ask,checkpoint,context-notes}.ts
```

### 2.2 bash：`cwd` 删除 + `notify` 两版均有 + timeout 描述

```powershell
git -C D:\code\oh-my-pi grep -n "BASH_TIMEOUT_DESCRIPTION =" v19.4.0 -- packages/coding-agent/src/tools/bash.ts
# bash.ts:530
git -C D:\code\oh-my-pi grep -n "const bashSchemaBase" v19.4.0 -- packages/coding-agent/src/tools/bash.ts
# bash.ts:544
git -C D:\code\oh-my-pi grep -n "cwd" v19.4.0 -- packages/coding-agent/src/tools/bash.ts | Select-Object -First 8
# bash.ts:697 / 873 / 879 ... （均为执行器内部，无 schema 行）

git -C D:\code\oh-my-pi grep -n "const bashSchemaBase" v19.2.1 -- packages/coding-agent/src/tools/bash.ts
# bash.ts:480
git -C D:\code\oh-my-pi grep -n "cwd" v19.2.1 -- packages/coding-agent/src/tools/bash.ts | Select-Object -First 8
# bash.ts:483 "cwd?": "string"
# bash.ts:490 "cwd?": "string"
# bash.ts:499 "cwd?": "string"
# bash.ts:509 "cwd?": "string"
# bash.ts:533 cwd?: string
```

19.4.0 `bash.ts:530`：

```ts
const BASH_TIMEOUT_DESCRIPTION = `timeout in seconds; 0 disables the command deadline; nonzero values are clamped to ${TOOL_TIMEOUTS.bash.min}-${TOOL_TIMEOUTS.bash.max}`;
```

`TOOL_TIMEOUTS.bash = { default: 300, min: 1, max: 3600 }`（`tool-timeouts.ts:9`，两版一致），故描述恒为 `clamped to 1-3600`。

19.4.0 四个 schema 变体（`bash.ts:544` 起）：

```ts
const bashSchemaBase = type({ command: type("string"), "timeout?": type("number").describe(BASH_TIMEOUT_DESCRIPTION), "pty?": "boolean" });
const bashSchemaWithAsync = type({ command: "string", "timeout?": ..., "pty?": "boolean", "async?": "boolean", "notify?": "string" });
const bashSchemaWithService = type({ command: "string", "timeout?": ..., "pty?": "boolean", "notify?": "string", "name?": SERVICE_NAME, "ready?": SERVICE_READY });
const bashSchemaWithAsyncAndService = type({ command: "string", "timeout?": ..., "pty?": "boolean", "async?": "boolean", "notify?": "string", "name?": SERVICE_NAME, "ready?": SERVICE_READY });
```

19.2.1 对应四个变体在每个 `command` 后都多一行 `"cwd?": "string"`（`bash.ts:483/490/499/509`），`BashToolInput` 也有 `cwd?: string`（`bash.ts:530` 起）。19.4.0 `BashToolInput`（`bash.ts:590` 起）无 `cwd`。

**行为语义**：19.4.0 由执行器把命令前导 `cd <dir>` 提升为主机目录（`bash.ts:1869-1929` 的 `ran.cwd`/`cdSeparator` 逻辑），并把运行目录回填到 `BashToolDetails.cwd`（仅展示用）。即“用命令里的 `cd` 表达工作目录”，不再有独立 `cwd` 参数。

### 2.3 bash 描述文案

```powershell
git -C D:\code\oh-my-pi diff v19.2.1 v19.4.0 -- packages/coding-agent/src/prompts/tools/bash.md
```

关键差异（节选，单段 ≤ 30 行）：

```diff
-Each call starts in the session cwd with `set -e` off; use `cwd`, not `cd`{{#if hasPty}}; `pty` = interactive{{/if}}.
+Each call starts in the session cwd with `set -e` off{% if hasPty %}; `pty` = interactive{% endif %}.
```

并新增 `bash.patterns` 审批说明、`o2ctl mcp mount/...` 段落、`o2ctl services list/status/logs/restart/stop/detach` 子命令说明。模板语法由 `{{#if}}` 改为 `{% if %}`。

### 2.4 glob：`limit` 上界

```powershell
git -C D:\code\oh-my-pi grep -n 'limit?\|MAX_LIMIT\|DEFAULT_LIMIT' v19.4.0 -- packages/coding-agent/src/tools/glob.ts
# glob.ts:41  "limit?": "number.integer >= 1"
# glob.ts:49  const DEFAULT_LIMIT = 200;
# glob.ts:51  const MAX_LIMIT = 200;
# glob.ts:304 const effectiveLimit = Math.min(limit ?? DEFAULT_LIMIT, MAX_LIMIT);
git -C D:\code\oh-my-pi grep -n 'limit?\|MAX_LIMIT\|DEFAULT_LIMIT' v19.2.1 -- packages/coding-agent/src/tools/glob.ts
# glob.ts:41  "limit?": "1 <= number.integer <= 200"
# glob.ts:81  const DEFAULT_LIMIT = 200;
# glob.ts:83  const MAX_LIMIT = 200;
```

`git diff -U0 ... glob.ts` 同段：

```diff
-	"limit?": "1 <= number.integer <= 200",
+	"limit?": "number.integer >= 1",
...
-			const effectiveLimit = limit ?? DEFAULT_LIMIT;
+			const effectiveLimit = Math.min(limit ?? DEFAULT_LIMIT, MAX_LIMIT);
+			const clampedFrom = limit !== undefined && limit > MAX_LIMIT ? limit : undefined;
```

### 2.5 browser：action 枚举与新增参数

`19.2.1 browser.ts:125` 与 `19.4.0 browser/actions.ts:80` 对比（`-U0` diff 确认）：

```diff
-	action: type("'open' | 'close' | 'run' | 'call' | 'tabs' | 'targets'").describe("operation"),
+	action: type("'open' | 'close' | 'run' | 'call' | 'act' | 'expect' | 'tabs' | 'targets'").describe("operation"),
...
+	"intent?": type("string > 0").describe("act: the element to act on, in words"),
+	"condition?": type("string > 0").describe("expect: what the page should show, in words"),
+	"fill?": type("string").describe("act: fill the element with this text instead of clicking it"),
+	"select?": type("string").describe("act: choose this option of the element instead of clicking it"),
+	"threshold?": type("0 < number <= 1").describe("act/expect: confidence needed"),
+	"dry_run?": type("boolean").describe("act: pick without acting"),
```

其余字段（name/url/app/argv/target/viewport/wait_until/dialogs/allowed_domains/init_scripts/downloads/user_agent/insecure/headed/code/fn/args/chain/timeout/all/kill/persist）逐字一致。`act`/`expect` 由 `act.enabled` 门控（`tools/act/decide.ts:48 isActEnabled`），默认 `auto`。

### 2.6 computer：action 联合新增 `act`/`expect`

`19.2.1 computer.ts:79` 与 `19.4.0 computer.ts:100` 的 `getComputerParamsSchema` 对比：

```diff
 	.or({ action: "'call'", chain: ..., "timeout?": ..., "+": "reject" })
+	.or({
+		action: "'act'",
+		window: type("string | number").describe("window id the intent acts in"),
+		intent: type("string > 0").describe("the element to act on, in words"),
+		"type?": type("string").describe("type this text into the element instead of pressing it"),
+		"setValue?": type("string").describe("set the element's value instead of pressing it"),
+		"threshold?": type("0 < number <= 1").describe("confidence needed"),
+		"dry_run?": type("boolean").describe("pick without acting"),
+		"timeout?": type("number").describe("budget in seconds"),
+		"+": "reject",
+	})
+	.or({
+		action: "'expect'",
+		window: type("string | number").describe("window id to check"),
+		condition: type("string > 0").describe("what the window should show, in words"),
+		"threshold?": type("0 < number <= 1").describe("probability needed"),
+		"timeout?": type("number").describe("budget in seconds"),
+		"+": "reject",
+	})
 	.or({ action: "'capabilities'", "+": "reject" })
 	.or({ action: "'close'", "+": "reject" }),
```

`computerApproval` 相应新增：`expect` → read；`act` 且 `dry_run:true` → read，否则 exec。

### 2.7 逐工具 schema 提取对比（未变项）

用脚本从两 tag 各取 `const <name>Schema = type({ ... });` 块逐字比较，结论：

```text
read.ts        UNCHANGED   (仅 path)
write.ts       UNCHANGED   (path, content)
edit/schemas.ts UNCHANGED  (replace/patch/applyPatch/hashline/sloppy/magic 全部一致)
ast-edit.ts    UNCHANGED
ast-grep.ts    UNCHANGED
grep.ts        UNCHANGED
jfind/index.ts UNCHANGED   (find)
todo.ts        UNCHANGED
think.ts       UNCHANGED
learn.ts       UNCHANGED   (memory/context/scope/skill)
manage-skill.ts UNCHANGED  (action/name/description/body + narrow)
memory-edit/recall/reflect/retain UNCHANGED
resolve.ts     UNCHANGED   (resolve/reject reason, propose title)
security-scan.ts UNCHANGED
vibe/wait/image-gen/debug/context-notes/ask UNCHANGED
checkpoint.ts  UNCHANGED   (checkpoint goal + rewind report，两版都有 rewind)
task/types.ts  UNCHANGED
web/search/index.ts UNCHANGED
```

`checkpoint/rewind` 两版对照证据：

```powershell
git -C D:\code\oh-my-pi grep -n 'const checkpointSchema\|const rewindSchema' v19.2.1 -- packages/coding-agent/src/tools/checkpoint.ts
# checkpoint.ts:29 const checkpointSchema = type({ goal: ... });
# checkpoint.ts:35 const rewindSchema = type({ report: ... });
git -C D:\code\oh-my-pi grep -n 'const checkpointSchema\|const rewindSchema' v19.4.0 -- packages/coding-agent/src/tools/checkpoint.ts
# checkpoint.ts:27 const checkpointSchema = type({ goal: ... });
# checkpoint.ts:28 const rewindSchema = type({ report: ... });
```

### 2.8 tts 常量等价

```powershell
git -C D:\code\oh-my-pi grep -n "TTS_TOOL_MAX_TEXT_LENGTH" v19.4.0 -- packages/coding-agent/src/tools/tts.ts
# tts.ts:33 const TTS_TOOL_MAX_TEXT_LENGTH = 15_000;
# tts.ts:36 text: `1 <= string <= ${TTS_TOOL_MAX_TEXT_LENGTH}`,
```

19.2.1 为字面量 `text: "1 <= string <= 15000"`，数值等价。

### 2.9 上游工具设置项增删（映射下游设置目录）

对 `packages/coding-agent/src/tools/settings.ts` 的 `id: "..."` 做集合差：

```text
ADDED:   act.enabled, find.timeoutMs, images.questionRouting, gitlab.enabled, wait.idleTimeout
REMOVED: tools.speculativeExecution.enabled, tools.speculativeExecution.maxInFlight
```

`act.enabled`（`tools/settings.ts:630`）：`type:"enum" values:["auto","on","off"] default:"auto"`，用于门控 `tab.act/tab.expect` 与 `win.act/win.expect`。
`tools.maxTimeout`（`tools/settings.ts:1120`）：`number default 0`，“Maximum timeout in seconds the agent can set for any tool (0 = no limit)”。

---

## 3. 逐工具明细

> 变化类型：新增 / 删除 / 参数 / 描述 / 行为；“是否破坏性”针对调用方契约。

| 工具 | 变化类型 | 是否破坏性 | 下游动作 |
| --- | --- | --- | --- |
| bash | 参数：删除 `cwd?`（4 个 schema 变体 + `BashToolInput`）；行为：前导 `cd` 提升；描述：去掉 “use cwd, not cd”，模板语法改 Liquid | **是**（依赖 `cwd` 的调用/代理会失效） | `runCommandSchemaCore.ts`、`ide-tool-catalog.json` 决定移除 `cwd` 或保留兼容；更新 bash 描述 |
| bash（notify） | 参数：`notify?` **两版均存在**，非新增 | 否 | `ide-tool-catalog.json` 的 bash 当前缺 `notify`，建议补齐 |
| bash（timeout） | 描述：`clamped to 1-3600`，由常量插值，无 `maxTimeout` 字面量 | 否 | 保持现有 `clamped to 1-3600` 文案 |
| glob | 参数：`limit` 去上界（`<=200`→`>=1`）；行为：运行时钳到 200 并回报 `requested` | 否（放宽） | 若下游自建 glob schema，可同步放宽并加钳制 |
| browser | 参数：action 枚举 +`act`/`expect`；新增 `intent?`/`condition?`/`fill?`/`select?`/`threshold?`/`dry_run?`；描述：新增 act/expect 段落 | 否（增量，受 `act.enabled` 门控） | `capabilityToolCatalog.ts` 视产品决策加 `act`/`expect` 与字段 |
| computer | 参数：action 联合 +`act`/`expect` 分支及 `window`/`intent`/`type?`/`setValue?`/`threshold?`/`dry_run?`/`condition`；行为：审批分级调整 | 否（增量） | `capabilityToolCatalog.ts` / `computerActionPolicy.ts` 视决策同步 |
| tts | 参数：`text` 上界字面量→常量（15_000，等价） | 否 | 无需动作 |
| eval | 参数：未变；描述：语言名/文案调整 | 否 | 如复用 eval 描述需刷新文案 |
| manage-skill | 参数：未变；行为：写入附 `origin` 元数据 | 否 | 无需动作（除非需要 origin 溯源） |
| learn / memory-retain | 参数：未变（内部重构） | 否 | 无需动作 |
| checkpoint / rewind | 参数：未变（rewind 两版都有） | 否 | 无需动作 |
| read / write / edit / ast_edit / ast_grep / grep / find / todo / think / task / web_search / resolve / security_scan / vibe / wait / image_gen / debug / ask / context_notes / memory-edit / memory-recall / memory-reflect | 无 schema 变化（多为文件拆分/内部重构） | 否 | 无需动作 |

---

## 4. 下游影响与动作

### 4.1 `src/main/utils/ai/tools/ide/proxy/ide-tool-catalog.json`

- 现状（`bash` 块，行 108 起）：`properties` 含 `command/timeout/cwd/pty/async/name/ready`，**有 `cwd`（行 121），无 `notify`**；`timeout.description` 已是 `clamped to 1-3600`（行 119）；`description` 仍写 “cwd will reset after each turn, don't rely on cd”（行 110）。
- 该文件由 `bun build/ide-tool-poc/dump-tools.ts` 从上游生成（`ideToolCatalog.ts:2` 注释）。
- 动作：以 19.4.0 重新生成后，`cwd` 自动消失、`notify` 自动出现（若该变体含 notify），并刷新 `description`。本轮禁止 `bun install`，故**仅记录，不执行**。
- 其他键：`read/write/edit/grep/glob/ast_grep/ast_edit/think/checkpoint/rewind/eval` 参数与 19.4.0 一致（checkpoint/rewind 本就没变）。

### 4.2 `src/main/utils/aiRuntime/ide/chat/runCommandSchemaCore.ts`

- 现状：`RunCommandInputShape` 含 `cwd`（行 32/60/84），`notify`（行 33/61/91），额外下游专有 `mode`（`session|persist|detached`，行 37/45/66/133）；timeout 描述为 `clamped to 1-3600`（行 82）。
- 与 19.4.0 差异：上游已无 `cwd`；`notify`/timeout 文案一致；`mode` 为下游自有，上游无。
- 动作：**需产品决策**——是否移除 `cwd` 并改为命令前导 `cd` 提升语义；若保留 `cwd`，需在文档标注与上游分叉。调用方：`ideChatService.ts`、`shellProcessCore.ts`。

### 4.3 `src/main/utils/ai/tools/ide/capabilityToolCatalog.ts`

- `BROWSER_CAPABILITY_ACTIONS = ['open','close','run','call','tabs','targets','console','errors']`（行 21）：缺上游新增的 `act`/`expect`；且下游有 `console`/`errors` 自有动作。
- `COMPUTER_CAPABILITY_ACTIONS = ['capabilities','call','run','close']`（行 164）：缺 `act`/`expect`。
- 动作：若采纳上游 act/expect 能力，需补 action 枚举与 `intent/condition/fill/select/threshold/dry_run/window/type/setValue` 字段及描述；同时 `computerActionPolicy.ts` 的只读分级需加 `expect`/`act(dry_run)` 规则。

### 4.4 `src/main/utils/aiRuntime/ide/settings/defaultSettingsCatalogCore.ts`

- 现有相关项：`agent.maxCommandTimeoutSec`（行 254，默认 0）、`capabilities.computerEnabled`（行 412）、`capabilities.browserEngine`（行 410）、`capabilities.externalBrowserMode`（行 411）。
- 上游 `tools.maxTimeout`（默认 0）与 `agent.maxCommandTimeoutSec` 语义对应，无需新增。
- 新增候选：`act.enabled`（auto/on/off，默认 auto）用于门控 act/expect；`find.timeoutMs`、`wait.idleTimeout`、`gitlab.enabled`、`images.questionRouting` 视下游是否需要暴露。
- 移除候选：`tools.speculativeExecution.enabled` / `maxInFlight`（上游删除）——若下游曾镜像需清理。

---

## 5. 风险与待决

1. **【待决】bash `cwd` 去留**：下游 `runCommandSchemaCore.ts` 与 `ide-tool-catalog.json` 仍暴露 `cwd`。移除会改变代理/用户既有用法；保留则与上游分叉。需 Sir 决定“对齐上游（去 cwd + 前导 cd 提升）”还是“保留兼容”。
2. **【待决】act/expect 能力是否引入**：browser/computer 的 act/expect 是 19.4.0 的主要新增能力，依赖 `act.enabled` 与原生 judge 角色。是否在下游 `capabilityToolCatalog.ts` 落地需产品决策。
3. **【风险】prompt 模板引擎变更**：上游 `prompts/tools/*.md` 从 Handlebars 改 Liquid。若下游有脚本/构建步骤读取或渲染上游 prompt 文本，需评估兼容；若下游自带 prompt，则仅需人工同步文案。
4. **【未确认】`ide-tool-catalog.json` 生成来源版本**：注释指向 `dump-tools.ts`，但本轮未运行生成器，无法确认当前 JSON 是否严格对应 19.2.1；重新生成后的精确 diff 需在允许 `bun install` 的轮次验证。
5. **【未确认】下游是否镜像 `tools.speculativeExecution.*`**：需 grep 下游确认是否需清理。
6. **【信息】`mode` 为下游专有**：上游 bash 无 `session|persist|detached` 生命周期模式，属下游分叉，非本轮上游变更。
7. **【信息】`glob limit` 放宽**：调用方若曾依赖 schema 拒绝 `limit>200`，现在会被静默钳制到 200 并在结果回报 `requested`。

---

## 6. 结论

- 19.2.1 → 19.4.0 的**工具参数契约破坏性变更仅 1 处**：bash 删除 `cwd`（并改为前导 `cd` 提升）。
- 其余为**增量能力**（browser/computer 的 `act`/`expect`）与**放宽校验**（glob `limit` 上界），以及大量**无契约变化的内部重构**（文件拆分、prompt 文案、模板引擎切换）。
- 已知点核对：bash 19.4.0 **无 `cwd` 成立**；**`notify` 两版均有，非新增**；timeout 描述 **`clamped to 1-3600`、无工具级 `maxTimeout` 字面量成立**。
- 下游需关注 4 个文件：`ide-tool-catalog.json`、`runCommandSchemaCore.ts`、`capabilityToolCatalog.ts`、`defaultSettingsCatalogCore.ts`；其中前两项的 `cwd` 去留与 act/expect 引入属产品决策待定。
