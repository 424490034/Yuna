# omp 提示词管理机制整体移植设计文档

| 项 | 值 |
| --- | --- |
| 文档路径 | `docs/plans/omp-prompt-management-port.md` |
| 目标仓库 | `d:\code\me\yuan-platform`（下称「本项目」） |
| 蓝本仓库 | `d:\code\oh-my-pi`（下称「omp」，monorepo，核心在 `packages/coding-agent/src` 与 `packages/agent/src`） |
| 策略 | 一次性整体替换（源码级移植，非运行时引包） |
| 范围 | 提示词管理全链路 + omp 生态全量管理逻辑（skills / 插件 / MCP / 知识库等价物 / 设置 hub / 工作区接入；生态加载链路「发现→解析→过滤→加载→注入→运行时」逐环覆盖见映射表 #37-#40 与摸底 3.4-3.11）+ 运行时内核（agent-loop 工具循环 / StablePrefix 上下文缓存 / cache-warmer 预热 / 推测压缩提前量 / 旁路轮预算参数面 / 防御循环边界与恢复链 / 重试退避 / TTSR 条件规则引擎 / subagent 存储边界 / 图片附件管线 / 工具结果截断 / session 分支与摘要 / 报错恢复管线 / token 计数 / 权限三级分层，见 3.13） |
| 状态 | 三批全部实施收官（分支 feat/omp-prompt-port）；映射表行全部闭合——60 行 ✅、10 行 ☐ 均已登记理由（见第十二章前言注与 13.3 留后续清单） |

> 文中行号均以当前两仓库工作区快照为准。所有断言均已逐一打开源文件核实，未核实项明确标注「待实施时定位」。

---

## 一、背景与目标

### 1.1 现状

本项目 aiRuntime 的提示词管理是一套自研实现，分散在三处：

1. **规则注入**：`src/main/utils/aiRuntime/ide/chat/agentMessagePrepCore.ts`
   - 磁盘规则三桶（always 恒注入 / glob 路径命中 / manual `@rule:` 显式调用，见该文件 L6-L7、L612-L658）；
   - 设置域规则三 scope 合成（L916 附近的 buildAgentSystemAppend 顺序）；
   - 规则可见性索引 `【可用规则索引】`（L685-L740）；
   - 聚合字节预算与端到端总断路器（L69、L194-L198、L1164、L1177）。
2. **技能加载**：`src/main/utils/aiRuntime/core/skillLoader.ts`
   - 双目录扫描（`~/.openclaw/skills/` L14-L18 与内置目录 L22-L24）；
   - 私有 frontmatter 字段 `inline_body`（L28-L40）；
   - `buildSkillsPromptFragment` 全文拼接进 system prompt（L278-L296）。
3. **轮次上下文组装**：`src/main/utils/aiRuntime/ide/chat/ideChatService.ts`
   - `prepareAgentUserTurn` 调用（L5178）；
   - `turnContextBlocks` 组装与 `appendTurnContextToLastUser` 追加（L5259-L5344、L925、L19444-L19451）；
   - inline_body 技能全文经 turnContextBlocks 注入本轮 user 消息（L5264-L5268）。

同时项目内部 URL 路由层已经 omp 化：`skill://` handler 已存在（`src/main/utils/aiRuntime/ide/chat/ideSkillUrlCore.ts`），`SchemeHost` 语义、`skillUriAccess` 门控已在 `ideUrlRouterTypes.ts` / `ideUrlPromptDocs.ts` 落地；MCP 侧已有 `mcpToolsCore.ts`（单下划线命名 mint 与别名解析）、`mcpSourcePolicy.ts`、`mcpReconnectLadderCore.ts` 等核心。

### 1.2 问题：双语义漂移

同一套「提示词管理」概念在本项目与 omp 之间存在两套语义，且会随 omp 迭代持续漂移：

| 概念 | 本项目语义 | omp 语义（源码出处见第三章） |
| --- | --- | --- |
| 规则分桶 | 三 scope（always/glob/manual） | 六桶漏斗（disabled → builtin → agent-scope → TTSR → alwaysApply → rulebook），`capability/rule-buckets.ts` |
| 技能全文注入 | 私有 `inline_body: true` frontmatter，手工拼接 | frontmatter `hide` / `disableModelInvocation` + user-invocation / autoload 双模板渲染，`extensibility/skills.ts` L901-L944 |
| 技能索引 | `buildSkillsPromptFragment` 把全文拼进 system | `<skills>` 索引一行一条 + `skill://<name>` 按需读取 |
| 技能碰撞 | 按 slug 去重（用户目录覆盖内置） | 内容一致静默合并 / 内容不同命名空间 `<ns>/<name>` + `~N` 后缀，L155-L214 |
| 上下文文件 | 无 scope 去重概念 | user 一份 + 每深度一份 project，additive 旁挂，`capability/context-file.ts` L32-L54 |
| 系统提示词模板 | 手工字符串拼接 | Handlebars 模板 + tracked 来源渲染，`prompts/system/system-prompt.md` |
| MCP 配置来源 | agentMcpServers / BuiltinMcpRegistry 双轨 | capability 多源发现 + disabled 保留 key 语义，`mcp/config.ts` |

### 1.3 为何选「一次性整体替换」

1. **跟随 omp 1:1**：omp 的提示词管理处于持续演进中（模板段、技能碰撞、MCP 恢复策略都在迭代）。以 omp 实现为蓝本逐文件重写，后续 omp 的行为修正可以低成本对应回本项目，而不需要每次在两套语义间做翻译。
2. **消除双语义漂移**：保留自研实现、只「借鉴」部分行为，会让 `agentMessagePrepCore` 的三 scope 与 omp 的六桶长期并存，同一个 frontmatter 字段（如 `alwaysApply`）在两处走不同判定分支，回归成本高于替换成本。
3. **内部 URL 层已经 omp 化**：`skill://`、`SchemeHost`、MCP 命名 mint 已有等价实现，提示词组装层是最后一个仍在自研语义下的模块，替换后全链路语义统一。
4. **已被项目验证的资产可无损保留**：`src/skills/` 下的技能资产（含 dynamic-ui 的 inline_body/动效基线）不需要重写，只需在移植后的 frontmatter 解析中兼容 `inline_body` 字段（见第七章）。

### 1.4 目标

- 项目 aiRuntime 的 system prompt 组装、上下文文件发现、规则分桶、技能发现与渲染、MCP 工具接线语义、压缩阈值配置，全部以 omp 对应模块为蓝本重写；生态加载链路（发现→解析→过滤→加载→注入→运行时）逐环覆盖（映射表 #1-#40，链路审计补行 #37-#40：skills 过滤内环、MCP 重试判定、memories 注入限额、capability 统一去重 shadow）；
- 运行时内核以 omp 对应模块为蓝本移植：工具循环无上限续跑（agent-loop）、StablePrefix 冻结前缀（append-only-context）、cache-warmer 预热校准、推测压缩提前量、旁路轮预算参数面、防御性循环边界与轮次恢复链、provider 重试退避、TTSR 条件规则引擎、subagent 存储边界、图片附件管线、工具结果截断、session 分支与摘要、报错恢复管线、token 计数、权限三级分层（见 3.13 摸底、映射表 #20-#36、波次 W3/W4/W6）；
- `ideChatService` 等外围调用接口保持稳定（经适配层收口，见第六章）；
- 旧实现（`skillLoader.ts`、`agentMessagePrepCore` 中被替换段）在替换完成后删除，零残留。

### 1.5 设计目标声明：替换后的对话运行环境（最高目标）

本次替换的最终检验标准不是「代码移植完成」，而是**对话必须运行在「信号强、无预算焦虑」的环境**。两套环境的逐项对比：

| 维度 | 现状环境（必须被替换） | 目标环境（替换后必须达到） |
| --- | --- | --- |
| 规则注入形态 | 全文恒注入 + 字节预算断路器（`agentMessagePrepCore.ts` L69/L1164/L1177），规则越多预算越紧张 | 规则索引化（`<domain-rules>` 一行一条 + `rule://` 按需读取），恒注入段只保留红线级规则，预算随规则数量近似线性收敛为索引行开销 |
| 技能到达方式 | 依赖模型「记得」调用触发，全文靠手工拼接，命中不稳定 | 技能契约硬注入：`<skills>` 索引 + `Matching skill → MUST read skill://<name> first.` 模板指令（`prompts/system/system-prompt.md` L42-L49），触发即全文经 user 通道到达，不依赖模型自觉 |
| 步数/预算倾向 | 模型在长上下文 + 恒注入挤压下形成省步倾向（少读文件、少调工具、跳过验证） | 索引化 + 按需读取 + 压缩阈值配置（CompactionSettings）释放上下文预算，模型无步数焦虑，可完整执行多步流程 |
| 信号稀释 | 自研三 scope 拼接导致同一概念多路径注入、重复段落无去重 | omp 段落包含去重（`dedupeContainedContextFiles`）+ 六桶漏斗单一判定 + tracked 渲染来源可审计 |
| MCP/生态 | 工作区自带 MCP 无法加载（3.12 痛点）、插件管理语义漂移 | 多源发现 + suppress 语义 + 信任闭环，工作区生态配置 1:1 生效 |
| 步数截断焦虑 | 每轮工具步数预算用尽即停（默认 50，`ideChatService.ts` L1957/L19966），长任务被迫「停 → 提示续跑」分段完成，轮间上下文与体验断裂 | omp 续跑语义：携带 tool_use 且未截断即继续（`agent-loop.ts` L1657-L1681），无步数上限（仅 deadline/abort 门），60+ 步长任务单轮一次跑完 |
| 前缀不稳 cache miss | system prompt 每轮重新渲染（`ideChatService.ts` L18865-L18886），已有冻结复用仅覆盖压缩前缀产物（L19115-L19140），未覆盖运行时全量前缀 | StablePrefix 快照 + fast-path 冻结 system prompt 与工具规格（`append-only-context.ts` L91-L165），跨轮字节稳定，prompt cache 前缀持续命中（配 cache-warmer TTL 续热） |

**验收口径**：第十一章全部实机用例通过 + 第十二章对比表逐行打勾，才视为「信号强、无预算焦虑」环境达成；任一行等价判据失败即替换未完成。

---

## 二、「一次性整体替换」的精确定义

### 2.1 定义

**一次性整体替换 = 源码级移植 + 单批次切换 + 旧实现删除。** 具体约束：

1. **不是运行时引包**：不在本项目 `package.json` 中引入 omp 的 npm 包，不通过 workspace/monorepo 依赖 `@oh-my-pi/*`。omp 源码仅作为蓝本阅读。
2. **每模块以 omp 实现为蓝本重写**：按第四章映射表，每个 omp 模块在项目新路径下重写为一个独立文件。重写时：
   - 算法、常量、边界语义 1:1 对应 omp（如 `COMPACTION_RECOVERY_BAND = 0.8`、`MAX_AT_IMPORT_DEPTH = 5`、`MAX_MCP_TOOL_NAME_LENGTH = 64`）；
   - 类型结构跟随 omp（如 omp 的 `Skill`/`ContextFile`/`RuleBuckets`/`CompactionSettings` 接口形状）；
   - omp 侧运行时依赖替换为项目等价物（见 6.4）；
   - 注释按本项目规范用中文重写（见第七章 7.2），只描述本项目行为本身。
3. **宿主调用点经最小适配层**：`ideChatService`、`agentMessagePrepCore` 等外围调用面收口为 omp 等价接口（`buildSystemPrompt` / `bucketRules` / `loadSkills` / `buildSkillPromptMessage` / `parseSkillInvocation`），适配层只做「项目运行时事实 → omp 接口参数」的转换，不引入新业务语义（见第六章）。
4. **替换完成即删除旧实现**：不做双轨共存、不加 feature flag、不保留旧函数作为兼容 re-export。旧代码范围见第四章映射表第三列。

### 2.2 替换完成判据（全部满足才算完成）

1. **旧函数/旧路径零残留**：以下符号在 `src/` 内 grep 零命中（类型定义与单测文件除外）：
   - `loadOpenClawSkills`、`buildSkillsPromptFragment`、`getEnabledSkills`（`skillLoader.ts` 导出）；
   - `expandRuleImportsForRules`（`agentMessagePrepCore.ts` 内规则 @ 引用展开，归并入移植版 atImports 后）；
   - `skillLoader`（import 路径）；
   - `inline_body`（仅允许保留在移植版 skills.ts 的兼容解析与 `src/skills/*/SKILL.md` 资产内）；
   - `buildAgentMcpServers`、`BUILTIN_NAME_TO_ID`（`runtimes/agentMcpServers.ts`，被 MCP 适配层替换后）。
2. **类型编译通过**：`pnpm run typecheck` 全绿，无新增 `any`。
3. **回归清单全绿**：第八章全部条目通过。
4. **提交形态**：全部改动落在同一功能分支的单批次提交（多个 commit 但一次 review/合并），保证回滚 = revert 这一批次（见第九章）。
5. **生态行为 1:1**：第十二章对比表逐行打勾（skills 命名/碰撞/命名空间、插件 manifest/市场/开关、MCP 命名/发现/断路、知识库、设置项、工作区接入）。
6. **已知 bug 必须随替换修复**：工作区自带 MCP 无法加载（3.12 根因链）——修复后按 8.5 验收项与 11.3 用例实机取证。

### 2.3 非 目标

- 不替换 omp 的 TUI/CLI 层（`pi-tui`、slash 命令面板）；
- 不替换项目已有的 `skill://` handler、内部 URL 路由、MCP 传输核心（`mcpTimeoutCore`/`mcpReplayGuardCore`/`mcpAuthRetryCore` 等运行时防护核心，见第七章 7.3）；
- 不改动 `src/skills/` 技能资产内容。

---

## 三、omp 机制摸底纪要（源码确认）

> 本章是第四章映射与第六章适配层的事实依据。行号出处均为 omp 仓库当前快照。

### 3.1 system-prompt 组装与模板渲染

**主文件**：`d:\code\oh-my-pi\packages\coding-agent\src\system-prompt.ts`

1. **设置依赖表 `cfgSystemPromptInputs`**（L87-L122）：`combine()` 聚合 personality、systemPromptTemplates、includeModelInPrompt、includeWorkspaceTree、inlineToolDescriptors、toolsFormat、intentTracing、ttsrEnabled/ttsrBuiltinRules/ttsrDisabledRules、secretsEnabled 等设置项。任一项变化即触发会话重建 system prompt。
2. **SYSTEM.md 覆盖发现 `discoverSystemPromptOverride`**（L278-L312，函数体 L286-L303）：
   - 经 `loadCapability(systemPromptCapability.id)` 发现 `SYSTEM.md`（kind=text）与 `SYSTEM_TEMPLATE.md`（kind=template）；
   - 优先级：project 级 > user 级；同级内 text（SYSTEM.md）> template（SYSTEM_TEMPLATE.md）；
   - 空 template 记 warn 并继续向后匹配。
3. **项目上下文文件加载 `loadProjectContextFiles`**（L384-L418）：
   - `loadCapability(contextFileCapability.id)` 发现全部上下文文件；
   - 每个文件内容经 `expandAtImports(content, path)` 展开 `@include`（见 3.1.3）；
   - 按 depth 降序排序（离 cwd 越远越靠前），返回 `{path, content, depth}[]`。
4. **段落包含去重**（L162-L238、L353-L372）：
   - `splitComparablePromptBlocks` 按空行分段（代码围栏内不切分，L170-L193）；
   - `dedupeContainedContextFiles` 按 depth 降序排序后，若某文件的规范化段落序列是另一更权威文件的**连续子序列**，则被包含者剔除（L353-L372）；
   - `dedupeAlwaysApplyRules`（L214-L223）与 `dedupePromptSource`（L225-L230）用同一判定避免 always-apply 规则全文与上下文文件/SYSTEM.md 重复注入。
5. **`buildSystemPrompt`**（L721-L1201）核心流程：
   - **5 秒 deadline 并行准备**（`SYSTEM_PROMPT_PREP_TIMEOUT_MS = 5000`，L249；`withDeadline` L854-L876）：customPrompt、appendSystemPrompt、SYSTEM.md、contextFiles、skills、workspaceTree、activeRepoContext、personality 八路并行，超时或失败走最小 fallback 并继续后台 warm cache（L941-L973）；
   - **工具元数据投影**（`SystemPromptToolMetadata` L442-L453；`projectSystemPromptToolMetadata` L487-L523）：label/description/wireName/parameters/examples/`readsSkillUris`；
   - **技能过滤**（L1055-L1072）：要求存在声明 `skill://` 读取能力的工具（`toolReadsSkillUris` L480-L484，按能力声明而非工具名判定），并剔除 frontmatter `hide: true` / `disableModelInvocation: true` 的技能；
   - **模板渲染**（L1104-L1174）：选定模板（显式 literal `customPrompt` → `custom-system-prompt.md`；`SYSTEM_TEMPLATE.md`/模型模板 → 用户模板；否则 `system-prompt.md`），经 `prompt.renderTracked(template, data, sourceItems)` 渲染——每个 `{{#each}}` 迭代记录来源落点（`sourceIdentities` L1091-L1103，instruction-N / skill-N），产出 `sources` 供 UI 标注片段出处；
   - **尾块**（L1186-L1192）：`project-prompt.md` 渲染为独立尾块（承载上下文文件全文、目录规则索引、workspace tree、appendPrompt），保证不同目录会话共享静态前缀（Anthropic 缓存断点落点）；
   - **append 合并**（`composeAppendPrompt` L709-L718）：MCP server instructions 等生成块与用户 `appendSystemPrompt` 经 `prompts/system/user-append.md` 分区合并，避免用户文本被误判为 MCP 注入。
6. **渲染上下文 `data`**（L1108-L1160）：tools/toolInfo/toolInventory/toolListMode/toolRefs、contextFiles、agentsMdSearch、skills、rules（rulebook 索引）、alwaysApplyRules（全文）、internalUrls/internalUrlReference（经 `InternalUrlRouter.instance().describe(schemeHost)`，`SchemeHost` 含 skillUriAccess/ruleCount/memoryBackend/securityEnabled/settingsApproval/outReplies/subagent，L1061-L1069）。

**模板引擎**：`d:\code\oh-my-pi\packages\utils\src\prompt.ts`（`renderTracked` L617、`closeCodeFence` L220）。omp 模板语法为 Handlebars 子集 + 自定义块 helper：

| 语法 | 用途（`prompts/system/system-prompt.md` 实例） |
| --- | --- |
| `{{#if}}/{{#unless}}/{{#ifAny}}` | 条件段（L8、L28、L42） |
| `{{#each}}` + `@last` | 列表（skills 索引 L45-L47、rules 索引 L61-L63） |
| `{{#has tools "read"}}…{{else}}…{{/has}}` | 工具存在性条件（L68、L113-L120） |
| `{{#when x "==" "y"}}` | 分值匹配（delegationTier L154-L180） |
| `{{#list globs join=", "}}` | 逗号连接（L62） |
| `(includes tools "bash")` | 表达式函数（L125） |

**模板文件清单**（`packages/coding-agent/src/prompts/`）：
- `system/system-prompt.md`：主模板。技能索引段 L42-L49（`Matching skill → MUST read skill://<name> first.` + `<skills>` 一行一条）；`<generic-rules>` 恒注入规则全文 L51-L57；`<domain-rules>` 规则索引（name + globs + description）L59-L65；其余为工程守则/工具策略/工作流段；
- `system/project-prompt.md`：尾块。`<repo-rules>` 按文件逐个 `<file path>` 全文注入（L7-L16）；`<dir-context>` 嵌套 AGENTS.md 索引（L18-L24）；`<critical>` 行为红线（L54-L62）；appendPrompt 段（L64-L66）；
- `system/custom-system-prompt.md`、`system/user-append.md`、`system/skill-notice.md`、`system/mcp-xdev-guidance.md`；
- `skills/user-invocation.md`：用户触发模板——`[IMPORTANT: User invoked the "{{name}}" skill; follow its instructions. Full skill below.]` + 全文 + `---` + `[Skill directory: {{baseDir}}]` 相对路径解析指引 + 可选 `User: {{userArgs}}`；
- `skills/autoload.md`：自动装载模板——仅正文 + `Skill: {{filePath}}` + 可选 userArgs（不声明"用户触发"，保持最小溯源格式）。

### 3.2 context-file scope 去重

**文件**：`packages/coding-agent/src/capability/context-file.ts`

- `ContextFile = { path, content, level: "user"|"project", depth?, additive?, _source }`（L14-L30）；
- **去重 key**（L41-L46）：
  - user 级 → `"user"`（全局只一份）；
  - project 级 → `"project:<max(0, depth)>"`（每目录深度一份；配置子目录如 `.claude/` 内的文件 clamp 到与祖先同级）；
  - `additive: true` 的用户额外文件不参与竞争，key 为 `<scope>:additive:<绝对路径>`——`AGENTS.local.md` 与 `AGENTS.md` 并存而非互斥；
- 同 scope 内高优先级 provider 覆盖低优先级（monorepo 多层 AGENTS.md 场景，L36-L39 注释与实现一致）。

### 3.3 rule-buckets 六桶

**文件**：`packages/coding-agent/src/capability/rule-buckets.ts`（L44-L85 `bucketRules`）

单一漏斗，每条规则按序经过：

1. `disabledRules` 命名剔除（先于一切分桶，被禁规则既不进 TTSR 也不出现在 `rule://`）；
2. `builtinRules === false` 时剔除 `builtin-defaults` provider 规则（`BUILTIN_DEFAULTS_PROVIDER_ID` 来自 `capability/rule.ts`）；
3. `agents` globs 不匹配 `options.agentName` 剔除（`ruleAppliesToAgent`）；
4. **TTSR**：具备非空 `condition`/`astCondition`/`question` 的规则注册到 `TtsrManager`（`replaceTtsrRules` 支持快照整体替换；注册成功即从后续桶移除）；
5. **alwaysApply**：`alwaysApply === true` 进 `alwaysApplyRules`（全文注入）；
6. **rulebook**：有 `description` 进 `rulebookRules`（索引注入）。

返回 `{ rulebookRules, alwaysApplyRules }`。TTSR 注册是分桶的副作用。

### 3.4 skills 发现、碰撞与渲染

**文件**：`packages/coding-agent/src/extensibility/skills.ts`

