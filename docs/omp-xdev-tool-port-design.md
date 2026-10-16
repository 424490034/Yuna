# omp 工具面 + internal-URL 协议搬运方案（MCP / Skills / 内建工具全量对齐）

> 日期：2026-10-16
> **加急**：优先推进（Sir 2026-10-16 指定，先出设计文档）
> 上游参考：oh-my-pi `ToolLoadMode` + `xd://` 设备 + internal-URL 协议路由 + skills `skill://`（MIT）
> 落点：yuna IDE Agent（`src/main/utils/aiRuntime/ide/chat`）
> 结论先行：把 omp 的「**工具分层（essential/discoverable）+ internal-URL 协议路由（`xd://`/`skill://`/`mcp://`… 全经 `read`/`write` 承载）**」整体搬到 yuna。工具数组逐字节稳定 ⇒ 前缀缓存不破 ⇒ 工具/技能**发现即可同轮读取或调用**，彻底移除「自下一轮对话起可用」约束。

---

## 一、问题（Why）

### 1.1 现象

新会话第一轮 system prompt 出现大量约束：「未在工具列表中列出的 mcp__ 工具本轮不可直接调用 …… 搜到的工具对外登记，将自下一轮对话起可用」（`ideChatService.ts:7906-7910`、`10756-10760`）。用户诉求：**首轮/本轮发现后应能立即使用**。

### 1.2 根因：前缀缓存

`ideChatService.ts:7974-7975` 已注明成因：工具集在 wire 序最前，轮内变更会使 system 与全部历史缓存前缀失效，故新工具推迟到下一轮。推导：请求体顺序为**工具定义 → system → 历史**，供应商 prefix cache 要求前缀逐字节一致才命中；`tool_search` 命中后若当场把工具塞进数组 ⇒ 前缀整段作废 ⇒ 本轮全量重算。约束是「原生 schema 必须进工具数组」这一架构选择的副作用。

### 1.3 放大问题：工具面 / 技能面各自为政

yuna 现状工具与技能走三条互不相干的通道：MCP 工具进数组（超阈值延迟发现）、内建工具直挂数组、技能靠 `./slug` 触发把正文灌进 system（`ideChatService.ts:2665-2755`）。omp 用**统一的 internal-URL 协议**把这三者收敛到 `read`/`write` 一个传输层，是本方案的对照目标。

---

## 二、现状机制（yuna，已核对）

| 面 | 落点 | 行为 |
|----|------|------|
| 工具装配 | `buildIdeToolSet()`（`ideChatService.ts:3199`） | 每轮重建；web/kb/memory/goal/MCP/IDE 五件套混合 |
| MCP 注入 | `ideChatService.ts:7782-8002` | 逐工具 `aiTool(jsonSchema)` 注入，登记 `registeredMcpMeta` |
| 阈值延迟装配 | `deferredMcpTools()`（`chatContextCore.ts:1671`） | `mcp__` > 10 时剥离未发现工具，仅留 `tool_search` |
| 发现入口 | `tool_search.execute`（`ideChatService.ts:7927-8001`） | 关键词检索；命中登记但**轮内不改工具集** |
| 跨轮持久化 | `chatRpc.ts:3043-3048` | per-thread `discoveredTools`，下一轮回传 |
| plan/ask 剥离 | `ideChatService.ts:10740-10753` | 剥离 MCP + `tool_search` |
| 内建五件套 | `ideNativeTools.ts` | `read`/`write`/`edit`/`grep`/`glob`/`ast_grep` 原名注入，执行走 IDE worker RPC |
| 技能 | `ideChatService.ts:2665-2769` | `.yuna/skills/<slug>/SKILL.md`；`./slug` 触发 → 正文灌 system；可读根白名单放行 skill 目录 |

---

## 三、参考实现（omp，已核对）

