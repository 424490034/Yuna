---
title: IDE 技能发现与模型自主使用方案
status: draft
scope: src/main/utils/aiRuntime（技能发现 / 提示注入 / 使用通道）+ src/skills 资产
references: D:\code\oh-my-pi（omp 蓝本）、D:\code\skill-strategy（候选技能源）
baseline: vite @ a6273f3ef（2026-11-26 复核，203 提交后技能链路零改动；omp @ 0ba99d7b35 复核同理）
---

# IDE 技能发现与模型自主使用方案

> 只做设计，不含代码改动。所有结论均基于本仓库实际代码、omp 源码逐条锚点、以及本机实机取数。

## 一、结论先行

三件事按重要性排序：

1. **发现层不需要新写**：仓库已有 `prompt/skills.ts`（435 行，含碰撞裁决 / 命名空间 / managed 最低优先级 / glob 白黑名单），与 omp `extensibility/skills.ts` 逐条等价，但**生产链路从未调用它**。ide 轮次走的是 `ideChatService` 里另一套简化实现（`loadWorkspaceDiskSkills` + `assembleSkillsByProvider`），缺失 4 项过滤能力，且把自学习产物与手写技能混在同一目录。
2. **注入层是「模型看不见技能」的真正根因**：索引块硬预算 3KB / 80 条 / 描述 80 字，本机实测 105 条候选只能载入约 28 条，其余静默丢弃；omp 对应位置**没有任何截断**，改用 12 词路由提示压缩描述 + 溢出时 user 侧补发完整清单。
3. **使用层缺一条通道**：`/skill:<name>` 解析器已实现且完备（`prompt/skillRender.ts:76-101`），但全仓库只有测试调用；omp 在 `modes/skill-command.ts` 做了完整接线。

技能资产搬运独立于内核，其中 office 四件套**已有预装通道**（`resources/skills/preinstalled-manifest.json`），不是新增而是版本更新。

## 二、ide 内核内置技能台账

### 2.1 随包内置（`src/skills/`，本地技能，随应用分发）

| 技能 | SKILL.md | 特征 | 说明 |
| --- | --- | --- | --- |
| agent-behavior | 4.9 KB | — | 通过 public-api 改人设/委派档位 |
| computer-info | 6.1 KB | — | 本机信息查询 |
| cron-info | 9.7 KB | frontmatter name=`gateway-cron-rpc` | Gateway cron RPC 手册 |
| desktop-wallpaper | 13.2 KB | — | 桌面壁纸 |
| dlna | 14.1 KB | — | DLNA 投屏 |
| dynamic-ui | 28.0 KB | **`inline_body: true`** | 含 scenes/tokens/templates 共 57 文件 |
| share-folder | 6.8 KB | — | 局域网共享 |
| wps-office-automation-skill | 2.5 KB | — | WPS Python 模块，含 26 文件 |

> `dynamic-ui` 是本仓唯一启用 `inline_body` 的技能：触发时正文随本轮 user 消息注入，不进 system（`agentMessagePrepCore.ts:934-954`）。

### 2.2 CLI 伴生技能（`resources/code-cli-skills/`，7 个，各约 1 KB）

`code-mate-{antigravity, claude-code, codex, github-copilot, minimax-code, opencode, qoder}` —— 非交互调用各 CLI 的模板技能，不属于「能力型技能」。

### 2.3 远程预装（`resources/skills/preinstalled-manifest.json`，`autoEnable: true`）

| slug | 上游 | 用途 |
| --- | --- | --- |
| pdf / xlsx / docx / pptx | `anthropics/skills` | 办公文档 |
| webapp-testing / mcp-builder / web-artifacts-builder / canvas-design / theme-factory | `anthropics/skills` | 开发与设计 |
| brave-web-search | `brave/brave-search-skills` | 搜索 |

打包入口：`scripts/bundle-preinstalled-skills.mjs`（`pnpm run bundle:preinstalled-skills`），`--update` 或 `pnpm run skills:update` 才刷新远程缓存。

### 2.4 用户态与生态（运行时扫描，非内置）

| 来源 | 本机实测 | provider | 优先级 |
| --- | --- | --- | --- |
| `<root>/.yuna/skills` | 17 条（多为协议探测产物） | workspace | 0 |
| `~/.yuna/skills` | 14 条 | user | 10 |
| `<root>/.claude|.cursor|.opencode/skills` | 50 条（本仓 `.claude/skills`） | claude/cursor/opencode | 20/30/40 |
| `~/.claude|.cursor|.opencode/skills` | — | 同上 | 同上 |
| 插件贡献 | — | plugin | 50 |
| `~/.openclaw/skills` | 24 条 | **补位，无优先级** | — |
| `<openclaw>/skills`（内置） | — | **补位，无优先级** | — |