1. **`Skill` 结构**（L46-L65）：`{ name, description, filePath, baseDir, source, hide?, containRoot?, _source }`。
2. **`loadSkillsFromDir`**（L258-L285）：单目录扫描，source 形如 `providerId:level`，`requireDescription: true`。
3. **`loadSkills`**（L304-L627）：
   - 设置门控：`enabled` 总开关；provider×level 细分开关（enableCodexUser/enableClaudeUser/enableClaudeProject/enablePiUser/enablePiProject/enableAgentsUser/enableAgentsProject，L333-L349）；managed（auto-learn）技能无条件发现（L332）；
   - 来源目录由 capability 层提供：`~/.omp/agent/skills/`（native user）、项目 `.omp/skills/`（native project）、`~/.claude/skills`、`.claude/skills`、`~/.codex`、`.agents/` 等多 provider（`discovery/helpers.ts` scanSkillsFromDir，provider 判定见 L59-L61 及 `discovery/` 各 provider 文件）；
   - **碰撞解决 `resolveCollision`**（L155-L214）：同 rawName 时——authored 技能恒胜 registry 安装（skillshare）技能；custom 目录技能恒胜 provider 技能；否则先到者保留裸名。候选与已注册副本**内容完全一致**（body + frontmatter deep-equal）→ 静默合并删除；不同 → 候选命名空间化为 `<namespace>/<name>`，占用时 `~N` 后缀。`skillNamespace`（L89-L108）优先取 `_source.pluginName`，否则路径推导（`skills/` 段父目录；`___` 三段缓存名取 plugin 段），清洗为单 token；
   - `admit()`（L406-L449）：拒绝含 `/`/`\` 的裸名；执行碰撞解决并维护 warning 列表（含 stale warning 回撤 L424-L430）；
   - symlink realpath 去重（L452-L484）；custom 目录合并（L486-L549）；managed 技能最后入场、authored 名字占位即跳过（L551-L609，含 LOAD-BEARING 顺序注释）；
   - `manualSkills` glob 命中 → `hide: true`（L612-L620）；`includeSkills`/`ignoredSkills` glob 过滤（L365-L374，include 对最终名匹配、exclude 对 raw 名匹配）；确定性排序 `compareSkillOrder`（L622）。
4. **进程级快照**（L216-L234）：`setActiveSkills`/`getActiveSkills` 供 `skill://` handler 读取；`isNameClaimedByAuthoredSkill`（L245-L249）。
5. **调用与渲染**：
   - `parseSkillInvocation`（L824-L849）：解析 `/skill:<name>` 前缀式与 prompt 中嵌式（后者受 `allowsSkillTokens` 门控，`pi-tui/prompt/skill-tokens`），嵌式将前后文合并为 args；
   - `loadSkillPromptBody`（L857-L862）：`Bun.file` 读全文，`parseFrontmatter(content, { repair: false, level: "off" })` 取 body trim——frontmatter 解析异常不静默修复；
   - `renderSkillPromptMessage`（L901-L944）：invocation=user 走 `user-invocation.md`，invocation=autoload 走 `autoload.md`；返回 `{ message, details: { name, path, args, prompt, lineCount } }`；
   - `buildSkillPromptMessage`（L951-L958）= `loadSkillPrompt`（含 stale 技能重发现 `rediscoverSkills` L670-L708）+ render。**本项目首版适配不移植 stale 重发现链路**（无插件安装升级场景），`loadSkillPrompt` 退化为直接读文件（见 6.3）。
6. **`inline_body` 兼容要求**：omp frontmatter 解析不识别 `inline_body`。移植版必须在 frontmatter 元数据上附加 `inlineBody: meta.inline_body === 'true'` 解析（读取现项目 `parseMarkdownFrontmatter`，`src/main/utils/aiRuntime/ide/chat/markdownFrontmatterCore.ts`），并把 `inlineBody === true` 的技能映射到 user-invocation 渲染通道（正文随 user 消息注入）而非 `<skills>` 索引——这与 omp 的 `hide` 语义不同（hide 是"不索引但仍可 skill:// 读取"），两者并存：`inline_body` 决定**触发时**渲染通道，`hide` 决定**是否进索引**。

### 3.5 skill:// 读取协议

**文件**：`packages/coding-agent/src/internal-urls/skill-protocol.ts`

- URL 形式（L6-L10）：`skill://<name>`（读 SKILL.md）、`skill://<name>/<path>`（baseDir 内相对路径）、`skill://<namespace>/<name>[/<path>]`（碰撞命名空间）、未知名时兜底读 MCP 资源；
- `findUrlSkill`（L69-L94）：命名空间歧义优先按 `<ns>/<name>` 精确匹配；未知名抛 `UnknownSkillError` 并列出可用名；
- 路径防穿越（L102-L120）：`validateRelativePath` + resolve 后必须仍在 baseDir 内；插件技能 `containRoot` realpath 包含校验；
- 未知名 MCP 兜底等待 `UNKNOWN_SKILL_MCP_WAIT_MS = 5000`（L54）；
- 协议文档 `prompts/internal-urls/skill.md` 经 `SchemeHost.skillUriAccess` 门控进 Internal URLs 段。

**项目现状**：`src/main/utils/aiRuntime/ide/chat/ideSkillUrlCore.ts` 已实现等价协议（`setProcessSkills`/`getProcessSkills` L63-L71、MCP 资源兜底 reader L84、防穿越 L158-L170、containRoot L176-L180）。移植只需把数据源换成移植版 `loadSkills` 结果（见 6.3），协议本身不动。

### 3.6 MCP 集成

> 主会话未摸透的部分，本轮源码摸底补充如下。

#### 3.6.1 配置发现

**文件**：`packages/coding-agent/src/capability/mcp.ts`（canonical 形状）+ `packages/coding-agent/src/mcp/config.ts`（装载）

- canonical `MCPServer`（capability/mcp.ts L15-L74）：`{ name, enabled?, timeout?, requestIdFormat?, instructions?, command?, args?, env?, envPolicy?, cwd?, url?, headers?, auth?, oauth?, transport?: "stdio"|"sse"|"http" }`。`instructions`（L24-L25）默认 true——server 自述是否进 system prompt；`envPolicy: "literal"` / `headerPolicy: "origin-locked"` 为插件包数据豁免；
- `loadAllMCPConfigs`（mcp/config.ts L103-L183）：
  1. 读 user 级 `mcp.json` 的 `disabledServers`/`enabledServers` 两张名单（L114-L129）——denylist 恒胜、allowlist 可救活不可写源配置的 `enabled: false`；
  2. `loadCapability(mcpCapability.id)` 多源发现（user `~/.omp/agent/mcp.json`、project `.omp/mcp.json`、`.mcp.json`、claude/codex 兼容源等）；
  3. **suppress 语义**（L141-L145）：被禁 server 以同名 key 保留在结果里但标记不连接——同名的低优先级 enabled server 不被静默释放；scope 关闭时 project 条目在去重前整剔除（L131-L134）；
  4. `convertToLegacyConfig`（L40-L94）按 command/url 推断 transport；Exa / browser MCP 过滤（L169-L180）。

#### 3.6.2 工具命名

**文件**：`packages/coding-agent/src/mcp/tool-bridge.ts`

- **mint 规则**（`mintMCPToolName` L520-L533）：`mcp__<server>_<tool>`——server/tool 两段各自清洗（保留字母数字），**单下划线**连接；tool 名以 `<server>_` 开头时剥冗余前缀；
- **长度上限**（L554-L570）：`MAX_MCP_TOOL_NAME_LENGTH = 64`（OpenAI/Anthropic 校验器上限），超长名保留可读前缀 + 追加 8 位 base36 哈希后缀（`Bun.hash` 需替换为项目等价，见 6.4），同进程稳定；
- **legacy 名**（`createLegacyMCPToolName` L543-L547）：数字被旧清洗规则折叠的历史名，审批配置 fallback 匹配用；
- **模型误发恢复**（`canonicalMCPToolNameCandidates` L616-L645）：omp 对外表现为 Claude Code 语义，模型惯发 `mcp__<server>__<tool>` 双下划线；对每个 `__` 边界尝试整体 re-mint，另附整段清洗候选——是归一化而非模糊匹配；
- omp 的 `MCP_TOOL_NAME_PREFIX = "mcp__"`（`pi-tui/tools/mcp` 导出）。

#### 3.6.3 schema 转换

- 工具入参 schema：`parameters = normalizeSchemaForMCP(tool.inputSchema)`（tool-bridge.ts L799、L959，`@oh-my-pi/pi-ai/utils/schema`）——把 provider 无关 schema 规整为 MCP wire 合法 JSON Schema；
- **出参清洗 `prepareOutboundArgs`**（L200-L207）三步：`stripHarnessIntent`（剥 harness 注入的 `i` 意图字段，server schema 自行声明该字段时保留，L136-L141）→ `omitUnusedOptionalArgs`（删除 schema 声明但未必填的空占位，L105-L120）→ `resolveOutboundUrlArgs`（file-backed 内部 URL 实参换成本地路径，L144-L192）。

#### 3.6.4 调用与结果渲染

- 重试判定（`RETRIABLE_PATTERNS` L58-L86）：网络级/stale session 错误 → 重连一次后重试；
- 内容渲染 `formatMCPContent`（L212-L244）：text 段合并、image 保留、resource 打 `[Resource: uri]` 前缀；
- `structuredContent` 以 ```json 围栏进正文，且与 text 已承载内容去重（L253-L280）；结构化载荷供程序消费走 `details.structuredContent`。

#### 3.6.5 注入方式

- server `instructions` → manager 收集 → 作为 generated append 块之一进入 `composeAppendPrompt`（3.1.5），与用户 append 分区渲染进 system prompt 尾部；`instructions: false` 的 server 不注入。

#### 3.6.6 生命周期

**文件**：`packages/coding-agent/src/mcp/manager.ts`

- **重连阶梯**（L185-L189）：`ladderMs: [500, 1000, 2000, 4000]`；http/sse 在阶梯耗尽后自愈重试（15s 起步、指数退避、5min 封顶），stdio 停在阶梯（防 fork 风暴）；
- **重连断路器**（L154-L155）：30s 滑窗内每 server 最多 5 次崩溃重连；
- **工具排序稳定性**（`sortMCPToolsByName` L224-L227）：按名全序排序，保证 Anthropic prompt cache 断点不因连接时序抖动失效。

### 3.7 compaction 阈值与工具结果驱逐

#### 3.7.1 阈值配置

**文件**：`packages/agent/src/compaction/compaction.ts`

- `CompactionSettings`（L162-L191）：`{ enabled, strategy: "context-full"|"handoff"|"shake"|"snapcompact"|"off", thresholdPercent?, thresholdTokens?, baseWindowTokens?, midTurnEnabled?, reserveTokens?, keepRecentTokens, autoContinue?, remoteEnabled?, remoteEndpoint?, remoteStreamingV2Enabled?, v2RetainedMessageBudget? }`；
- 默认值（L224-L235）：`enabled: true`、`strategy: "context-full"`、`thresholdPercent: -1`（-1 = 走 legacy reserve 推导）、`thresholdTokens: -1`、`midTurnEnabled: true`、`keepRecentTokens: 20000`、`autoContinue: true`、remote 双开；
- 常量：`DEFAULT_RESERVE_TOKENS = 16384`（L194）、`COMPACTION_RECOVERY_BAND = 0.8`（L207，恢复带：残余上下文 ≤ 阈值×0.8 才算已腾出空间，防每轮收割涓流形成 auto-continue 死循环）、`MAX_SUMMARY_TOKENS = DEFAULT_RESERVE_TOKENS`（L219）；
- `calculateContextTokens`（L265-L280）：优先 provider 上报 `contextTokens`，否则 totalTokens 扣除 orchestration；
- **`thresholdTokens` 的双语义**（L166-L174）：正值且非 fixed 时是"窗口替身"（参与百分比推导），fixed（`"f90000"` 形态）时是精确触发值；生效优先级 `thresholdTokens` > `thresholdPercent` > reserve 推导。

**设置层**：`packages/coding-agent/src/session/context-settings.ts`（`cfgCompactionThresholdPercent` L159、`cfgCompactionThresholdTokens` L186）+ `packages/coding-agent/src/config/compaction-threshold.ts`：
- `parseThresholdEntry`（L20-L45）：整数 > 0 → token 阈值；`"f90000"` → fixed 精确触发；`"80%"` → 百分比；
- `matchModelCompactionThreshold`（L127-L139）：按 model 选择器最长 key 匹配；
- `applyCompactionThresholdPair`（L156-L163）：非 fixed 的 token 值转写为 `baseWindowTokens`。

#### 3.7.2 工具结果驱逐

**文件**：`packages/coding-agent/src/advisor/tool-result-eviction.ts`

- 可驱逐工具白名单 `EVICTABLE_TOOL_NAMES = { read, grep, glob }`（L10，可重取回的结果才驱逐）+ `MIN_PRUNE_TOKENS` 下限（pi-agent-core/compaction 导出）+ `prunedAt` 未驱逐过；
- **保护尾**：最近一条非合成 user 消息起算的"当前 review"不驱逐（`latestReviewStart` L33-L39）；
- **最优切点**（L59-L95）：单次反向扫描，目标函数 `margin(i) = saved(i) − rewrite(i)`（省下的 token 减去 provider 重写缓存前缀的代价），取严格最优切点而非最深切点；
- 驱逐实现（L97-L108）：content 置为 `[Stale result elided - N tokens]` stub、写 `prunedAt`、`invalidateMessageCache`。

**项目现状**：`src/main/utils/aiRuntime/ide/chat/chatContextCore.ts` 已有等价 `COMPACTION_RECOVERY_BAND = 0.8`（L865）与投机压缩触发比例（L1228-L1229）；压缩触发判定在 `chatContextCore.ts` L1116-L1135（CJK 1 token/字 + 其余 chars/4）。移植仅收敛**阈值配置层**（CompactionSettings/threshold 解析），触发与摘要生成链路不动（见第四章 MCP/压缩行的范围界定）。

### 3.8 插件生态（manifest / 装载 / 市场安装 / 版本管理）

> 蓝本目录：`packages/coding-agent/src/extensibility/plugins/`。omp 的「插件」是 npm 包形态（安装进 `<plugins>/node_modules`），与 capability 层的 discovery provider（读各配置目录）是两条互补链路。

#### 3.8.1 manifest 规范

**文件**：`extensibility/plugins/types.ts`

1. **manifest 载体**（loader.ts L194 读取）：插件包 `package.json` 的 `omp` 字段**或** `pi` 字段——`pluginPkg.omp || pluginPkg.pi`，两字段同形（PluginManifest），旧 `pi` 命名的包无需迁移即可继续被识别（版本兼容核心，见第十章）。
2. **`PluginManifest`**（types.ts L27-L49）：`{ name?, version, description?, tools?, hooks?, extensions?, commands?, features?, settings? }`——`version` 从包 `package.json.version` 拷贝（loader.ts L199）；`tools`/`hooks` 为单入口相对路径，`extensions`/`commands` 为相对路径数组；`features`（L9-L22）支持选择性安装：每个 feature 可携带自己的 extensions/tools/hooks/commands 入口与 `default` 开关；`settings`（L48、L55-L93）为插件配置 schema，支持 `string|number|boolean|enum` 四型、`secret`（UI/日志脱敏）、`env`（环境变量回退默认值）。
3. **`InstalledPlugin`**（types.ts L102-L119）：`enabledFeatures: string[] | null`——`null` 表示用 manifest `default: true` 的 feature 集。
4. **运行时状态**（types.ts L128-L146）：`omp-plugins.lock.json`（PluginRuntimeConfig）持久化每插件 `{ version, enabledFeatures, enabled }` 与 `settings`（按包名分组）；写入经 `runtime-config.ts` L22-L31：临时文件 `0600` 权限 + 原子 rename（secret 凭据不落宽权限 inode），读取经 `normalizePluginRuntimeConfig`（L7-L12）对缺字段回退空表。
5. **项目级覆盖**（types.ts L156-L163）：`.omp/plugin-overrides.json`（`ProjectPluginOverrides`）——`disabled`（本项目禁用名单）、`features`（按包名覆盖启用 feature）、`settings`（按包名覆盖配置值），实现不改全局状态的项目级定制。loader.ts L69-L86 读取时轮询 `.omp/` 与 `.pi/` 两目录，损坏文件 warn 后按缺失降级（不静默吞掉）。

#### 3.8.2 装载与发现

**文件**：`extensibility/plugins/loader.ts`

1. **双根枚举 `getEnabledPlugins`**（L244-L285）：user 根 `getPluginsDir()` 与 project 根 `<projectAnchor>/.omp/plugins`（projectAnchor = cwd 向上首个含 `.omp/` 或 `.git/` 的目录，经 `resolveActiveProjectRegistryPath`）；**project 同名包遮蔽 user 同名包**（L280-L284，Map 后写覆盖）；结果按 `(cwd, home)` 进程级缓存（L32-L42），插件注册表变更经 `registerPluginCacheInvalidator` 失效。
2. **根内收集 `collectPluginsAtRoot`**（L105-L227）：候选集 = `package.json#dependencies` ∪ `omp-plugins.lock.json#plugins`（Set 保序，deps 在前）；有 package.json 时，lockfile-only 条目必须是指向 node_modules 的 symlink（`omp plugin link` / 市场运行时注册）才保留，否则 warn「stale lockfile entry」跳过（L169-L175）；无 package.json 的 link-only 布局保留 lockfile 条目（L165-L168 注释）；单个包不可读（EACCES/EPERM，L95-L97）warn 跳过不拖垮兄弟包；全局 `enabled: false`（L204-L206）与 project `disabled`（L209-L211）跳过；feature 解析优先级 project overrides > lockfile runtimeState > null（defaults）（L214）。
3. **manifest 入口解析**（L291-L407）：`tools/hooks/commands` 目录条目只接受 direct `index.{ts,js,mjs,cjs}`（L316-L319）；`extensions` 目录条目可展开——包内 `package.json` omp/pi `extensions` 声明 → direct index → 一级子扩展扫描（L325-L340，与 CLI `-e` 配置目录装载同约定）；`.d.ts/.d.mts/.d.cts` 永不作为模块装载（L294-L299）；feature 入口追加在 base 入口之后（L384-L404），`enabledFeatures: null` 时取 `default: true` feature。
4. **聚合查询**（L432-L469）：`getAllPluginToolPaths` / `getAllPluginHookPaths` / `getAllPluginCommandPaths`；插件设置合并 `getPluginSettings`（L475-L483）= 全局 lockfile settings ∪ project overrides settings（project 胜）。

#### 3.8.3 市场安装 / 升级 / 卸载

**文件**：`extensibility/plugins/marketplace/manager.ts`

1. **市场生命周期**：`addMarketplace`（L139-L188）——git/local/URL 三类 source（classifySource），克隆提升到 `<marketplacesCacheDir>/<name>` 持久化 catalog；同名或大小写碰撞（nameSegmentCollisionKey）拒绝（L144-L156）。`updateMarketplace`（L204-L248）——上游 catalog 自行改名视为漂移，拒绝更新要求先移除再添加（L215-L223）。`removeMarketplace`（L190-L202）清注册表条目与缓存目录。
2. **安装 `installPlugin`**（L386-L529）：校验（`#validateInstall` L294-L354：市场存在、插件在 catalog 中、版本字符串可作缓存路径 L317-L320、URL 市场禁相对 source L323-L328、重复安装需 `force`）；缓存键 = `marketplace/name/version`（`cachePlugin` L450），跨 scope 共享；**强制重装前先解析运行时包名**（L432-L436）——重装复用同缓存键会覆盖旧内容，旧名必须先读出以便 rename 迁移；大小写碰撞路径检查（L443-L449）；注册表单次写替换旧条目（L475-L478，运行中会话不会读到「插件消失」窗口）；安装后清理无引用旧缓存（L483-L487）。
3. **升级语义**：升级 = `installPlugin` with `force` + `preserveState`（types.ts L184-L195，InstallOptions）——enabled 状态与 feature 选择在安装回滚作用域内保留一次写盘（L460-L471：`wasDisabled` 升级后仍 disabled）；`classifyVersionChange`（L95-L103）——`Bun.semver.order` 比较出 upgrade/reinstall/downgrade，非 semver tag 不同一律按 upgrade（顺序未知）。
4. **rename 迁移**（L490-L523）：case-only rename（Foo→foo）时旧运行时名（lockfile key + node_modules link）的状态（feature 选择 + settings）携带到新名；other-scope 引用同一缓存时同步迁移该 scope 的 link/lockfile key（L507-L523）。
5. **运行时包名校验**（L54-L62）：npm 名正则 + 214 长度上限（assertRuntimePackageName）。
6. **启用/禁用**：`plugins/toggle.ts` L5-L20——按名字是否属于市场 ID 集分流：市场插件走 `marketplace.setPluginEnabled(name, enabled, scope)`，npm 插件走 `PluginManager.setEnabled`，与 CLI 同优先级。

#### 3.8.4 插件包对 capability 的贡献（工作区/包自带生态接入）

**文件**：`discovery/omp-plugins.ts`（provider）+ `discovery/omp-extension-roots.ts`（roots）

1. **extension package root**（omp-extension-roots.ts L30-L37）：`extensions:` 设置项（user/project 级）或 CLI `-e/--extension` 指向的包目录；包内标准子目录 `skills/`、`hooks/pre|post/`、`tools/`、`commands/`、`rules/`、`prompts/`、`.mcp.json` 全部接入发现（omp-plugins.ts 头注释 L6-L8）。SDK 作用域经 AsyncLocalStorage 隔离（L49-L108），`explicit-only` 模式（`--no-extensions`）下配置与已安装包不得贡献 sibling capability。
2. **`omp-plugins` provider**（omp-plugins.ts L43-L47）：`PRIORITY = 90`，低于 native `omp` provider（100）——extension 包在 capability 去重时**永不遮蔽**用户自己的 `.omp/` 配置；`allowedRoots`（L55-L59）把 target Agent Plugins 标准的 root（含 `plugin.json`）让渡给 `agent-plugins` provider，避免同一包被双计。
3. **贡献面**：`loadSkills`（L65-L82，`scanSkillsFromDir` + `pluginName` 传入——skills.ts 碰撞命名空间即取该 `_source.pluginName`，见 3.4）、`loadSlashCommands`（L88-L108）、`loadRules`（L114-L129）、`loadPrompts`（L135-L150）以及 tools/hooks/`.mcp.json` MCP（同文件后半部）。已安装市场插件经 `getEnabledPlugins` 汇入 extension roots（omp-extension-roots.ts L25 import）。

### 3.9 知识库等价物（omp 无独立「知识库」概念）

omp 无名为 knowledge 的子系统；其等价物为**记忆/知识三层**：

1. **mnemopi（向量记忆库）**：`packages/coding-agent/src/mnemopi/`
   - 存储形态：SQLite（`bun:sqlite`），默认 `<agentDir>/memories/mnemopi/mnemopi.db`（config.ts L77-L79），多 bank 目录 `<dbDir>/banks/`；
   - 作用域 `MnemopiScoping`（config.ts L39、L160-L193）：`global`（单一共享 bank）/ `per-project`（写 bank 按 cwd 派生）/ `per-project-tagged`（项目写 bank + 共享 recall bank）；项目 bank id = `<basename>-<Bun.hash(projectRoot).toString(36)>`（projectBankSegment L221-L224，超 64 字符截断加 hash L298-L304）；
   - 行为开关（config.ts L46-L70）：`autoRecall`（每轮自动召回）、`autoRetain`（每 N 轮自动留存）、`recallLimit` / `recallContextTurns` / `recallMaxQueryChars` / `injectionTokenLimit`（注入截断 `token*4` chars，L306-L310）；
   - embedding：默认本地模型 `BAAI/bge-base-en-v1.5`，`multilingual` variant 切 `intfloat/multilingual-e5-large`（L89-L91）；LLM 精炼模式 `none|smol|remote`（L37）；
   - 版本兼容实例：bank id 曾按 git root 派生导致同会话目录分裂（#2412）——现派生只依赖 cwd，历史 bank 经 `extendRecallWithLegacyBanks`（L237-L263）扫描救援（仅召回全部行 cwd 均匹配的 bank，上限 64 个，损坏 SQLite 静默跳过）。
2. **memories（会话沉淀流水线）**：`packages/coding-agent/src/memories/index.ts`——会话 rollout（JSONL session file）经 stage1 抽取（`raw_memory` / `rollout_summary` / `rollout_slug`，L105-L109）→ global phase2 合并（lease/heartbeat/重试作业语义，L30-L50 storage API），prompt 模板在 `prompts/memories/*.md`（L24-L28），token 预算由 `cfgMemories*` 设置组控制（L52-L68）。**注入面**（L186-L241）：`memory_summary.md` + learned lessons 合并为单一 developer 块（`readPathTemplate` 渲染 L237-L241），两者共享 `summaryInjectionTokenLimit` 单一预算（L223-L235，4 chars/token 折算；summary 耗尽预算时 lessons 直接弃置，空 summary 时 lessons 独占），快照按会话（WeakMap）与按 root（Map + snapshot key）双缓存（L186-L190）。**这就是「session file / 知识导出」的 omp 等价物：会话文件 → 记忆抽取 → 记忆库 → autoRecall 注入。**
3. **session-memory / sharpshooter**：`session/session-memory.ts` 与 `sharpshooter/backend.ts` 按同一 `projectBankSegment` 目录约定共享项目库（config.ts L218-L220 注释），保证 mnemopi bank 与项目存储 key 一致。

