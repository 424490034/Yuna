# R7-03 Agent 定义 / 子代理 / 斜杠命令 / 自定义命令与提示装配

- 轮次：第十一轮 OMP 同步 · 第七轮（R7-03）
- 上游只读：`D:\code\oh-my-pi`，基线 `v19.2.1` → **交付目标 `v19.4.0`**（`v19.4.1` 未发版）。上游目录**未建 CodeGraph 索引**，本文上游证据一律用 `git show v19.4.0:<path>` / `git grep <symbol> v19.4.0` 取得。
- 下游：`D:\code\me\yuan-platform`（分支 `vite`）。工作区存在其他会话改动（R6-01 记录为 `petChatMemoryRpc.ts` 等），本文引用的下游文件均与该热点无关；下游已建 CodeGraph 索引，但关键契约仍以磁盘源码逐行核对。
- 性质：**只读探索 + 文档**。未改业务代码、未提交、未触碰上游、未安装/构建。
- 范围：agent 定义/预设、子代理派发与递归、`AGENTS.md` 注入、skills 注入、slash commands（内置/自定义/参数补全）、命令模板、工具策略（`inheritToolDescriptions` / `normalizedTools`）。
- 排除（已登记/不得重复搬运）：P0-03/04/05、`retainedPrompts`、prompt 引擎整体迁移（R5-02）。

---

## 1. 结论摘要

1. **下游的命令/提示基础设施比 R5-02 时的判断更完整**：已存在磁盘命令发现（`.yuna/.claude/.opencode/commands`）、命令模板宏（`$ARGUMENTS`/`{{args}}`/`{{input}}`）、`side:true` 侧问、提示词模板（`.yuna/prompts/*.md`）、命令注册表冲突检测、静态子命令补全、`AGENTS.md` 段落去重、`@path` 递归展开、上下文注入顺序。**这些不是候选**。
2. **真正的未登记纯逻辑缺口集中在 3 类**：(a) 命令参数的**位置/切片替换与引号感知解析**（下游只有整串 `$ARGUMENTS`）；(b) 命令**参数校验语义**（`allowArgs`/命名空间/子命令可选）；(c) 子代理**递归默认与自递归防护**（下游 `agents/subagents` 路径用「排除 spawn 工具」硬截断，且与 `ide/subagents` 的 `spawnPolicyCore` 默认值 3 不一致）。
3. **部分能力「形态已有但不统一」**：下游存在**两套子代理模型**——
   - `agents/subagents`（`spawn_subagent` 元工具）：`AgentConfig` 只有 `disabledTools` **黑名单**、`maxTurns`，无工具白名单、无 `spawns`、无递归深度/墙钟超时，并在子代理装配时硬排除 `spawn_subagent`（`subagentTurnSetup.ts:45`）；
   - `ide/subagents`（`TaskCreate`/磁盘定义）：已有 `RuntimeSubagentDefinition.tools` **白名单**、`spawns`、`thinkingLevel`、`output`、`spawnPolicyCore`（深度/并发/预算）、`.yuna/.claude/.cursor/.opencode/agents` 发现与合并。
   → 因此「agent 预设与工具白名单」「子代理递归/并发」**不是从零搬运**，而是「以已有 `ide/subagents` 为蓝本补齐/收敛」。
4. **工具描述规范化的价值需降级**：下游已有 MCP 工具稳定排序（`mcpToolsCore.ts:148`）、Anthropic 末工具 `cacheControl`、提示缓存 TTL、会话亲和键。上游 `InheritedToolDescriptions` 面向「fork 续用 owner 转录」场景，下游子代理是独立转录，**不直接适用**；仅 `SentToolDefinitions`/`pruneDescriptions` 属可评估项。
5. **建议立即搬运（纯函数、不依赖 UI/i18n）3 项**：C1（参数位置/切片替换 + 引号解析）、C2（`allowArgs`/命名空间参数校验核心）、C4（`canSpawnAtDepth` + `spawnDenial` 自递归防护纯核心）。
6. **待决 6 项**（§7），均需 Sir 决策，不在本轮动手。

---

## 2. 上游能力盘点

### 2.1 Agent 定义 / 预设