合计 105 条候选、约 16.2 KB 描述。

## 三、skill-strategy 全量台账

### 3.1 `TRAE内置技能`（18 个）

| 技能 | SKILL.md | 文件数 |
| --- | --- | --- |
| digital-avatar-creator | 17.6 KB | 1 |
| dynamic-ui | 26.2 KB | 57 |
| gp-agent-handoff | 10.0 KB | 1 |
| schedule | 9.1 KB | 1 |
| skill-creator | 2.5 KB | 1 |
| TRAE-browseruse | 22.4 KB | 1 |
| TRAE-browseruse-external | 25.3 KB | 1 |
| TRAE-code-mode-orchestrator | 9.7 KB | 3 |
| TRAE-code-review | 15.0 KB | 1 |
| TRAE-computer-use-ptc | 30.6 KB | 1 |
| TRAE-debugger | 18.2 KB | 10 |
| TRAE-doctor | 3.3 KB | 2 |
| TRAE-generate-mini-app | 7.9 KB | 8 |
| TRAE-plan-mode | 3.5 KB | 1 |
| TRAE-product-knowledge | 5.3 KB | 1 |
| TRAE-security-review | 12.7 KB | 2 |
| TRAE-spec-mode | 10.3 KB | 2 |
| _shared（公共知识库） | — | 3 |

### 3.2 `trae-remote-official`（34 个）

| 分组 | 技能 | 体积区间 | 文件数 |
| --- | --- | --- | --- |
| 办公 | docx 24.3 / pdf 24.9 / pptx 35.1 / xlsx 17.4 KB | — | 62 / 14 / 85 / 53 |
| 报告演示 | html-report 32.3、html-deck 32.1 KB | — | 108 / 189 |
| 产品 | prd-authoring 9.3 KB | — | 3 |
| 研究 | research-guide 9.4 KB | — | 3 |
| 飞书 | lark-* 30 个 | 0.45–27.9 KB | 1–61 |
| 其他 | deployment 22.5、plugin-discovery 7.6 KB | — | 14 / 1 |

## 四、逐条搬运决策

判定口径：**能力是否已有等价物** → **依赖是否可用** → **是否存在双轨冲突** → **体积是否吃满索引预算**。

### 4.1 覆盖 / 更新（同主题，本仓版本落后或缺失能力）

| 目标技能 | 本仓现状 | 外部版 | 动作与理由 |
| --- | --- | --- | --- |
| `pdf` | 预装 `anthropics/skills`，本地 8.4 KB | 24.9 KB（14 文件） | 优先改 manifest ref 到上游新版；若上游仍缺表单批处理，则以外部版覆盖并脱敏 |
| `docx` | 预装，本地 7.6 KB | 24.3 KB（62 文件） | 同上（外部版含修订/批注/格式保留脚本） |
| `xlsx` | 预装，本地 9.9 KB | 17.4 KB（53 文件） | 同上 |
| `pptx` | 预装，本地 28.6 KB | 35.1 KB（85 文件） | 同上 |
| `dynamic-ui` | `src/skills/dynamic-ui`，围栏通道 + 动效基线 | 26.2 KB | **不整体覆盖**。`scenes` 5 个文件中 3 个逐行一致，仅 `data-visualization.md`（+5 行）与 `micro-interaction.md`（+2 行）有增量；`tokens/visual-tokens.md` 有差异。只取这 3 处增量，保留本仓 `inline_body`、围栏输出契约、`motion-baseline-injected` 强制条款 |
| `cron-info` | `src/skills/cron-info` 9.7 KB，纯 RPC 手册 | — | 合并 `schedule`（9.1 KB）的 Scope 判定与「定时任务执行期间禁止创建新任务」约束，保留本仓 RPC 细节 |

### 4.2 新增搬运（本仓无等价物）

