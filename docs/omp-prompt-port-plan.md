# omp 完整提示词 + 执行逻辑搬运方案

> 研究日期：2026-10-12
> 上游参考：oh-my-pi（MIT 协议）
> 现状基线：[oh-my-pi-tool-integration-plan.md](./oh-my-pi-tool-integration-plan.md)（Phase 1 五件套）、[omp-optimization-checklist.md](./omp-optimization-checklist.md)、[omp-optimization-round2.md](./omp-optimization-round2.md)（机制层搬运）
> 目标：把 omp 的**完整提示词**（系统提示词正文 + 全量工具提示词）与**执行逻辑**（模型调研 / 编排 / 工具调用）搬运进 IDE，提升模型执行效率。原则：**能搬尽量搬，保真优先**。

---

## 一、调研结论（关键机制真相，逐点查证）

| # | 事实 | 证据 | 影响 |
|---|------|------|------|
| 1 | 当前只搬了 **5 个 omp 工具**（read/write/edit/grep/glob）的 **description** | `ai/tools/omp/protocol.ts` `OMP_TOOL_NAMES`（5 项） | 31 个内置工具只覆盖 5 |
| 2 | `tool.omp*` 提示词目录条目是**展示/参考用**，不进模型 | `ompProxyTools.ts:77-81` 直接读 `getOmpToolCatalogEntry(tool).description`；无 `catalogToolDesc`/`resolvePromptText` 路径 | 设置面板覆盖 `tool.omp*` **不改变模型所见**（现状 gap） |
| 3 | omp 工具提示词**随工具走**：`import readDescription from "../prompts/tools/read.md"` | 集成方案 §2.3 | **接线一个工具 = 自动搬入其完整提示词**（Phase B 的高杠杆点） |
| 4 | omp `system-prompt.md` 是 **Handlebars 模板**（约 50 处条件/循环：`{{#has tools "task"}}`/`{{toolRefs.read}}`/`{{MAX_CONCURRENCY}}`） | `prompts/system/system-prompt.md`（264 行） | 不能原样放进 IDE 目录（现目录只支持 `{{var}}` 简单插值） |
| 5 | IDE 侧 `agent.system.base`（中文，64 行）**已在精神上搬了** omp 系统提示词主体（Workflow/Rules/交付契约/完成定义/收尾自检） | `resources/builtin-prompts/agent/system-base.md` | 系统提示词属「增强」而非「从零搬」 |
| 6 | IDE 自有工具名与 omp 不同：`read_file/list_dir/run_command/TaskCreate/request_user_input/wait_agent`… | `ideChatService.buildIdeToolSet`（3037 行起） | omp 提示词里的 `bash/find/todo/think/ast_*` 在 IDE 无对应，需**能力映射** |
| 7 | IDE 已有等价自研物的部分（task 子代理 / plan / compaction / memory / 多源搜索） | 见优化清单「已实施」 | 避免重复搬运 |

**核心结论**：① 「提示词」真正的增量在两处——**omp 系统提示词正文（需解析 Handlebars 后按 IDE 能力裁剪注入）** 与 **未接入工具的完整提示词（随 Phase B 接线自动获得）**；② 「执行逻辑」的增量在**更多 omp 工具**与**模型调研/编排**。

---

## 二、差距清单（omp 全量资产 vs IDE 现状）

### 2.1 提示词

| 资产 | omp 位置 | 现状 | 处置 |
|------|---------|------|------|
| 系统提示词正文 | `prompts/system/system-prompt.md`（264 行，8 节） | ❌ 未搬（IDE 有中文精简等价） | **A1** 解析后按 IDE 能力搬入 |
| 项目上下文尾部块 | `prompts/system/project-prompt.md`（66 行） | ⚠️ IDE 有自研 `project-context` | 跳过（已等价） |
| 工具提示词 | `prompts/tools/*.md`（76 个） | ⚠️ 仅 5 个（随接线） | **A2** 目录登记 + **B** 随工具接线生效 |
| 工具完整文档 | `docs/tools/*.md`（35 个） | ❌ | A2 附带入目录（参考） |
| 子代理定义 | `prompts/agents/{task,scout,reviewer,security-reviewer}.md` | ⚠️ IDE 有自研 subagent | C 评估 |
| advisor | `prompts/advisor/*.md`（6） | ❌ | **C2** |
| plan-mode | `prompts/system/plan-mode-*.md`（7） | ⚠️ IDE 有自研 plan | C 评估 |
| auto-thinking | `prompts/system/auto-thinking-*.md`（3） | ✅ 机制已搬 | — |
| goals | `prompts/goals/*.md`（5） | ✅ 机制已搬 | — |
| internal-urls | `prompts/internal-urls/*.md`（15） | ❌（IDE 无 scheme 体系） | ⚪ 不适用 |