**移植范围界定**：本项目知识库（`workspace-memory` builtin + 记忆召回链路）已有自身实现；本批次只移植**作用域派生语义**（per-project bank id 稳定派生 + 注入 token 上限 + 召回限额配置面）到项目记忆模块的配置层，不替换 SQLite/embedding 运行时（映射表 #17）。

### 3.10 设置 hub（register/combine 注册表）

**文件**：`packages/coding-agent/src/config/registry.ts`（机制）+ `session/context-settings.ts`（生态配置项实例）

1. **机制**：每个设置项 `register({ id, type, default, validate?, ui? })`——`id` 为点分命名空间（`compaction.enabled`、`contextFiles.extra`、`workspace.additionalDirectories`）；`ui: { tab, group, label, description, editor?, condition? }` 声明设置 UI 归属与展示文案；会话消费时 `combine(...)` 聚合多个 cfg 值，任一变化触发下游重建（system-prompt 的 `cfgSystemPromptInputs` 即此模式，3.1）。
2. **生态配置项实例**（context-settings.ts）：
   - `workspace.additionalDirectories`（L12-L23）：多根工作区附加目录，`/add-dir` `/remove-dir` 动态管理；
   - `contextFiles.extra`（L48-L69）：AGENTS.md 之外的附加指令文件名白名单；`BUILTIN_CONTEXT_FILE_NAMES`（L26-L31）内建名（agents.md/claude.md/gemini.md/copilot-instructions.md）禁止列入（防止双重装载绕过 one-per-depth 遮蔽）；校验拒绝路径分隔符（必须纯文件名，L34-L45）；
   - `contextPromotion.enabled` / `extendedContext`（L76-L103）：上下文溢出升级目标与长窗模式；
   - `compaction.*`（L106-L116 起）：压缩策略设置组（3.7.1 已覆盖阈值部分）。
3. **来源分层**：设置值经 Settings 实例（`config/settings.ts`）解析 user/project 两级来源；provider 层 user 目录读取统一经 `isUserSourceEnabled` 门控（discovery/helpers.ts L122-L125）——native 之外的 provider 目录（.claude/.codex/...）需显式 opt-in（skills.ts 的 enable*User 细分开关即消费此门控）。**per-agent 覆盖维度**（settings.ts）：subagent 会话携带 derived overlays 叠加主会话设置（L951 注释，只允许 subagent 派生层覆盖）；旧 `advisor.subagents` blanket 开关按文件逐层迁移为 per-agent `task.agentAdvisor` on/off（L3626-L3640）——迁移按文件运行，project 层 `false` 在两层迁移后仍胜 global 层 `true`（同层保序）。本项目提示词生态设置面（#18）仅需 user/project 两级 + 注册面校验，per-agent 覆盖维度仅 advisor/model 域存在（3.13 已覆盖 subagent 上下文隔离 #30），不在本批次提示词生态设置范围。

### 3.11 工作区接入（项目工作区自带 skills/插件/MCP 如何被识别）

omp 的工作区接入不是单一机制，而是**锚点 + 多源 capability 发现 + 优先级去重**的组合：

| 接入面 | 工作区约定 | 优先级/遮蔽语义 | 出处 |
| --- | --- | --- | --- |
| skills | `.omp/skills/`（native project）；`.claude/skills`、`.codex`、`.agents/` 等 provider 项目目录（各自可被 project 级开关关闭） | capability 去重 key + provider 优先级（omp-plugins 90 < native 100）；碰撞走 skills.ts resolveCollision | discovery/helpers.ts L130-L135（getProjectPath cwd-only）、extensibility/skills.ts |
| 插件包 | `<projectAnchor>/.omp/plugins`（anchor = `.omp/` 或 `.git/` 存在）；`.omp/plugin-overrides.json` 项目级禁用/feature/settings 覆盖 | project 同名包遮蔽 user；override 胜 lockfile | plugins/loader.ts L244-L285、L69-L86 |
| MCP | `.omp/mcp.json`（native project）、`.mcp.json`、`.claude/mcp.json` 等 claude/codex 兼容源 | scope 关闭时 project 条目去重前整剔除；disabled 保留 key 语义（3.6.1） | mcp/config.ts L133-L145 |
| 规则/上下文 | `.omp/rules/`、AGENTS.md 逐级目录（depth 语义） | context-file scope 去重（3.2）、rule-buckets 六桶（3.3） | capability/context-file.ts、rule-buckets.ts |
| extension 包 | 工作区可放任意包目录并由 `extensions:` 设置指向（含项目级 `extensions` 设置） | extension root 子发现，不遮蔽 `.omp/` 原生配置 | discovery/omp-plugins.ts |
| 设置 | `.omp/` 下项目级 settings 文件（Settings 实例 project 来源层） | project 胜 user | config/settings.ts、session/context-settings.ts |

**关键结论**：omp 的「工作区自带生态被识别」依赖的是**约定目录 + capability 发现器统一装载**，不存在单独的「工作区注册」步骤；新增一个 provider 目录 = 在 SOURCE_PATHS（discovery/helpers.ts L43-L98）加一项 + provider 实现读目录 + capability 去重承接。去重承接的实现在 `capability/index.ts`：provider 按优先级插序（L177-L179，最高先插），装载时统一执行 shadow 三态——key/alias 命中标记 `_shadowed`（L305/L329）、suppressed 条目仍占 dedupe key 防同 key 低优先级条目被释放（L265-L269）、语义等价条目（`equivalent` 判定）也 shadow（L295-L305），禁用行仅在「同为禁用 + 等价」时降级为 shadowed no-op 展示（L297-L305）。这组语义是 M5 suppress 行为与 skills/MCP/规则三链路共享遮蔽判定的单一来源（映射表 #40）。

### 3.12 项目侧痛点摸底：工作区自带 MCP 无法加载（已知 bug，替换必须修复）

#### 3.12.1 注册链路现状

1. **发现（导入制）**：`src/main/utils/aiRuntime/mcp/workspaceDiscovery.ts` + `workspaceDiscoveryCore.ts`
   - 候选文件（workspaceDiscoveryCore.ts L11-L17）：`.mcp.json`、`.vscode/mcp.json`、`.claude/mcp.json`、`.cursor/mcp.json`、`.opencode/mcp.json`；
   - 承载结构三兼容（L79-L94）：顶级 `mcpServers` / 顶级 `servers` / `mcp.servers`；传输类型按声明与字段推断（L97-L109）；
   - 导入落库（workspaceDiscovery.ts L51-L86）：`McpServerStore.createConfig` 写入 **`autoStart: false`**（L66）与 **`isTrusted: false`**（L70-L71，注释「工作区声明的 stdio 命令不默认信任：启动前仍需用户确认」），`source: 'workspace'`（L76）；
   - 触发时机（workspaceDiscovery.ts L95-L131）：启动与列表刷新（`backgroundInit.ts` L33、`nodeServer/server/ai/mcp.ts` L32、`settingsRpc.ts` L19），同工作区 30s 节流（L21、L104-L107，`lastSyncRoot` 单工作区缓存）。
2. **会话构建（消费制）**：`src/main/utils/aiRuntime/runtimes/dsh/DshRuntimeConnection.ts` L322-L334——`input.mcpConfigs` 拆成 `mountedServers`（builtin 名称集）与 `externalServers`（非 builtin），交给 `buildAgentMcpServers`；
3. **server 装配**：`src/main/utils/aiRuntime/runtimes/agentMcpServers.ts` L67-L124——builtin 名称经 `BUILTIN_NAME_TO_ID`（L28-L44，14 项）解析，未命中**静默 continue**（L84-L86）；external server 循环中 `if (config.transport === 'stdio' && !config.isTrusted) continue;`（L105）——**未信任 stdio 静默跳过，无任何 warning**；`inMemory` 与 `isBuiltin` 同样静默跳过（L103-L104）。
4. **连接上下文来源**：`runtimes/types.ts` L35-L52 `AgentRuntimeConnectContext.mcpConfigs`（注释「由服务层从 entry 与持久化层汇聚后传给驱动」）→ `DshRuntimeDriver.buildConnectOptions`（DshRuntimeDriver.ts L165-L197，L190 透传）→ `DshRuntimeConnection`。

#### 3.12.2 根因分析（按证据强度排序）

| # | 根因 | 证据 | 后果 |
| --- | --- | --- | --- |
| R1 | **信任门未闭环**：工作区导入条目固定 `isTrusted: false`，而信任确认无强制 UI 引导（导入动作与信任确认分属两条 UI 链路，用户导入后默认以为已生效）；会话装配侧 `agentMcpServers.ts` L105 对未信任 stdio **静默跳过** | workspaceDiscovery.ts L70-L71 + agentMcpServers.ts L105 | 工作区 stdio server 永不进工具桥，模型与用户均无「为什么没加载」信号 |
| R2 | **同名跳过吞掉工作区条目**：`mergeDiscoveredMcpServers` 对已存在同名配置（含用户手动建的、已禁用的、历史残留）一律 skip | workspaceDiscovery.ts L115-L118 + workspaceDiscoveryCore.ts 合并口径「同名首见优先…一律跳过」 | 工作区声明与既有配置同名时，工作区定义永不生效且无提示 |
| R3 | **`autoStart: false` 无后续启用闭环**：导入条目不自动连接，启用动作依赖用户在设置页手动开启；无「发现 → 待确认」聚合入口时用户无感知 | workspaceDiscovery.ts L66 + `McpServerStore` 落库值 | 即使 R1/R2 不命中，server 也处于「已导入未连接」态 |
| R4 | **发现时机与节流**：30s 节流 + `lastSyncRoot` 单值缓存，多窗口/快速切换工作区时第二次扫描被节流吞掉；仅启动/列表刷新触发，会话中途新建的 `.mcp.json` 不被发现 | workspaceDiscovery.ts L21、L104-L107 | 新增工作区配置需重启或手动刷新才可见 |

#### 3.12.3 替换后的修复口径（映射表 #15）

以 omp `mcp/config.ts` 的多源发现 + suppress 语义替换「导入制」：

- 工作区 `.mcp.json` 等 source 直接进 capability 发现器，**连接期生效**而非导入落库；
- 信任策略改为 omp 口径：stdio server 信任决策在连接发起时呈现（suppress/allow 名单化），装配侧不再静默 skip——跳过必须产生 warning 并计入发现结果；
- 同名冲突语义与 3.6.1 一致：被禁/低优先级以同名 key 保留（suppress），高优先级同名不释放；
- 验收项：8.5（静态）+ 11.3-C4（实机，工作区自带 stdio MCP 全链路）+ 12.4-M9 对比行。

### 3.13 运行时内核摸底（agent-loop 与上下文缓存）

> 第六块范围：轮次工具循环、稳定前缀冻结、缓存预热、推测压缩提前量、旁路轮预算参数面。omp 侧行号均已逐一打开源文件核实；项目侧落点均经源码检索定位，未定位项标注「待实施时定位」。用户已拍板 6 个模块全量纳入搬运，不分级。第二轮深挖追加三项 P1 机制：防御性循环边界（3.13.7）、轮次恢复链（3.13.8）、重试策略（3.13.9）。最后一轮排查确认两项：TTSR 条件规则引擎（3.13.10）、subagent 存储边界（3.13.11）。最终批次确认六项：图片/附件管线（3.13.12）、工具结果截断（3.13.13）、session 分支与摘要（3.13.14）、报错恢复管线（3.13.15）、token 计数（3.13.16）、权限三级分层（3.13.17）。

#### 3.13.1 工具循环：无上限续跑与截断残留标记

**omp 机制**：`packages/agent/src/agent-loop.ts`

- **续跑判定无步数上限**（L1657-L1681）：`runnableStop = stopReason === "toolUse" || "stop"`（L1680）+ `toolCalls.length > 0`（L1676-L1679）即置 `hasMoreToolCalls = true` 继续下一轮——只要有 tool_use 且本轮未被截断就继续，**没有任何步数计数上限**；唯一的硬门是 deadline（L1683-L1686 `isDeadlineExceeded`）。`length`（max_tokens 截断）是唯一不续跑的停止原因——尾部 tool_use 的参数可能不完整（L1667-L1669 注释）。
- **截断残留不重放**（L1758-L1781）：轮末仍遗留 toolCall 块时（非 runnable stop 或 deadline 已过），为每个残留调用生成 `createAbortedToolResult` 占位结果，`skipReason = "aborted" | "length" | "skipped"`（L1766-L1769）——残留调用永不执行；仅当 `stopReason === "length"` 且未被 deadline 拦截时置 `hasMoreToolCalls = true`（L1779-L1781），下一轮带占位结果重采样继续。

**项目现状**（步数预算链路）：

- `ideChatService.ts` L1957 `DEFAULT_AGENT_MAX_STEPS = 50`；L1964-L1968 `resolveIdeAgentMaxSteps`（设置域 `maxToolRounds` 显式数字生效，未设置默认 50，`0/unlimited/off` = 不限制逃生口）；
- L19966 `stopWhen: stepCountIs(turnMaxSteps)`——步数预算用尽即停；L19988-L19992 `buildMainTurnBudgetNotice` 在完成步数达 80%/95% 时于请求尾部追加软收尾引导（实现见 `mainTurnBudgetCore.ts` L32-L36）；
- 预算耗尽后的补救靠轮末续跑链：`continuationNudgeCore.ts` L21-L22（「步数耗尽（预算）后的续跑」提示词）+ `continuationCore.ts` L4-L8 判定链（自动续跑上限 N、用户消息间重置）。

**差距**：omp 单轮内无上限一次跑完；项目 50 步截断 → 用户感知「用完即停」→ 续跑轮重建上下文（体验断裂 + 前缀重算成本）。移植 = 去除步数硬门（保留 deadline/abort 门）+ 补齐轮末残留 toolCall 占位标记语义。

#### 3.13.2 append-only 上下文：StablePrefix 冻结前缀

**omp 机制**：`packages/agent/src/append-only-context.ts` L91-L165

- `StablePrefix` 类（L99 起）：首次 `build()` 对 live 状态做快照（L144-L166），暴露 `fingerprint`/`version`/`built`（L103-L111）；后续调用复用缓存快照直至 `invalidate()` 或指纹变化；
- **稳态 fast-path**（L117-L142）：prompt 按段（immutable string 逐段 `!==` 字节比对）+ 每工具 wire 身份 key（name/description/resolved parameters/strict/customFormat/customWireName/intent/examples 引用）比对，全命中则跳过整份快照 + stringify（L151-L154）；指纹比对命中「身份变而字节未变」时仍服务旧快照（L157-L162），保住下游 memo 身份稳定；
- 效果：system prompt 与工具规格一次性冻结，跨轮产出字节序列稳定 → provider prompt cache 前缀命中。

**项目现状**：

- system prompt 每轮重新渲染（`ideChatService.ts` L18865-L18886：生效人设/系统提示覆盖/智能体提示词参与缓存指纹，变更后新轮重建 system）；
- 已有「压缩前缀产物」级冻结复用：`contextEntries/stablePrefix.ts` L183 `computeStablePrefix`（字节冻结快照）+ `stablePrefixTurnReuse.ts` 轮次复用器（身份一致跳过重算、漂移按指纹比对、变化替换冻结、容量 LRU 淘汰），接线于 `ideChatService.ts` L19115-L19140（指纹一致且工具序一致时跳过 system 渲染与 tools 线上形状重建）。

**差距**：现有冻结复用仅覆盖压缩前缀产物与 tools 形状，未形成 omp 的 agent 运行时级「system prompt 段序列 + 每工具 wire 身份」完整快照语义（fast-path 逐段比对 + invalidate 生命周期）。移植 = 将 `stablePrefix.ts` 升格为 omp StablePrefix 完整语义的等价实现，消费面从压缩产物扩到轮次全量前缀。

#### 3.13.3 cache-warmer：TTL 90% 续热

**omp 机制**：`packages/coding-agent/src/session/cache-warmer.ts`

- `getCacheWarmingDelayMs`（L73-L77）：TTL 90% 且至少保留 10 秒余量时安排重放，TTL ≤ 10s 返回 undefined；
- 双相位：`phase: "streaming" | "idle"`（L41-L44）——活跃轮期内续接概率按必然计，空闲期按经验概率（`IDLE_CONTINUATION_PROBABILITY = 0.15`，L69）；窗口上限 `MAX_WARMING_AGE_MS = 60min` / `MAX_IDLE_WARMING_AGE_MS = 30min`（L59-L61）；经济性下限 `CACHE_WARMING_MINIMUM_EXPECTED_SAVINGS = $0.05`（L63）。

**项目现状**：已有等价实现——

- `cacheWarmerCore.ts` L65-L70 `getCacheWarmingDelayMs`：与 omp 公式逐字等价（90% TTL、10s 余量、TTL ≤ 10s 返回 undefined）；
- 双相位 off/streaming/idle（`cacheWarmerCore.ts` L15-L28 模式解析、L40-L46 相位与窗口常量；`ideChatService.ts` L829-L835 导入、L2278 每线程预热器注册表、L20666-L20667 双相位工厂）；
- 经济性评估（`cacheWarmerCore.ts` L109-L130）：节省下限 `MIN_EXPECTED_SAVINGS_TOKEN_UNITS = 16_000`（L59，$0.05 @ $3/M 输入价折算）、空闲续接概率常数（L116-L119）；
- 预热重放基线取「最近一次真实出站消息」（`ideChatService.ts` L19959-L19961、L20018、L20591——多步轮次由 prepareStep 覆盖为末步出站消息）。

**结论**：本项为**参数级校准比对**而非新增搬运（60min/30min 窗口、$0.05 折算口径、0.15 空闲概率逐一核对），W6 内完成核对记录即可。

#### 3.13.4 推测式压缩：lead 提前量带宽

**omp 机制**：

- 定义：`packages/coding-agent/src/session/speculation-lead.ts` L13-L24——`SPECULATION_LEAD_FRACTION = 0.125`、下限 `SPECULATION_LEAD_MIN_TOKENS = 8_192`、上限 32_000；`resolveSpeculationLeadTokens(thresholdTokens)` = 阈值 × 0.125 收敛到 [8192, 32000]，即背景摘要器在 `[threshold − lead, threshold)` 区间内提前开跑（lead 随窗口缩放，固定百分比在 1M 窗口上是 200k token、在 32k 窗口上不可用，故按阈值推导 + min/max 收敛）；
- 消费点：`packages/coding-agent/src/session/context-usage-runtime.ts` L20-L37——`getSessionCompactionBoundaries`（L35）在 `speculates` 时把 lead 传给 `computeCompactionBoundaries`，供维护循环开火决策与状态栏边界标记。

**项目现状**：`chatContextCore.ts` L1229 `SPECULATIVE_COMPACTION_TRIGGER_RATIO = 0.8`（轮后最近一次请求用量达压缩阈值 × 0.8 即空闲预生成摘要缓存）——这是「触发线比例」，与 omp 的「提前量带宽推导」（fraction + min/max 收敛）是两个语义；项目无 lead 带宽纯函数。

**移植**：新增 lead 带宽纯函数（1:1 对应 omp 公式），挂接项目边界计算；既有触发比例保留。

#### 3.13.5 预算参数面：minimizeEffort / maxContextBytes / maxTokens

**omp 机制**：`packages/coding-agent/src/session/agent-session-types.ts` L656-L684 `EphemeralTurnOptions`（旁路/临时单轮的预算参数面）：

- `maxTokens`（L667）：正整数输出 token 上限，预算型思考模型上会关闭可选思考；
- `minimizeEffort`（L669）：以模型最低 effort 运行，走 provider per-message effort 控制（Anthropic per-message effort / OpenAI `configuration_update`），**保持 prompt cache 不失效**；
- `maxContextBytes`（L671）：正整数 UTF-8 字节上限，序列化后（transform + secret 混淆后）的 provider 上下文超限即在推理前拒绝。

**项目现状**：`minimizeEffort` / `maxContextBytes` 在 aiRuntime 全子树 grep 零命中（纯新增）；项目侧挂接面为旁路轮体系（`ideChatService.ts` L1987 `IDE_ASYNC_ASIDE_MAX_ROUNDS` 所在的 aside 轮族），具体接线函数待实施时定位。

#### 3.13.6 与 compaction 波次的归属边界（不重复搬运声明）

- cache-warmer（3.13.3）只服务 prompt cache 条目 TTL 续期（重放缓存条目防过期），**不参与**压缩触发判定、摘要生成、恢复带判定（3.7 链路）；
- 推测压缩 lead（3.13.4）只派生「提前量带宽」输入给边界计算与状态栏标记，**不改**触发判定与摘要链路；
- 因此两模块归属 W6（运行时内核波次），W5 保持既有界定「压缩行（#12-#13）只动配置层、触发与摘要生成链路不动」，两波无重叠搬运、无重复实现。

#### 3.13.7 防御性循环边界（A1 无上限的安全配套）

**omp 机制**：`packages/agent/src/agent-loop.ts` L148-L170 三个防御上限（均为纯防御——正常推进不受影响，只截断 provider 异常行为的死循环）：

- `MAX_PAUSED_TURN_CONTINUATIONS = 8`（L154）：连续非终端 stop（`stopDetails.type === "pause_turn"`）且无工具调用的重采样上限——每次续跑都是一次完整模型请求，provider 永不停歇的 pause_turn 不能让循环空转；轮次携带工具调用即复位；
- `MAX_DSML_LEAK_NUDGES = 2`（L162）：轮末正文含 DeepSeek DSML 工具调用原始标记且无结构化调用的连续纠正提示上限——反复泄漏超过 2 次即放弃纠正让模型收尾；携带工具调用复位；
- `MAX_SOFT_TOOL_ESCALATIONS = 3`（L170）：单个软工具需求的连续强制 `toolChoice` 升级上限——强制选择必然产生调用，若模型仍不满足则放弃强制而非空转；需求 id 变化或清除即复位；
- 复位点在轮末判定 L1790-L1792：`toolCalls.length > 0` 时清零 pausedTurnContinuations 与 dsmlLeakNudges。

**项目现状**：`providerStopRecoveryCore.ts` 已有前两个上限的等价实现——L30 `PAUSED_TURN_CONTINUATION_LIMIT = 8`、L33 `DSML_LEAK_NUDGE_LIMIT = 2`、L36-L37 DSML 结构标记匹配式（含全角竖线兼容）、L39-L45 引号代码块排除（防误判示例）、L47-L49 英文纠正提示、L51-L100 状态/分类/观测决策；`longTaskGovernorCore.ts` L214 pause_turn 不计入空转。**差距**：软工具需求强制升级上限无项目等价（检索仅命中 `requestCompatPolicyCore.ts` 的强制工具选择兼容降级，语义不同）→ 新增纯函数补齐第三上限。

#### 3.13.8 轮次恢复/继续路径

**omp 机制**：`packages/agent/src/agent-loop.ts` L1790-L1830（deadline 门顺延至 L1833-L1836）：

- L1790-L1792：轮末携带工具调用时复位两个防御计数（3.13.7 的复位锚点）；
- L1793-L1805：pause_turn 非终止停止重采样——assistant 消息重放、`pausedTurnContinuations++`、至上限 8 放弃；下一轮照常折入 steering/asides；
- L1806-L1825：DSML 泄漏纠正——`injectExecutionAdditionalContext` 注入 `dsmlToolCallLeakPrompt`（告知调用失败需重发），`dsmlLeakNudges++`、至上限 2 放弃；
- L1827-L1830：`emitTurnEnd` 轮末 hook 携带 `willContinue = hasMoreToolCalls && !isDeadlineExceeded(config.deadline)`——续跑意图随轮末事件外发，hook 消费方可感知；
- L1833-L1836：deadline 超限直接收流返回，不再进入下一轮。

**项目现状**：`continuationCore.ts` L132-L136 续跑判定链（传输截断 > pause_turn > 空停 > 步数耗尽 > 正文内联 edit 载荷 > judge 意外停 > 未完成 todo）；`continuationNudgeCore.ts` L15 pause_turn 续跑 reason、L77 DSML 纠正文本入口；`ideChatService.ts` L15148 pause_turn 断点续跑提示词。**差距**：omp 轮末 hook 的 willContinue 参数语义（续跑意图外发给 hook 消费方）无项目等价——`ideChatService.ts` L22699 的 `willContinue: awaitingAsyncWork` 属 async-work 上下文、语义不同，不混用 → 待实施时定位。