| 机制 | 上游落点 | 说明 |
|------|---------|------|
| `ToolLoadMode` | `tools/essential-tools.ts` | `essential`（顶层常驻）vs `discoverable`（默认）；核心名单 read/write/bash/edit/glob/find/eval/task/wait/learn/manage_skill/context_notes |
| 各工具默认档 | `tools/*.ts` | essential：read.ts:988 / write.ts:492 / bash.ts:595 / glob.ts:120 / edit:index.ts:330 / eval.ts:359 / learn.ts:66 / manage-skill.ts:47 / wait.ts:58；discoverable：grep.ts:420 / todo.ts:725 / ask.ts:574 / ast-grep.ts:180 / memory-*.ts / gh.ts:144 / debug.ts:580 / checkpoint.ts:61 / security-scan.ts:111 / lsp/tool.ts:187 等 |
| 顶层豁免 | `tools/xdev.ts:58-73` | `XDEV_KEEP_TOP_LEVEL`（todo/yield/ask/grep/web_search）恒留顶层；`XDEV_TRANSPORT_TOOLS`（read/write）永不可挂载 |
| `xd://` 设备协议 | `tools/xdev.ts:1-31,85-88` | discoverable 工具移出数组，经 read/write：`read xd://`（列表）/ `read xd://<tool>`（docs+schema）/ `write xd://<tool>`（执行）；dispatch 取「顶层 + mounted」并集 ⇒ **同轮可用**、零 schema 重复 |
| docs 策略 | `tools/settings.ts:912-958` | `tools.xdev`(默认 true) / `tools.xdevDocs`(`inline`/`builtins`/`catalog`，默认 catalog) / `tools.xdevInlineDevices`；预算 48,000/10,000/200 |
| internal-URL 路由 | `internal-urls/*-protocol.ts`、`registry-helpers.ts`、`router.ts` | 统一 scheme 体系：`xd://` `skill://` `mcp://` `local://` `memory://` `history://` `rule://` `omp://` `agent://` `artifact://` … 全经 read/write |
| skills | `tools/manage-skill.ts`（essential）、`extensibility/skills.ts`、`extensibility/skill-descriptions.ts`、`internal-urls/skill-protocol.ts` | 技能由 `skill://<name>` 读取；`manage_skill`（essential）增删改；描述清单进 prompt |
| 挂载/变更与前缀缓存 | `session/session-tools.ts:235-269` | 挂载集变化走隐藏 notice；base prompt digest 冻结；mid-session 变更轮到 rebuild 吸收 |
| MCP 异步连接 | `mcp/tool-bridge.ts:771`、`internal-urls/mcp-protocol.ts:203-210` | `DeferredMCPTool` 延迟连接解析（调用时等连接）；system 先于 MCP 发现构建，mcp:// 恒公告 |

### 3.1 omp internal-URL scheme 全清单（18 handler / 19 scheme，供范围选定）

| scheme | 用途 | yuna 对应承载 |
|--------|------|--------------|
| `xd://` | discoverable 工具设备：列表 / docs+schema / 执行 | 工具集（**核心**） |
| `skill://` | 技能 `SKILL.md` / 目录内相对路径 / MCP 广播技能资源 | `.yuna/skills/<slug>/` |
| `mcp://` | MCP server 资源读取 | MCP 运行时 |
| `memory://` | 记忆读写（memory root） | `.yuna/memory` |
| `rule://` | 规则内容 | `.yuna/rules` + 设置域规则 |
| `history://` | agent transcript（会话历史 markdown + agents 索引） | 会话历史（`chatRpc`） |
| `agent://` | 子代理输出（`<id>.md`，含运行中状态/进度） | 子代理（`subAgentCore`） |
| `artifact://` | artifact 原始文本 | 需评估（yuna 暂无对等物） |
| `attachment://<N>` | 会话图片附件 | 多模态附件 |
| `local://` | 本地可写 scratch（会话临时目录） | 设备写落点（采用 omp 设计） |
| `proc://` | 后台进程 / 异步任务（daemon snapshot、job list/cancel/mode/send） | 异步任务（`ideAsyncJobs`） |
| `omp://` | 内置文档（embedded docs 列出/读取） | 内置文档（如有） |
| `cfg://` | 设置视图（读/写，写需审批） | IDE 设置（agent 域等） |
| `conflict://` | git merge-conflict 块（读/写 splice） | 需评估（git 冲突） |
| `security://` | 安全扫描结果 | 需评估 |
| `vault://` | 凭据 / vault | 需评估（secrets） |
| `ssh://host/path` | 远程 SSH 文件/目录（read/search/write） | 需评估（yuna 无 ssh 宿主） |
| `issue://` `pr://` | GitHub issue/PR（缓存 + live `gh list`） | 需评估（gh 集成） |

