# IDE agent 首问 token 体量排查登记（进行中，待续）

> 来源：2026-09-16 用户提问「其他模型工具首问起步约 18 万 token，本软件（yuna IDE agent）首问 33 万，为什么」。
> 本文为排查进度持久承接载体，后续推进以此为准。

## 一、已知事实

| 项 | 值 | 来源 |
| --- | --- | --- |
| 对比对象 | 其他模型工具首问 ~18 万 token（仅 4 个 MCP） | 用户口述 |
| 本方 | 首问 ~33 万 token，纯文本首问、新会话、无 @ 文件、无图片附件 | 用户确认 |
| 历史硬数据 | 后台显示 input 363,527 / 缓存命中 361,088（前缀体量确实 ≥36 万） | 此前 trace 抓取 |
| 当前模型 | glm-5.3-flash，走 `oc-custom` 中转（openai-compatible），thinking=high，更大上下文开启 | `%APPDATA%\yuna\ide-yuna-settings.json` |
| MCP 配置 | `mcp.ideServers: []`、`bots.ideServers: []` —— **yuna 未配置任何 MCP server** | 同上 |

## 二、已排除项（按证据）

| 排除项 | 证据 |
| --- | --- |
| MCP 过多（用户主猜测） | 设置存储中 MCP servers 为空；`importThirdPartyConfigs` 仅导入规则（.yuna/rules、.cursor/rules），与 MCP 无关 |
| @ 文件展开 | 首问纯文本（[expandUserTextWithWorkspaceFiles](../../src/main/utils/aiRuntime/ide/chat/workspaceContextCore.ts) 仅处理 @ 引用） |
| 图片/附件 | 首问纯文本 |
| 子代理定义无截断注入 | 设置 `agent.subagents: []`，磁盘 `.yuna/` 仅 52 字节 agent.json |
| 自定义规则/技能 | `agent.rules/skills/commands` 全为空数组 |

## 三、客户端注入总量上限（全部有界）

| 组成 | 估算（token） | 上限依据 |
| --- | --- | --- |
| 内置工具 schema（30 个：read_file/grep/lsp/terminal/browser_control 等） | ~2-3 万 | ideChatService.ts aiTool 注册处 |
| 规则全文恒注入（AGENTS.md + .trae/rules + docs/rules always 命中） | ~3 万 | renderRulesSystemBlock 无截断，本仓库实测文件体量 |
| 记忆召回（top-5 × 120 行/12KB） | ≤6 万 | truncateMemoryBody（relevantMemoryCore.ts） |
| 树摘要（120 行）+ 记忆索引 + persona + git 快照 | ~1 万 | 各自均有界 |
| **合计** | **≤10~13 万** | — |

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