| 能力 | 上游证据 | 语义要点 |
|---|---|---|
| 内置 agent 定义 | `packages/coding-agent/src/task/agents.ts:44`（`EMBEDDED_AGENT_DEFS`）、`:87`（`parseAgent`）、`:116`（`loadBundledAgents`） | 内置 `scout` / `reviewer` / `security-reviewer` / `task` / `sonic`；markdown 正文 + frontmatter |
| 定义字段与归一 | `packages/coding-agent/src/discovery/helpers.ts:233`（`parseAgentFields`） | `tools` 白名单（缺失=默认；显式空=空清单并告警）、`spawns`（`"*"`/CSV/布尔；含 `tools` 含 `task` 时推断 `"*"`）、`model`/`thinkingLevel`/`output`/`prewalk`/`advisor`/`autoloadSkills`/`readSummarize` |
| 定义池与优先级 | `packages/coding-agent/src/task/discovery.ts:131`（`discoverAgents`） | 项目 `.omp/agents` > 用户 > OMP 扩展包 > Claude 市场插件（项目>用户）> bundled；按 name 去重；Claude dialect 归一工具名 |
| 只读 agent 推断 | `packages/coding-agent/src/task/read-only-policy.ts:7`（`READ_ONLY_TOOL_NAMES`）、`:26`（`isReadOnlyAgent`） | 声明工具非空且全部属于只读集合 → 只读；未知工具 fail-safe 视为非只读 |
| `.agent/.agents` 统一发现 | `packages/coding-agent/src/discovery/agents.ts:31`（候选目录）、`:235`（slash commands）、`:265`（context files）、`:292`（SYSTEM.md） | 用户 `~/.agent[s]` + 项目逐级上溯；skills/rules/prompts/commands/AGENTS.md/SYSTEM.md 同源 |

### 2.2 子代理派发 / 递归 / 超时

| 能力 | 上游证据 | 语义要点 |
|---|---|---|
| 递归深度判定 | `packages/coding-agent/src/task/types.ts:282`（`canSpawnAtDepth`） | `maxRecursionDepth < 0` 不限；`taskDepth < maxRecursionDepth` 才可派生 |
| 递归默认值 | `packages/coding-agent/src/task/settings.ts:524`（`cfgTaskMaxRecursionDepth`，默认 `1`） | `0` 禁用、`1` 单层、`-1` 无限 |
| 墙钟上限 | `packages/coding-agent/src/task/settings.ts:545`（`cfgTaskMaxRuntimeMs`，默认 `0`） | 每次子代理硬墙钟；`0` 关闭；触发正常 abort + `timed out` |
| 派生策略 | `packages/coding-agent/src/task/spawn-policy.ts:24`（`resolveSpawnPolicy`）、`:66`（`spawnDenial`）、`:89`（`isScoutSpawnable`） | 父 agent `spawns` → `enabled/defaultAgent/allowedAgents`；`spawnDenial` 依次判深度、**自递归阻断**（`PI_BLOCKED_AGENT`）、允许名单 |

### 2.3 `AGENTS.md` / skills / 上下文注入顺序

| 能力 | 上游证据 | 语义要点 |
|---|---|---|
| AGENTS.md 独立上溯 | `packages/coding-agent/src/discovery/agents-md.ts`（provider）、`packages/coding-agent/src/discovery/helpers.ts:684`（`loadStandaloneContextFiles`） | 从 cwd 上溯；嵌套在 home 下的仓库可越过 repoRoot 找 workspace 级，但**不把 home 自身当项目上下文**；空文件不占 depth 槽 |
| scope/depth 去重键 | `packages/coding-agent/src/capability/context-file.ts:32` | 用户级一份；项目级每 depth 一份；配置子目录内文件与祖先同 scope（负 depth 钳 0）；`additive` 旁挂不竞争 |
| 段落包含去重 | `packages/coding-agent/src/system-prompt.ts:354`（`dedupeContainedContextFiles`） | 按空行分段（围栏内不切），被更权威文件按连续子序列包含者剔除 |
| 注入块序 | `packages/coding-agent/src/system-prompt.ts:48`（`AGENTS_MD_LIMIT`）、`:975` | 静态 system 模板 → eval prelude guidance → 尾部 `<project-context>`（上下文文件、workspace tree、active repo、skills、rules、append）；`agentsMdFiles` 排序后截断上限 |
| skills 注入门控 | `packages/coding-agent/src/system-prompt.ts`（`filteredSkills` / `hasSkillUriAccess`） | 必须有能读 `skill://` 的工具；`hide:true` 不入镜 |