#### 3.13.9 重试策略（provider 请求层退避）

**omp 机制**：`packages/coding-agent/src/advisor/runtime.ts`

- 基础间隔 L372：构造默认 `retryDelayMs = 1000`；
- `#retryDelayFor(attempt, failureText)`（L384-L390）：`min(基础 × 2^(attempt-1), ADVISOR_RETRY_MAX_DELAY_MS)`（L386，上限 L23 = 30_000）→ 向下抖动 `× (1 - Math.random() × ADVISOR_RETRY_JITTER_RATIO)`（L387，比率 L24 = 0.25）→ 从错误文本提取 provider 重试提示（`Retry-After` / `retry-after-ms=…`，L388 `extractRetryHint`）→ 取 `max(抖动值, min(提示值, 30s))`（L389，提示值同样封顶 30s）；
- 动机（L378-L383 注释）：固定 1s 重试使限流路由在多会话锁步重试下持续饱和——指数退避 + 抖动打散重试节奏，Retry-After 尊重 provider 窗口。

**项目现状**：provider 请求层重试由 dsh 运行时插件承担——`compositionBuilder.ts` L161-L162 `llm-retry` entry（`@deepseek-ai/dsh-llm-retry`，无配置 = 空/限流/服务端/超时/传输错误重试 2 次、500ms→10s 退避）；退避公式与 Retry-After 尊重语义在插件包内部，本仓库不可见 → 核对与参数面待实施时定位。MCP 连接级退避（`McpClientRuntime` 空工具 5min/失败 30s、`mcpReconnectLadderCore` 1/2/4/8/16s 梯子）不属 provider 请求层，不在本行范围。

#### 3.13.10 TTSR 条件规则引擎

**omp 机制**：`packages/coding-agent/src/capability/rule-buckets.ts`

- 入口漏斗（L2-L16 文件头注释）：所有被发现的规则经单一漏斗进入会话，优先级为 disabledRules 丢弃 → builtin 丢弃 → agents 作用域过滤 → **TTSR**（非空 `condition`/`astCondition`/`question`）→ always → rulebook；
- `bucketRules`（L44-L85，doc 注释 L39-L43）：先按 disabled/builtin/agents 过滤（L56-L62）；`replaceTtsrRules` 时整份规则快照经 `ttsrManager.replaceRules(includedRules)` 重注册（L64），返回已登记名集合；随后逐条判定 `hasTtsrCondition`（`condition`/`astCondition`/`question` 任一非空，L69-L72），命中且 manager 已接受（L73 `ttsrManager.addRule`）即 `continue` 跳过 rulebook/always 桶（L74）——条件触发规则不再静态进提示词，改走 manager 的独立运行时匹配通道；无条件规则照旧落 always（L75-L78）/rulebook（L79-L81）。

**项目现状**：`agentMessagePrepCore.ts` L269-L303 frontmatter 解析（仅 globs/alwaysApply/description 三字段）；L613-L625 分流：`alwaysApply: true` 或根级上下文文件恒注入 → 有 globs 走路径匹配 → 有 description 落 rulebook 按需 @ 引用（三桶形态，测试 `messagePrepCore.test.ts` L709-L711 佐证）。**无 condition/astCondition/question 概念、无条件触发运行时** → TTSR 通道纯新增（含条件匹配 manager）。归属注：#5 ruleBuckets（W2）承担三桶分流面重写；#29 是其之上的条件通道扩展，依赖 W2 分流面定型后在 W6 落地。

#### 3.13.11 subagent 存储边界（remote mirror 单连接）

**omp 机制**：

- `packages/coding-agent/src/session/agent-storage.ts` L173-L197：`AgentStorageApi` 接口 doc 注释（L173-L178）明确——subagent worker 的 settings mirror 返回 remote 实现，**每次调用都转回主线程已打开的存储**（`thread/services/runtime-remote.ts`），worker 永不开启第二连接；接口面（L180-L197）含缓存 get/set、auth 凭据、模型使用记录与性能聚合、跨进程一次性 notice 认领（L195-L196 claimNotice）；单例按 db 路径（L169-L171）。
- `sdk/rust/omp-rpc/tests/wire.rs` L19-L28：`subagent_event_routes_nested_session_event` 证明 subagent 事件独立路由——`{"type": "subagent_event", "payload": {"id": "sa_1", "event": {"type": "agent_start"}}}` 解码为 `RpcNotification::SubagentEvent`（id + 嵌套 `RpcAgentEvent::AgentStart`），编码时两个判别字段均被重插；即 subagent 事件以独立通知类型携带自身 id 外发，不与主会话事件流混流。

**项目现状**：运行时 subagent 面已有骨架——`agents/subagents/SubagentRegistry.ts`、`agents/subagents/subagentTurnSetup.ts`（`importDirectionGuard.test.ts` L27 将其列入方向守卫名单）；subagent-driven-development 派发体系为流程层（Idea 工作流），非运行时存储面。**存储边界（remote mirror 单连接、上下文/token 隔离语义、subagent 事件独立路由）无项目等价 → 待实施时定位**（对照移植范围：mirror 复用主线程存储不单独开连接 + 事件 id+嵌套类型独立路由两条语义）。

#### 3.13.12 图片/附件管线（压缩降阶 + 不可解码占位）

**omp 机制**：`packages/coding-agent/src/utils/image-resize.ts`

- 常量（L43-L65）：`DEFAULT_MAX_BYTES = 500KB`（L45，注释明示 1568px 降阶后 Anthropic 5MB 上限不再是约束）、`DEFAULT_MIN_DIMENSION = 200`（L55，防 1x1 退化图触发 provider 400 毒化整轮请求）、`DEFAULT_OPTIONS`（L57-L65：1568px 上限、jpeg 80、minDimension 200）；
- `resizeImage`（L317-L570）：质量阶梯 `[70, 60, 50, 40]`（L477）× 尺寸阶梯 `[1.0, 0.75, 0.5, 0.35, 0.25]`（L478）双维收敛到 maxBytes 目标；`decodeFailed` 标记（L564）——解码失败的图**保留原图原样交付，不静默丢弃**；
- `packages/coding-agent/src/utils/image-loading.ts` L30-L38：不支持 WebP 的模型收到 `[image omitted: WebP could not be decoded for this model]` 文本占位（L30 常量、L32-L38 文本/原生两种形态），图被换成显式文本而非凭空消失。

**项目现状**：图片处理散布多点位——`ai/tools/openclaw/utils/imageSanitization.ts` L281 `resizeImageBuffer`（L367 调用点，openclaw 工具域）；`aiRuntime/core/imageTokensCore.ts` L156 头部像素解析计价；`ide/session/sessionPersistTrimCore.ts` L30 base64 超阈值外置 blob；`ideChatService.ts` L15598 超限大图降级处理（失败回退原图尽力交付）。**无统一 resize 管线（质量×尺寸双阶梯、minDimension 防退化）与不可解码占位语义** → 移植为 aiRuntime 统一图片管线。

#### 3.13.13 工具结果截断与 artifact 落盘

**omp 机制**：`packages/tui/src/tools/streaming-output.ts`

- 常量（L11-L26）：内联输出 `DEFAULT_MAX_LINES = 3000`（L11）/ `DEFAULT_MAX_BYTES = 50KB`（L13）/ 单行 `DEFAULT_MAX_COLUMN = 512`（L15）；落盘 artifact 上限 16MiB（L22）+ head 3MiB（L24，余量成滚动尾窗）；
- 截断通知语义（L722-L765）：内联尾部追加 `[raw output: artifact://<id>]` footer（L765），模型可经 artifact URL 取全量；`output-meta.ts` L176-L178 生成「Read artifact://<id> for full output」提示行。任务给定 bash.ts L1979-L2016 行号不成立（`packages/tui/src/tools/bash.ts` 全文仅 890 行）——截断+落盘语义实际集中在 streaming-output.ts（bash 为消费方），按实读记录。

**项目现状**：artifact:// 机制已有——`ide/chat/ideArtifactUrlCore.ts` L2-L4（协议 handler：命令输出溢出落盘、`artifact://<id>` 数字 id）、L216 选择器语法（`artifact://<id>:1-3000`）；`chatContextCore.ts` L1980 scheme 路由。**结论：参数校准行**（3000 行/50KB/512 列/16MiB/3MiB 与 run_command 输出 sink 常量核对，sink 内常量位置待实施时定位）。

#### 3.13.14 session 分支与摘要

**omp 机制**：

- `packages/coding-agent/src/session/session-manager.ts`：JSONL 会话存储（L138-L148 常量区：`.jsonl` 后缀、分支标记、写冲突恢复上限；L2543 会话文件路径拼装）；**子代理会话写 `<parent>/<agentId>.jsonl`**（L386-L397：父文件去后缀成目录、子文件落其下，面包屑跨层级解析，防病态布局封顶）；branchView（L563-L578：parent→children 邻接、active leaf、leaf→root 逐层重建、分支 memo 按 (leaf, generation) 缓存）；
- `packages/agent/src/compaction/branch-summarization.ts`：切分支前 LLM 生成被离开分支摘要（L2-L5 doc；L40-L49 结构含 `summary`/`readFiles`/`modifiedFiles`；L24-L25 prompt 资产）。

**项目现状**：`sessionPersistTrimCore.ts` 持久化裁剪已有；分支树/子代理 jsonl/切分支摘要无等价 → 待实施时定位（归属 W6，与 #30 subagent 边界同面）。

#### 3.13.15 报错恢复管线（id 修复 / 重放四步 / Harmony 重试梯 / 参数校验）

**omp 机制**：`packages/agent/src/agent-loop.ts` + `tool-arguments.ts`

- 恢复消息 id 修复先于快照（L1589-L1602）：`ensureUniqueToolCallIds` → `snapshotAssistantMessage` → push → `message_start/end` 双发，保证持久化与所有消费方拿到已修复 id（L1589-L1596 注释）；
- 派发前重放四步 `prepareToolCallDispatch`（L3131-L3141 doc，L3142 起）：id repair（L3151）→ 回退工具解析/意图提取（L3156-L3169）→ 参数校验（validateAgentToolArguments）→ `beforeToolCall` hook（修订回写重校验），单点真相保证 history/事件/持久化/provider 重放一致；
- Harmony 泄漏重试梯（L1919-L1934）：`action: "truncate_resume" | "abort_retry" | "escalated"`（L1922）+ retryN 随审计事件外发；
- 参数校验（`tool-arguments.ts` L22-L50）：lenient 模式保留未知根键（L28 `keepUnknownRootKeys`）但剥离内部哨兵（L43-L50 `withoutSentinels`）；**provider 流 JSON malformed（`__parseError` 哨兵）永不 lenient**（L35 强制 throw）。

**项目现状**：`providerStopRecoveryCore.ts` 恢复预算 + `continuationCore.ts` 续跑链已有（3.13.7/3.13.8）；派发前四步管线（id 修复→意图→校验→hook 单点真相）无等价 → 待实施时定位（归属 W6，依赖 #20 轮次循环改造后的执行面）。

#### 3.13.16 token 计数（native 编码 + 三模式 + 目录权威窗口）

**omp 机制**：

- `packages/agent/src/tokenizer.ts`：native 编码映射表（L27-L38：claude/qwen3/deepseek/kimi/glm5/cl100k/o200k）；`tokenizerEncodingForModel`（L41-L43）；兜底与三模式（L138-L144）：目录已知族用 native、**未知族一律 o200k_base**，addon 不识别时 `strict`/`upperbound` 用原始字节长（永不低估）、`approximate` 用 bytes/4 估算（L144 `TokenCountMode = "strict" | "approximate" | "upperbound"`）；provider usage 仅用于定价不用于计数（L264 注释）；
- `packages/catalog/src/build.ts`：`contextWindowAuthoritative`（L62-L65）+ `limitsPatch`（L341-L343，含 contextWindow 字段）——目录标记/补丁上下文窗口权威值；
- `packages/agent/src/output-budget.ts`：`fitOutputTokensToContextWindow`（L81 起，L7 最小输出 cap）——输出预算按剩余窗口收敛。

**项目现状**：token 计数走 provider usage 回报 + 近似估算，无 native 编码器与三模式 → 待实施时定位（归属 W6，与 StablePrefix/cache-warmer 的用量面同域）。

#### 3.13.17 权限三级分层（tier / policy / 审批模式）

**omp 机制**：

- `packages/agent/src/types.ts`：`ToolTier = "read" | "write" | "exec"`（L1084）；工具 policy `"allow" | "deny" | "prompt"`（L1113）；审批模式族（L1281 提及 `always-ask-cached` 记忆键：always-ask / write / yolo 语义）；
- `packages/coding-agent/src/tools/bash.ts` L197-L244：`CRITICAL_BASH_PATTERNS` **21 条正则**（递归毁灭 rm -rf/--no-preserve-root/sudo rm、fork 炸弹、磁盘 dd/mkfs/shred/cryptsetup、系统配置覆写、远程取回即执行三形态、kill PID 1/关机、nc 反弹 shell；dd 排除 /dev/null 等只写伪设备）；
- `packages/coding-agent/src/session/acp-permission-gate.ts`（任务给定 `packages/agent/src/` 路径不成立，按实读更正）：L47 破坏性工具调用权限 prompt、L79-L85 `getEditDestructiveIntent` 编辑破坏性意图检测（delete/rename 分类）。

**项目现状**：`ide/chat/commandCriticalGuard.ts` L20-L58 已有 **21 条危险守卫**（detectCriticalShellCommand L75，复合命令分段 L61-L65），消费于 ideChatService L7481/ideNativeTools L845/terminalDomainTools L124。**结论：条目对照补差行**——逐条与 omp 21 条对照（项目 dd 未排除 /dev/null 伪设备 sink、其余条目形态一致），差异条目补入。

---

## 四、替换映射表

新目录统一为 `src/main/utils/aiRuntime/prompt/`（主进程 aiRuntime 子树，与 `mcp/` 平级）。omp 侧路径省略仓库前缀 `packages/`。