### 2.2 执行逻辑

| 子系统 | omp 位置 | 现状 | 处置 |
|--------|---------|------|------|
| 工具运行时 | `tools/index.ts` `BUILTIN_TOOLS`（31） | ⚠️ 5 | **B** |
| ├ `bash` | `tools/bash.ts`（持久 shell + 内进程 coreutils） | ❌ | **B1** |
| ├ `ast_grep`/`ast_edit` | `tools/ast-*.ts` + `crates/pi-ast` | ❌（方案预留） | **B2** |
| ├ `todo`/`wait`/`ask` | `tools/{todo,wait,ask}.ts` | ⚠️ IDE 有自研 | C 评估 |
| ├ `lsp` | `tools/lsp.ts` | ⚠️ IDE 有 `lsp_diagnostics` | C 评估 |
| ├ `web_search`（23 源） | `web/search/` | ⚠️ IDE 有自研多源 | C 评估 |
| 模型调研 | `config/model-registry.ts` + `packages/catalog` KDL compat | ⚠️ IDE 自研网关（无集中 compat 表） | **C3** |
| 编排：task/advisor/plan/goals | `task/ advisor/ plan-mode/ goals/` | ⚠️ 部分机制已搬 | **C1/C2/C4** |
| 上下文：compaction/session | `session/ compaction/` | ⚠️ IDE 自研 DB 架构 | ⚪ 架构不同 |
| Rust crates | `crates/` | 经 worker 直调（仅 5 工具用到） | 随 B 扩展 |

---

## 三、搬运方案（修正版：A → B → C）

> 修正说明：初版推荐 A→B→C；深挖后确认「omp 工具提示词随工具接线自动获得」（发现 3），故 **A 与 B 的最优边界调整为**：A 先搬「系统提示词增量 + 提示词目录登记基建」，B 再「扩工具（顺带拿到各自完整提示词）」，C 收口「编排 + 模型调研」。

### 方案 A｜提示词增量搬运（纯资源 + 轻接线，低风险）

- **A1 系统提示词正文**：把 omp `system-prompt.md` 的 8 节**解析为 IDE 可用的静态文本**（Handlebars 条件按 IDE 能力档位**预解析/裁剪**），落 `resources/builtin-prompts/agent/omp-core.md`（key `agent.omp.core`，英文原味）；仅 **omp 模式**下由 `buildIdeSystemPrompt` 追加；与现有中文 `agent.system.base` 并存（英文规则块补充）。
  - 能力映射表（A1 关键）：`read/write/edit/grep/glob`→omp 原名（omp 模式已存在）；`bash`→`run_command`；`task`→`TaskCreate` 族；`todo`→IDE todo（若有）；`ask`→`request_user_input`；`lsp`→`lsp_diagnostics`；`find`/`ast_*`/`think`/`wait`→**跳过（IDE 无对应，裁剪该节）**。
- **A2 工具提示词目录登记**：`OMP_PROMPT_SYNC_TOOLS` 从 5 → 覆盖**所有已接线工具 + omp 白名单扩充后新增工具**；`omp-tool-catalog.json` 扩展为**全量工具**（name/description/parameters），保证设置面板可见可覆盖。
  - **依赖发现 3**：新增工具时描述随接线自动获得，A2 只做「目录登记 + 面板展示 + 覆盖生效」。
- **A3 覆盖生效修复**：让 `tool.omp*` 覆盖**真正作用于模型**（`ompProxyTools` 改走 `resolvePromptText('tool.omp<Name>', entry.description)`），消除「面板可改但无效」的现状缺陷。

### 方案 B｜工具执行扩展（中高风险，含协议/worker/审批）