### 2.4 Slash commands / 命令模板 / 参数补全

| 能力 | 上游证据 | 语义要点 |
|---|---|---|
| 命令解析 | `packages/coding-agent/src/slash-commands/helpers/parse.ts:22`（`parseSlashCommand`）、`:76`（`parseSubcommand`） | `/foo bar` 与 `/foo:bar` 都解析为 `{name:"foo",args:"bar"}`；首个空白或 `:` 为分隔 |
| 参数分词 | `packages/coding-agent/src/utils/command-args.ts:9`（`parseCommandArgs`） | 默认「散文模式」保留撇号，`strict` 走 shell 引号/转义并在未闭合时报错 |
| 占位替换 | `packages/coding-agent/src/utils/command-args.ts:78`（`substituteArgs`） | `$1/$2…`、`$@`、`$ARGUMENTS`、`$@[n:m]` 切片；不递归置换 |
| 模板渲染 | `packages/coding-agent/src/config/prompt-templates.ts:73`（`renderArgTemplate`） | shell 占位 + `args/ARGUMENTS/arguments` 变量；模板未点名参数时把整串参数追加到末尾；`templateDescription` 首行裁剪 60 字 |
| 命令元数据 | `packages/coding-agent/src/slash-commands/types.ts:26`（`allowArgs`）、`:33`（`subcommandOptional`） | `allowArgs=false` 时带参被拒；`subcommandOptional` 控制裸命令是否直接提交 |
| 命令清单装配 | `packages/coding-agent/src/slash-commands/available-commands.ts:33`（`buildAvailableSlashCommands`） | 内置（保留别名）→ skills → 扩展 → 自定义 → 文件命令；同名先到先得 |
| 子命令补全 | `packages/coding-agent/src/slash-commands/builtin-completions.ts:36`（`buildArgumentCompletions`）、`:22` | 声明式子命令 ghost 文本；`subcommandOptional` 时空前缀不弹 |
| 动态参数补全 | `builtin-completions.ts`（`buildMcpArgumentCompletions` / `buildEffortArgumentCompletions`） | `/mcp` 服务器名、`/effort` 模型档位动态候选 |
| 自定义 TS 命令 | `packages/coding-agent/src/extensibility/custom-commands/types.ts:85`、`:94`（`getArgumentCompletions`） | 可执行任意逻辑；声明式参数补全 |
| 文件命令展开 | `packages/coding-agent/src/extensibility/slash-commands.ts`（`expandSlashCommand`） | markdown 命令按名前缀整段展开 |

### 2.5 工具策略 / 工具描述规范化

| 能力 | 上游证据 | 语义要点 |
|---|---|---|
| `normalizedTools` | `packages/agent/src/agent-loop.ts:1100` | 可选 `injectIntent` / `pruneDescriptions` / `inheritedDescriptions`；`pruneDescriptions` 用 memo 化的去描述 schema，供「目录已在 system prompt」时避免重复 |
| 继承 owner 描述 | `packages/agent/src/inherited-tool-descriptions.ts`（`InheritedToolDescriptions`） | 仅当 wire schema 相同、仅描述不同才固定 owner 措辞；fork 自身描述变化后回归自身 |
| 已发工具定义 | `packages/agent/src/sent-tool-definitions.ts`（`SentToolDefinitions`） | 记录每工具上次 wire 定义，供支持 `tool_removal` 的 provider 字节一致重声明 |

---

## 3. 下游现状

### 3.1 提示装配与内置语料

- `resources/builtin-prompts/` 共 **88** 个自有提示文件（`git ls-files` 实测 88 行），分 `agent|auxchain|delegation|delivery|memory|mode|persona|plan|runtime|subagent|team|tool|urlscheme`。
- `src/main/utils/aiRuntime/ide/prompts/builtinPromptCatalog.ts:65`（`BUNDLED_PROMPTS_DIR`）、`:270-279`（旧 key 别名，`agent.omp.core→agent.ide.core`）、`:287-316`（`resolvePromptText` 覆盖优先）、`:323-330`（`{{var}}` 简单插值）。
- `src/main/utils/aiRuntime/ide/chat/idePromptAssemblerCore.ts:26-33`（顶层节门控）、`:36-39`（`Tool Policy` 子节门控）、`:42-74`（可门控工具 token）、`:235-251`（按节裁剪）、`:262-283`（base + 门控 ide-core + 稳定知识块）。
- `src/main/utils/aiRuntime/prompt/systemPromptAssembly.ts:149-191`：稳定段（上下文文件块 + 既有稳定块）→ 易变段；轮次块固定序 `skillPromptMessage → skillNotice → skillOverflowNotice → gitBlock → dirBlock → magicNotice → memoryDeveloperBlock`（注入末条 user 保缓存）。