| # | omp 模块（蓝本） | 项目新文件 | 被删除/收缩的旧代码 |
| --- | --- | --- | --- |
| 1 | `utils/src/prompt.ts`（渲染引擎：`renderTracked` L617、`closeCodeFence` L220、if/each/has/when/ifAny/list/includes helper 集） | `src/main/utils/aiRuntime/prompt/promptTemplate.ts`（Handlebars 子集引擎 + tracked 来源渲染；新增 `handlebars` 依赖或自研等价 helper，决策见 6.4） | 无直接旧代码（替换 `agentMessagePrepCore` 手工字符串拼接的产出方式） |
| 2 | `coding-agent/src/prompts/system/*.md`（system-prompt / project-prompt / custom-system-prompt / user-append / skill-notice） | `src/main/utils/aiRuntime/prompt/templates/system/*.md`（内容按项目 persona 改写字段值，语法与段落结构保持 omp 形态） | `ideChatService.ts` 中 system append 拼接段（`buildAgentSystemAppend` 消费面，L916 注释所指链路） |
| 3 | `coding-agent/src/discovery/at-imports.ts`（`expandAtImports`，MAX_AT_IMPORT_DEPTH=5、MAX_AT_IMPORT_EXPANSIONS=256、围栏/行内代码保护、循环链断路、预算） | `src/main/utils/aiRuntime/prompt/atImports.ts` | `agentMessagePrepCore.ts` 内 `expandRuleImportsForRules` 及 `atImportCore` 同步读取实现（归并，`prepareAgentUserTurn` L776-L781 调用点改走移植版） |
| 4 | `coding-agent/src/capability/context-file.ts`（scope 去重 key L41-L46、additive 旁挂） | `src/main/utils/aiRuntime/prompt/contextFiles.ts`（scope 去重 + depth 排序 + 段落包含去重 `dedupeContainedContextFiles`） | 无独立旧文件（现有 `ideChatService` 的 AGENTS.md 读取点并入） |
| 5 | `coding-agent/src/capability/rule-buckets.ts`（`bucketRules` L44-L85 六桶）+ `capability/rule.ts`（Rule/ruleAppliesToAgent 依赖面） | `src/main/utils/aiRuntime/prompt/ruleBuckets.ts`（TTSR 适配见 6.2） | `agentMessagePrepCore.ts` L612-L658（磁盘规则三桶）、L685-L740（规则索引渲染）、设置域三 scope 合成段（L916 链路）、L69/L1164/L1177 字节预算护栏（由 omp 模板 + 阈值配置替代） |
| 6 | `coding-agent/src/extensibility/skills.ts`（loadSkills L304-L627、resolveCollision L155-L214、parseSkillInvocation L824-L849、renderSkillPromptMessage L901-L944；frontmatter 解析附加 `inline_body` 兼容） | `src/main/utils/aiRuntime/prompt/skills.ts` | `src/main/utils/aiRuntime/core/skillLoader.ts` 整文件；`agentMessagePrepCore.ts` 技能触发段 L796-L849（matchSkillPrefix + 手工 skillPromptMessage/skillSystemBlock 拼接） |
| 7 | `coding-agent/src/prompts/skills/user-invocation.md`、`autoload.md` | `src/main/utils/aiRuntime/prompt/templates/skills/*.md` | `agentMessagePrepCore.ts` L827-L836 手工内联模板 |
| 8 | `coding-agent/src/internal-urls/skill-protocol.ts` | **不新建**——`src/main/utils/aiRuntime/ide/chat/ideSkillUrlCore.ts` 已等价，仅数据源改接移植版（6.3） | `ideSkillUrlCore.ts` 的 `setProcessSkills` 旧调用点（skillLoader 结果源） |
| 9 | `coding-agent/src/capability/mcp.ts` + `coding-agent/src/mcp/config.ts`（loadAllMCPConfigs suppress 语义 L141-L145） | `src/main/utils/aiRuntime/mcp/mcpSourcePolicy.ts` 扩展（suppress/disable 语义校准，文件保留） | `src/main/utils/aiRuntime/runtimes/agentMcpServers.ts`（`BUILTIN_NAME_TO_ID` L28-L46 与双轨合并逻辑收敛进新策略层） |
| 10 | `coding-agent/src/mcp/tool-bridge.ts`（mint L520-L574、64 字符 cap + hash L554-L570、canonicalMCPToolNameCandidates L616-L645、prepareOutboundArgs L200-L207、formatMCPContent L212-L244） | `src/main/utils/aiRuntime/core/tools/mcp/mcpToolsCore.ts` 校准（命名 mint/别名解析已有单下划线实现，补齐 64-cap hash 与 outbound 三步清洗） | `core/tools/mcp/mcpTools.ts` 的 legacy 双下划线 `buildToolName` re-export（L3-L7，替换后删除） |
| 11 | `coding-agent/src/mcp/manager.ts`（reconnect ladder L185-L189、断路器 L154-L155、sortMCPToolsByName L224-L227） | `src/main/utils/aiRuntime/mcp/mcpReconnectLadderCore.ts` 校准（补排序稳定性；断路器参数 30s/5 核对） | 无整文件删除（参数级收敛） |
| 12 | `agent/src/compaction/compaction.ts`（CompactionSettings L162-L235、常量 L194/L207/L219）+ `coding-agent/src/config/compaction-threshold.ts`（fixed/percent/tokens 解析 L20-L45、模型匹配 L127-L139） | `src/main/utils/aiRuntime/prompt/compactionSettings.ts`（类型 + 默认值 + 阈值解析/匹配纯函数） | `ide/chat/chatContextCore.ts` 中散落的阈值常量改从 compactionSettings 引入（触发/摘要链路不动，见 3.7.1 尾注） |
| 13 | `coding-agent/src/advisor/tool-result-eviction.ts`（L59-L110） | `src/main/utils/aiRuntime/prompt/toolResultEviction.ts`（可驱逐白名单按项目工具名校准：read/grep/glob 等价物） | 无旧实现（新增能力，随本批次落地） |
| 14 | `coding-agent/src/system-prompt.ts`（buildSystemPrompt L721-L1201、discoverSystemPromptOverride L286-L312、loadProjectContextFiles L384-L418、composeAppendPrompt L709-L718、cfgSystemPromptInputs L87-L122） | `src/main/utils/aiRuntime/prompt/systemPrompt.ts`（组装总入口；workspaceTree/activeRepoContext/personality 等 omp 专属段裁剪为项目形态） | `ideChatService.ts` 中 turnContextBlocks 的 system 侧组装消费面（L5259-L5344 中技能/规则相关块；git 快照/记忆召回等轮次块保留） |
| 15 | `coding-agent/src/mcp/config.ts`（loadAllMCPConfigs L103-L183 多源发现 + suppress 语义 L133-L145）+ `discovery/omp-plugins.ts` 的 `.mcp.json` 子发现 | `src/main/utils/aiRuntime/mcp/mcpSourcePolicy.ts` 重写为多源发现策略层：工作区 `.mcp.json`/`.vscode/mcp.json`/`.claude/mcp.json`/`.cursor/mcp.json`/`.opencode/mcp.json` 直连发现（不落库），suppress/allow 名单化，装配侧 skip 必须出 warning | `src/main/utils/aiRuntime/mcp/workspaceDiscovery.ts` + `workspaceDiscoveryCore.ts` 导入制链路整组删除（3.12 R1-R4 根因随之消除）；`agentMcpServers.ts` L102-L107 静默 skip 段由策略层接管 |
| 16 | `extensibility/plugins/loader.ts`（getEnabledPlugins 双根 L244-L285、collectPluginsAtRoot L105-L227）+ `extensibility/plugins/types.ts`（PluginManifest L27-L49、PluginRuntimeConfig L141-L146、ProjectPluginOverrides L156-L163）+ `plugins/runtime-config.ts`（L7-L31）+ `plugins/toggle.ts`（L5-L20） | `src/main/utils/aiRuntime/plugins/pluginRegistry.ts`（双根枚举 + lockfile 状态 + 项目覆盖）、`pluginManifest.ts`（manifest 类型与入口解析）、`pluginToggle.ts`（启用/禁用分流） | 现有 `ide/plugins/pluginCore.ts`/`pluginRuntimeService.ts` 中的注册/启停语义段并入新层（市场与目录插件双形态保留，见 6.6） |
| 17 | `mnemopi/config.ts`（MnemopiScoping L39、computeMnemopiBankScope L160-L193、projectBankSegment L221-L224、injectionTokenLimit/truncateApproxTokens L306-L310）+ `memories/settings.ts` 召回限额组 | `src/main/utils/aiRuntime/memory/memoryScopeSettings.ts`（bank id 稳定派生 + 注入 token 上限 + 召回限额纯函数） | 项目记忆模块散落的阈值常量改从本文件引入；SQLite/embedding 运行时不替换（3.9 界定） |
| 18 | `config/registry.ts`（register/combine）+ `session/context-settings.ts`（cfgWorkspaceAdditionalDirectories L12-L23、cfgContextFilesExtra L48-L69、BUILTIN_CONTEXT_FILE_NAMES L26-L45） | `src/main/utils/aiRuntime/prompt/promptSettings.ts`（提示词生态设置注册面：规则/技能/MCP/上下文文件开关走统一 id 命名空间 + validate + ui 元数据） | `agentMessagePrepCore.ts` 设置域三 scope 读取段（L916 链路）改消费注册面；渲染层设置页消费 ui 元数据（8.4-6 UI 完整性） |
| 19 | `discovery/helpers.ts` SOURCE_PATHS L43-L98 + getUserPath/getProjectPath L108-L135 + `discovery/omp-extension-roots.ts`（roots 作用域 L30-L108） | `src/main/utils/aiRuntime/prompt/discoverySources.ts`（项目侧 provider 目录表 + user opt-in 门控 + extension roots 作用域，供 #6 skills 与 #15 MCP 发现共用） | `skillLoader.ts` 双目录常量（L14-L24）由本表替代 |
| 20 | `agent/src/agent-loop.ts`（续跑判定 L1657-L1681：tool_use 未截断即继续、无步数上限、仅 deadline 门 L1683-L1686；截断残留标记 L1758-L1781：length/aborted/skipped 占位结果 + length 续跑 L1779-L1781） | `ideChatService.ts` 轮次循环改造：`stopWhen: stepCountIs` 步数门移除/改造为 deadline/abort 门 + 轮末残留 toolCall 占位标记段（turnPrimitives 多步循环同步收口） | `ideChatService.ts` 步数预算链路（L1957/L1964-L1968/L19966/L19988-L19992）与 `continuationNudgeCore.ts` 预算 reason（L21-L22）收缩为兜底路径 |
| 21 | `agent/src/append-only-context.ts` StablePrefix（L91-L165：snapshot/fingerprint/fast-path/invalidate，prompt 段序列 + 每工具 wire 身份 key） | `contextEntries/stablePrefix.ts` 扩展 + `stablePrefixTurnReuse.ts`（升格为运行时级完整快照语义，覆盖轮次全量前缀） | `ideChatService.ts` L19115-L19140 压缩产物级复用升格（现有冻结器与 LRU 保留复用） |
| 22 | `coding-agent/src/session/cache-warmer.ts`（getCacheWarmingDelayMs L73-L77、双相位与窗口常量 L41-L71） | `cacheWarmerCore.ts` + `promptCacheWarmer.ts` 参数校准（延迟公式已逐字等价；核对 60min/30min 窗口、$0.05 下限折算、0.15 空闲概率） | 无删除（校准比对行，见 3.13.3 结论） |
| 23 | `coding-agent/src/session/speculation-lead.ts`（L13-L24 fraction 0.125 / min 8192 / max 32000）+ 消费点 `session/context-usage-runtime.ts` L20-L37 | 新文件 `src/main/utils/aiRuntime/ide/chat/speculationLead.ts`（lead 带宽纯函数）+ `chatContextCore.ts` 边界计算挂接 | 无旧实现（新增能力；既有触发比例 L1229 保留） |
| 24 | `coding-agent/src/session/agent-session-types.ts` EphemeralTurnOptions（maxTokens L667 / minimizeEffort L669 / maxContextBytes L671） | 新文件 `src/main/utils/aiRuntime/ide/chat/ephemeralTurnBudget.ts`（预算参数面纯函数：推理前校验 + per-message effort 透传） | 无旧实现（新增能力；aside 轮接线点待实施时定位，3.13.5） |
| 25 | 归属边界：cache-warmer（#22）与推测 lead（#23）不参与压缩触发/摘要链路（3.13.6 声明） | 归属 W6；W5 保持「只动配置层」界定，不重复搬运 | 无 |
| 26 | `agent/src/agent-loop.ts` L148-L170（防御上限三件套：pause_turn 重采样 8 / DSML 泄漏纠正 2 / 软工具强制升级 3，复位 L1790-L1792） | `providerStopRecoveryCore.ts`（8/2 已等价：L30/L33 + 分类/预算/决策 L51-L100）；新增软工具升级上限（=3）纯函数补齐第三上限 | `longTaskGovernorCore.ts` L214 pause_turn 不计空转语义保留；A1 安全配套，与 #20 同批落地 |
| 27 | `agent/src/agent-loop.ts` L1790-L1836（恢复链：工具调用复位 L1790-L1792、pause_turn 重采样 L1793-L1805、DSML 注入纠正 L1806-L1825、轮末 hook willContinue L1827-L1830、deadline 门 L1833-L1836） | `continuationCore.ts` L132-L136 判定链 + `continuationNudgeCore.ts` L15/L77 + `ideChatService.ts` L15148 断点续跑提示；补轮末 hook willContinue 参数外发 | `ideChatService.ts` L22699 现有 willContinue 属 async-work 上下文、非同语义，不混用 |
| 28 | `coding-agent/src/advisor/runtime.ts`（L372 基础 1s；L378-L390 指数退避 + 向下抖动 0.25 + Retry-After 尊重，上限 30s 见 L23-L24） | `compositionBuilder.ts` L161-L162 `llm-retry` 插件 entry 参数核对（退避公式/Retry-After 语义在插件包内，核对或参数化） | MCP 连接级退避（McpClientRuntime / mcpReconnectLadderCore）不在本行范围 |
| 29 | `capability/rule-buckets.ts`（漏斗 L2-L16、bucketRules L44-L85、TTSR 分流 L68-L74：condition/astCondition/question 命中经 replaceRules L64 / addRule L73 注册后跳过 rulebook/always 桶） | 新文件 `src/main/utils/aiRuntime/ide/chat/ttsrManager.ts`（条件匹配运行时）+ `agentMessagePrepCore.ts` 分流面扩展（L613-L625 三桶外补条件通道） | 纯新增（项目无 condition 概念，3.13.10）；依赖 #5 ruleBuckets（W2）分流面定型 |
| 30 | `session/agent-storage.ts` L173-L197（AgentStorageApi：subagent worker 经 settings mirror 的 remote 实现转回主线程存储，永不开第二连接；跨进程 notice 认领 L195-L196）+ `sdk/rust/omp-rpc/tests/wire.rs` L19-L28（subagent_event 独立路由：id + 嵌套 agent_start，判别字段重插） | `agents/subagents/` 存储边界移植（mirror 复用主线程存储 + 事件独立路由）；上下文/token 隔离语义对照移植 | 骨架已有（SubagentRegistry / subagentTurnSetup），存储边界现状待实施时定位（3.13.11） |
| 31 | `coding-agent/src/utils/image-resize.ts`（常量 L43-L65：500KB/1568px/minDimension 200；resizeImage L317-L570：质量阶梯 L477 × 尺寸阶梯 L478、decodeFailed L564 保留原图）+ `utils/image-loading.ts` L30-L38（WebP 占位文本） | aiRuntime 统一图片管线（新 core：resize 双阶梯 + decodeFailed 尽力交付 + 占位语义） | 项目散布实现（imageSanitization L281/imageTokensCore L156/sessionPersistTrimCore L30/ideChatService L15598）收敛接入；归属 W4 组装面 |
| 32 | `tui/src/tools/streaming-output.ts`（L11-L26：3000 行/50KB/512 列/16MiB artifact/head 3MiB；截断 footer L722-L765 `[raw output: artifact://<id>]` + output-meta L176-L178 提示行） | `ideArtifactUrlCore.ts` 参数校准（机制已有，sink 常量核对） | **参数校准行非新增**（3.13.13）；归属 W3 工具面 |
| 33 | `session/session-manager.ts`（JSONL 常量 L138-L148、子代理 `<parent>/<agentId>.jsonl` L386-L397、branchView L563-L578 leaf 重建）+ `agent/src/compaction/branch-summarization.ts`（L40-L49 summary/readFiles/modifiedFiles） | session 分支树 + 子代理会话文件 + 切分支摘要（归属 W6，与 #30 同面） | 现状待实施时定位；切分支摘要不触碰 W5 压缩触发/摘要链路 |
| 34 | `agent/src/agent-loop.ts`（id 修复先于快照 L1589-L1602、重放四步 L3131-L3196、Harmony 重试梯 L1919-L1934）+ `tool-arguments.ts` L22-L50（lenient 保留未知根键、`__parseError` 永不 lenient） | 派发前四步管线 + 参数校验语义（归属 W6，依赖 #20 执行面） | providerStopRecoveryCore/continuationCore 既有恢复预算保留；参数校验语义等价判定 |
| 35 | `agent/src/tokenizer.ts`（native 映射 L27-L43、o200k_base 兜底与三模式 L138-L144：strict/approximate bytes÷4/upperbound）+ `catalog/src/build.ts`（L62-L65/L341-L343）+ `agent/src/output-budget.ts`（L81 fitOutputTokensToContextWindow） | token 计数 core（native 编码 + 三模式 + 目录权威窗口 + 输出预算收敛；归属 W6） | provider usage 仅定价不计数；bytes/4 永不低估语义等价 |
| 36 | `agent/src/types.ts`（ToolTier L1084、policy L1113、审批模式 L1281）+ `coding-agent/src/tools/bash.ts` L197-L244（CRITICAL_BASH_PATTERNS 21 条）+ `coding-agent/src/session/acp-permission-gate.ts`（L47/L79-L85 编辑破坏性意图） | `commandCriticalGuard.ts` 条目对照补差（21 条逐条核对，dd 伪设备排除差异补入）+ tier/policy 分层接入 | **条目对照补差行非新增**（3.13.17）；归属 W3 工具面 |
| 37 | `extensibility/skills.ts` 过滤链：`includeSkills`/`ignoredSkills` glob（include 对最终名、exclude 对 raw 名，L316-L318/L366-L374）+ managed（auto-learn）技能无条件发现且不被禁用高优先级副本遮蔽（L551-L609） | `prompt/skills.ts` 过滤段（#6 范围内定型，独立成行防实现简化） | include/exclude 匹配对象（最终名 vs raw 名）单测；managed 无条件可见单测 | **#6 内环行**；归属 W3 |
| 38 | `mcp/tool-bridge.ts` 工具调用重试判定：`RETRIABLE_PATTERNS`（L58-L85）网络级/stale session 错误 → 重连一次后单次重试（L54 语义注释） | `mcpToolsCore.ts`/`mcpReplayGuardCore.ts` 校准行（既有防护核心上补重试判定语义） | 命中模式重连恰一次；非命中模式不重试；归属 W5 | **校准行非新增**（3.6.4）；归属 W5 |
| 39 | `memories/index.ts` 注入面：summary + learned lessons 共享 `summaryInjectionTokenLimit` 单一预算（L223-L235，4 chars/token 折算，预算耗尽 lessons 先弃）、`readPathTemplate` developer 块渲染（L237-L241）、快照按会话/按 root 双缓存（L186-L190） | 记忆召回链路注入限额校准（作用域/限额配置面同 #17 界定，运行时不替换） | summary 与 lessons 合并块不超预算；空 summary 时 lessons 独占预算；**校准行非新增**（3.9） | 归属 W4 |
| 40 | `capability/index.ts` provider 优先级插序（L177-L179 最高先插）+ 去重 shadow 三态：key/alias 命中标记 `_shadowed`、suppressed 条目仍占 dedupe key 防低优先级填充、equivalence shadow 防同内容重复（L285-L331） | `discoverySources.ts` 之上的 capability 聚合层（#19 与 #6/#15 共同消费的统一去重语义） | 优先级插序单测；suppressed 占 key 单测（与 M5 同语义源）；等价 shadow 单测 | 归属 W2（依赖 #19 目录表） |

> 范围界定：MCP 行（#9-#11、#15）是**语义校准**而非整目录替换——项目 MCP 传输/鉴权/超时防护核心保留（7.3），仅替换其上层的配置发现、命名与注入语义；#15 是「导入制 → 发现制」的链路替换（3.12）。压缩行（#12-#13）与知识库行（#17）只动配置层。插件行（#16）替换管理语义层，市场资产与目录插件数据保留（7.4）。运行时内核行（#20-#30）动轮次循环与缓存运行时：#20 是行为切换（步数门语义变更），#21 是既有冻结器的能力升格，#22 仅参数校准，#23/#24/#29 纯新增，#25 为归属边界声明（不产生代码），#26 在既有恢复预算核上补第三上限，#27 核对既有恢复链并补 willContinue 外发，#28 为插件参数核对，#30 移植 subagent 存储边界（mirror 单连接 + 事件独立路由），#31-#36 为最终批次六项（#32/#36 是校准/补差行，#33/#34/#35 纯新增，#31 收敛散布实现）。#37-#40 为生态加载链路覆盖审计补行：#37 是 #6 的过滤内环（防实现简化独立成行），#38/#39 是校准行，#40 是 capability 统一去重语义行（M5 suppress 占 key 的语义源）。

---

## 五、依赖顺序与替换波次

### 5.1 模块依赖图

```
promptTemplate.ts (#1)
    └── templates/system/*.md (#2)
discoverySources.ts (#19) ──► atImports.ts (#3，被 #4 的展开步骤调用)
    │        │                  │
    │        ▼                  ▼
    │   contextFiles.ts (#4)   ruleBuckets.ts (#5)      skills.ts (#6) ──► templates/skills/*.md (#7)
    │        │                        │                        │
    │        └────────┬───────────────┘────────────────────────┘
    │                 ▼
    │         systemPrompt.ts (#14，组装总入口，消费 #1-#7)
    │                 ▲
    │   promptSettings.ts (#18，注册面：#4/#5/#6/#15 开关统一走此层)
    │
    ├──► pluginRegistry/Manifest/Toggle (#16，依赖 #19 的锚点解析)
    ├──► mcpSourcePolicy (#15，依赖 #19 的多源表) ──► mcpToolsCore/mcpReconnectLadder (#10-#11)
    └──► memoryScopeSettings (#17，独立支线)
compactionSettings.ts (#12) ──► toolResultEviction.ts (#13，平行支线)
运行时内核支线（W6）：#20 工具循环改造（切换点在 ideChatService 轮次循环，依赖 W4 组装面）
    │        #21 StablePrefix 扩展（消费 systemPrompt 产物与 tools 线上形状）
    │        #22 cacheWarmerCore 校准 ／ #23 speculationLead ／ #24 ephemeralTurnBudget（平行纯函数支线）
    │        #26 防御循环边界（依赖 #20——无上限的安全配套，同批落地）／ #27 恢复链 ／ #28 重试退避（平行支线）
    │        #29 TTSR 条件通道（跨波依赖：#5 ruleBuckets 分流面在 W2 定型，W6 落条件匹配 manager）／ #30 subagent 存储边界（平行支线，骨架已有）
    │        #33 分支树与摘要 ／ #34 重放四步管线（依赖 #20）／ #35 token 计数 core（用量面同域）——最终批并入 W6
    │        生态波次侧：#32 截断校准 + #36 权限补差归 W3；#31 统一图片管线归 W4
    │        生态加载链路补行：#40 capability 统一去重 shadow（W2，依赖 #19）／ #37 skills 过滤内环（W3，随 #6）
    │        ／ #39 memories 注入限额（W4，随 #17 配置面）／ #38 MCP 重试判定（W5，随 #10-#11 校准）
```

### 5.2 波次划分

虽为「一次切换」（单分支、单批次提交、无中间态发布），**编码必须按依赖序推进**，避免编译期悬空引用：

| 波次 | 内容 | 说明 |
| --- | --- | --- |
| W1 | #1 promptTemplate + #2 templates + #12 compactionSettings | 纯新增，无项目调用点；单测先行（模板 helper 逐个用例、阈值解析逐个用例） |
| W2 | #19 discoverySources + #3 atImports、#4 contextFiles、#5 ruleBuckets + #18 promptSettings + #40 capability 去重 shadow | 纯函数模块与目录表先行（生态行 #15/#16/#6 共同依赖 #19 的锚点与目录表）；#40 统一去重 shadow 三态在本波落为聚合层纯函数（M5 suppress 与 skills/MCP 遮蔽共享语义源）；ruleBuckets 的 TTSR 适配接口在本波定型（6.2）；promptSettings 注册面先行暴露，供后续波次挂接开关 |
| W3 | #6 skills + #7 skills 模板 + #16 插件生态 + #32 工具结果截断校准 + #36 权限条目对照补差 + #37 skills 过滤内环 | 依赖 W2 的发现/去重形态；frontmatter `inline_body` 兼容在本波落地；pluginRegistry/Manifest/Toggle 按 3.8 语义落地，与 skillLoader 切换共享碰撞/命名空间语义；#32/#36 为生态工具面校准/补差行（3.13.13/3.13.17）；#37 过滤链（include/exclude + managed 无条件可见）随 #6 同文件落地 |
| W4 | #14 systemPrompt 组装 + #8 skill:// 数据源切换 + #17 memoryScopeSettings + #31 统一图片管线 + #39 memories 注入限额校准 + 适配层（6.1/6.3） | **切换点**：ideChatService/agentMessagePrepCore 调用面在本波改接；旧代码在本波末尾删除；#31 收敛散布图片实现（imageSanitization/imageTokensCore/sessionPersistTrimCore）为统一管线（3.13.12）；#39 随 #17 配置面同波校准（summary/lessons 共享预算） |
| W5 | #15 mcpSourcePolicy（含 3.12 R1-R4 修复）+ #10-#11 MCP 校准 + #13 toolResultEviction + #38 MCP 重试判定校准 | 与 W2-W4 无编译依赖，可并行推进，但提交仍并入同一批次；#15 切换后 workspaceDiscovery 导入制链路整组删除；#38 重试判定随 #10 校准同波（与 M7 连接级断路器分层） |
| W6 | #20 工具循环改造 + #21 StablePrefix 运行时扩展 + #22 cacheWarmerCore 校准 + #23 speculationLead + #24 ephemeralTurnBudget + #26 防御循环边界 + #27 恢复链核对 + #28 重试退避核对 + #29 TTSR 条件通道 + #30 subagent 存储边界 + #33 session 分支与摘要 + #34 报错恢复管线 + #35 token 计数（#25 为归属边界声明，无代码） | 运行时内核波次：#20 切换点在 ideChatService 轮次循环（步数门语义变更 + 残留标记），依赖 W4 已切换的组装面；#26 与 #20 **必须同批落地**——无步数上限的安全配套（无上限 ≠ 无限循环，防御上限先行或同批，禁止只落 #20）；#21 复用 W4 既有冻结器升格快照语义；#22 公式已逐字等价仅参数核对（3.13.3）；#23/#24/#29 纯新增平行支线，其中 #29 依赖 W2 的 #5 ruleBuckets 分流面定型（跨波依赖，条件匹配 manager 本波落地）；#30/#33 同面移植（存储边界 + 分支树）；#34 依赖 #20 执行面（重放四步 + 参数校验语义）；#35 与 StablePrefix/cache-warmer 用量面同域；#27/#28 以核对既有实现为主、补缺口为辅（3.13.8/3.13.9）。**与 W5 的边界**：W5 只动压缩阈值配置层（#12-#13，触发/摘要链路不动），#22/#23 只服务 prompt cache 续期与 lead 带宽派生，#33 切分支摘要仅在分支切换时生成，均不改压缩触发/摘要生成（3.13.6），两波无重叠搬运 |

### 5.3 提交纪律

- 全部波次在同一功能分支推进，按波次形成多个 commit，**一次 review、一次合并**（合并前完成第八章全清单）；
- 每个波次的 commit 信息格式：`refactor(aiRuntime): 移植 omp <模块名>（W<n>）`；
- 合并动作 = revert 单元（第九章）；合并后删除分支，不留「旧实现复活」入口。

---

## 六、适配层设计

### 6.1 ideChatService / agentMessagePrepCore 调用面收口

**目标**：外围文件的改动压缩到「换调用」级别，业务流程（消息流、审批、轮次上下文追加）不动。

| 现调用点（精确位置） | 收口后调用 |
| --- | --- |
| `ideChatService.ts` L5178 `prepareAgentUserTurn({...})`（skills/rules/configuredRules 入参来自 skillLoader/buildAgentSystemAppend 链路） | 适配层 `preparePromptInputs(cwd, settingsSnapshot)`：内部完成 loadProjectContextFiles + loadSkills + bucketRules，返回 omp 形状 `{ skills, rulebookRules, alwaysApplyRules, contextFiles }`；ideChatService 只透传给 systemPrompt.ts |
| `ideChatService.ts` L5259-L5344 `turnContextBlocks`（技能全文块 L5264-L5268、git/目录/召回块保留） | 技能触发块改由 `buildSkillPromptMessage`（移植版）产出：`./slug` 前缀命中 → `parseSkillInvocation` + `renderSkillPromptMessage(invocation="user")`；inline_body 技能走同一 user 通道（3.4.6） |
| `agentMessagePrepCore.ts` L749 `prepareAgentUserTurn` | 瘦身为「触发解析 + 轮次易变块」职责：保留 matchSkillPrefix/slash/mentions 解析，规则分桶/索引/预算段全部移除（#5/#6 已承接），返回类型收缩 |
| `ideChatService.ts` L19444-L19451 `appendTurnContextToLastUser` | 不变（轮次上下文追加机制保留）；仅块来源改接移植版 |
| `ideChatService.ts` L19690-L19692 system append | 改接 `buildSystemPrompt(...).systemPrompt[]`（omp 的块数组语义：providers 保留分块） |

**接口形状（omp 等价）**：

```ts
// src/main/utils/aiRuntime/prompt/systemPrompt.ts 导出面
export interface BuildSystemPromptOptions { /* omp L525-L649 的项目裁剪子集 */ }
export interface BuildSystemPromptResult {
  systemPrompt: string[];            // 分块，保持 omp 语义
  sources?: PromptSource[];          // tracked 渲染来源
}
export declare function buildSystemPrompt(options: BuildSystemPromptOptions): Promise<BuildSystemPromptResult>;
export declare function composeAppendPrompt(appendParts: readonly string[], appendSystemPrompt?: string): string | undefined;
```

### 6.2 TTSR 适配

omp 六桶的第 4 桶依赖 `TtsrManager`（条件规则运行时匹配）。本项目无对应运行时，适配层提供**空管理器**：

```ts
// ruleBuckets.ts 内适配
// 行为：addRule 恒返回 false（不注册），replaceRules 恒返回空集
// 效果：TTSR 桶恒空，condition/question 规则按 omp 原序落入 alwaysApply/rulebook 桶
```

这样 `bucketRules` 六桶结构 1:1 保留，TTSR 作为后续能力预留位；`condition`/`astCondition`/`question` 字段在 Rule 类型上保留（读 omp `capability/rule.ts`）但当前不产生运行时行为。**此为唯一一处 omp 语义的显式退化**，在映射表 #5 与回归清单（8.1）中登记。

### 6.3 skill:// 协议接入点

- 数据源：移植版 `skills.ts` 在 `loadSkills` 完成后调用 `setProcessSkills(...)`（`ideSkillUrlCore.ts` L63），替换旧 skillLoader 结果源；`Skill` → `UrlSkillMeta` 字段映射：`filePath`/`baseDir`/`name` 直映，`containRoot` 仅插件场景保留；
- MCP 资源兜底：`setSkillMcpReader`（L84）接线不变，未知名 5s 兜底语义保留（3.5）；
- 渲染通道：`./slug` 触发时正文经 `buildSkillPromptMessage` 读取（不再经 read 工具绕行），`skill://<name>/<path>` 仍走 read 工具 + ideSkillUrlCore（模型按需读取技能目录资源，与 omp 一致）；
- stale 技能重发现链路（omp `rediscoverSkills` L670-L765）首版不移植：本项目无插件安装升级，文件删除时按 omp `UnknownSkillError` 语义报错即可。

### 6.4 omp 运行时依赖 → 项目等价物

| omp 依赖 | 项目等价 | 说明 |
| --- | --- | --- |
| `Bun.file(...).text()` | `node:fs/promises` readFile | atImports/skills/systemPrompt 全部文件读取 |
| `Bun.Glob` | 项目已有 glob 能力或新增 `fast-glob` 式工具 | includeSkills/ignoredSkills/manualSkills 匹配 |
| `Bun.deepEquals` | 自实现 `deepEquals`（纯函数，进 prompt/utils） | resolveCollision frontmatter 比对 |
| `Bun.hash(...).toString(36)` | 自实现确定性字符串哈希（如 FNV-1a base36，8 位） | MCP 工具名 64-cap 后缀；跨进程稳定是硬要求 |
| `@oh-my-pi/pi-ai` `renderToolInventory`/`normalizeSchemaForMCP` | 随 #1/#10 移植等价实现（工具清单渲染可用项目现有工具描述源） | schema 规整函数体按 omp 蓝本重写 |
| `@oh-my-pi/pi-utils` `prompt`（渲染引擎） | `promptTemplate.ts`（#1） | 决策：引入 `handlebars` npm 包实现 if/each/unless + 自实现 `#has`/`#when`/`#ifAny`/`#list`/`(includes)` 块 helper 与 `renderTracked` 范围追踪（handlebars 不支持自定义块级作用域追踪，需在 helper 内自记录 range）；备选纯自研递归解析器（omp prompt.ts 即此形态）。**实施时先读 omp `utils/src/prompt.ts` 全文再定**，二选一，不在实施中变更 |
| `TtsrManager` | 空管理器（6.2） | 唯一显式退化 |
| `getProjectDir`/`getAgentDir` | 项目 cwd 注入（ideChatService 会话根） | 无全局 agent dir 概念，配置根走项目设置快照 |