- **B1 `bash`**：白名单 + worker 注册 + IDE 代理（审批门复用 `run_command` gate key）+ `run_command`/`terminal` 与 bash 的关系决策。
- **B2 `ast_grep` / `ast_edit`**：结构化搜索/改写，预览 → 申批 → 落盘（对齐 omp `xd://resolve` 语义）。
- **B3 新工具提示词**：随 B1/B2 自动进入目录（A2 登记）。
- 每项：`OmpToolName` 白名单 + worker `BUILTIN_TOOLS` 注册 + `ompProxyTools` + `ideOmpTools` 审批/白名单映射 + 冒烟。

### 方案 C｜编排与模型调研（最高成本，逐项评估）

- **C1** task 子代理编排（worktree 隔离 / typed yield）对齐 IDE 自研 subagent。
- **C2** advisor 旁路模型（第二模型逐轮审阅 + 输出隔离）。
- **C3** model registry / compat rules 集中化（替换 IDE 散落判定）。
- **C4** plan-mode 文件化 handoff、goals 预算细化。

---

## 四、Phase A 详细设计（本次实施）

### 4.1 新增/修改文件

| 文件 | 变更 |
|------|------|
| `resources/builtin-prompts/agent/omp-core.md` | **新增**：omp 系统提示词正文（英文，按 IDE 能力预解析） |
| `src/main/utils/ai/tools/omp/proxy/ompProxyTools.ts` | **改**：description 走 `resolvePromptText('tool.omp<Name>', entry.description)` |
| `src/main/utils/aiRuntime/ide/prompts/ompPromptSyncCore.ts` | **改**：同步清单 5 → 全量（或按已接线集） |
| `src/main/utils/aiRuntime/ide/chat/ideChatService.ts` | **改**：`buildIdeSystemPrompt` 在 `isIdeOmpMode()` 时追加 `agent.omp.core` |
| `src/main/utils/aiRuntime/ide/prompts/__tests__/runtimeBaseline.test.ts` | **改**：新增 key 基线 |
| `src/main/utils/ai/tools/omp/proxy/__tests__/ompProxyTools.test.ts` | **改**：覆盖生效断言 |

> ⚠️ `omp-core.md` 的 `defaultText` 若走 `catalogPromptText` 注入，需避免与 `agent.system.base` 重复段落（可用 `systemPromptGovernanceCore.dedupeAlwaysApplyRulesWithSources` 去重，已有能力）。

### 4.2 omp 系统提示词 → IDE 能力映射（A1 核心表）

| omp 节 | 处置 | 理由 |
|--------|------|------|
| RFC2119 / XML 权威声明 | 搬 | 通用 |
| Engineering | 搬（去 mermaid/svg/reactions 条件块） | 通用工程准则 |
| Personality | 跳过（IDE 有 persona 体系） | 已等价 |
| Skills & Rules | 跳过（IDE 有自研技能索引） | 已等价 |
| Internal URLs | 跳过 | IDE 无 scheme |
| Tool Inventory | 换为 IDE 实际工具清单 | 名称不同 |
| Tool Policy / General / Tool I/O | 搬 | 通用 |
| Specialized Tools | 按映射裁剪（read/edit/write/grep/glob/lsp/run_command 保留，find/bash/ast 裁剪） | 能力匹配 |
| Exploration | 搬 | 通用 |
| AST | 跳过（IDE 暂无 ast 工具） | B2 后再启用 |
| Delegation + gates | 搬（映射 task→TaskCreate 族） | 通用（IDE 有子代理） |
| Workflow 1-6 | 搬（Verify 节按 IDE 能力裁剪 web/computer） | 通用 |
| Delivery / completeness / evidence / yielding | 搬（IDE base 已有中文版，去重） | 通用 |
| Critical | 搬 | 通用 |

### 4.3 实施记录（2026-10-12，A1 已落地）

| 变更 | 文件 | 状态 |
|------|------|------|
| omp 系统提示词正文（英文，按 IDE 能力解析） | `resources/builtin-prompts/agent/omp-core.md`（新增） | ✅ |
| omp 模式条件注入 `agent.omp.core` | `ideChatService.buildIdeSystemPrompt`（+`isIdeOmpMode` 导入） | ✅ |
| 基线断言 | `runtimeBaseline.test.ts`（+key 断言） | ✅ |
| 设计文档 | 本文件 | ✅ |

验证：`lint:changed` 通过、`rules:check` 通过、`typecheck` 通过、`runtimeBaseline` 8/8 通过。
待办：A2（目录扩量，依赖 B 接线）、A3（`tool.omp*` 覆盖生效修复，涉分层需评估）、B/C。