### 3.2 上下文文件 / @import

- `src/main/utils/aiRuntime/prompt/contextFiles.ts:37`（scope key）、`:47`（scope 去重）、`:135`（段落包含去重）。
- `src/main/utils/aiRuntime/ide/chat/atImportExpandCore.ts:25-28`（深度/展开数/单文件上限）、`:168-191`（`expandAtImports`，环路截断、缺失保留原 token）。
- 规则加载、根级 `AGENTS.md`、目录指针：`agentMessagePrepCore.ts:108`（`DIR_CONTEXT_LIMIT=200`）、`:119`（`collectDirContextEntries`）、`:130`（`renderDirContextBlock`）、`:679-686`（根上下文文件名集合）。

### 3.3 命令 / 自定义命令 / 斜杠命令

- 磁盘发现：`src/main/utils/aiRuntime/ide/chat/commandDiscoveryCore.ts:16-20`（`.yuna/.claude/.opencode/commands`）、`:71-135`（frontmatter `name/description/invocation/side`、正文；同名先扫描优先）。
- 模板展开：`agentMessagePrepCore.ts:551-556`（`renderCommandBody` 仅替换 `$ARGUMENTS` / `{{args}}` / `{{input}}`）、`:1103-1136`（prompt/template 两模式、`${CLAUDE_SKILL_DIR}`、side 命令）。
- 匹配：`agentMessagePrepCore.ts:445-471`（`matchSlashCommand`），首段正则 `^\/([\w-]+)` —— **不支持 `:` 命名空间**，也不做参数元数校验。
- 注册表：`src/main/utils/aiRuntime/ide/chat/slashCommandRegistryCore.ts:65`（归一）、`:74`（创建；同名不同源记冲突）。
- 内置命令清单：`src/shared/ai/agentSlashCommands.ts`（`YUNA_BUILTIN_SLASH_COMMANDS` 14 条：`compact/context/export/share/speak/transcribe/debugbundle/pause/resume/rewind/btw/review/loop/cleanse`，含 `inlineHint`、`subcommands`）。
- 后端解析：`builtinSlashCommands.ts:57-76`（只取首词、参数原样、不校验元数）。
- 前端菜单：`composerSlashCommands.ts:243-256`（`filterSlashMenuEntries` 名称/描述过滤）、`:277-298`（全角前缀）、`:304-380`（光标斜杠令牌）、`composerSubcommandCompletion.ts:43/85`（**静态**子命令补全）；提示词模板 `renderPromptTemplateBody` 仅 `{{args}}`（`:212-218`）。

### 3.4 子代理（两套模型）

- **`agents/subagents`（`spawn_subagent`）**：
  - `types.ts:28`（`AgentConfig`：22 字段，`disabledTools` **黑名单** `:68`、`maxTurns` `:76`、`callableAsSubagent` `:52`；无 `tools` 白名单/`spawns`/递归深度）。
  - `builtinRegistry.ts`（仅 2 个内置：`search`、`general_purpose_task`）。
  - `SpawnSubagentTool.ts:36-49`（工具描述列出可调用子代理）、`:84-106`（父+子 `disabledTools` 合并后执行）。
  - `subagentToolInjector.ts`（注入 spawn 工具）。
  - `subagentTurnSetup.ts`：`:39-58`（调用方工具池 → 黑名单裁剪 → MCP 白名单）、`:45`（**硬排除 `spawn_subagent`**，等价深度 1）。
  - `subagentTurn.ts:137`（`maxSteps = maxTurns>0 ? maxTurns : 10`，仅步数上限）。