| 技能 | 依赖核验 | 本地化要点 |
| --- | --- | --- |
| `TRAE-code-mode-orchestrator`（9.7 KB / 3 文件） | 本仓有完整 Exec 运行时（`core/tools/meta/exec/`，含 WorkerPool / ToolCallProxy / workerSource） | 工具名对齐本仓 `Exec` 与 `tool_search`；`ALL_TOOLS` 能力按实际注册面裁剪；补「何时用 Exec」的 5 条判定表 |
| `gp-agent-handoff`（10.0 KB） | 本仓有 `buildSubagentFinalReport`（`subAgentCore.ts:767`）与 `agent://<id>` 回传通道 | 契约并入 subagent 交付段；把「证据边界」要求落到 `yield` 返回结构 |
| `html-report` / `html-deck`（32 KB / 108–189 文件） | 本仓 dynamic-ui 已有 CSP 沙箱 iframe + CDN 白名单（`cdnjs`/`esm.sh`/`jsdelivr`/`unpkg`） | 输出契约为自包含 HTML；体积大，建议放 `src/skills` 并设 `hide: true`，仅显式调用（避免撑爆索引） |
| `prd-authoring`（9.3 KB / 3 文件） | 无外部依赖 | 直接可用，仅需确认文档落盘路径走本仓 `local://` 或工作区 |
| `research-guide`（9.4 KB / 3 文件） | 本仓有 `web_search` / `web_fetch` | 工具名映射；去掉品牌口径 |
| `TRAE-code-review`（15.0 KB） | 本仓有 `ide/review/*` 与 `/review` 命令 | 技能只给判定标准，流程编排仍归 `/review` 命令，避免双轨 |
| `TRAE-security-review`（12.7 KB / 2 文件） | 本仓有 `ideSecurityScanStoreCore.ts` + SARIF 落点 | 输出对齐既有 SARIF 结构 |
| `skill-creator`（2.5 KB） | 本仓有 `managedSkills` 写入原语（`ide/autolearn/managedSkills.ts`），**无工具面** | 先补工具（见 5.4），再搬技能 |

### 4.3 不建议搬运

| 技能 | 原因 |
| --- | --- |
| `TRAE-plan-mode` / `TRAE-spec-mode` | 与本仓 `/plan`、`/spec` 规则 + idea 工作流构成三轨。只提取「何时 Plan / 何时 Spec」判定段并入现有 rule |
| `TRAE-browseruse` / `TRAE-browseruse-external` | 本仓 `ide/browser/*` 80+ 文件 + `builtin-prompts/tool/browser.md` 9.8 KB，工具签名（`browser_navigate` 等）与外部版不同，整搬会产出失效调用 |
| `TRAE-computer-use-ptc` | 本仓 `ide/computer/*` 全量 + `tool/computer.md` 8.9 KB。仅「确认策略」段（删除/安装/支付需行动时确认）可评估补入 |
| `lark-*` 30 个 | 依赖 `lark-cli`，本仓无此二进制，搬入即孤儿技能（违反「严禁孤儿功能」） |
| `TRAE-debugger` | 本仓已有 `systematic-debugging` 技能 + DAP `debug` 工具，职责重叠 |
| `TRAE-generate-mini-app` | 本仓无小程序构建链路 |
| `TRAE-product-knowledge` / `deployment` / `plugin-discovery` | 品牌错位或依赖本仓不存在的插件注册表/部署网关 |

## 五、发现与自主使用方案

### 5.1 发现层：切回已有的 omp 等价实现

**现状**：`ideChatService.scanSkillsFromRoot`（`5119`）自行拼装 7 源（入口 `loadWorkspaceDiskSkills` `5165` 附近）→ `assembleAgentSkills`（`5212`）→ `assembleSkillsByProvider`（`skillProviderAssemblyCore.ts:73-116`）。缺失能力：

| 能力 | omp | 本仓 `prompt/skills.ts` | 现网实现 |
| --- | --- | --- | --- |
| 任意目录 `customDirectories` | 有 | **有**（`75`） | 无 |
| 白名单 `includeSkills` | 有 | **有**（`79`） | 无 |
| 黑名单 `ignoredSkills` | 有 | **有**（`81`） | 仅 `manualSkills`（转 hide） |
| managed 最低优先级隔离 | `~/.omp/agent/managed-skills`，priority 5 | **有**（`390-420`） | 混在 `.yuna/skills` |
| 碰撞命名空间化 | `<ns>/<name>` + `~2` 后缀 | **有**（`skillCollision.ts`） | 无（首胜丢弃） |
| symlink 去重（realpath） | 有 | **有**（`336-356`） | 无 |

**方案**：把轮次装配改为调用 `loadSkills`，构造 `SkillSourceDir[]`：

| source.dir | provider | level |
| --- | --- | --- |
| `<root>/.yuna/skills` | native | project |
| `~/.yuna/skills` | native | user |
| `<root>/.claude/skills`、`~/.claude/skills` | claude | project / user |
| `.cursor` / `.opencode` | cursor / opencode | project / user |
| `~/.openclaw/skills` | openclaw（**新增 provider 分支**） | user |
| `<openclaw>/skills` | openclaw | project |
| 插件贡献 / 宿主继承 | plugin | user |

配套改动：