### 6.5 MCP 注入链收口

- server `instructions` 收集：`McpService.ts`（`src/main/utils/aiRuntime/mcp/`）连接成功后按 server 聚合 instructions，经 `composeAppendPrompt` 进 system prompt 尾块；`instructions !== false` 才注入（3.6.5）；
- 工具注册：`BuiltinMcpRegistry.createSessionInstance`（`mcp/builtins/registry.ts` L158）保留；`agentMcpServers.ts` 的名字归一（`BUILTIN_NAME_TO_ID` L28-L46）由 #9 的 mcpSourcePolicy 校准吸收。

### 6.6 插件生态适配（市场 + 目录双形态）

**目标**：omp 插件管理语义（manifest/lockfile/双根/覆盖/开关）1:1 落地，同时保留项目已有的市场资产与目录插件形态。

1. **形态归一**：项目现有两类插件来源——市场插件（`ide/plugins/pluginCore.ts` 注册）与目录插件（`pluginContribution.ts` 扫描）——统一收敛到 `pluginRegistry.ts` 的 `InstalledPlugin` 视图：目录插件视为「无 lockfile 状态的已启用条目」，市场插件携带 lockfile 状态（enabled/enabledFeatures/settings）；
2. **市场链路保留**：市场下载、缓存、版本清单逻辑保留（`pluginMarketplaceCore.ts` 等），但其**启停/feature/设置语义**改由 pluginToggle/pluginManifest 承接（与 3.8.3-6 分流口径一致：市场条目走注册表写入，npm/本地条目走直接开关）；
3. **贡献面统一**：插件贡献的 skills/commands/rules/prompts/MCP 一律经 `discoverySources.ts`（#19）以 extension root 形态汇入 capability 发现（与 3.8.4 一致），优先级低于项目 `.omp/` 等原生目录——目录插件的扫描结果不再绕过发现器直连装配；
4. **项目覆盖**：`.omp/plugin-overrides.json` 语义落地（disabled/features/settings 三键），实现「本项目临时禁用某插件不改全局」；
5. **写入安全**：lockfile 写入采用 0600 + 原子 rename（与 3.8.1-4 一致），secret 值不进日志（AGENTS.md 敏感信息规则）。

### 6.7 知识库适配（作用域派生 + 限额配置面）

按 3.9 界定只移植配置语义：

1. `memoryScopeSettings.ts` 提供 `projectBankSegment(projectRoot)` 等价纯函数（basename + 稳定 hash 后缀，64 字符截断）——项目记忆库目录派生不再依赖易变输入（git root）；
2. 召回注入统一走 `injectionTokenLimit`（`token*4` chars 截断）与 `recallLimit` 配置项，项目记忆召回链路（`workspace-memory` builtin）消费该配置面；
3. 会话知识导出（session file → 记忆沉淀）保留项目现有流水线，仅阈值/限额改源 #17。

### 6.8 设置 hub 适配（注册面 + 设置 UI）

1. `promptSettings.ts` 以 register/combine 模式暴露提示词生态开关：`contextFiles.extra`（含 BUILTIN_CONTEXT_FILE_NAMES 冲突校验）、技能 provider user/project 开关、规则桶开关、MCP source 开关（#15 消费）；
2. 每项携带 `ui` 元数据（tab/group/label/description），渲染层设置页（`src/renderer/src/` 设置模块）读取元数据生成表单，不再散落硬编码文案；
3. 值变更经 `combine` 聚合后触发 system-prompt/技能索引重建（与 3.1 的 cfgSystemPromptInputs 重建语义一致）。

---

## 七、保留清单

### 7.1 `src/skills/` 技能资产（不动）

现状 8 个技能（均已核实存在 SKILL.md）：`dynamic-ui`、`agent-behavior`、`wps-office-automation-skill`、`share-folder`、`dlna`、`desktop-wallpaper`、`cron-info`、`computer-info`。

- `dynamic-ui/SKILL.md` 携带 `inline_body: true` 与动效基线（scenes/tokens/templates 子资源）——**资产文件零改动**；
- 兼容点：移植版 `skills.ts` frontmatter 解析在 omp 字段（name/description/hide/disableModelInvocation/allowed-tools）之外**附加解析 `inline_body`**（值 'true' → inlineBody）；`inlineBody === true` 的技能触发时走 user-invocation 全文通道（正文随本轮 user 消息注入，不进 system 恒定前缀——保留现项目 L5264-L5268 已验证的计费/压缩老化优势），目录子资源仍经 `skill://<name>/<path>` 读取；
- 加载目录形态保留：`~/.openclaw/skills/`（用户）与项目内置目录的双源合并、SQLite/UI 偏好覆盖 openclaw.json 偏好的优先级链（现 skillLoader L118-L268 语义）——在移植版 `loadSkills` 的 provider 配置面中重实现，`source` 标签映射为 omp provider:level 形态（如 `openclaw:user` / `bundled:project`）。

### 7.2 注释与规范

- 全部新代码中文注释、注释在代码前一行、函数/变量均有注释、代码块后空行（AGENTS.md「代码组织」）；
- 注释只描述本仓库行为；禁止出现任何外部仓库名与溯源措辞（`pnpm run rules:check` 机械拦截，含「基准/沿用/对齐」等提示词——本文档同样遵守，指代蓝本一律直写 omp 名称）；
- 单文件 ≤ 250 行、禁 `any`、静态 import、函数入参 > 3 改对象；
- main 层新模块强制 jest 单测（AGENTS.md「项目测试」），TDD 顺序：红 → 绿 → 重构。

### 7.3 项目 MCP/上下文运行时核心（不动）

- `mcp/mcpTimeoutCore.ts`、`mcp/mcpReplayGuardCore.ts`、`mcp/mcpAuthRetryCore.ts`、`mcp/mcpAuthGovernanceCore.ts`、`mcp/mcpProgressThrottleCore.ts`、`mcp/mcpResultSanitizer.ts`、`mcp/mcpProtocolHandler.ts`、`mcp/transport/`；
- `ide/chat/ideUrlRouterCore.ts`、`ideUrlRouterTypes.ts`、`ideUrlPromptDocs.ts`、`ideRuleUrlCore.ts`、`ideCfgUrlCore.ts`、`ideSecurityUrlCore.ts`、`ideOutUrlCore.ts`、`ideSkillUrlCore.ts`（协议层已 omp 化）；
- `ide/chat/chatContextCore.ts` 压缩触发/摘要链路（仅阈值常量改源）；
- `markdownFrontmatterCore.ts`（frontmatter 解析原语，被移植版复用）。

### 7.4 插件市场的目录扫描回退机制（保留）

`src/main/utils/aiRuntime/ide/plugins/pluginContribution.ts` 的贡献收集存在「显式声明 → 约定目录回退」双层机制（L254-L264 `resolveContributionPaths`：manifest 显式路径优先，缺失时回退约定目录；agents L266-L290 与技能收集均保留「目录自身 + 一级子目录」双形态扫描；命令收集 L355-L364 递归 `.md/.mdc`；扫描失败降级为空集合不抛错）。**替换后该回退机制必须保留**：市场插件/手工目录插件若无显式 manifest 声明，仍按约定目录被扫描收集；其结果改经 #19 discoverySources 汇入发现器（6.6-3），但扫描容错语义（单目录失败不拖垮整体）1:1 保留。

---

## 八、回归验收清单

### 8.1 单测迁移/新增（jest，main 层）

| 用例组 | 断言要点 | 对应蓝本测试 |
| --- | --- | --- |
| `promptTemplate.test.ts`（新增） | if/unless/ifAny/each/has/when/list/includes 逐 helper；renderTracked 来源 range 正确性；closeCodeFence 补围栏 | omp `packages/utils` 测试面 |
| `atImports.test.ts`（新增） | 行首/空白边界 @、围栏与行内代码不展开、尾标点剥离、深度 5/预算 256 封顶、循环链断路 | omp `discovery/at-imports.ts` 语义 |
| `contextFiles.test.ts`（新增） | user 唯一份、project 每深度一份、additive 旁挂、段落包含去重（连续子序列）、depth 排序 | omp `test/system-prompt-dedup.test.ts` 形态 |
| `ruleBuckets.test.ts`（新增） | 六桶优先级逐条；disabled 先于一切；TTSR 空管理器退化（condition 规则落入后续桶） | omp `capability/rule-buckets.ts` L44-L85 |
| `skills.test.ts`（迁移 + 新增） | 碰撞四象限（identical 合并 / authored 胜 installed / custom 胜 provider / 命名空间 + ~N）；hide/manualSkills/includeSkills；include 匹配最终名 / exclude 匹配 raw 名（#37）；managed 技能不被禁用高优先级副本遮蔽且 authored 同名仍胜（#37）；**inline_body 技能触发走 user 通道**（迁移现 `messagePrepCore.test.ts` L148-L205、L568-L569 相关断言到新接口） | omp `resolveCollision` L155-L214、过滤链 L316-L374、managed L551-L609 |
| `systemPrompt.test.ts`（新增） | 5s deadline fallback；SYSTEM.md/SYSTEM_TEMPLATE.md 优先级；技能过滤（无 skill reader → 无 skills 段）；尾块分块；composeAppendPrompt 分区 | omp `buildSystemPrompt` |
| `mcpToolsCore.test.ts`（扩展） | 64-cap + 8 位 hash 稳定性；`mcp__server__tool` 双下划线候选恢复；outbound 三步清洗（intent 剥除/空占位/URL 换路径）；RETRIABLE 判定（命中重连恰一次 / 非命中不重试，#38） | omp tool-bridge L54-L85、L200-L207、L516-L645 |
| `compactionSettings.test.ts`（新增） | fixed/percent/tokens 三形态解析；模型最长 key 匹配；阈值生效优先级 | omp `config/compaction-threshold.ts` |
| `toolResultEviction.test.ts`（新增） | 白名单/保护尾/margin 最优切点/stub 通知 | omp advisor 模块 |
| `pluginRegistry.test.ts`（新增） | 双根枚举 + project 遮蔽 user；lockfile 缺字段回退；`.omp/plugin-overrides.json` disabled/features/settings 三键；不可读包 warn 跳过；市场注册表生命周期（碰撞拒绝/漂移拒更/移除清缓存，P14） | omp loader.ts L69-L285、manager.ts L139-L248 |
| `pluginManifest.test.ts`（新增） | omp/pi 双字段解析；feature 默认集（null → default:true）；tools/hooks/commands direct index 限制；extensions 目录展开三级 | omp loader.ts L194-L407 |
| `mcpSourcePolicy.test.ts`（新增） | 五源发现（mcp/vscode/claude/cursor/opencode）；suppress 名单化；同名冲突保留 key；未信任 stdio 产生 warning 不静默 | omp mcp/config.ts L103-L183 |
| `memoryScopeSettings.test.ts`（新增） | bank id 稳定派生（同 root 同 id）；64 字符截断加 hash；injectionTokenLimit token*4 截断；summary+lessons 共享预算（summary 耗尽 lessons 先弃，#39）；legacy bank 救援钩子（仅召回、上限 64、损坏跳过，K7） | omp mnemopi/config.ts L221-L310、memories/index.ts L186-L241 |
| `promptSettings.test.ts`（新增） | contextFiles.extra 拒绝内建名与路径分隔符；register/combine 聚合；ui 元数据完整 | omp context-settings.ts L26-L69 |
| `discoverySources.test.ts`（新增） | SOURCE_PATHS 目录表逐项；锚点解析；provider 优先级插序；capability shadow 三态（key/alias `_shadowed`、suppressed 占 key、等价 shadow，#40） | omp discovery/helpers.ts L43-L135、capability/index.ts L177-L331 |

现有需同步收缩的测试：`messagePrepCore.test.ts`（技能/规则段断言迁移）、`systemPromptGovernanceCore.test.ts`（`read skill://<slug>` 头指令断言改为 omp 模板语义断言）。

### 8.2 静态检查

- `pnpm run typecheck` 全绿（无新增 any）；
- `pnpm run lint` 对全部新建/修改文件无报错；
- `pnpm run rules:check` 通过（注释溯源零命中）。

### 8.3 旧实现零残留 grep 清单（2.2 判据 1 的机器可执行形态）

```bash
rg -n "loadOpenClawSkills|buildSkillsPromptFragment|getEnabledSkills|expandRuleImportsForRules" src/   # 期望零命中
rg -n "inline_body" src/ --glob '!src/skills/**' --glob '!**/prompt/skills.ts'                          # 期望零命中
rg -n "from.*skillLoader|BUILTIN_NAME_TO_ID" src/                                                        # 期望零命中
```

### 8.4 实机 CDP 验证点（`pnpm start:debug` / `pnpm start:debug:ide`，SOP 见 docs/agent-debug.md）

1. **技能触发全文注入**：会话输入 `./dynamic-ui` → 抓取本轮 user 消息，确认 `[IMPORTANT: User invoked the "dynamic-ui" skill; ...]` 全文块存在且 system prompt 不含正文；技能目录提示 `skill://dynamic-ui/<path>` 可经 read 取回 scenes 资源；
2. **规则索引化行为不回归**：配置一条 `alwaysApply: true` 规则 + 一条带 globs 规则 → 前者全文进 `<generic-rules>`，后者 @ 路径命中注入 / 未命中进索引；被 always 文件包含的重复规则被段落去重剔除；
3. **MCP 工具可用**：配置一个 stdio MCP server → 工具以 `mcp__<server>_<tool>` 注册（超长名验证 hash 后缀）；server instructions 出现在 system prompt 尾块且与用户 append 分区；断开进程后重连阶梯生效（观察 500ms/1s/2s/4s）；
4. **长会话压缩触发**：注入超长上下文直至阈值 → 确认触发压缩、恢复带语义（残余 ≤ 阈值×0.8）与 `[Stale result elided]` 驱逐通知；
5. **SYSTEM.md 覆盖**：项目根放 `SYSTEM.md` → system prompt 被整体替换；删除后回落捆绑模板；
6. **UI 完整性**：技能管理页与 MCP 设置页（渲染层消费面）无空白区块、无重复卡片（AGENTS.md 质量检查条款）；
7. **插件启停生效**：安装/禁用/启用一个插件 → 其贡献的技能/命令/MCP 随启停出现/消失，重启会话后状态持久（lockfile）；
8. **设置项生效**：修改 promptSettings 注册的开关（如 contextFiles.extra、MCP source 开关）→ 会话重建后新值生效（经 combine 聚合路径）。

### 8.5 工作区自带 MCP 加载修复验收（3.12 的必须修复项）

| # | 验收项 | 判定标准 |
| --- | --- | --- |
| 1 | 工作区 `.mcp.json` 直连发现 | 工作区根放置含 stdio server 的 `.mcp.json` → 重启会话即被 mcpSourcePolicy 发现并出现在可用工具清单，无需「导入」动作 |
| 2 | 未信任 stdio 不再静默跳过 | `agentMcpServers.ts` 等价装配段对未信任 server 产生 warning 并出现在发现结果/设置页「待确认」区，用户确认后本轮即可用 |
| 3 | 同名冲突可见 | 工作区 server 与既有配置同名 → 发现结果中保留 key 并标注冲突来源，不再是「工作区条目无声消失」 |
| 4 | 信任闭环 | 「待确认」server 经一次确认（信任按钮/allow 名单）→ 后续会话自动连接（isTrusted 持久化） |
| 5 | 导入制残留清零 | `rg -n "workspaceDiscovery|mergeDiscoveredMcpServers" src/main/utils/aiRuntime` 期望零命中（链路被 #15 替换） |
| 6 | 多源覆盖 | `.vscode/mcp.json`、`.claude/mcp.json` 各放一 server → 均被发现；scope 开关关闭对应源后条目剔除（suppress 语义） |

---

## 九、风险与回滚

### 9.1 回滚方案

- 单次切换的失败回滚 = **revert 整个批次提交**（5.3 的合并单元）。因旧实现与调用点在同一批次内删除，revert 后项目回到完全等价的替换前状态；
- 合并前发现失败：直接废弃功能分支，main 不受影响；
- 合并后发现行为回归：先 revert 再定位，不在 main 上做双轨并存式热修（违反 2.1.4）。

### 9.2 主要风险

| # | 风险 | 影响 | 缓解 |
| --- | --- | --- | --- |
| 1 | **模板引擎引入**：handlebars 无法原生表达 omp 的 `#has`/`#when`/tracked range，helper 实现偏差导致模板段错渲染 | system prompt 结构性错乱，且不易从最终文本察觉 | W1 用 omp `utils/src/prompt.ts` 全文作为蓝本重写引擎而非拼装 handlebars；promptTemplate 单测逐 helper 断言（8.1 第一行）；上线前 8.4-2/5 实机比对 |
| 2 | **MCP 语义差异**：命名 hash 与 omp 不同会导致用户已配置的审批/开关 key 错位；suppress 语义理解偏差导致 server 意外释放连接 | 工具调用失败或权限漂移 | hash 实现确定性单测（同输入跨进程同输出）；mcpSourcePolicy 校准单独 commit 便于定点 revert；保留 `canonicalMCPToolNameCandidates` 归一化恢复 |
| 3 | **压缩丢信息**：阈值配置层替换 + 新增 tool-result 驱逐，可能驱逐掉不可重取的上下文 | 长会话信息丢失 | 驱逐白名单严格按 omp（read/grep/glob 可重取类）；`MIN_PRUNE_TOKENS` 下限保留；8.4-4 实机验证后再开放默认开启，首版可由设置项门控驱逐开关（omp `prunedAt` 幂等语义保留） |
| 4 | **TTSR 退化**：六桶结构保留但 TTSR 桶空置，condition 规则行为与 omp 不完全一致 | 条件规则恒注入/索引化（比 omp 更保守） | 6.2 显式登记退化；类型字段保留，后续接 TTSR 运行时零结构改动 |
| 5 | **一次性切换的验证盲区**：旧代码同批删除，若 8.3 grep 清单遗漏隐蔽引用，typecheck 可拦截但运行时动态引用（字符串路径）可能漏 | 运行时 undefined 调用 | 8.3 清单覆盖字符串形式（`from.*skillLoader`）；8.4 全实机链路走查 |
| 6 | **技能资产兼容**：`inline_body` 与 omp `hide` 双字段语义混淆 | dynamic-ui 触发通道错乱（正文进 system 恒定前缀，计费回退） | 3.4.6 明确两字段正交；8.1 skills 组专设 inline_body 断言；8.4-1 实机确认注入通道 |
| 7 | **单文件 250 行约束与模块体量冲突**：systemPrompt.ts（omp 1200 行）等重写文件超限 | 违反项目代码组织规范 | 按职责拆分：组装入口 / deadline 调度 / 工具元数据投影 / dedupe 家族各自成文件，导出面（6.1）不变 |

### 9.3 决策记录（实施前需复核）

1. 模板引擎路线（自研递归解析 vs handlebars + 自定义 helper）在 W1 开工前按 6.4 定稿；
2. tool-result 驱逐首版是否默认开启（风险 3）——建议默认开启 + 设置项可关，与 omp 默认行为一致；
3. `agentMcpServers.ts` 的 BuiltinMcpRegistry 会话实例机制保留到何种程度（#9 范围）——实施时以 `DshRuntimeConnection.ts` / `DshMcpToolBridge.ts` 实际消费面复核。

---

## 十、版本兼容策略（多版本格式兼容，逐面写清）

> 原则：omp 对旧 manifest / 旧配置的每个兼容点都必须在移植版中有对应实现；项目侧已有的兼容机制（如 7.4 目录扫描回退）原样保留。以下逐面列出 omp 行为与项目落点。

### 10.1 插件 manifest 多版本兼容

| omp 兼容点 | 出处 | 项目落点（等价判据） |
| --- | --- | --- |
| `package.json` 的 `omp` 字段缺失时回退读 `pi` 字段（两字段同形） | loader.ts L194 `pluginPkg.omp \|\| pluginPkg.pi` | `pluginManifest.ts` 同序回退；单测：仅 `pi` 字段的包可装载（pluginManifest.test.ts） |
| lockfile 缺字段回退空表（旧版本 lockfile 无 `settings`/`plugins` 键） | runtime-config.ts L7-L12 `normalizePluginRuntimeConfig` | `pluginRegistry.ts` 读取入口统一 normalize；单测：仅 `{}` 的 lockfile 不抛错 |
| lockfile-only 条目双形态：无 package.json 的 link-only 布局保留；有 package.json 时须为 symlink 否则 warn「stale」 | loader.ts L165-L175 | 同语义移植 + warn 文案含条目名（可定位）；单测两分支 |
| `.omp/` 与 `.pi/` 双目录轮询（旧项目布局用 `.pi/`） | loader.ts L69-L86 | `pluginRegistry.ts` 读 overrides 时两目录都尝试，损坏文件 warn + 按缺失降级 |
| 安装时旧 `pi` 命名包的运行时说明符 shim | extensibility/plugins/legacy-pi-compat.ts L30 `installLegacyPiSpecifierShim` | 项目无 pi 历史，此 shim 不移植；登记为「omp 专属历史兼容，跳过」防实施时误扩 |
| 升级 preserveState（enabled/features 跨版本保留）、rename 迁移状态 | manager.ts L460-L471、L490-L523 | 项目市场升级链路接入同语义：升级前快照状态、升级后回写一次 |
| `classifyVersionChange` 非 semver tag 不同 → upgrade | manager.ts L95-L103 | 项目版本比较处与 omp 一致：semver 用 order 比较，非 semver 不同按 upgrade |

### 10.2 技能/规则/MCP 配置多版本兼容

| omp 兼容点 | 出处 | 项目落点 |
| --- | --- | --- |
| 技能 frontmatter 未知字段容忍（解析器只挑已知键，多余键不报错） | extensibility/skills.ts frontmatter 段 | 移植版解析器同策略；`inline_body` 作为项目附加键并存（3.4.6） |
| 技能目录多 provider 并存（.claude/.codex/.agents/... 旧布局） | discovery/helpers.ts SOURCE_PATHS L43-L98 | `discoverySources.ts` 全量收编目录表；项目旧布局（`~/.openclaw/skills`）作为 provider 目录继续收录（7.1） |
| MCP 用户配置 `disabledServers`/`enabledServers` 名单兼容（新旧名单键并存） | mcp/config.ts L128-L129 | `mcpSourcePolicy.ts` 同名单键语义；项目旧 `McpServerStore` 落库的 enabled/disabled 值迁移读入 |
| claude/codex 第三方格式兼容（`.claude/mcp.json`、codex config 承载） | discovery/claude.ts、discovery/codex.ts | 五源发现已含 `.claude/mcp.json`（3.12.1 候选表）；codex 格式由 mcpSourcePolicy 的承载结构兼容层解析（mcpServers/servers/mcp.servers 三承载，workspaceDiscoveryCore.ts L79-L94 已验证的解析语义并入） |
| mnemopi 历史 bank 救援（bank id 派生规则变更后旧库仍可召回） | mnemopi/config.ts L237-L263 `extendRecallWithLegacyBanks` | `memoryScopeSettings.ts` 提供 legacy bank 扫描钩子（上限 64、损坏库跳过）；项目记忆目录若存在旧派生 id 库则召回时并入 |
| 会话文件跨版本读取（JSONL rollout 字段演进） | memories/index.ts stage1 抽取容忍缺字段 | 项目会话导出链路保持字段可选解析（现有实现已容忍，不改） |