> 依赖 yuna 既有子系统的「高相关」项：`xd://`、`skill://`、`mcp://`、`memory://`、`rule://`、`local://`、`proc://`、`history://`、`agent://`、`attachment://`。

---

## 四、目标与非目标

### 4.1 目标

1. 消除「工具搜到后需等下一轮」：发现后**同轮可读/可调**。
2. 工具数组整轮逐字节稳定，前缀缓存命中率不降。
3. **统一工具面**：MCP 工具、内建/扩展工具、技能全部经 internal-URL 协议收敛到 `read`/`write` 传输层（对齐 omp）。
4. 支持 MCP 工具规模化（数十~上百）无 schema 爆炸。
5. 保留既有能力：逐工具审批、写前快照、文件徽标、plan/ask 剥离、子代理/团队同栈。

### 4.2 非目标

- 不改 MCP 连接/鉴权/曝光决策语义（仅改呈现与调用通道）。
- 不做公网暴露；不改会话存储模型与压缩实现。
- 不一次移植 omp 全部 20 个 scheme（按需子集，见 D8）。

---

## 五、已确认决策（Sir 2026-10-16）

| # | 决策 | 取值 |
|---|------|------|
| D1 | scheme 命名 | **沿用 `xd://`** |
| D2 | 发现入口 | **以 `read xd://` 列表为主**（替代 `tool_search` 关键词检索） |
| D3 | 内联阈值 | **全量 omp**：非 essential 工具**全部** discoverable，无「≤N 内联」特例 |
| D4 | 分层范围 | **MCP + skills + 工具全量遵循 omp 重构** |
| D5 | docs 预算 | **沿用 omp**：总 48,000 / 单设备 10,000 / 外部描述 200 字节 |
| D6 | 子代理/团队 | **纳入首期** |

### D7 工具分层：`loadMode: 'essential' | 'discoverable'`

- essential（顶层常驻）：IDE 五件套（read/write/edit/grep/glob/ast_grep）+ web_search/web_fetch + kb__* + memory_read + goal + task/wait + 技能管理工具。
- discoverable（走 `xd://`）：全部 `mcp__*` + 其余低频内建/扩展工具（对齐 omp 各工具默认档）。
- 默认规则对标 `defaultLoadModeForToolName`：核心名单显式 essential，其余默认 discoverable。
- 顶层豁免：**完全遵循 omp `XDEV_KEEP_TOP_LEVEL`**（`todo`/`yield`/`ask`/`grep`/`web_search`），yuna 对应工具按同名单恒留顶层。

### D8 统一传输层：internal-URL 协议路由（借道 `read`/`write`）

- 在 yuna 引入协议路由（对应 omp `internal-urls/`），discoverable 工具与技能均以 URL 经 `read`/`write` 承载：
  - `read xd://` → 设备清单（发现，**主入口**，D2）
  - `read xd://<tool>` → docs + JSON schema
  - `write xd://<tool>` → 执行（content 为 JSON args，经 schema 校验）
  - `read skill://<name>[/<path>]` → 技能正文/资源（替代/并存 `./slug` 正文灌 system）
- **scheme 范围**：**首期 = 高相关 10 项**（`xd://` `skill://` `mcp://` `memory://` `rule://` `history://` `agent://` `proc://` `local://` `attachment://`）；**二期 = 其余 8 项**（见 §11）。完整清单见 §3.1。
- `local://` 可写 scratch：**直接采用 omp 完整设计**（受控 scratch 根；设备写落点）。
- 技能：**完全改走 `skill://`**（遵循 omp），`./slug` 正文灌 system 退役为兼容兜底。
- 需落地：`ideNativeTools.ts` 的 `read`/`write` 增协议路由（仅 IDE 模式）；新增协议路由核心 + 各 scheme handler。

### D9 同轮可用：删除「下一轮」语义

- 工具数组稳定 ⇒ `read xd://` 列出的设备**同轮**即 `write xd://<tool>` 执行。
- **删除**「自下一轮对话起可用」文案（`ideChatService.ts:7910`、`7998`、`10759`）与跨轮 `discoveredTools` 持久化（`chatRpc.ts:3043-3048`）。
- `tool_search` 关键词检索**移除**（D2 改 `read xd://` 列表）；如保留则仅作设备内二次筛选，不再挂「下一轮」语义。