- `skills.ts:199-214` 的 `isSourceEnabled` 增加 `openclaw` 分支（否则 level=user 会被 `userSourceOptIns` 拦成默认关闭）。
- `shared/ide/skillProviders.ts` 的 `SKILL_PROVIDER_IDS` 增 `openclaw`，优先级插在 `plugin(50)` 与 `builtin(60)` 之间取 55，使 openclaw 与内置目录参与同名裁决，替代当前「无冲突才补位」的旁路（`ideChatService.ts:6112-6133`）。
- 删除 `scanSkillsFromRoot`（`5119`）/ `resolveCompatSkillProvider`（`5154`）/ `loadWorkspaceDiskSkills`（`5165`）/ `assembleAgentSkills`（`5212`）四个内联函数，`diskSkillsCompatCore` 保留但改由 `loadSkills` 的 sources 表承载。
- autolearn 产物迁到独立目录（对齐 omp `managed-skills`）：`.yuna/managed-skills/`，provider `managed`，恒最低优先级。

### 5.2 注入层：取消硬截断，改为描述压缩 + 溢出补发

**omp 事实**（逐条锚点）：

- system 索引段无任何截断：`prompts/system/system-prompt.md:42-49`（`Matching skill → MUST read skill://<name> first.` + `<skills>` 一行一条）。
- 描述压缩：`extensibility/skill-descriptions.ts:542-594` —— 短描述（≤100 字符）原样；长描述压成 ≤12 词 / ≤160 字符，SQLite 按 `sha256(prompt+name+description)` 缓存；未命中时用确定性 preview（`191-201`）占位，后台压缩，**渲染同步路径永不等待模型**。
- 压缩提示词：`prompts/skills/compress-description.md`（一句，12 词上限，保留触发词）。
- 溢出补发：`prompts/system/skillful-notice.md` 在 user 侧发完整清单，`session/agent-session.ts:13546-13571` 判定「首轮走 system、非首轮且仅一次走 notice」。
- 会话增量公告：`prompts/system/skill-notice.md` + `session/session-tools.ts:2204-2238`（`takeSkillNotice`，按 `announced/removed` 逐条比对）。
- 总开关：`session/settings.ts:519-530` `cfgSkillful`，默认 true，可 `/skillful` 会话内切换。

**本仓现状**：`renderSkillsIndexBlock`（`systemPromptGovernanceCore.ts:36-81`）三项硬约束（80 字 / 80 条 / 3 KB），模块默认值（`4 KB / 100`，同文件 `12-15`）与调用点传参（`agentMessagePrepCore.ts:1107-1113`）不一致；`prompt/skillRender.ts:239-247` 另有一份无生产调用的 `renderSkillsContractIndex` 双轨实现。

**方案**：

1. 新增 `skillIndexPolicy.ts` 作为唯一真源（`descriptionCap` / `hintMaxWords` / `hintMaxChars` / `maxItems` / `budgetBytes` / 打分权重），删除调用点字面量与模块默认值的分叉，删除 `renderSkillsContractIndex`。
2. 新增 `skillRoutingHintCore.ts` + `skillHintCompressor.ts`，对齐 omp：短描述原样、长描述 12 词压缩、SQLite 缓存、离线/无凭据降级为 preview、失败答案按 `(key, model)` 记忆。
3. 索引头文案改双通道：`Matching skill → MUST read skill://<name> first (or invoke /skill:<name>).`
4. 溢出兜底：超预算条目不再只写「其余 N 条省略」，改为按本地相关性得分排序保留前 N 条，剩余条目以 user 侧轮次块补发一次（对齐 `skillful-notice` 语义），并按会话冻结不重复。
5. 本地相关性打分（`skillRelevanceCore.ts`，零模型调用）：`slug 精确命中(4) + slug 词重叠(3) + 描述词重叠(2) + 近 7 日使用(1) + 曾使用(1)`。

**为什么不直接放大预算**：本机 105 条完整描述约 16.2 KB，全量注入会挤压规则块与小窗口模型的可用空间（项目记忆中已有「system 体量过大被网关静默截断」的事故）。压缩 + 补发是 omp 已验证的折中。

### 5.3 使用层：接线 `/skill:`，补齐可观测

**omp 事实**：`extensibility/skills.ts:805-807` `getSkillSlashCommandName` → `skill:<name>`；`modes/skill-command.ts` 三个函数 `isKnownSkillCommand` / `buildSkillCommandPrompt` / `invokeSkillCommandFromText`；交互侧按 Enter/Ctrl+Q 分流 steer / followUp；正文经 `buildUserSkillPrompt` 走 user-attributed custom message。

**本仓现状**：

- `parseSkillInvocation`（`prompt/skillRender.ts:76-101`）与 `allowsSkillTokens`（`prompt/skillTokens.ts:29-34`）已完备，覆盖开头式 / 嵌式 / `ns/name`，**仅测试调用**。
- `matchSkillPrefix`（`agentMessagePrepCore.ts:467-491`）只识别 `./slug`。
- 自主调用 `read skill://<name>` 不计数，仅 `./slug` 命中写 `uses_count`（`ideChatService.ts:6420-6427`）。

**方案**：