### 10.3 兼容性验收

- 8.1 新增用例组各自包含「旧格式输入」用例（仅 pi 字段 manifest / 空 lockfile / 旧名单键 / 非 semver 版本）；
- 第十一章 11.3-C5/C6 用例覆盖「旧格式插件与旧名单配置在替换后可用」。

---

## 十一、完整实机测试（CDP 实机验证 SOP + 逐功能用例表）

### 11.1 启动 SOP（绕过 electronmon 直启）

1. **构建前提**：替换波次全部完成后，在功能分支执行 `pnpm run typecheck && pnpm run lint` 通过再启动实机验证；
2. **直启命令**：`pnpm start:debug:ide`——ide yuna 调试模式，**进程直启不经 electronmon 文件监听**（避免验证期间热重载污染取证），独立 CDP 端口 9223 / Inspector 9230；通用主窗口调试用 `pnpm start:debug`（CDP 9222）。启动前 `pnpm start:debug` 的 SOP（ready.json 就绪探测）见 `docs/agent-debug.md`；
3. **CDP 驱动**：`scripts/cdp-driver.mjs`（默认 `--port 9222`，ide 会话传 `--port 9223`）。子命令：`list`（枚举 targets）→ `snapshot`（a11y 树取证）→ `screenshot`（视口截图）→ `click`/`fill`（交互）→ `eval`（页面内执行 JS 读取状态）→ `wait`（等待选择器）；
4. **证据目录**：全部截图/snapshot 落 `docs/plans/evidence/omp-port/<用例号>/`，命名 `<用例号>-<步骤>.png`；
5. **退出纪律**：每条用例结束 Ctrl+C 结束调试进程确认退出（AGENTS.md 运行指令可退出要求），不留挂起进程。

### 11.2 通用判定标准（每条用例复用）

- **P0（必须全过）**：主流程无报错、无空白区块、无重复卡片/字段/消息；断言的注入文本在 CDP 抓取的消息体中逐字存在；
- **取证要求**：每条用例至少 1 张 `snapshot`（结构证据）+ 1 张 `screenshot`（视觉证据）+ eval 输出粘贴进用例记录；涉及时序（重连阶梯/压缩）需多张过程截图；
- **失败处理**：任一 P0 失败 → 记录用例号 + 截图 → 加载 systematic-debugging 定位 → 修复后全量重跑该用例组（不允许只重跑失败步）。

### 11.3 逐功能测试用例表（每个生态功能至少一条）

| 用例号 | 功能 | 前置操作 | 步骤（cdp-driver） | 判定标准（P0） |
| --- | --- | --- | --- | --- |
| C1 | 技能触发全文注入 | 启动 ide（9223），会话窗口就绪 | eval 注入用户消息 `./dynamic-ui` → wait 回复完成 → eval 抓取本轮 user 消息原文与 system prompt | user 消息含 `[IMPORTANT: User invoked the "dynamic-ui" skill; ...]` 全文块；system prompt 无技能正文；`skill://dynamic-ui/<path>` read 返回资源内容；截图技能触发前后对比 |
| C2 | 技能索引与碰撞命名空间 | 在工作区 `.omp/skills/` 放一个与内置 `dynamic-ui` 同名但内容不同的技能 | 重启会话 → eval 抓取 `<skills>` 索引段 | 索引出现命名空间条目（`plugin:slug` 或 `~N` 后缀形态之一，与 omp resolveCollision 输出一致）；内置条目不受污染；snapshot 显示两条独立条目 |
| C3 | 插件安装/启用/禁用 | 准备一个含 `omp` 字段 manifest 的本地插件目录（贡献 1 个技能 + 1 个命令） | 设置页 → 插件管理 → eval 走注册接口安装 → snapshot 确认条目出现 → 点击禁用 → 重启会话 → 验证贡献物消失 → 重新启用验证恢复 | 启停即时生效（本会话工具清单增减）；重启后状态持久（lockfile 落盘，eval 读 lockfile 文件确认）；两状态各截图 |
| C4 | 工作区自带 MCP 全链路（3.12 修复验收） | 工作区根放置含 stdio server（本地可执行，如 `npx @modelcontextprotocol/server-filesystem` 等价本地脚本）的 `.mcp.json` | 重启会话 → eval 抓取发现结果与待确认区 → 确认信任 → eval 列工具 → 触发一次 `mcp__<server>_<tool>` 调用 → snapshot 工具结果 | 无需手动导入即出现在发现结果；信任确认前有 warning 不静默；确认后本轮工具可调用且结果渲染正常；8.5-1~4 全过 |
| C5 | 旧格式插件/配置兼容 | 用仅 `pi` 字段的 manifest + 旧名单键（disabledServers）配置 | 重复 C3 安装流程 + C4 连接流程 | 均正常装载/连接；10.1/10.2 对应兼容点逐条成立；截图记录 |
| C6 | 知识库读写（记忆沉淀/召回） | 开启记忆自动留存 | 会话中让模型记录一条项目事实 → 结束会话 → 新会话提问相关主题 → eval 抓取召回注入块 | 新会话 system/user 通道出现召回条目；bank 目录按项目派生（eval 读记忆目录确认 per-project 命名）；注入长度 ≤ injectionTokenLimit；两阶段截图 |
| C7 | 设置项生效 | 打开设置页 promptSettings 组 | eval 修改 `contextFiles.extra` 加入合法名 → 新会话验证该文件被装载 → 改为内建名 `agents.md` → 验证校验拒绝提示出现 → 关闭某 MCP source 开关 → 验证该源条目消失 | 合法名生效（该文件内容出现在上下文）；内建名被校验拦截（ui 提示，截图）；source 开关即时剔除条目；设置页无重复表单项 |
| C8 | 规则索引化与预算释放（1.5 环境验收） | 配置 10 条规则（混合 always/globs） | eval 抓取 system prompt 全文 → 统计恒注入字节数 | always 规则全文在 `<generic-rules>`；非命中规则仅索引行；总恒注入字节低于替换前同配置基线（记录前后对比数字）；截图对比 |
| C9 | 插件贡献面经发现器（6.6-3） | C3 的插件贡献技能 | 在工作区 `.omp/skills/` 放与插件技能同名的原生技能 → 抓取技能清单 | 原生 `.omp/` 条目胜出（provider 优先级 native > 插件贡献）；插件条目进索引但被去重标注；snapshot 证据 |
| C10 | UI 完整性巡检 | 打开技能管理页、插件管理页、MCP 设置页、设置页 promptSettings 组 | 各页 `snapshot` + `screenshot` | 无空白区块、无重复标题/卡片/字段/消息；明暗两主题各一轮截图（AGENTS.md yuna 主题条款） |
| C11 | 长任务 60+ 步一次跑完（运行时内核 #20） | 设置域 maxToolRounds 保持默认 50（验证步数门已移除） | 构造需 60+ 工具步的单轮任务（如逐个读取 60+ 个文件并汇总）→ 单轮发送 → 等待轮次终态 → eval 抓取轮内步数计数与终态消息 | 轮内步数 ≥60 无「步数预算用尽」截断提示、无中途停顿等续跑，一次跑到终态；snapshot 记录步数计数与完成消息 |
| C12 | 连续多轮 prompt cache 命中（运行时内核 #21/#22） | 同一会话连续 3+ 轮对话，轮间无人设/工具/规则变更 | 每轮结束后 eval 读取该轮响应 usage 字段（`cache_read_input_tokens` / cacheRead） | 第 2 轮起 `cache_read_input_tokens` 显著增长且接近上一轮 input 总量（前缀命中）；辅证：未命中轮 input 全价 vs 命中轮 0.1x 的成本对比；eval 输出逐轮贴入用例记录 |
| C13 | 截断残留不重放（运行时内核 #20） | 构造 length 截断场景（输出上限调至极小，使尾部 tool_use 参数被截断） | 触发截断轮 → eval 抓取该轮消息数组尾部与下一轮工具调用计数 | 残留 toolCall 后仅跟占位结果（length/aborted/skipped 标记），无真实执行；下一轮重放时该调用不被执行（副作用计数不增加），模型带占位结果继续 |
| C14 | 重试退避与对话恢复（运行时内核 #28） | 本地代理/mock provider 连续注入 429/500 后放行 200 | 触发对话 → eval 抓取每次重试的时间戳序列与最终响应 | 重试间隔符合指数退避（1s→2s→4s… 带 0.25 向下抖动）或遵循 provider Retry-After（取 max 封顶 30s）；错误期间用户可见重试中状态；最终对话正常恢复且上下文无丢失 |
| C15 | 大图压缩与损坏图不静默丢（运行时内核 #31） | 准备 3 张图：>5MB 原图、普通大图、损坏文件（截断的 jpg 字节流） | 逐张作为附件发送 → eval 抓取该轮出站消息体：图片附件的 base64 字节数与占位文本 | 普通大图压至 ≤500KB 且最小边 ≥200px（质量×尺寸双阶梯收敛）；损坏图不被静默丢弃——要么原样保留要么显式占位文本出现在消息中；snapshot 记录三种形态 |

### 11.4 通过门槛

- C1-C15 全部 P0 通过且证据齐全；
- C4（工作区 MCP）、C8（预算释放）与 C11-C15（运行时内核：长任务一次跑完 / cache 命中 / 截断残留 / 重试恢复 / 图片管线）为**最高优先级**——分别对应 3.12 痛点修复、1.5 设计目标与运行时内核目标，任一失败视为替换未达成，禁止合并；
- 全部用例记录（含 eval 输出与截图清单）附在交付说明中。

---

## 十二、挨个对比（omp 原实现 vs 项目移植实现 1:1 对照表）

> 用途：防实现简化。验收时逐条打勾，任一「等价判据」无法满足必须在交付说明中登记偏差并说明理由。格式：omp 行为（文件:行）→ 移植落点 → 等价判据。
>
> **打勾口径（第三批收官后）**：✅ = 实现落盘 + 单测判据通过（判据中引用的 11.3 实机取证项 C1-C15 属实机验收窗口，不作为打勾前置）；☐ = 已登记理由的留后续项（理由见行内注，汇总见 13.3）：S2/S3/W1-W3（#19 discoverySources 未实施）、R5/K4/K5（#18 promptSettings 未实施）、M6（instructions 收集接入无证据）、M9（workspaceDiscovery 兼容链路未删，grep-zero 未达成）。

### 12.1 skills

| # | omp 行为（文件:行） | 移植落点 | 等价判据 | ✓ |
| --- | --- | --- | --- | --- |
| S1 | 技能目录候选：`~/.omp/skills` user + `<cwd>/.omp/skills` project，双源合并 | `prompt/skills.ts` loadSkills（经 #19 目录表） | 同一技能双源时合并去重，来源标签 `provider:level` 形态保留 | ✅ |
| S2 | 多 provider 目录收录（.claude/.codex/.agents/gemini/opencode/cursor/windsurf/cline/github/vscode） | `discoverySources.ts` SOURCE_PATHS 等价表 | 逐目录与 omp L43-L98 一一对应；项目追加的 openclaw/bundled 目录标注为项目专属扩展 | ☐ 登记留后续：#19 目录表未实施（discoverySources/SOURCE_PATHS grep 零证据），项目保持 openclaw/bundled 双源形态（13.1-3） |
| S3 | user 级 provider 目录读取需 opt-in（enable*User 细分开关） | discoverySources + promptSettings | 默认关闭态与 omp 一致；开关 id 一一映射 | ☐ 登记留后续：依赖 #19/#18，均未实施（grep 零证据） |
| S4 | frontmatter 解析：name/description/hide/disableModelInvocation/allowed-tools | `prompt/skills.ts` 解析段 | 缺 name 回退目录名；hide/disableModelInvocation 过滤行为一致；allowed-tools 透传 | ✅ |
| S5 | 碰撞判定四态：identical 合并 / authored 胜 installed / custom 胜 provider / 其余命名空间 | skills.ts resolveCollision L155-L214 → 移植版同函数 | 四态单测逐条过（8.1 skills 组） | ✅ |
| S6 | 命名空间去重后缀：`plugin:slug`；残余碰撞 `~N` 递增 | 同上 | 同输入产出同后缀；单测覆盖 | ✅ |
| S7 | `hide: true` 不进索引；`disableModelInvocation: true` 不进自动索引（手动 `./` 仍可达） | 同上 | 两开关各自独立生效；单测 + C2 | ✅ |
| S8 | 技能注入契约：`<skills>` 索引 + `Matching skill → MUST read skill://<name> first.` 模板（system-prompt.md L42-L49） | 移植版模板（#2 templates/skills） | 模板文本逐字等价；索引行格式等价 | ✅ 第二批改写为蓝本逐字等价句（13.2-④） |
| S9 | 技能触发全文经 user 通道（skill-notice.md 模板，invocation="user"） | buildSkillPromptMessage | `[IMPORTANT: User invoked ...]` 块结构逐字等价（C1） | ✅ |
| S10 | autoload 技能（`autoload: true`）随 system prompt 恒注入 | 移植版 autoload 块（prompts/skills/autoload.md 等价） | autoload 技能进 system 而非 user 通道 | ✅ |
| S11 | `includeSkills`/`ignoredSkills` glob 过滤：include 匹配最终名（默认空 = 全通过）、exclude 匹配 raw 名（skills.ts L316-L318/L366-L374） | `prompt/skills.ts` 过滤段（#37） | include 空集全通过；include/exclude 匹配对象（最终名 vs raw 名）单测 | ✅ |
| S12 | managed（auto-learn）技能最后入场且无条件可见：不被禁用的高优先级同名副本遮蔽（L551-L609） | 同上（#37） | 禁用高优先级副本不遮蔽 managed；authored 同名仍胜出 | ✅ |

### 12.2 规则/上下文（索引化核心）

| # | omp 行为（文件:行） | 移植落点 | 等价判据 | ✓ |
| --- | --- | --- | --- | --- |
| R1 | 六桶优先级（disabled → manual → always → ttsr → modelMatched → indexed） | `prompt/ruleBuckets.ts` | 桶序单测逐条（8.1）；disabled 先于一切 | ✅ |
| R2 | `@import` 展开：行首边界/深度 5/预算 256/循环断路/围栏豁免 | `prompt/atImports.ts` | 边界用例逐条过（8.1 atImports 组） | ✅ |
| R3 | context-file one-per-depth（user 唯一、project 每深度一份、additive 旁挂） | `prompt/contextFiles.ts` | depth 语义单测；user 重复名被遮蔽 | ✅ |
| R4 | 段落包含去重（连续子序列判定） | 同上 dedupe 家族 | 子序列判定单测（omp test/system-prompt-dedup 形态） | ✅ |
| R5 | `contextFiles.extra` 校验：拒绝内建名/路径分隔符 | `prompt/promptSettings.ts`（cfgContextFilesExtra L48-L69 等价） | 校验提示文案语义等价；C7 验证 | ☐ 登记留后续：#18 promptSettings 注册面未实施（promptSettings grep 零证据），contextFiles.extra 校验随其落地 |

### 12.3 插件

| # | omp 行为（文件:行） | 移植落点 | 等价判据 | ✓ |
| --- | --- | --- | --- | --- |
| P1 | manifest 载体 `omp` 字段回退 `pi` 字段 | loader.ts L194 → `pluginManifest.ts` | 仅 pi 字段包装载成功（C5） | ✅ |
| P2 | 双根枚举 + project 遮蔽 user（getEnabledPlugins L244-L285） | `pluginRegistry.ts` | 同名包 project 版生效；锚点解析（.omp/.git）一致 | ✅ |
| P3 | lockfile 状态持久化 + 0600 原子写 | runtime-config.ts L22-L31 → pluginRegistry 写入段 | 写入后权限/原子性等价；损坏文件回退空表 | ✅ |
| P4 | project overrides 三键（disabled/features/settings）胜 lockfile | loader.ts L69-L86、L214 → pluginRegistry | 优先级单测：project > lockfile > defaults | ✅ |
| P5 | feature 选择：null → manifest default:true 集 | loader.ts L384-L404 | null/显式列表两形态单测 | ✅ |
| P6 | 入口解析限制：tools/hooks/commands 仅 direct index；extensions 三级展开；.d.ts 排除 | loader.ts L291-L407 | 限制单测逐条（8.1 pluginManifest 组） | ✅ |
| P7 | 不可读包 warn 跳过（EACCES/EPERM） | loader.ts L95-L97 | 单包损坏不影响兄弟包装载 | ✅ |
| P8 | 市场安装缓存键 marketplace/name/version + 重复安装需 force | manager.ts L386-L455 | 重复安装被拒；force 后重装 | ✅ |
| P9 | 升级 preserveState（disabled 保持）+ classifyVersionChange | manager.ts L95-L103、L460-L471 | wasDisabled 升级后仍 disabled；非 semver tag 按 upgrade | ✅ |
| P10 | rename 状态迁移 + 无引用缓存清理 | manager.ts L483-L523 | case-rename 后 feature/settings 保留；孤儿缓存被清理 | ✅ |
| P11 | 启停分流：市场条目走注册表 / 本地条目走直接开关 | toggle.ts L5-L20 → pluginToggle | 两形态启停均持久（C3） | ✅ |
| P12 | 插件贡献经 provider（PRIORITY 90 < native 100，不遮蔽原生配置） | omp-plugins.ts L43-L47 → discoverySources extension root | C9 验证原生胜出 | ✅ |
| P13 | 目录插件扫描回退（显式声明 → 约定目录）保留 | pluginContribution.ts L254-L364 → 6.6-3 汇入发现器 | 无 manifest 目录插件仍被收集（7.4） | ✅ |
| P14 | 市场注册表生命周期：addMarketplace（三 source 分类 + 同名/大小写碰撞拒绝）、updateMarketplace（上游改名视为漂移拒更）、removeMarketplace（清条目 + 缓存目录）（manager.ts L139-L248） | `pluginRegistry.ts` 市场生命周期段（#16 范围内，3.8.3-1） | 碰撞拒绝；漂移拒更要求先移除；移除后缓存目录清理 | ✅ |

### 12.4 MCP

| # | omp 行为（文件:行） | 移植落点 | 等价判据 | ✓ |
| --- | --- | --- | --- | --- |
| M1 | 工具名 mint：`mcp__<server>_<tool>` 单下划线 + 64 字符 cap + 8 位 hash 后缀 | tool-bridge.ts L520-L574 → `mcpToolsCore.ts` | 同输入同名；超长名 hash 稳定（跨进程一致） | ✅ 第二批 capMcpToolNameLength 落盘（13.2-⑤） |
| M2 | 双下划线旧名候选恢复（canonicalMCPToolNameCandidates） | tool-bridge.ts L616-L645 | 旧命名 `mcp__server__tool` 可解析到同工具 | ✅ |
| M3 | 出参三步清洗（intent 剥除/空占位/URL 换路径）+ formatMCPContent | tool-bridge.ts L200-L244 | 清洗单测逐条 | ✅ |
| M4 | 多源发现（user/project/.mcp.json/claude/codex）+ disabled/forcedEnabled 名单 | mcp/config.ts L103-L183 → `mcpSourceDiscovery.ts` | 名单键语义一致；scope 关闭整源剔除 | ✅ 第三批五源直连 + suppress 占 key + scope 整源剔除落盘（渲染 UI 侧留 13.3，属 ①） |
| M5 | suppress 语义：被抑制条目保留 key（不释放给同名低优先级） | mcp/config.ts L141-L145 | suppress 后同 key 不被次源填充；单测 | ✅ |
| M6 | server instructions 注入（instructions !== false）尾块 + append 分区 | 3.6.5 + 6.5 收口 | instructions 块与用户 append 不混排（8.4-3） | ☐ 分区机制已随 #14 落地（generated-append/user-append 独立分区）；server instructions 作为生成段之一的收集接入无证据，登记留后续 |
| M7 | 重连阶梯 500ms/1s/2s/4s + 断路器 30s/5 次 | mcp/manager.ts L154-L189 → mcpReconnectLadderCore | 参数核对一致；时序 C4 观察 | ✅ |
| M8 | 工具清单按名排序（sortMCPToolsByName） | mcp/manager.ts L224-L227 | 列表顺序确定性（同输入同序） | ✅ |
| M9 | 工作区配置发现制生效（替换导入制，3.12） | #15 mcpSourceDiscovery | 8.5 全表过；workspaceDiscovery 残留 grep 零命中 | ☐ 发现制已生效（mcpSourceDiscovery 直连）；workspaceDiscovery 导入制链路保留为兼容路径未删除，grep-zero 判据未达成，登记留后续 |
| M10 | 工具调用重试判定：`RETRIABLE_PATTERNS` 网络级/stale session 错误 → 重连恰一次后单次重试（tool-bridge.ts L58-L85） | `mcpToolsCore.ts`/`mcpReplayGuardCore.ts` 校准（#38） | 命中模式重连恰一次；非命中不重试；与 M7 连接级断路器分层不混用 | ✅ |

### 12.5 知识库 / 设置 / 工作区

| # | omp 行为（文件:行） | 移植落点 | 等价判据 | ✓ |
| --- | --- | --- | --- | --- |
| K1 | bank id 稳定派生（basename + hash，64 截断） | mnemopi/config.ts L221-L304 → memoryScopeSettings | 同 root 同 id；>64 截断带 hash | ✅ |
| K2 | 召回注入上限（injectionTokenLimit，token*4 chars 截断） | config.ts L306-L310 | 截断长度公式等价；C6 验证 | ✅ |
| K3 | 召回限额配置面（recallLimit/recallContextTurns/recallMaxQueryChars） | config.ts L46-L70 | 配置项逐一暴露并可生效 | ✅ |
| K4 | 设置注册面 register/combine + ui 元数据 | config/registry.ts + context-settings.ts → promptSettings | 任一开关变更触发重建；设置页由元数据生成（C7/C10） | ☐ 登记留后续：#18 promptSettings register/combine 未实施（grep 零证据）；memoryScope.* 设置键已于第二批挂设置目录（③ 收口），本行范围仍缺 |
| K5 | 多根工作区（workspace.additionalDirectories）动态管理 | context-settings.ts L12-L23 | add/remove-dir 行为等价 | ☐ 登记留后续：#18 范围设置项未实施（grep 零证据） |
| K6 | memories 注入限额：summary + learned lessons 共享 `summaryInjectionTokenLimit` 单一预算（4 chars/token，summary 耗尽 lessons 先弃），developer 块渲染 + 双缓存（memories/index.ts L186-L241） | 记忆召回注入限额校准（#39，配置面同 #17 界定） | 合并块不超预算；空 summary 时 lessons 独占 | ✅ |
| K7 | legacy bank 救援：bank id 历史派生缺陷的旧 bank 经 `extendRecallWithLegacyBanks` 扫描召回（全部行 cwd 匹配、上限 64、损坏静默跳过，mnemopi/config.ts L237-L263） | `memoryScopeSettings.ts` 同义救援开关（#17 范围内补行） | 旧 bank 仅召回不写入；损坏库不拖垮主召回 | ✅ |
| K8 | settings per-agent 覆盖维度：subagent derived overlays 叠加（settings.ts L951）+ `advisor.subagents` → per-agent `task.agentAdvisor` 逐文件迁移同层保序（L3626-L3640） | 不移植进提示词生态设置面（#18 仅 user/project 两级）；per-agent 属 advisor/model 域，#30 subagent 隔离已覆盖上下文侧 | 范围界定确认：#18 不含 per-agent 层；K4 判据不受影响 | ✅ |
| W4 | provider 优先级插序（最高先插）+ capability 去重 shadow 三态：key/alias `_shadowed`、suppressed 占 dedupe key、equivalence shadow（capability/index.ts L177-L179/L265-L269/L285-L331） | `discoverySources.ts` 之上 capability 聚合层（#40，M5 的语义源） | 优先级插序单测；suppressed 占 key 单测；等价 shadow 单测 | ✅ |
| W1 | 工作区锚点解析（.omp/ 或 .git/ 向上首见） | helpers.ts → discoverySources | 同输入同锚点；无锚点回退 cwd | ☐ 登记留后续：#19 锚点解析未实施（grep 零证据）；mcpSourceDiscovery 五源直连按各自约定路径解析，不承担通用锚点语义 |
| W2 | 项目级目录全部 cwd-only（getProjectPath L130-L135） | 同上 | 不发生跨工作区误收集 | ☐ 登记留后续：同上，依赖 #19 |
| W3 | extension root 作用域隔离（explicit-only 模式下不贡献） | omp-extension-roots.ts L49-L108 | 显式关闭扩展后贡献物消失 | ☐ 登记留后续：extension root 机制未实施（插件贡献走 pluginContributionBridge，无 explicit-only 作用域语义） |