### D10 docs 策略与预算

- `toolDocs.mode = 'inline' | 'builtins' | 'catalog'`（**默认 `catalog`，严格对齐 omp**）；预算总 48,000 / 单设备 10,000 / 外部描述 200。
- system 段改造：合并现有 `mcpHintBlock`（`ideChatService.ts:10756-10760`）为「xd 设备 docs 段」；与 `toolDefinitionStabilityCore` 协同保证前缀稳定。

### D11 审批与渲染

- 设备写走 `write` 审批门时保留 MCP 逐工具审批（`gateMcpToolCall` / `resolveIdeMcpToolExposure`）；解析设备 **tier**（对应 omp `XdevDispatch.tier`）避免只读设备误审批。
- 渲染层新增设备调用投影，委派被包裹工具渲染器；审批卡按被包裹工具呈现。

### D12 兼容与灰度

- 开关 `agent.xdevTools`（默认 true）；关闭退回现状（顶层 schema 内联 + 阈值延迟装配）。
- plan/ask 继续剥离写类 + MCP + 设备执行（`ideChatService.ts:10740-10753` 同步改造）。
- 子代理（`ideChatService.ts:6444` 递归）与团队（`ideTeamOrchestrator`）**首期同栈改造**（D6）。

---

## 六、迁移步骤（分阶段）

| 阶段 | 内容 | 产出 |
|------|------|------|
| P0 契约与实测 | 冻结首期 10 scheme、伪路径语法、args 校验契约、错误码；实测 `read`/`write` 扩展对 IDE 官方契约影响 | 契约文档 + 结论 |
| P1 工具分层 | 工具定义加 `loadMode`；核心登记 essential；MCP/其余默认 discoverable；顶层豁免名单 | 纯函数 + 单测 |
| P2 协议路由 | 新增 internal-URL 路由核心 + `xd://` handler（list/docs/dispatch）+ tier 解析 | 路由核心 + 单测 |
| P3 read/write 接线 | `ideNativeTools.ts` read/write 接入协议路由（仅 IDE 模式） | 接线 + 单测 |
| P4 docs 策略 | `toolDocs.mode` + 预算；system 段改造（合并 mcpHintBlock） | prompt 段 + 单测 |
| P5 同轮可用 | 删「下一轮」文案与跨轮 `discoveredTools`；移除/降级 `tool_search` | 行为 + 单测 |
| P6 技能对齐 | `skill://` handler；技能经 read 读取；`manage_skill` 式 essential 工具；`./slug` 兼容 | 技能链路 + 单测 |
| P7 审批/渲染 + 同栈 | 设备 tier 审批；渲染投影；plan/ask 剥离；子代理/团队同栈改造 | 全链路 + 单测 |
| P8 验证 | Jest 单测 + `start:debug:ide` CDP 端到端（同轮发现→执行、缓存命中、技能读取、审批闭环、子代理/团队） | 验证报告 |

---

## 七、影响面（Files to change）

| File | Action | Description |
|------|--------|-------------|
| `src/main/utils/aiRuntime/ide/chat/ideUrlRouterCore.ts` | New | internal-URL 协议路由核心：scheme 注册 / 解析 / 分发（对照 omp `internal-urls/`） |
| `src/main/utils/aiRuntime/ide/chat/ideXdevCore.ts` | New | `xd://` 设备：list/docs/dispatch/tier 解析（对照 `deferredMcpTools` 零依赖范式） |
| `src/main/utils/aiRuntime/ide/chat/ideSkillUrlCore.ts` | New | `skill://` handler：技能名→SKILL.md/相对路径解析 |
| `src/main/utils/aiRuntime/ide/chat/chatContextCore.ts` | Edit | `deferredMcpTools` → xd mount 计划；移除 tool_search 骨架 |
| `src/main/utils/aiRuntime/ide/chat/ideChatService.ts` | Edit | `buildIdeToolSet` 分层；MCP 改设备挂载；删「下一轮」文案；`mcpHintBlock` 改 xd docs 段；plan/ask 同步 |
| `src/main/utils/aiRuntime/ide/chat/ideNativeTools.ts` | Edit | read/write 接入协议路由（仅 IDE 模式） |
| `src/main/utils/aiRuntime/ide/chat/agentMessagePrepCore.ts` | Edit | 技能链路与 `skill://` 对齐（保留 `./slug` 兼容） |
| `src/main/utils/nodeServer/server/ideAsync/chatRpc.ts` | Edit | 移除/改造 per-thread `discoveredTools` 持久化 |
| `src/renderer/packages/ide/.../tool renderer` | Edit | 设备调用渲染投影 + 审批卡 |
| `src/main/utils/aiRuntime/ide/team/ideTeamOrchestrator.ts` | Edit | 团队同栈改造（D6） |
| `docs/omp-xdev-tool-port-design.md` | — | 本文档 |
| `docs/omp-xdev-tool-port-verification.md` | New（P8） | CDP 端到端验证记录 |