1. 在 `buildTurnSystemAppend`（`ideChatService.ts:6236`）的 `prepareAgentUserTurn` 前插入解析，优先级 `/skill:` > `./slug` > `/command`，命中后复用同一条 user 通道渲染（`renderSkillPromptMessage`）。
2. 正文去重：同 `filePath + mtime + size` 在会话内已注入，则本轮只回短回执（技能名 + 目录 + 「正文本会话已注入」），避免 80K 正文重复计费。
3. 使用计数从「仅 `./slug`」扩展到「`/skill:` 命中 + `skill://` 读取」：在 `ideSkillUrlCore` 成功读取 SKILL.md 时打点，写入既有 `skillSelfImproveCore` 的 `uses_count`（现有点位 `ideChatService.ts:6434` 仅覆盖 `./slug`）。
4. `RestrictedMode` 对齐：索引被门控的模式下同步禁用 `/skill:` 解析与 `skill://` 广告，避免「有通道无索引」。

### 5.4 补齐 `manage_skill`（避免幽灵工具名）

**现状**：`ideToolLoadModeCore.ts:107-111` 把 `manage_skill` 登记为 essential，但全仓库无实现。模型被指向不存在的工具，失败后会诱导编造。

**omp 事实**：`tools/manage-skill.ts` —— `create/update/delete`，`autolearn.enabled` 门控，`create` 时若同名 authored 技能存在则**拒绝**（managed 无法覆盖 authored），成功后触发 `refreshSkills`。

**方案**：按本仓 `ide/autolearn/managedSkills.ts` 已有原语补工具面，行为对齐 omp 三条约束；工具落地前先从 essential 名单移除登记。`learn` 工具（omp `tools/learn.ts`：记忆 + 可选技能同时写入）可作为后续增强，非本期必须。

## 六、波次与文件级落点

| 波次 | 内容 | 落点 | 依赖 |
| --- | --- | --- | --- |
| W1 | 索引口径单一化 + 删除双轨实现 | 新增 `skillIndexPolicy.ts`；改 `systemPromptGovernanceCore.ts:12-15,36-81`、`agentMessagePrepCore.ts:1107-1113`；删 `skillRender.ts:239-247` | — |
| W2 | 描述压缩（RoutingHint） | 新增 `skillRoutingHintCore.ts`、`skillHintCompressor.ts`、SQLite `skill_hints` 表；复用 `ideRoleModels` 的 smol/tiny | W1 |
| W3 | 溢出补发 + 相关性排序 | 新增 `skillRelevanceCore.ts`；改 `skillSessionNoticeCore.ts`（增补发分支）、`systemPromptAssembly.ts:169-178`（轮次块序） | W1 |
| W4 | `/skill:` 接线 + 正文去重 + 使用计数 | 改 `ideChatService.ts:6236-6440`；`agentMessagePrepCore.ts:467-491` 同层扩展；`ideSkillUrlCore.ts` 读取打点 | W1 |
| W5 | 发现层切换到 `loadSkills` + 新增 openclaw provider + managed 隔离 | 改 `ideChatService.ts:5119-5228,6126-6147`、`prompt/skills.ts:199-214`、`shared/ide/skillProviders.ts:16-52`、`ide/autolearn/managedSkills.ts` | 独立 |
| W6 | `manage_skill` 工具 | 新增工具类；改 `ideToolLoadModeCore.ts:107-111` | W5 |
| W7 | 资产搬运（第 4.1 / 4.2 节） | `resources/skills/preinstalled-manifest.json`、`src/skills/*`、`~/.openclaw/skills` | W2（压缩就绪后再搬大体积技能） |

W5 与 W1-W4 无代码耦合，可并行；W7 中 `html-report` / `html-deck`（32 KB）建议在 W2 压缩上线后搬入并设 `hide: true`。

## 七、验收用例

| 编号 | 场景 | 现状基线 | 目标 |
| --- | --- | --- | --- |
| A1 | 105 条候选进索引 | 约 28 条可见，其余静默丢弃 | 全部可寻址；超预算部分经 user 侧补发可见 |
| A2 | `/skill:dynamic-ui 画对比图` | 语法失效，当普通文本 | 正确触发并注入正文 |
| A3 | 同一技能连续两轮触发 | 正文重复注入两次 | 第二轮仅短回执 |
| A4 | 长描述技能（>200 字） | 80 字硬截断，触发词可能丢失 | 12 词路由提示，缓存命中后不再请求模型 |
| A5 | 离线 / 无 smol 模型 | — | 降级 preview，不阻塞不重试 |
| A6 | `.yuna/skills` 下 autolearn 产物 | 与手写技能同权进索引，占约 2 KB | 独立目录 + 最低优先级 + 默认 hide |
| A7 | 同名技能跨源（`.yuna` vs `.claude` vs `~/.openclaw`） | openclaw 不参与裁决 | 依 provider 优先级裁决，其余命名空间化可见 |
| A8 | `manage_skill` 创建同名手写技能 | 工具不存在 | 明确拒绝并说明 managed 不可覆盖 authored |
| A9 | plan 模式 | 索引被门控跳过 | `/skill:` 与 `skill://` 广告同步关闭，无错配 |
| A10 | 自主调用可观测性 | 仅 `./slug` 计数 | `skill://` 读取与 `/skill:` 均计数 |

