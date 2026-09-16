# IDE agent 首问 token 体量排查登记（已结案：根因修复并复验通过）

> 来源：2026-09-16 用户提问「其他模型工具首问起步约 18 万 token，本软件（yuna IDE agent）首问 33 万，为什么」。
> 本文为排查进度持久承接载体，后续推进以此为准。

## 〇、结案摘要（2026-09-16 运行时排查）

CDP + start:debug:ide 复现首问（分段体检日志 + provider usage 实测），静态分析「客户端 ≤13 万」的结论**错误**，缺口全部在客户端，共两个失控注入点：

| 元凶                                                                                                                    | pre-fix 实测   | post-fix 实测 | 修复                                                                                                                                            |
| ----------------------------------------------------------------------------------------------------------------------- | -------------- | ------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `.claude/agents/` 97 个子代理 md 全文注入（diskScan 静默扫描 + buildSubagentsSystemAppend 不截断）                      | 1,404,222 字节 | 48,857 字节   | instructions 2000 字符截断 + read_file 引导；块总预算 24KB（超预算仅条目头）；diskScan 补单文件 8 万字符上限（对齐 Async MAX_SKILL_FILE_CHARS） |
| buildWorkspaceTreeSummary 树摘要（搬运失真：每目录一行全量 join，单行无界；Async 原版为一行一文件+深层聚合+150 行硬顶） | 650,772 字节   | 2,757 字节    | 还原 Async 原版结构（workspaceContextExpand.ts：Trie/DFS + depth>=3 且 >10 文件聚合 `dir/ (N files)` + maxLines=150 + truncated 标记）          |

**provider 实测单次首问 input：564,399 → 29,961 token（-94.7%）**。其余假设（多步累计口径、中转注入、压缩失效、thinking 口径）均证伪：首问仅 1 step；客户端组装体量与上游实收一致（分词口径差异）；messages 仅 5KB；reasoning 仅 229 token。

修复文件：`workspaceContextCore.ts`（树摘要重写）、`diskScan.ts`（单文件上限）、`subagentProfileCore.ts`（截断+预算）；测试 `treeSummaryCore.test.ts`、`subagentProfileCore.test.ts` 更新，38/38 通过；typecheck/eslint 通过。对 Async 原版的必要偏离（子代理块聚合预算）已在代码注释登记原因。

## 〇·二、同类隐患加固（2026-09-16 追加）

全量排查 IDE 侧其余注入路径后，另加固三处「单文件有上限、聚合无上限」的同构风险：

| 加固点               | 位置                                                                                                                                                          | 措施                                                                                              |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| 规则目录聚合预算     | `agentMessagePrepCore.ts` 新增 `enforceRulesTotalBudget`，`loadWorkspaceRules` 出口套用                                                                       | 64K 字符聚合预算，超出按序丢弃附 read_file 引导                                                   |
| 系统提示端到端断路器 | `agentMessagePrepCore.ts` 新增 `enforceSystemPromptBudget`，`buildIdeSystemPrompt`（system 静态段）与 `buildTurnSystemAppend`（动态尾）出口套用               | 96KB 总预算，首段（核心身份指令）恒保留，超预算裁剪尾部段附提示；防未来新增注入块无声重演本次事故 |
| 设置域规则块护栏     | `agentMessagePrepCore.ts` 新增 `enforceConfiguredRuleBlocksBudget`（48KB 聚合）+ 单条正文 20K 截断，`prepareAgentUserTurn` 的 always/glob/manual 块合成处套用 | 设置存储内容不受控（用户可粘贴超长规则），头行（规则名）恒保留仅截正文                            |

验证：护栏单测 10 例新增（预算内零介入/超预算裁剪/空态零开销/超长规则截断），相关 260/260 通过；CDP 运行时复验多轮正常会话无感（模型正常思考作答，规则消费链路完好）。已知安全的其余路径：技能（按需注入 80K）、记忆索引（200 行/25KB 双限）、相关记忆（12KB×5）、git 快照（2K）、fork_context（双限）、@ 展开（60K）、插件 markdown（120K）、计划注入（200K）。

## 一、已知事实

| 项         | 值                                                                                     | 来源                                    |
| ---------- | -------------------------------------------------------------------------------------- | --------------------------------------- |
| 对比对象   | 其他模型工具首问 ~18 万 token（仅 4 个 MCP）                                           | 用户口述                                |
| 本方       | 首问 ~33 万 token，纯文本首问、新会话、无 @ 文件、无图片附件                           | 用户确认                                |
| 历史硬数据 | 后台显示 input 363,527 / 缓存命中 361,088（前缀体量确实 ≥36 万）                       | 此前 trace 抓取                         |
| 当前模型   | glm-5.3-flash，走 `oc-custom` 中转（openai-compatible），thinking=high，更大上下文开启 | `%APPDATA%\yuna\ide-yuna-settings.json` |
| MCP 配置   | `mcp.ideServers: []`、`bots.ideServers: []` —— **yuna 未配置任何 MCP server**          | 同上                                    |