---

## 八、风险与边界

| 风险 | 说明 | 缓解 |
|------|------|------|
| 污染 IDE 官方 read/write 契约 | `ideNativeTools.ts` 注明 read/write 契约与 IDE 官方一致 | 仅 IDE 模式启用；伪路径与官方路径命名空间隔离 |
| 只读设备误审批 | `write` 是写类工具，设备写只读工具会误判需审批 | 设备 tier 解析，只读放行 |
| 渲染层改造面大 | 现有工具卡片/审批卡按原生工具渲染 | 委派被包裹工具渲染器；分批 + 灰度 |
| system 段膨胀 | 内联 docs 顶高预算 | 默认 `catalog`（一行摘要），按需 `read xd://<tool>` |
| 技能链路回归 | 现有 `./slug` 正文灌 system 语义变化 | 保留 `./slug` 兼容路径；`skill://` 为增量 |
| 全量 discoverable 的发现往返 | 每次冷启多一次 `read xd://` | docs `builtins`/`inline` 模式可选内联核心 |
| 与既有变更交叠 | 与 `ide-tool-surface-expansion`、`ide-context-engineering`、`ide-agent-external-gateway` 交集 | 实施前对齐冲突点 |
| 子代理/团队未同步 | 同栈复用漏改致行为不一致 | 首期一并改造 + 回归 |
| 迁移不可逆 | 工具呈现语义整体变化 | `agent.xdevTools` 开关灰度，可回退 |

---

## 九、决策收敛

### 9.1 已确认（Sir 2026-10-16）

- scheme 命名：沿用 `xd://`。
- 发现入口：`read xd://` 列表为主（移除 `tool_search` 关键词检索）。
- 内联阈值：全量 discoverable（无内联特例）。
- 分层范围：MCP + skills + 工具全量对齐 omp。
- docs 预算：总 48,000 / 单设备 10,000 / 外部描述 200。
- 子代理/团队：纳入首期。
- `local://`：直接采用 omp 完整设计。
- 技能：完全改走 `skill://`。
- 顶层豁免：遵循 omp。
- `toolDocs.mode` 默认：`catalog`（严格对齐）。
- **scheme 范围：首期 = 高相关 10 项；二期 = 其余 8 项（见 §11）**。

### 9.2 待决策

（无。设计阶段决策已全部收敛；实现细节留待 build 阶段细化。）

---

## 十、验收标准

1. 新会话首轮：工具/技能**发现后同轮可读/可调**，无「自下一轮对话起可用」文案。
2. 同轮工具数组逐字节稳定（前缀缓存不失效）：CDP 相邻请求工具段比对一致。
3. MCP 工具 ≥ 30 时 schema 体量不线性膨胀（对比现状）。
4. `read xd://` 可列设备、`read xd://<tool>` 可取 docs+schema、`write xd://<tool>` 可执行。
5. `read skill://<name>` 可读技能正文；`./slug` 兼容不回归。
6. 逐工具审批、写前快照、文件徽标、plan/ask 剥离语义保持（回归通过）；子代理/团队一致。
7. `agent.xdevTools=false` 时行为退回现状。
8. 主进程逻辑具备 Jest 测试且通过；typecheck / lint / `pnpm run rules:check` 通过。

---

## 十一、二期范围（本期不做）

首期仅落地「高相关 10 项」scheme。以下 **8 项移入二期**，按 yuna 对等能力就绪度分档推进：