## 八、风险与回滚

| 风险 | 缓解 |
| --- | --- |
| 切换 `loadSkills` 改变既有同名裁决结果 | W5 单独提交；先用 `prompt/__tests__/skills.test.ts` 的碰撞矩阵验证，再补 7 源真实目录快照测试 |
| 索引头文案变更导致提示词快照批量过期 | W1 单独提交，快照同批更新；`renderSkillsIndexBlock` 保持纯函数可断言 |
| 压缩引入额外计费 | 缓存键含提示词版本；沿用 `costGateCore` 预算闸；`skillful` 式开关可关闭 |
| 相关性排序破坏前缀缓存 | 排序结果参与会话冻结快照（复用 `resolveStableSkillsIndexBlock` 语义） |
| 大体积技能（html-report 32 KB）搬入后吃满预算 | 设 `hide: true`，仅显式调用；W2 上线后再搬 |
| office 四件套覆盖后与预装 manifest 冲突 | 二选一：改 manifest ref（推荐，可更新）或删 manifest 条目改投 `src/skills`，不得双份共存 |

回滚粒度：每波独立提交。`routingHints.enabled=false` 回到 preview；`openclaw` provider 覆盖为 `false` 即回到补位语义；`/skill:` 解析可通过开关摘除而保留 `./slug` 与 `skill://`。

## 九、复核记录（2026-11-26）

基于 vite 最新代码（`9228be8ac → a6273f3ef`，快进 203 提交）复核本方案，结论：**方案整体无出入，仅行号漂移**。

| 复核项 | 结果 |
| --- | --- |
| 203 提交对 14 个技能锚点文件的改动 | 仅 `ideChatService.ts`（+82/-13），且 diff 中零处涉及 skill 关键字；改动为 workpool 生命周期收口、摘要锚点保真（`preserveSummaryAnchors`）、终端输出 spill、轮次空检查点 |
| 发现层 | `prompt/skills.ts`（`loadSkills`/`customDirectories`/`includeSkills`/`ignoredSkills`/managed 入场 L391）、`skillProviderAssemblyCore.ts`、`skillProviders.ts` 逐字节未变 |
| 注入层 | `renderSkillsIndexBlock`（L36）与双口径（L12 `4KB/100` vs 调用点 L1107-1109 `3KB/80`）原样存在 |
| 使用层 | `parseSkillInvocation`（skillRender L76）仍无生产调用；`matchSkillPrefix`（L467）仍只认 `./slug`；`manage_skill` 仍在 essential 名单（ideToolLoadModeCore L108）且无实现 |
| 实测数据 | 105 条候选 / 16.2 KB 描述与上一轮完全一致（17+50+14+24） |
| omp 蓝本 | 快进 266 提交（→`0ba99d7b35`），`skills.ts` / `skill-descriptions.ts` / `skill-command.ts` / `skill-notice.md` / `skillful-notice.md` / `manage-skill.ts` / `learn.ts` 零改动，`cfgSkillful`（settings.ts L519）原样 |
| skill-strategy | 非 git 仓库，无远端更新；台账与搬运判定不受影响 |

行号漂移（已在上文更新）：`loadWorkspaceDiskSkills` 5154→5165（函数体起点 5168）、`assembleAgentSkills` 5198→5212、`mergeInstalledSkillLikes` 6112→6126、`buildTurnSystemAppend` 6222→6236、`isRestrictedModeForSkillsIndex` 5988→6002、索引注入点 6484→6498、usage 统计点 6420→6434。§六 波次表已同步。

新增关联（非出入，实施时可复用）：本批提交合入的 `workspaceIndexSnapshotCore.ts`（531 行，工作区索引快照）与 `tokenizerFragmentCache.ts` 可分别服务于 §5.2 的相关性打分与 §5.1 的扫描缓存，属可选加速项，不改变方案结构。

## 十一、实施记录与终态差异（2026-11-27）

方案已按 W1–W7 全量落地，并在真实模型（`glm-5.3-flash`）上完成 17 项实机验证。以下条目与上文设计**有意不同**，以本节为准。

### 11.1 注入层：取消硬预算（推翻 §5.2「为什么不直接放大预算」）