- **`ide/subagents`（TaskCreate / 磁盘定义）**：
  - `subagentProfileCore.ts:28`（`RuntimeSubagentDefinition`：`tools`/`spawns`/`thinkingLevel`/`output`/`model`/`runtime`）、`:121`（`normalizeSubagent`）、`:168`（`mergeDefinitionSources` settings>disk）、`:212`（`buildSubagentsToolCatalog` 名称+单行描述，字节/条数上限）、`:247`（`matchSubagentByType` 大小写/空格归一）。
  - `diskScan.ts:12-21`（`.yuna/.claude/.cursor/.opencode` agents 目录）、`:82-98`（frontmatter `tools/spawns/thinkingLevel/output`）。
  - `spawnPolicyCore.ts:60`（`DEFAULT_MAX_DEPTH=3`）、`:73`（预留并发槽）、`:136`（`resolveSpawnDecision` 深度/并发/预算+背压）、`:243`（`resolveSpawnPolicy` 允许名单）、`:293`（`isScoutSpawnable`）。
  - `ideChatService.ts:7903`（`waitForSpawnSlot`：`maxDepth:3`、并发 4、30s 背压轮询）。
  - 设置：`defaultSettingsCatalogCore.ts:207`（完成度探测）、`:209`（按调用模型）、`:211`（子代理排除 AGENTS.md）、`:306-311`（worker 线程）——**无 `maxRecursionDepth` / `maxRuntimeMs`**。

### 3.5 工具描述 / 缓存

- MCP 工具稳定排序：`core/tools/mcp/mcpToolsCore.ts:148`（防 prompt cache 失效）。
- Anthropic 末工具 `cacheControl`：`ide/__tests__/anthropicCacheCore.test.ts`（`仅最后一个工具挂 cacheControl`）。
- 提示缓存 TTL / 会话亲和：`defaultSettingsCatalogCore.ts:224`（`agent.promptCacheTtl`）、`core/sessionAffinityCore.ts`。
- 工具描述可被目录覆盖：`core/tools/builtins/catalogToolDesc.ts:9`（`catalogToolDesc`）、`:29`（`catalogPromptOverride`）。
- 内置工具顺序：`agents/shared/baseTools.ts:134`（`getBaseTools`）为静态数组固定顺序；MCP 单独排序。
- **未发现** `inheritToolDescriptions` / `normalizedTools` / `pruneToolDescriptions` / `SentToolDefinitions` 对应实现（`git grep` 零命中）。

---

## 4. 可搬运候选（表格）

> 列含义：**可搬运性**=纯逻辑可独立落地的程度；**价值**=对功能/成本/稳定性的收益；**工作量**=S/M/L；**风险**=回归/语义风险。证据均为 `文件:行号`。