## 二、已排除项（按证据）

| 排除项                 | 证据                                                                                                                            |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| MCP 过多（用户主猜测） | 设置存储中 MCP servers 为空；`importThirdPartyConfigs` 仅导入规则（.yuna/rules、.cursor/rules），与 MCP 无关                    |
| @ 文件展开             | 首问纯文本（[expandUserTextWithWorkspaceFiles](../../src/main/utils/aiRuntime/ide/chat/workspaceContextCore.ts) 仅处理 @ 引用） |
| 图片/附件              | 首问纯文本                                                                                                                      |
| 子代理定义无截断注入   | 设置 `agent.subagents: []`，磁盘 `.yuna/` 仅 52 字节 agent.json                                                                 |
| 自定义规则/技能        | `agent.rules/skills/commands` 全为空数组                                                                                        |

## 三、客户端注入总量上限（全部有界）

| 组成                                                                     | 估算（token） | 上限依据                                          |
| ------------------------------------------------------------------------ | ------------- | ------------------------------------------------- |
| 内置工具 schema（30 个：read_file/grep/lsp/terminal/browser_control 等） | ~2-3 万       | ideChatService.ts aiTool 注册处                   |
| 规则全文恒注入（AGENTS.md + .trae/rules + docs/rules always 命中）       | ~3 万         | renderRulesSystemBlock 无截断，本仓库实测文件体量 |
| 记忆召回（top-5 × 120 行/12KB）                                          | ≤6 万         | truncateMemoryBody（relevantMemoryCore.ts）       |
| 树摘要（120 行）+ 记忆索引 + persona + git 快照                          | ~1 万         | 各自均有界                                        |
| **合计**                                                                 | **≤10~13 万** | —                                                 |

**结论：客户端侧撑死 13 万，与 33 万存在 ~20 万缺口，缺口不在客户端代码。**

## 四、剩余嫌疑（待验证）

1. **中转/上游注入**：`oc-custom` 中转或其上游渠道可能给请求拼装巨大系统模板，或统计口径含渠道侧附加内容。
2. **统计口径为整轮累计**：agent 工具循环每步调用都带全量前缀；若后台「模型调用」显示的是整轮多次调用累计（而非单次），10 步循环累计轻松破 30 万，且步步命中同一前缀——与「缓存↓36 万」特征吻合。
3. （低概率）其他未发现的客户端注入路径。

## 五、下一步计划（二分定位）

1. **加分段体检日志**（推荐首选）：发送前统计 system / systemAppend / tools（逐工具）/ messages 各段字节数与 token 估算，一条日志输出。跑一次首问：
   - 日志实发 ~13 万 → 坐实缺口在中转侧或统计口径，与代码无关；
   - 日志实发 ≈33 万 → 存在未发现的注入路径，按日志分段继续归因。
2. 备选：让用户提供后台「模型调用」详情字段（input / cache_read / 调用次数），先验证是否为累计口径。
3. 无论结论如何，可顺带评估的优化点：规则全文恒注入改为按需引用（当前每请求 ~3 万 token 的固定成本）；MCP defer 阈值 10 维持现状（当前无 MCP，不影响）。

## 六、关键代码位置索引

- 首问组装：`ideChatService.ts` → `buildIdeSystemPrompt`（~L6048）、`buildTurnSystemAppend`（~L1625）
- 工具注册（30 个内置）：`ideChatService.ts` ~L2011-5774；MCP defer 阈值 10：~L5771（`deferredMcpTools`）
- 规则全文注入：`agentMessagePrepCore.ts` → `prepareAgentUserTurn` / `renderRulesSystemBlock`
- 记忆召回截断：`relevantMemoryCore.ts` → `truncateMemoryBody`（120 行/12KB）
- @ 展开：`workspaceContextCore.ts` → `expandUserTextWithWorkspaceFiles`（单文件 60k 字符上限）
- 子代理块（instructions 不截断，当前为空池）：`subagentProfileCore.ts` → `buildSubagentsSystemAppend`
- token 压缩治理（已实施）：`chatContextCore.ts`（压缩触发 60% 上限 + 跨轮工具结果预算 15%，见同目录 2026-09-15 技术债文档）

## 七、状态

登记 → 排查（客户端侧已完成，服务端侧待验证）→ 待用户启动「分段体检日志」实施。