### 4.4 实施记录（2026-10-12，Phase B 第一步：只读 ast_grep 已落地）

| 变更 | 文件 | 状态 |
|------|------|------|
| 白名单新增 `ast_grep`（worker 经 BUILTIN_TOOLS 自动覆盖） | `ai/tools/omp/protocol.ts` | ✅ |
| 目录新增 `ast_grep` 条目（与 worker 同源逐字节对齐） | `ai/tools/omp/proxy/omp-tool-catalog.json` | ✅ |
| 设置面板提示词同步扩至六件套（`tool.ompAstGrep`，受 A3 覆盖生效） | `ompPromptSyncCore.ts` + `settingsActionsRpc.ts` | ✅ |
| 只读语义：工作区外 path 拒绝、不触发审批 | `ideOmpTools.ts`（复用既有只读逻辑） | ✅ |
| dump 脚本扩至 Phase 2 工具集 | `build/ide-tool-poc/dump-tools.ts` | ✅ |
| 真实 Bun worker 冒烟新增 ast_grep 用例（AST 内核执行验证） | `ompSmoke.real.test.ts` | ✅ |

**关键工程发现（版本对齐）**：`bundle-omp.mjs` 从 `build/ide-tool-poc/package.json` 读取版本，但 worker 实际打包用的是 **staging（`build/omp`）的 node_modules 版本（实测 18.2.5）**，与 `ide-tool-poc` manifest（18.6.0）不一致。**目录必须按 staging 版本 dump**（`build/omp` 内 dump），否则新旧工具描述/参数出现版本漂移。实测：staging(18.2.5) dump 与现有 5 件套逐字节一致，`ast_grep` 在两版本间亦一致。

### 4.5 验收与测试

- jest：`runtimeBaseline`（新 key 存在、目录规模不回归）；`ompProxyTools`（覆盖生效）；`ompPromptSyncCore`（清单/去空）。
- `pnpm run typecheck` + `eslint`（仅改动文件）+ `pnpm run rules:check`。
- 冒烟：`YUAN_AI_TOOLS_MODE=omp` CDP 会话，断言 system prompt 含 omp-core 段；设置面板可见 omp 全量目录。
- 遵循项目规则：无 any、注释中文、无孤儿功能、逐文件检查。

---

## 五、决策点

### 已按 Sir「按推荐来」锁定

| # | 决策 | 采纳 |
|---|------|------|
| 1 | 主目标 | A→B→C 顺序 |
| 2 | 语言/命名 | 保留 omp 英文原文 + omp 原名；与中文 `agent.system.base` 并存 |
| 3 | 系统提示词形态 | 新增独立块 `agent.omp.core`，omp 模式条件注入 |
| 4 | 已有等价物 | A 阶段跳过；C 阶段再评估 |
| 5 | 执行粒度 | worker 直调 omp 原版（保真 100%） |

### 仍需 Sir 确认（阻塞 B/C，不阻塞 A）

| # | 决策点 | 选项 |
|---|--------|------|
| Q1 | A1 注入形态 | (a) 独立英文块并存（推荐）/ (b) 仅抽取 IDE 缺失节并入 `agent.system.base` |
| Q2 | A2 目录范围 | (a) 仅已接线工具（无孤儿）/ (b) omp 全量 31 工具（参考语料，但部分未接线） |
| Q3 | B1 bash 归属 | (a) omp `bash` 替换 IDE `run_command` / (b) 并存新增 `bash` |
| Q4 | 是否接受「预解析静态文本」而非运行时 Handlebars 渲染 | (a) 接受（推荐，简单）/ (b) 引入渲染层（保 1:1 自适应） |

---

## 六、风险

| 风险 | 等级 | 对策 |
|------|------|------|
| 英文 omp 系统提示词与中文 base 语义重复致 token 膨胀 | 中 | 段级去重（systemPromptGovernanceCore）+ 仅 omp 模式注入 |
| 预解析静态文本失去 omp 自适应（模型/能力变化） | 中 | Q4 决策；后续可升级渲染层 |
| 新增工具触发协议/审批面漂移 | 中 | 白名单 + 冒烟 + fail-loud |
| omp 日更导致 shim 漂移 | 中 | 版本锁定 + 冒烟门禁 |
| 孤儿功能 | 高 | A2 采 (a) 仅接线工具；每项接线 + CDP 验证 |