| ID | 能力 | 上游证据 | 下游缺口 | 可搬运性 | 价值 | 工作量 | 风险 | 建议 | 落点 | 测试 |
|---|---|---|---|---|---|---|---|---|---|---|
| **C1** | 命令参数**位置/切片替换 + 引号感知分词** | `utils/command-args.ts:9`（`parseCommandArgs`）、`:78`（`substituteArgs`）；`config/prompt-templates.ts:73` | 下游 `renderCommandBody`（`agentMessagePrepCore.ts:551-556`）只替换整串 `$ARGUMENTS`/`{{args}}`/`{{input}}`；无 `$1/$2/$@/$@[n:m]`，无严格引号解析 | **高**（纯函数，零 IO） | 中（用户模板可写位置参数；与上游命令模板语义对齐） | S | 低（需保留现有整串替换，避免破坏既有模板） | **立即搬运**：新增纯核心，`renderCommandBody` 先走位置/切片再回退整串 | 新增 `ide/chat/commandArgsCore.ts`；改 `agentMessagePrepCore.ts` + 前端提示词模板 `renderPromptTemplateBody` | Jest：位置/切片/缺参/引号/撇号/`$@` 边界、模板含字面 `$1` 不误替换 |
| **C2** | 命令**参数校验**（`allowArgs`/命名空间/`subcommandOptional`） | `slash-commands/types.ts:26/33`；`slash-commands/helpers/parse.ts:22`（`:` 分隔）；`builtin-completions.ts:36` | 下游 `builtinSlashCommands.ts:57-76` 参数原样不校验；`agentMessagePrepCore.ts:451` 首段正则不支持 `:` 命名空间；`subcommandOptional` 无对应语义 | **高**（校验纯函数）+ 前端门控 | 中（拒绝非法带参、支持 `/plugin:cmd`） | S-M | 低-中（命名空间解析会改变匹配面） | **立即搬运纯核心**；命名空间与补全门控随后 | 新增 `commandArgPolicyCore.ts`；改 `builtinSlashCommands.ts` + `composerSubcommandCompletion.ts` | Jest：`allowArgs=false` 带参拒绝、`/a:b` 解析、空前缀/可选子命令不弹补全 |
| **C3** | 子代理**墙钟运行时上限** | `task/settings.ts:545`（`cfgTaskMaxRuntimeMs` 默认 0） | 下游仅有 `maxTurns`（步数，`subagentTurn.ts:137`）与 worker 启动/空闲超时（`subagentWorkerLifecycle.ts:45`），**无每次运行墙钟** | **中**（纯策略 + abort 接线） | 中（防 provider 流挂死烧钱） | S-M | 中（长任务误杀；需默认 0） | 纯函数先行，设置/UI 同步 | 新增 `subagentDeadlineCore.ts`；接 `runSubagentTurn`/worker；设置项 | Jest：默认 0 不超时、到期 abort、错误文案 `timed out` |
| **C4** | 递归/派生**默认与自递归防护**对齐 | `task/types.ts:282`（`canSpawnAtDepth`）；`task/spawn-policy.ts:66`（`spawnDenial`，含 `PI_BLOCKED_AGENT`）；`task/settings.ts:524`（默认 1） | `agents/subagents` 靠排除 spawn 工具硬截断（`subagentTurnSetup.ts:45`）；`ide/subagents` 已有 `resolveSpawnPolicy`/`resolveSpawnDecision`（`spawnPolicyCore.ts:136/243`）但默认深度 3（`:60`）、无自递归阻断 | **高**（纯核心已在，补 `canSpawnAtDepth`/`spawnDenial`） | 中-高（成本/失控防护；默认语义对齐） | S | 中（默认值 1 vs 3 会改变行为，需开关） | **立即搬运纯核心**；默认值留待决 | `ide/subagents/spawnPolicyCore.ts` 追加 `canSpawnAtDepth`/`spawnDenial`；`subagentTurnSetup` 消费 | Jest：深度 0/1/-1、自递归阻断、允许名单拒绝文案 |
| **C5** | Agent 预设**白名单/只读推断**并收敛两套模型 | `discovery/helpers.ts:233`；`task/read-only-policy.ts:7/26`；`task/discovery.ts:131` | `ide/subagents` 已有 `tools` 白名单（`subagentProfileCore.ts:38-51/121`）；`agents/subagents` 只有黑名单（`types.ts:68`），无只读推断，两者不共享 | **中**（纯函数可搬，收敛需接线） | 中（权限最小化；两模型一致） | M | 中-高（触及两套子代理契约） | 分两步：先搬 `isReadOnlyAgent`+名单归一纯函数，再议收敛 | 新增/复用 `subagentToolPolicyCore.ts`；`subagentProfileCore` + `subagentTurnSetup` | Jest：白名单空/缺省/别名归一、只读推断 fail-safe |
| **C6** | 工具定义**规范化复用 prompt cache** | `agent/src/agent-loop.ts:1100`（`normalizeTools`）；`inherited-tool-descriptions.ts`；`sent-tool-definitions.ts` | 下游已有 MCP 稳定排序 + Anthropic 末工具 cacheControl + 目录覆盖；**无** `pruneDescriptions`/`SentToolDefinitions`/owner 描述继承 | **中-低**（部分不适用） | 低-中（缓存命中/字节稳定） | M | 中（网关/转换器改动面） | 仅评估：`canonicalToolSpecHash` + `SentToolDefinitions`；owner 继承判定 N/A | `core/toolSpecCanonicalCore.ts`（新）；网关 adapter 评估 | Jest：规范序列化稳定、顺序无关 hash、去描述往返 |
| **C7** | AGENTS.md **走查边界**与注入顺序 parity | `discovery/helpers.ts:684`（`loadStandaloneContextFiles`）；`system-prompt.ts:48/975`（`AGENTS_MD_LIMIT`） | 下游已具备 scope/段落去重（`contextFiles.ts:37/135`）、`@import`（`atImportExpandCore.ts`）、固定轮次块序；缺的仅是「越过 repoRoot 到 workspace 级、但不含 home 自身」边界与列表上限 parity | **中**（路径数学纯函数） | 低（多为既有行为） | S | 低-中（规则来源变化） | 先核对，确有差异再搬纯函数 | `prompt/contextFiles.ts` 追加边界函数；`agentMessagePrepCore` 规则加载 | Jest：home 下嵌套仓库、repoRoot=home、空文件不占槽 |