上文推测「全量注入会挤压规则块」，实测否决：本机 34 条技能全量进索引仅 4474 字节，远小于先前估算的 16.2 KB（估算按未截断原文累加，未计入描述折叠与压缩）。据此改为：

| 项 | 设计值 | 实际终态 |
| --- | --- | --- |
| 索引字节预算 | 4 KB / 调用点 3 KB | 不限制（`SKILL_INDEX_UNLIMITED = Infinity`） |
| 索引条目上限 | 100 / 调用点 80 | 不限制 |
| 单条描述上限 | 80 字符硬截断 | 160 字符（与路由提示字符上限一致） |

调用点仍可显式传 `budgetBytes` / `maxItems` 作为护栏，测试与极端场景保留该能力。附带结果：§5.2 第 4 条的「溢出补发」在默认配置下成为不可达路径（`renderSkillsOverflowBlock` 保留但仅在显式启用预算时生效）。

### 11.2 受管技能：物理隔离且不设 hide

§7 A6 原写「独立目录 + 最低优先级 + 默认 hide」。实际只做前两项：

- `managed` provider 已登记进 `SKILL_PROVIDER_IDS`（优先级 70，低于 `builtin` 60），否则会被兜底成 `claude`，导致来源错标、`legacy` 源关闭时连带隐藏；
- 受管技能**不设 hide**：自动学习产物需要能被模型自主发现才有价值，hide 会让它只在显式 `skill://` 下可用。同名手写技能通过「create/update 直接拒绝 + 删除仅限受管内容」保证不被覆盖。

### 11.3 实机验证暴露的真实缺陷

| 缺陷 | 现象 | 修复 |
| --- | --- | --- |
| 压缩预算不足 | 推理型模型先产出思考内容，256 token 预算被思考吃满，正文为空 → 25 条压缩全部记为不可用，路由提示功能实际完全失效 | 输出预算 256 → 1024 |
| 手写占名空检 | `isNameClaimedByAuthoredSkill` 依赖进程级技能快照，而该快照在生产代码中从未被填充，跨源同名检查恒为空 | `loadWorkspaceDiskSkills` 回填 `setActiveSkills` |
| 迁移每轮全量扫盘 | `migrateLegacyManagedSkills` 在每轮 prep 都遍历 `.yuna/skills` 全部目录 | 进程级一次性标记；失败不标记以便重试 |

### 11.4 验收用例状态（对应 §7）

| 编号 | 结果 | 证据 |
| --- | --- | --- |
| A1 | 通过 | 34 条全量进索引，无省略提示 |
| A2 | 通过 | `/skill:` 触发，技能小节 3/3 |
| A3 | 通过 | 去重核心 5 项判据（同版本判重、文件变更重注入、跨线程隔离等） |
| A4 | 通过 | 160 → 40 字符真实压缩 |
| A5 | 通过 | 模型解析失败降级 preview，不阻塞 |
| A6 | 通过（口径见 11.2） | 落盘 `.yuna/managed-skills/`，手写目录零污染 |
| A7 | 通过 | 同名收敛 1 条，手写胜出 |
| A8 | 通过 | create/update/delete 三条路径均拒绝，原文不变 |
| A9 | 通过 | 受限模式剥离 `manage_skill` 与技能注入 |
| A10 | 通过 | `uses_count` 1 → 2 |

补充验证（超出原设计）：hide 技能不入索引但 `skill://` 仍可寻址（W14）；旧位置受管技能迁移 4 项判据（W11/W12）。

验证脚本：`scripts/skill-e2e/run.mjs`（实机主流程）、`verify-run.mts`（迁移与去重独立进程）、`audit-thread.cjs`（轮次全文审计）。

### 11.5 搬运技能的真实调用验证（2026-11-27 补充）

W1–W14 用的是临时写入的 `e2e-*` 探针技能，**没有覆盖本次搬运进 `src/skills/` 的 9 个技能**。补测前先发现一个部署缺陷：

| 缺陷 | 现象 | 修复 |
| --- | --- | --- |
| 开发态预装产物陈旧 | `build/preinstalled-skills` 停留 11-20 的旧快照，不含任何本次新增技能 → 部署到 `~/.yuna/skills` 的只有 18 条，模型索引里根本没有这些技能 | 重新执行 `pnpm run bundle:preinstalled-skills`（27 条），重启后部署至 27 条 |

> 打包链路已包含该步骤（`scripts/package-timer.mjs` 的「打包预装技能」），但 `build/` 未入库，开发态 `pnpm start` 不会自动重建；新搬运技能后需手动执行一次，否则本机调试看到的仍是旧清单。

补测取真实模型 `glm-5.3-flash`，结果：