| scheme | 用途 | 二期推进前提（yuna 对等能力） |
|--------|------|------------------------------|
| `omp://` | 内置文档（embedded docs 列出/读取） | 建立「内置文档索引」（对应 omp `docs-index` / `omp-scope`） |
| `cfg://` | 设置视图（读/写，写需审批） | 设置读写统一入口 + 审批宿主 |
| `conflict://` | git merge-conflict 块（读/写 splice） | 暴露冲突块登记与 splice 能力 |
| `security://` | 安全扫描结果 | 引入安全扫描子系统 |
| `vault://` | 凭据 / vault | secrets / vault 管理层就绪 |
| `artifact://` | artifact 原始文本 | 定义 artifact 存储与寻址 |
| `ssh://host/path` | 远程 SSH 文件/目录（read/search/write） | 引入 SSH 宿主配置与连接管理 |
| `issue://` `pr://` | GitHub issue/PR（缓存 + live `gh list`） | 接入 `gh` / GitHub 缓存 |

**二期原则**：

- 复用首期已建的 internal-URL 路由核心与 `read`/`write` 接线，**仅新增 scheme handler**，不改传输层。
- 每个 scheme 的就绪门槛 = yuna 具备对等子系统；无对等能力者**不硬造**（严禁 mock / 占位实现）。
- 二期启动前重新做一次 design 收敛（各 scheme 的读写语义、审批边界、预算）。

---

## 十二、搬运策略（优先复制 → 其次改写 → 最后重写）

### 12.1 总原则

1. **能复制不重写**：omp 源码（本地 `D:\code\oh-my-pi`，MIT）可直接取用；先最大化「复制档」，其次「改写」，最后才「重写」。
2. **复制 ≠ 逐字照抄**：受仓库硬规则约束，复制档单元落地前**必须**完成后处理（见 12.4）——
   - 注释改**中文**（仓库要求逐函数/变量中文注释）；
   - **去溯源**：不得出现 `omp` / `oh-my-pi` 或参考项目字样（`scripts/check-comment-sanitize.mjs` 机械拦截，`pnpm run rules:check`）；
   - import / 类型别名替换为 yuna。
3. 逐组件定档（12.3），判据见 12.2。
4. **MIT 合规**：对外分发需在 `THIRD-PARTY-NOTICES` 保留归属，**不写进代码注释**（与去溯源不冲突）。

### 12.2 定档判据

| 判据 | 档位 |
|------|------|
| 纯函数、零/低频依赖、无 UI、无运行时单例 | **复制** |
| 结构可照搬，但依赖单一「可映射」yuna 子系统 | **改写** |
| 绑定 omp 运行时单例 / TUI / 专有装配点，或属 yuna 专有链路 | **重写** |

### 12.3 逐组件定档（首期 10 scheme）

| 组件 | omp 源 | yuna 落点 | 档 |
|------|--------|-----------|----|
| URL 解析纯函数 | `internal-urls/parse.ts` | `ideUrlParseCore.ts` | **复制** |
| 协议类型定义 | `internal-urls/types.ts` | `ideUrlRouterTypes.ts` | **复制** |
| 注册助手 | `internal-urls/registry-helpers.ts` | 并入路由核心 | **复制** |
| 文件资源/包含校验 | `internal-urls/filesystem-resource.ts` | `ideUrlFsResourceCore.ts` | **复制** |
| 默认档映射 | `tools/essential-tools.ts` | 并入分层核心 | **复制**（换名单） |
| xd 纯函数（renderDocs / parseDeviceArgs / listing / docs / 计划） | `tools/xdev.ts`（不含 dispatch） | `ideXdevCore.ts` | **复制** |
| xd mount / 豁免判据 | `tools/xdev.ts`（`isMountableUnderXdev` / `XDEV_*`） | 并入 `ideXdevCore.ts` | **复制** |
| 路由分发 | `internal-urls/router.ts` | `ideUrlRouterCore.ts` | **改写**（注册表接 yuna） |
| `xd://` handler | `internal-urls/xd-protocol.ts` | `ideXdevProtocol.ts` | **改写**（去 omp 专有 device） |
| xd dispatch + tier | `tools/xdev.ts`（`dispatchXdevTool`） | `ideXdevCore.ts` | **改写**（tier 接 yuna gate） |
| `skill://` handler | `internal-urls/skill-protocol.ts` | `ideSkillUrlCore.ts` | **改写** |
| `mcp://` handler | `internal-urls/mcp-protocol.ts` | `ideMcpUrlCore.ts` | **改写** |
| `memory://` handler | `internal-urls/memory-protocol.ts` | `ideMemoryUrlCore.ts` | **改写** |
| `rule://` handler | `internal-urls/rule-protocol.ts` | `ideRuleUrlCore.ts` | **改写** |
| `history://` handler | `internal-urls/history-protocol.ts` | `ideHistoryUrlCore.ts` | **改写** |
| `agent://` handler | `internal-urls/agent-protocol.ts` | `ideAgentUrlCore.ts` | **改写** |
| `proc://` handler | `internal-urls/proc-protocol.ts` | `ideProcUrlCore.ts` | **改写** |
| `local://` handler | `internal-urls/local-protocol.ts` | `ideLocalUrlCore.ts` | **改写**（采用 omp 设计） |
| `attachment://` handler | `internal-urls/attachment-protocol.ts` | `ideAttachmentUrlCore.ts` | **改写** |
| read/write 协议路由接线 | — | `ideNativeTools.ts` | **改写** |
| 工具集装配分层 | — | `buildIdeToolSet` | **重写** |
| 系统段 docs 策略 / 预算 | `tools/settings.ts` + `session-tools.ts` | — | **重写** |
| 删「下一轮」语义 / `discoveredTools` | — | `ideChatService` / `chatRpc` | **重写** |
| 技能链路改造 | — | `agentMessagePrepCore` | **重写** |
| 渲染层设备投影 / 审批卡 | — | renderer | **重写**（React vs TUI） |
| 子代理 / 团队同栈 | — | `ideTeamOrchestrator` | **重写** |
| 设置开关 | `config/settings` register | — | **重写** |