> 计数：候选 **7** 项；其中 **纯逻辑可立即搬运 3 项**（C1、C2 核心、C4 核心）；C3/C5/C6/C7 分阶段。

### 4.1 明确「已实现，不作为候选」

| 能力 | 下游证据 | 结论 |
|---|---|---|
| 磁盘自定义命令发现与合并 | `commandDiscoveryCore.ts:16-20/71-135` | 已有；仅缺位置参数 |
| 命令模板 `$ARGUMENTS`/side/prompt 模式 | `agentMessagePrepCore.ts:1103-1136` | 已有 |
| 提示词模板 `.yuna/prompts/*.md` | `workspacePromptsCore.ts:80`、`composerSlashCommands.ts:168-241` | 已有（`{{args}}`） |
| 静态子命令补全 | `composerSubcommandCompletion.ts:43/85` | 已有；缺动态参数补全 |
| 上下文去重 / `@import` | `contextFiles.ts`、`atImportExpandCore.ts` | 已有 |
| 子代理深度/并发/预算闸 | `spawnPolicyCore.ts:136` | 已有（ide 路径） |
| 子代理定义字段（tools/spawns/thinking） | `subagentProfileCore.ts:38-51` | 已有（磁盘/设置路径） |
| MCP 工具稳定排序 / 缓存断点 | `mcpToolsCore.ts:148` | 已有 |

---

## 5. 纯逻辑 vs UI 拆分

| 候选 | 可先做纯函数（不被 UI 阻塞） | 必须与 UI/i18n 一起做 |
|---|---|---|
| C1 | 参数解析/替换核心 + 单测 | 前端提示词模板插入区展示（若暴露 `$1` 语法提示） |
| C2 | `allowArgs`/命名空间/`subcommandOptional` 判定核心 | 动态参数补全下拉（MCP 服务器/模型/会话）+ 文案 i18n |
| C3 | 到期判定/abort 决策纯函数 | 设置项 `agent.subagentMaxRuntimeMs` + 表单 i18n |
| C4 | `canSpawnAtDepth`/`spawnDenial` 纯函数 | 设置项 `agent.maxRecursionDepth` 枚举（0/1/2/3/-1）+ i18n |
| C5 | `isReadOnlyAgent`/白名单归一纯函数 | Agent 预设编辑器的「工具白名单」「派生名单」Tab + i18n |
| C6 | 规范序列化/hash 纯函数 | 若暴露 prune 开关则需设置 UI |
| C7 | 路径边界纯函数 | 无（规则来源为文件系统，非 UI） |

**判定标准**：C1/C2/C4 核心与 C6/C7 纯函数可在无 UI 变更下先落（默认行为不变、带开关/回退）；C3/C5 与动态补全涉及用户可见语义，必须与 UI/i18n 同步。

---

## 6. 排序建议

1. **第一优先（纯函数，低风险，立即）**
   - C1 参数位置/切片替换与引号解析（补 `renderCommandBody`，保持整串回退）。
   - C2 命令参数校验核心（`allowArgs`/命名空间/`subcommandOptional`）。
   - C4 `canSpawnAtDepth` + `spawnDenial` 自递归防护（复用 `spawnPolicyCore.ts` 既有允许名单）。
2. **第二优先（纯函数 + 小接线）**
   - C3 墙钟上限纯策略（默认 0，先不接设置）。
   - C7 AGENTS.md 走查边界核对（有差异再搬）。
3. **第三优先（需评估/收敛）**
   - C5 两套子代理模型收敛（先 `isReadOnlyAgent`，后议统一 `AgentConfig`）。
   - C6 工具规格规范化（先 `SentToolDefinitions`/规范 hash，owner 继承判 N/A）。
4. **不建议本轮做**：把 `ide/subagents` 与 `agents/subagents` 一次性合并（触及权限、持久化、渲染面，风险最高）。

---

## 7. 风险与待决