| 用例 | 方式 | 结果 |
| --- | --- | --- |
| 索引可见性 | 新线程取 system 快照 | `yuna-code-review`/`yuna-security-review`/`yuna-code-mode-orchestrator`/`gp-agent-handoff`/`prd-authoring`/`research-guide`/`skill-creator` 共 7 个可见；`html-report`/`html-deck` 按 `hide: true` 不出现 |
| 显式寻址 | `read skill://yuna-code-review` | 通过，模型读到正文并复述首条 Basic Rules |
| 自主判断 · 代码审查 | 「对该文件做代码审查」 | 通过，模型自行 `read skill://yuna-code-review` |
| 自主判断 · 安全审查 | 「对该文件做安全审查」 | 通过，模型自行 `read skill://yuna-security-review` |
| 自主判断 · PRD | 「把想法整理成可评审 PRD 结构」 | 通过，自行读取 `prd-authoring` |
| 自主判断 · 技能创建 | 「按什么规则创建这个技能」 | 通过，自行读取 `skill-creator` |
| 自主判断 · 调研 | 「调研向量数据库选型现状」 | 未读取 `research-guide`（WARN）：模型走了 `xd://web__search` 的联网核查路径 |
| hide 技能 | `read skill://html-report` | 通过，索引不可见但可显式寻址 |
| 索引描述长度 | 首位 34 条逐行量 | 超 160 的 0 条 |

调研用例属模型偏好差异而非通道缺陷：`research-guide` 在索引内可见、`skill://` 可读，模型选择了等价的自有搜索通道。其余 8 项全部为真实技能调用，构成搬运技能的正向证据。

### 11.6 重新评估后补搬：plugin-discovery（2026-11-27 第二批）

§4.3 原判「依赖本仓不存在的插件注册表」经复核**不再成立**：本仓已有完整插件生态（`PluginManagerService` 的市场视图/安装记录扫描、`pluginRegistry`、nodeServer `/ide/plugin/rpc` 通道），缺的只是模型工具面。本次补齐：

| 项 | 内容 |
| --- | --- |
| 模型工具 | `searchPlugins`（`src/main/utils/ai/tools/repository/searchPlugins.ts`）：关键词检索市场清单 + 已装插件，合并去重（安装事实覆盖同名市场条目），返回 `installed`/`enabled`/`marketplace` 标注；只读（`readOnly: true`），不含任何安装/启停动作 |
| 注册 | `registerLegacyTools.ts` → `legacy.repository` 命名空间，经 `tool_search` 按需发现 |
| 技能 | `src/skills/plugin-discovery/SKILL.md`：改造为 `searchPlugins` 口径，删除原 `x-trae-main-agent-only` 标记与 `suggest_plugins` 卡片通道（本仓推荐=文本回复插件名+市场名），检索建议/两轮上限/任务契合判定等核心方法论保留 |
| 预装 | manifest 登记 `local: true, autoEnable: true` |

同批将 `TRAE-computer-use-ptc` 的「UI 操作分级确认策略」（四层分级 + 指令信任 + 确认卫生）并入 `resources/builtin-prompts/tool/computer.md`（v1→v2）——本仓已有 computer 工具全量签名但缺这套分级确认规则。

skill-strategy 台账最终态：56 技能中已吸收 16 个（新增 plugin-discovery），其余 40 个维持不搬结论（lark-* 28 个依赖 Trae 插件目录下的 `lark-cli` 二进制，yuna 运行时无此依赖，搬入即孤儿技能）。

## 十二、附录：取数命令

```powershell
# 内置技能元数据
Get-ChildItem src\skills -Directory | ForEach-Object {
  $p = Join-Path $_.FullName 'SKILL.md'
  if (Test-Path $p) { "{0} | {1} bytes" -f $_.Name, (Get-Item $p).Length }
}

# 各运行时技能源条目数
$dirs = @('.yuna\skills', "$HOME\.yuna\skills", '.claude\skills', "$HOME\.openclaw\skills")
foreach ($d in $dirs) {
  $files = Get-ChildItem $d -Directory -ErrorAction SilentlyContinue |
    ForEach-Object { Join-Path $_.FullName 'SKILL.md' } | Where-Object { Test-Path $_ }
  "{0} : {1}" -f $d, $files.Count
}

# dynamic-ui 与外部版的逐文件差异
$a = 'D:\code\skill-strategy\skills\TRAE内置技能\dynamic-ui'
$b = 'src\skills\dynamic-ui'
Get-ChildItem $a -Recurse -File | ForEach-Object {
  $rel = $_.FullName.Replace($a, '')
  $other = Join-Path $b $rel
  if (-not (Test-Path $other)) { "ONLY_TRAE $rel" }
  elseif ((Get-FileHash $_.FullName -Algorithm MD5).Hash -ne (Get-FileHash $other -Algorithm MD5).Hash) { "DIFF $rel" }
}
```