**档位统计**：复制 ≈ 7 · 改写 ≈ 13 · 重写 ≈ 7。

### 12.4 复制档统一后处理（机械 SOP）

1. 取源 → 落到 yuna 目标文件；
2. 替换 import（`@oh-my-pi/*` → yuna 相对路径 / yuna 类型）；
3. 类型别名映射（`AgentTool` → yuna `AnyAgentTool`、`ToolSession` → yuna 上下文…）；
4. 注释**全部改写为中文**（保留语义，删溯源/项目标识）；
5. 对齐仓库风格（函数前一行注释、结尾换行）；
6. `pnpm run rules:check` + 目标文件 `tsc` / `eslint` 通过。

### 12.5 改写档对接矩阵（omp 依赖 → yuna 对应）

| omp 依赖 | yuna 对应 |
|----------|-----------|
| `MCPManager` 单例 | yuna MCP 运行时（`resolveAssistantMcpTools` / `McpClientRuntime`） |
| `AgentRegistry` / agent artifacts | `subAgentCore` / `subAgentTasks` |
| `history`（session JSONL） | `chatRpc` 会话历史 |
| `async/job-control` | `ideAsyncJobs` |
| `memories` / memory root | `.yuna/memory` |
| `capability/rule` | 设置域规则 + `.yuna/rules` |
| `skills.ts` | `.yuna/skills/<slug>/SKILL.md` 链路 |
| `config/settings` register | yuna 设置域（agent 域） |
| attachment 存储 | yuna 多模态附件 |
| scratch 根 | 采用 omp `local://` 设计 |

### 12.6 重写档理由

均绑定 omp 运行时/UI/装配点或属 yuna 专有链路，**无源可复制**：工具集装配（`buildIdeToolSet` 与 omp 装配点不同）、系统段 docs 集成（yuna prompt 装配/预算/缓存机制独有）、「下一轮」语义删除（yuna 专有）、技能链路（`.yuna/skills` 专有）、渲染层（React vs TUI）、子代理/团队（yuna orchestrator）、设置开关（yuna 设置体系）。

### 12.7 与 P0–P8 对齐

| 阶段 | 主要档位 |
|------|----------|
| P1 工具分层 | 复制（名单 + 豁免） |
| P2 路由核心 + `xd://` | 复制 + 改写 |
| P3 read/write 接线 | 改写 |
| P4 docs 策略 | 重写 |
| P5 同轮可用 | 重写 |
| P6 技能 `skill://` | 改写 + 重写 |
| P7 审批/渲染 + 同栈 | 改写 + 重写 |
| P8 验证 | —（测试全部按 yuna jest 重写） |