### 7.1 风险

1. **两套子代理模型并存**：`agents/subagents`（黑名单）与 `ide/subagents`（白名单）语义相反，草率收敛会导致工具面越权或缺失；必须逐路径核对。
2. **命名空间解析改变匹配面**：下游首段正则 `[\w-]+` 不含 `:`，放开后可能把含 `:` 的普通文本误判为命令；需限定命令名前缀与已注册集合。
3. **位置参数兼容**：既有命令正文若含字面 `$1` 会被新替换逻辑改写；需「仅当命令声明使用位置占位」时才启用，或提供开关。
4. **递归默认值**：下游 ide 路径默认 3、上游默认 1；直接改默认会减少并发能力，需 Sir 决定并加开关。
5. **墙钟超时**：可能与长时任务冲突；默认 0、仅在设置开启时生效。
6. **工具描述规范化不适用面**：下游子代理独立转录，`InheritedToolDescriptions` 的缓存收益不成立；误搬只会增加复杂度。
7. **i18n**：新增设置项/补全项必须走 yuna 主题与 i18n，禁止硬编码文案（AGENTS.md 规则）。

### 7.2 待决（未确认，禁止臆测）

| # | 待决项 | 说明/建议 |
|---|---|---|
| D1 | 是否统一两套子代理模型 | 建议分阶段：先对齐只读/白名单纯函数，不合并存储与 UI |
| D2 | 递归默认值取 `1` 还是沿用下游 `3` | 建议新增设置、默认保持现状（3），迁移项由 Sir 定 |
| D3 | 是否引入 `$1/$2/$@` 位置参数 | 建议引入但需「命令显式声明」门控，避免误替换 |
| D4 | 是否引入子代理墙钟超时 | 建议引入（默认 0 关闭），需确认与长任务/后台化策略不冲突 |
| D5 | 工具规格 `pruneDescriptions`/`SentToolDefinitions` 是否适用下游网关 | 需在 Anthropic 转换器实测 `tool_removal`/字节一致性后再定 |
| D6 | AGENTS.md 走查边界差异是否需要对齐 | 下游规则加载器行为需与上游 `loadStandaloneContextFiles` 逐例对拍后确认 |

---

## 8. 结论

- 上游本域能力可拆为 **agent 预设/工具策略、子代理递归/超时、命令解析/补全/参数校验、上下文注入顺序、工具描述规范化** 五块；其中与已登记项（P0-03/04/05、`retainedPrompts`、prompt 引擎迁移）无重叠。
- 下游并非空白：自定义命令、提示词模板、静态子命令补全、上下文去重/`@import`、`spawnPolicyCore`、`ide/subagents` 预设字段均已具备；据此筛出 **7 项未登记候选**。
- **建议立即搬运 3 项纯函数**（C1、C2 核心、C4 核心）；C3/C7 次之；C5/C6 需评估后分阶段。
- **6 项待决**（D1-D6），核心是「两套子代理模型是否收敛」与「递归默认值/墙超时策略」，需 Sir 拍板后再进入实现。
- 本轮不写实现代码、不提交、不改上游；候选中若与后续 R7 其它轨（如 UI/设置）重叠，以本文编号对齐即可。

---

### 证据命令（可复现）

```powershell
# 上游（未索引，git show/grep）
git -C D:\code\oh-my-pi show v19.4.0:packages/coding-agent/src/task/spawn-policy.ts
git -C D:\code\oh-my-pi grep -n "parseCommandArgs\|substituteArgs" v19.4.0 -- packages/coding-agent/src/utils/command-args.ts
git -C D:\code\oh-my-pi grep -n "canSpawnAtDepth\|cfgTaskMaxRecursionDepth\|cfgTaskMaxRuntimeMs" v19.4.0 -- packages/coding-agent/src/task

# 下游
git -C D:\code\me\yuan-platform ls-files "resources/builtin-prompts" | Measure-Object -Line   # 88
git -C D:\code\me\yuan-platform grep -n "renderCommandBody" -- src/main/utils/aiRuntime/ide/chat/agentMessagePrepCore.ts
git -C D:\code\me\yuan-platform grep -n "DEFAULT_MAX_DEPTH\|resolveSpawnDecision" -- src/main/utils/aiRuntime/ide/subagents/spawnPolicyCore.ts
```