### 12.6 运行时内核（agent-loop 与上下文缓存）

| # | omp 行为（文件:行） | 移植落点 | 等价判据 | ✓ |
| --- | --- | --- | --- | --- |
| A1 | 工具循环无上限：tool_use 未截断即续跑（`agent-loop.ts` L1657-L1681），唯一硬门为 deadline（L1683-L1686），无步数计数上限 | `ideChatService.ts` 轮次循环：`stopWhen: stepCountIs` 步数门移除/改造，保留 deadline/abort 门 | 60+ 步长任务单轮一次跑完不被截断（C11）；deadline/abort 门语义保留 | ✅ |
| A2 | length 截断残留工具调用打占位标记（length/aborted/skipped），不重放执行（`agent-loop.ts` L1758-L1781） | 轮末残留 toolCall 占位结果段 | 截断轮残留调用仅占位结果、无重复副作用（C13） | ✅ |
| A3 | StablePrefix 快照 + fast-path + invalidate（`append-only-context.ts` L91-L165：prompt 段序列比对 L117-L142、身份变字节未变仍服务旧快照 L157-L162） | `stablePrefix.ts`/`stablePrefixTurnReuse.ts` 升格为运行时级冻结 | 指纹未变轮次零重渲染；身份变字节未变仍复用旧快照；fast-path 与 invalidate 单测覆盖 | ✅ |
| A4 | TTL 90% 且提前 ≥10s 重放（`cache-warmer.ts` L73-L77）+ 双相位/窗口/经济性常量（L41-L71） | `cacheWarmerCore.ts` 参数校准（延迟公式已逐字等价 L65-L70） | 60min/30min 窗口、$0.05 折算口径、0.15 空闲概率逐一核对一致；C12 cache 命中取证 | ✅ |
| A5 | 推测压缩 lead：阈值 × 0.125 收敛 [8192, 32000]（`speculation-lead.ts` L13-L24），消费于边界计算（`context-usage-runtime.ts` L20-L37） | `speculationLead.ts` 纯函数 + `chatContextCore.ts` 挂接 | 同阈值同 lead；min/max 收敛单测；既有触发比例（L1229）不受影响 | ✅ |
| A6 | 旁路轮预算参数面 maxTokens/minimizeEffort/maxContextBytes（`agent-session-types.ts` L656-L684） | `ephemeralTurnBudget.ts` 纯函数 | 三参数各自生效：超限推理前拒绝；minimizeEffort 走 per-message 控制不破坏 prompt cache | ✅ |
| A7 | 防御性循环边界：pause_turn 重采样上限 8 / DSML 泄漏纠正上限 2 / 软工具强制升级上限 3，携带工具调用即复位（`agent-loop.ts` L148-L170、复位 L1790-L1792） | `providerStopRecoveryCore.ts` 两上限已等价（L30/L33），新增软工具升级上限（=3）纯函数 | 连续第 9 次 pause_turn / 第 3 次 DSML / 第 4 次软升级即停止收尾；复位语义单测覆盖 | ✅ |
| A8 | 轮次恢复链：pause_turn 重放续跑、DSML 纠正注入、轮末 hook willContinue 外发、deadline 终止（`agent-loop.ts` L1790-L1836） | `continuationCore.ts` L132-L136 + `continuationNudgeCore.ts` + `ideChatService.ts` L15148 既有链路核对，补 willContinue 参数外发 | pause_turn 后带 assistant 重放续跑；DSML 注入纠正文本；deadline 超限不再续跑 | ✅ |
| A9 | 重试退避：指数 `1s×2^(n-1)` 上限 30s + 向下抖动 0.25 + 尊重 Retry-After 取 max（`advisor/runtime.ts` L372、L378-L390） | `compositionBuilder.ts` L161-L162 `llm-retry` 插件参数核对/参数化（公式语义在插件包内） | 重试间隔符合指数退避且尊重 Retry-After（C14 取证）；最终对话恢复 | ✅ |
| A10 | TTSR 条件规则：漏斗六优先级（disabled → builtin → agents → TTSR → always → rulebook，`rule-buckets.ts` L2-L16），带 condition/astCondition/question 的规则经 replaceRules/addRule（L64/L73）注册后跳过静态桶走独立匹配通道（L68-L74） | `ttsrManager.ts` 条件匹配运行时 + `agentMessagePrepCore.ts` 分流面扩展（#5 三桶之上补条件通道） | 带 condition 的规则不再进恒注入/globs/rulebook 输出；replaceTtsrRules 整份快照重注册幂等；无 condition 规则分桶行为与 #5 等价不变 | ✅ |
| A11 | subagent 存储边界：worker 经 settings mirror 的 remote 实现转回主线程存储永不开第二连接（`agent-storage.ts` L173-L197）+ subagent_event 独立事件路由（id + 嵌套 agent_start，`wire.rs` L19-L28） | `agents/subagents/` 存储边界移植：mirror 单连接 + 事件独立路由；上下文/token 隔离语义对照移植 | worker 侧存储调用全部落在主线程单连接；subagent 事件以独立通知类型携带自身 id 外发不混流主会话 | ✅ |
| A12 | 图片管线：500KB/1568px/minDimension 200（`image-resize.ts` L43-L65）、质量阶梯 × 尺寸阶梯收敛（L317-L570，L477/L478）、decodeFailed 保留原图（L564）、WebP 占位文本（`image-loading.ts` L30-L38） | `core/imagePipelineCore.ts`（收敛 imageSanitization/imageTokensCore/sessionPersistTrimCore 接入） | 大图压到 500KB 且尺寸 ≥200；损坏图原样交付不静默丢（C15 取证）；不支持类型显式占位 | ✅ 第三批 500KB/1568px/双阶梯/decodeFailed/WebP 占位逐字等价（imageSanitization 已接真管线） |
| A13 | 工具结果截断：3000 行/50KB/512 列内联、16MiB artifact + head 3MiB（`streaming-output.ts` L11-L26）、`[raw output: artifact://<id>]` footer（L722-L765） | `core/toolOutputTruncateCore.ts` 五常量 + artifactOverflowCore 落盘机制（shellCommandCore truncateCommandOutput 双口径接线） | 五常量逐项核对一致；截断尾可见 artifact 取全量提示 | ✅ 第三批五常量 + 头尾采样 + UTF-8 边界安全落盘 |
| A14 | session 分支：JSONL 存储、子代理写 `<parent>/<agentId>.jsonl`（`session-manager.ts` L386-L397）、branchView leaf 重建（L563-L578）；切分支前 LLM 摘要含 readFiles/modifiedFiles（`branch-summarization.ts` L40-L49） | `ide/session/branchTreeCore.ts`（BranchTreeIndex leaf→root 重建 + chatRpc rewindThreadToMessage 接 LLM 摘要失败回退静态） | leaf→root 重建上下文正确；切分支后摘要携带读取/修改文件清单 | ✅ 第三批 leaf→root + 公共祖先收集 + LLM 摘要回调落盘 |
| A15 | 报错恢复：id 修复先于快照（`agent-loop.ts` L1589-L1602）、重放四步（L3131-L3196）、Harmony 重试梯 truncate_resume/abort_retry/escalated（L1922）、lenient 保留未知根键但 `__parseError` 永不 lenient（`tool-arguments.ts` L22-L50） | 派发前四步管线 + 参数校验语义（W6，依赖 #20） | 修复后 id 全消费方一致；malformed JSON 参数强制报错不走 lenient；历史重放四步单点真相 | ✅ |
| A16 | token 计数：native 编码映射（`tokenizer.ts` L27-L43）、未知族 o200k_base 兜底 + strict/approximate bytes÷4/upperbound 三模式（L138-L144）、目录权威窗口（`catalog/src/build.ts` L62-L65/L341-L343）、输出预算收敛（`output-budget.ts` L81） | token 计数 core（native 编码 + 三模式 + 权威窗口 + 输出预算） | 未知模型计数永不低估（strict/upperbound 字节长）；provider usage 仅定价不计数 | ✅ |
| A17 | 权限分层：ToolTier read/write/exec（`types.ts` L1084）、policy allow/deny/prompt（L1113）、审批模式族（L1281）；CRITICAL_BASH_PATTERNS 21 条（`coding-agent/src/tools/bash.ts` L197-L244）；编辑破坏性意图（`acp-permission-gate.ts` L47/L79-L85） | `commandCriticalGuard.ts` 21 条逐条对照补差（dd 伪设备排除差异）+ tier/policy 分层接入（W3） | 两库 21 条逐条一致；exec 层触发审批；编辑 delete/rename 意图分类生效 | ✅ |

---

## 十三、实施记录（首批 + 第二批）

| 项 | 值 |
| --- | --- |
| 批次分支 | `feat/omp-prompt-port`（单分支，波次内多 commit） |
| 首批波次完成 | W2（#3/#4/#5/#18 界定面/#40）✅；W3（#6/#7/#37 技能生命周期与过滤 + #9-#11 MCP 校准面）✅；W4 部分（#17/#39 记忆等价层 + ideChatService 接口收口）✅、#14/#31 未落；W5 部分（#15 四根因保留收口 + #38 重试判定）✅、多源重写未落；W6 主体（#20-#28，#25 归属声明）✅ |
| 第二批波次完成 | 插件生态整组（#16：pluginManifest 双字段 / pluginRegistry 双根遮蔽 + lockfile 0600 原子写 / pluginToggle / pluginContributionBridge；市场安装 preserveState / case-only rename / 非 semver 分类 / 注册表生命周期；目录扫描回退零改动保留，触及域 17 套件 / 177 用例）✅；运行时二批（#29 ttsrManager 真 manager：条件注册 / 增量流匹配 / judgedCandidates；#30 subagentStorageBoundary；#34 toolArgumentsCore；#35 tokenCounterCore；#36 dd 伪设备排除补差）✅；偏差六项收口（13.2 ①-⑥）✅；M1 64-cap（capMcpToolNameLength 锚测试）✅；S8 逐字等价改写 ✅ |
| 第三批（收官批）波次完成 | #31 图片统一管线（`core/imagePipelineCore.ts`：500KB/1568px/质量尺寸双阶梯/decodeFailed 保留/WebP 占位逐字等价；imageSanitization 接真管线，47 用例）✅；#32 行/字节级截断（`core/toolOutputTruncateCore.ts`：五常量 + 头尾采样 + UTF-8 边界安全；shellCommandCore truncateCommandOutput 双口径接线）✅；#14 组装面切换（`prompt/systemPromptAssembly.ts` 总入口：稳定/易变段分列 + 轮次块序收敛 + 预算断路统一收口；ideChatService.buildTurnSystemAppend 切接，ide 域 933 套件 / 9479 用例零回归）✅；#33 session 分支树桥接（`ide/session/branchTreeCore.ts`：leaf→root 重建 + 循环截断 + LLM 摘要回调 + rewindThreadToMessage 接入，26 用例）✅ |
| 全局验证 | 首批：typecheck 零错、199 套件 / 2414 用例全过；第二批收尾：搬运全域 **13761/13761 用例全绿**、4 失败套件修复/定性、typecheck + rules:check 过；第三批收尾：5 失败套件定性 Windows worker 资源竞争（串行 30/30 全过，非改动面）、typecheck + rules:check 过 |
| 12 章打勾结果 | 共 70 行：✅ **60 行** / ☐ **10 行**（第三批收官后口径见第十二章前言注；10 行均已在行内登记理由并汇总至 13.3）。打勾以「实现落盘 + 单测判据通过」为准，判据引用的 11.3 实机取证 C1-C15 随实机验收窗口执行 |

### 13.1 落点差异说明（实际落盘 vs 计划文件名）

1. **#40** 落点为 `mcp/capabilityShadowCore.ts`（`aggregateCapabilityItems` 替换 `mergeDiscoveredMcpServers` 整组），非计划的 discoverySources 之上独立聚合层；shadow 三态 + suppress 占 key 单测齐备（M5/W4 判据由它承载）。
2. **#3** 归并入 `ide/chat/atImportExpandCore.ts`（补 `AT_IMPORT_MAX_EXPANSIONS = 256`），非新 `prompt/atImports.ts`；`agentMessagePrepCore` 旧 @ 引用展开已归并。
3. **S1 双源**落点为 `prompt/installedSkills.ts`（`~/.openclaw/skills` user + 内置目录，slug 去重 + `openclaw:user`/`bundled:project` 标签），即 S2 行所述「项目专属扩展」双源；omp 多 provider 目录表（#19）未落。
4. **#10 校准面**落 `mcp/mcpToolBridgeCore.ts`（schema 规整 + 出参三步清洗 `prepareOutboundMcpArgs`）；**#38** 落 `mcp/McpClientRuntime.ts`（「重试恰一次由调用方判定把守」）。
5. **记忆面**落 `memory/` 新目录（`memoryScopeSettings.ts` + `memoryDeveloperInjectCore.ts`，K6 共享预算 / K7 `extendRecallWithLegacyBanks` / #39 限额源）。
6. **#20+#26** 落 `core/agentLoopCore.ts`（无步数上限 + deadline 唯一硬门 + length/aborted/skipped 残留占位）与 `providerStopRecoveryCore.ts`（`MAX_SOFT_TOOL_ESCALATIONS = 3` 补齐第三上限）；#24 落 `ide/chat/ephemeralTurnBudget.ts`；#23 落 `ide/chat/speculationLeadCore.ts`；#21 升格接线（`stablePrefixTurnReuse` + `stablePrefixFreeze.test`）。
7. **旧实现删除**：`core/skillLoader.ts` 整文件删除，`src/` 内 grep 零残留；`inline_body` 收敛为 `resolveSkillVisibilityFlags` 唯一标记源；`syncProcessSkills` 并入 installedSkills 链路。
8. **第二批落点**：插件落 `plugins/` 新目录（pluginManifest/pluginRegistry/pluginToggle/pluginContributionBridge）；#29 落 `ide/chat/ttsrManager.ts`；#30 落 `ide/subagents/worker/subagentStorageBoundary.ts`；#34 落 `core/toolArgumentsCore.ts`；#35 落 `core/tokenCounterCore.ts`；⑤ 64-cap 落 `core/tools/mcp/mcpToolsCore.ts`（capMcpToolNameLength）；⑥ 落 `prompt/compactionSettings.ts` + `prompt/toolResultEviction.ts`；① 落 `mcp/mcpSourceDiscovery.ts`；② 落 `memory/learnedLessonsStore.ts`。
9. **第三批落点**：#31 落 `core/imagePipelineCore.ts`；#32 落 `core/toolOutputTruncateCore.ts`（与 `artifactOverflowCore` 常量对齐）；#14 落 `prompt/systemPromptAssembly.ts`（`assembleSystemPromptBlocks`，ideChatService L1260 引用，散布 `enforceSystemPromptBudget` 调用点删除）；#33 落 `ide/session/branchTreeCore.ts`（chatRpc `rewindThreadToMessage` 接入）。

### 13.2 已知偏差附录

> 第二批收口后状态更新（首批六项 ①-⑥ 全部收口，落点见各项内注）。

1. **① #15 完整发现制（已收口）**：`mcp/mcpSourceDiscovery.ts` 五源直连发现已落盘（mcpSourceDiscovery.test 单测齐备），多源名单与 suppress 名单化语义生效；**渲染 UI 侧（待确认数据面 → 设置页）仍留后续**，M4/M9 仍保持未勾（M9 判据含 workspaceDiscovery grep-zero，链路仍在）。
2. **② K6 learned 槽位（已收口）**：`memory/learnedLessonsStore.ts` 独立数据源落盘（含单测），`memoryDeveloperInjectCore` 已接入；会话沉淀流水线完整链路后续按需演进。
3. **③ memoryScope.* 设置键（已收口）**：六键已挂设置目录（settingsActionsRpc 校验链路 + memoryScope 回退/保留单测在），读取面与注册面贯通。
4. **④ S8 契约文案（已收口）**：`installedSkillsBridge.ts` 已改为蓝本逐字等价句「Matching skill → MUST read `skill://<name>` first.」（L57-L58 逐字核对），S8 打勾。
5. **⑤ M1 64-cap hash（已收口）**：`mcpToolsCore.ts` `capMcpToolNameLength`（64 上限 + base36 hash 后缀）落盘并锚测试，M1 打勾。
6. **⑥ #12/#13（已收口）**：`prompt/compactionSettings.ts` + `prompt/toolResultEviction.ts` 落盘（含单测），#12/#13 相关行打勾；#14 systemPrompt 组装面切换仍留后续。

### 13.3 仍留后续（收官批后剩余，对应未勾行）

1. **#19 discoverySources 多 provider 目录表**（S2/S3/W1-W3）：omp 十余 provider 目录收录 + opt-in 门控 + 锚点解析未实施；项目保持 openclaw/bundled 双源形态（13.1-3）。
2. **#18 promptSettings 注册面**（R5/K4/K5）：register/combine + ui 元数据 + contextFiles.extra 校验 + workspace.additionalDirectories 未实施；memoryScope.* 设置键已挂设置目录（③ 收口）但注册面通用机制仍缺。
3. **M6 server instructions 收集接入**：分区机制已随 #14 落地，instructions 作为生成段之一的收集面无证据。
4. **M9 workspaceDiscovery 兼容链路删除**：发现制已生效（mcpSourceDiscovery 直连），导入制链路保留为兼容路径，grep-zero 判据未达成；删除时须回归 8.5 全表。
5. **mcpSourceDiscovery 渲染 UI 侧**（①尾项）：待确认数据面 → 设置页渲染，留后续。
6. **全量并行跑 worker 资源竞争**：5 失败套件已定性 Windows worker 资源竞争（串行 30/30 全过，非改动面）；CI 建议加 `--runInBand` 或分片策略。

---

## 附：两仓库文件索引速查

**omp（d:\code\oh-my-pi）**：
- 组装：`packages/coding-agent/src/system-prompt.ts`
- 模板：`packages/coding-agent/src/prompts/system/{system-prompt,project-prompt,custom-system-prompt,user-append,skill-notice}.md`、`packages/coding-agent/src/prompts/skills/{user-invocation,autoload}.md`
- 渲染引擎：`packages/utils/src/prompt.ts`
- capability：`packages/coding-agent/src/capability/{index,context-file,rule-buckets,rule,mcp,system-prompt}.ts`（index.ts 为 provider 优先级插序与去重 shadow 统一实现，#40）
- skills：`packages/coding-agent/src/extensibility/skills.ts`
- @include：`packages/coding-agent/src/discovery/at-imports.ts`
- skill 协议：`packages/coding-agent/src/internal-urls/skill-protocol.ts`
- MCP：`packages/coding-agent/src/mcp/{config,tool-bridge,manager}.ts`
- 插件：`packages/coding-agent/src/extensibility/plugins/{types,loader,runtime-config,toggle}.ts`、`extensibility/plugins/marketplace/manager.ts`、`extensibility/plugins/legacy-pi-compat.ts`
- 发现器/工作区接入：`packages/coding-agent/src/discovery/{helpers,omp-plugins,omp-extension-roots,claude,codex}.ts`
- 知识库等价物：`packages/coding-agent/src/mnemopi/config.ts`、`packages/coding-agent/src/memories/index.ts`、`packages/coding-agent/src/session/session-memory.ts`
- 设置 hub：`packages/coding-agent/src/config/registry.ts`、`packages/coding-agent/src/session/context-settings.ts`
- 压缩：`packages/agent/src/compaction/compaction.ts`、`packages/coding-agent/src/session/context-settings.ts`、`packages/coding-agent/src/config/compaction-threshold.ts`、`packages/coding-agent/src/advisor/tool-result-eviction.ts`
- 运行时内核：`packages/agent/src/agent-loop.ts`、`packages/agent/src/append-only-context.ts`、`packages/coding-agent/src/session/cache-warmer.ts`、`packages/coding-agent/src/session/speculation-lead.ts`、`packages/coding-agent/src/session/context-usage-runtime.ts`、`packages/coding-agent/src/session/agent-session-types.ts`、`packages/coding-agent/src/advisor/runtime.ts`、`packages/coding-agent/src/capability/rule-buckets.ts`、`packages/coding-agent/src/session/agent-storage.ts`、`sdk/rust/omp-rpc/tests/wire.rs`、`packages/coding-agent/src/utils/image-resize.ts`、`packages/coding-agent/src/utils/image-loading.ts`、`packages/tui/src/tools/streaming-output.ts`、`packages/coding-agent/src/session/session-manager.ts`、`packages/agent/src/compaction/branch-summarization.ts`、`packages/agent/src/tool-arguments.ts`、`packages/agent/src/tokenizer.ts`、`packages/catalog/src/build.ts`、`packages/agent/src/output-budget.ts`、`packages/agent/src/types.ts`、`packages/coding-agent/src/tools/bash.ts`、`packages/coding-agent/src/session/acp-permission-gate.ts`

**项目（d:\code\me\yuan-platform）**：
- 被替换：`src/main/utils/aiRuntime/core/skillLoader.ts`；`src/main/utils/aiRuntime/ide/chat/agentMessagePrepCore.ts`（规则/技能段）；`src/main/utils/aiRuntime/runtimes/agentMcpServers.ts`
- 被替换（MCP 导入制链路，3.12 痛点）：`src/main/utils/aiRuntime/mcp/workspaceDiscovery.ts`、`src/main/utils/aiRuntime/mcp/workspaceDiscoveryCore.ts`
- 保留（生态兼容）：`src/main/utils/aiRuntime/ide/plugins/pluginContribution.ts`（目录扫描回退，7.4）、`pluginCore.ts`、`pluginMarketplaceCore.ts`（市场资产）；`src/main/utils/aiRuntime/mcp/` 传输/鉴权核心（7.3）
- 收口调用点：`src/main/utils/aiRuntime/ide/chat/ideChatService.ts`（L5178、L5259-L5344、L19444-L19451、L19690-L19692）
- 保留协议层：`src/main/utils/aiRuntime/ide/chat/ideSkillUrlCore.ts`、`ideUrlRouterCore.ts`、`ideUrlPromptDocs.ts`
- 保留 MCP 核心：`src/main/utils/aiRuntime/mcp/*Core.ts`、`mcp/builtins/registry.ts`、`core/tools/mcp/mcpToolsCore.ts`
- 保留压缩链路：`src/main/utils/aiRuntime/ide/chat/chatContextCore.ts`
- 技能资产：`src/skills/*/SKILL.md`（8 个，含 dynamic-ui inline_body 基线）
- 运行时内核扩展/校准面：`src/main/utils/aiRuntime/ide/chat/providerStopRecoveryCore.ts`（#26 两上限已等价）、`continuationCore.ts`、`continuationNudgeCore.ts`、`longTaskGovernorCore.ts`（#27 既有恢复链）、`runtimes/dsh/compositionBuilder.ts`（#28 llm-retry entry）、`agents/subagents/`（#30 存储边界移植落点：SubagentRegistry / subagentTurnSetup，现状待实施时定位）、`ai/tools/openclaw/utils/imageSanitization.ts` + `aiRuntime/core/imageTokensCore.ts` + `ide/session/sessionPersistTrimCore.ts`（#31 散布收敛面）、`ide/chat/ideArtifactUrlCore.ts`（#32 artifact 机制已有）、`ide/chat/commandCriticalGuard.ts`（#36 21 条守卫对照面）
