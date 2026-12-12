# 第十二期 OMP 同步（round 12）轨道 03：扩展 / MCP / Skills / 插件 / Hooks / 斜杠命令 / 注册表

> 状态：**只读分析，未修改业务代码，未建 worktree，未运行 pnpm / build / test**。
> 上游：`D:\code\oh-my-pi` @ `ec6b512c22`（v19.5.1+34）。
> 区间：`2c974c4c29..HEAD`（约 2572 commits）。交付目标 **v19.5.1**（tag `v19.5.1` = `1260b67459`）。
> 下游：`D:\code\me\yuan-platform`（branch `vite`，Electron React+TS IDE）。
> 落点：`src/main/utils/aiRuntime/{mcp,skills,plugins,prompt,ide}/`、`src/shared/ai/`、`src/renderer/packages/ide/src/features/yuna/`。
> 风格对齐：`docs/omp1期/evidence/phase11-03-ext-mcp-skills.md`（round 11 基线 `2c974c4c29`）。

---

## 1. 变更概览

> 标注 `[in-tag]` = 已发布于 v19.5.1（≤ 交付目标）；`[post-tag]` = tag 之后未发版提交，仅无争议才登记/跟随，默认待决。

### 1.1 MCP 传输与宿主（本轨重点）

- `[in-tag]` **legacy Streamable HTTP GET 监听流可后台重连**：`http-upstream.ts` 新增 `#reopenSSEListener` 与重连预算（`MAX_IDLE_SSE_RECONNECTS=3`、退避 25ms~30s）；有 `Last-Event-ID` 则续传，无事件 id 则新开 GET 监听；每次事件可解析批消息 `sseJsonRpcMessages`，`id:`/`data:` 视为活跃、裸 `retry:` 不计。修复「服务端逐事件关闭通知流 / 未分配 event id 的 legacy 服务器」通知永久丢失（`http-upstream.ts:345/391`，changelog 19.4.4 `#21699`）。
- `[in-tag]` **双 era stdio 服务器「discover-first」探测**：`probeStdio` 先 `initialize` 再 `server/discover`，当后者被拒（`-32601`）时新开进程以 `server/discover` 作首请求重探（`discoverFirst`），解决 TS SDK v2 `serveStdio` 把连接钉在首个请求 era 而被误判为 handshake-era 的问题（`peers.ts:906/957`，changelog 19.4.4 `#21673`）。
- `[in-tag]` **管理端状态收敛**：`manager.ts` 新增 `#isServerIdle`/`#emitDisconnectedIfIdle`，取消/失败/重连早退时补发 `disconnected`/`failed`，连接横幅与 spinner 正确落地；`connected` 事件只在「owner 会话已持有工具」后发出（`published`）（`manager.ts`，changelog 19.4.7 `#22202`）。
- `[in-tag]` **服务器级 `platforms` 字段**：`MCPServerConfig.platforms?: NodeJS.Platform[]`，非本平台条目在发现期被丢弃并在 `/mcp list` 的「Other platforms」列出（`mcp/types.ts`、`config.ts`，changelog 19.4.3 `#20909`）。
- `[in-tag]` **会话级服务器放行清单**：`mcp.allowedServers`（`--only-mcp` 一次性）非空时其余 server 全部不加载；`mcp.acpServers` 让 ACP 会话额外从磁盘加载具名 server（`mcp/settings.ts`、`config.ts`、`manager.ts`，changelog 19.4.3 `#19573`/`#16783`）。
- `[in-tag]` **按 agent 的 MCP 作用域**：新增 `mcp/server-scope.ts`（`scopeMCPManager`/`unscopeMCPManager`/`intersectMCPServers`），子 agent 只见「自身声明 ∩ 父级可访问」；工具、instructions、资源、通知全部裁剪，越权直接报错（`server-scope.ts`，changelog 19.4.9 `#8599`）。
- `[in-tag]` `mcp/timeout.ts` 删除不再使用的 `createMCPTimeout`/`MCPTimeoutOperation`（死代码清理）。

### 1.2 MCP 工具 schema（`properties` 修复）

- `[in-tag]` **`normalizeEmptySchemas` 只沿 schema 位置递归**：旧实现遍历对象每个键并把空 `{}` 改写为 `true`，导致一个名字恰好叫 `properties` 的字段，其自身的属性映射被整体改写为 `true`，破坏工具参数 schema。修复后 `properties`/`$defs` 等 map 键内的属性名按 schema 处理，不再误伤（`packages/ai/src/utils/schema/wire.ts`，`#22536`，commit `7a4fdc4204`）。

### 1.3 Skills 安装 / 作用域

- `[in-tag]` **显式 `--skill <path>`**：`loadSkillPath` 支持技能目录 / `SKILL.md` 文件 / 技能根，`withExplicitSkills` 以显式声明覆盖同名发现技能（`extensibility/skills.ts`，`#8766`，commit `91be0a8307`）。
- `[in-tag]` **agent `skills` 允许清单**：`filterSkillsByAllowlist` 按 `Bun.Glob` 过滤子 agent 可见技能（`[]` 表示全无），随复活/插件升级保留（`skills.ts`，`#21665`/`e440107609`）。
- `[in-tag]` **扩展隐藏技能**：`ctx.hideSkill`/`ctx.unhideSkill`/`ctx.skills`，隐藏项不进 `<skills>` 列表但 `skill://`、`/skill:<name>` 仍可加载（`extensions/types.ts`，`#21279`）。
- `[in-tag]` **RichText 技能原子**：`splitSkillDraft`/`parseSkillInvocation(richText)` 支持富文本草稿中的技能 chip 与参数拆分（`skills.ts`，`ed93236f4a`）。

### 1.4 扩展运行时：审批、子 agent、异步任务

- `[in-tag]` **扩展可代答工具审批**：新增 `ctx.resolveToolApproval(approvalId, answer)` / `ctx.getPendingToolApprovals()`；`tool_approval_requested` 携带 `approvalId`/`prompt`/`answerable`/`signal`，`tool_approval_resolved` 增加 `approvalId`/`by`；首答获胜，宿主对话框收到通知关闭；provider 安全校验、受限目录与无 UI 宿主仅宿主可答（`extensions/{types,runner,wrapper}.ts`、`tools/approval.ts` 的 `ApprovalBroker`，`#21356`，commit `895a9d45cc`/`58f8b483d6`）。
- `[in-tag]` 扩展 `ctx.startAsyncJob` / `ctx.startAgent`（后台作业、外部 agent 登记为子 agent，`#20785`/`#20818`）、`ctx.getContextBreakdown`（`#14208`）。
- `[in-tag]` `enabledExtensions` 设置 + `disabledExtensions` 改为 `merge:"append"`（项目层叠加全局；`[]` 仍清空），`cfgDisabledExtensions = disabled ∖ enabled`；`/extensions` 不再把项目禁用写回全局，被其他层压制/放开的开关显示原因（`extensibility/settings.ts`，`#22389`，`0cd1160e2e`/`31cebd1df4`/`e0d5c841c1`）。
- `[in-tag]` 插件加载：Windows RedirectionGuard 下 Bun 把 `ERROR_UNTRUSTED_MOUNT_POINT` 映射成 `EUNKNOWN`，视为可读根拒绝并跳过插件（带 warning），不再崩溃（`plugins/loader.ts`，`#14315`）。

### 1.5 Hooks / 共享事件

- `[in-tag]` `shared-events.ts` `tool_result.content` 升级为 `UserContentBlock`（text/image/audio/video 引用）；`auto_compaction_*` 的 `action` 增 `spotlight`/`smolscan`。
- `[in-tag]` 审批超时/取消、ACP 工具许可请求 `tool_approval_requested`/`resolved`（`#18637`）等事件语义（下游为自研 hooks schema，见 §4）。

### 1.6 斜杠命令 / 命令注册 / 补全

- `[in-tag]` **内联斜杠命令与子命令**：`runInline`/`getInlineArgumentCompletions`/`inlineAction`，`executeInlineBuiltinSlashCommand`/`dispatchBuiltinSlashCommand`，Enter 运行选中命令而保留草稿，Tab 补全/运行高亮子命令；聚焦子 agent 时按 `resolveSubagentCommand` 过滤（`autocomplete/autocomplete.ts`、`builtin-registry.ts`，`#21787?`，commit `cc70b2496d`）。
- `[in-tag]` **斜杠命令按 frecency 排序**：agent.db schema v7 增加 frecency 列（指数衰减），文本命中并列时按 frecency 破平（`autocomplete/autocomplete.ts`、`agent-storage.ts`，commit `6e8a4ab1b7`）。
- `[in-tag]` **`/model`、`/switch` 速度后缀**：`splitCliModelSpeed` 解析 `:<speed>`（如 `opus:high:fast`），`setModelSpeed` 会话级；`/model`、`/switch` 与 `@model`/`^model` mention 共用模型面板（`builtin-modes.ts`、`builtin-completions.ts`，`85003b0165`/`eca5412f32`/`023984cf47`/`202325521c`）。
- `[in-tag]` **`/slow` 无参切换**：移除 `status` 子命令，行为对齐 `/fast` 的 bare-toggle（commit `3a9f9bb8b6`）。
- `[in-tag]` **`@mcp:` → `@int:`（Integrations）**：mention 作用域改名，列出可提及的 eval prelude（Computer use / Browser）再列 MCP 资源；主题符号 `mention.mcp` → `mention.integration`（`autocomplete/mentions/sources/integrations.ts` 取代 `mcp.ts`，`#21531`，commit `dbcf02bc87`）。
- `[in-tag]` `/compact <mode>` 的补全与提示按 `offersSpotlightCompaction()` 收窄（不给不可用项）。
- `[post-tag]` `/fast` `/ultrafast` 回退与提示（`b5e15a9ea9`/`581c521189`/`6ef085418f`：被拒回退 Fast、无该档时报不可用并建议 `/fast on`）——**tag 之后**。
- `[post-tag]` `/tan` 先命名前即在 Tern 显示卡片（`a37272ee7f`）、`/effort persistent`（`b4245732f1` 持久思考档，`b424...` 映射 Codex wire effort）——**tag 之后**。
- `[in-tag]` `/sampling` 持久采样覆盖（`temperature`/`top_p`/`top_k`，随会话恢复；`246aaec28e`）。

### 1.7 `.omp/commands/**`

- `[in-tag]` `fix-issues.md`、`review-prs.md` 文案微调（工作流提示），非运行时契约。

---

## 2. P0（1 项）

| 级别 | 改动 | 上游证据 | 下游现状 | 判定说明 |
|---|---|---|---|---|
| **P0** | legacy GET SSE 监听流关闭后**自动重连**（有游标续传、无事件 id 新开监听、批消息解析） | `packages/coding-agent/src/mcp/host/http-upstream.ts:345`（`#runSSEListener`）、`:391`（`#reopenSSEListener`）、`:38`（`MAX_IDLE_SSE_RECONNECTS`）；changelog 19.4.4 `#21699`；commit `7de7408012`（merge `eee510b805`） | `src/main/utils/aiRuntime/mcp/host/remoteHttp.ts:346` `#listenLoop` 读到流结束即退出、仅清 `#sseConnection`（`:312`/`#readListener`；`:297` `startSSEListener` 由 `peers.ts:150` 调用），**不重连、不续 Last-Event-ID** | 大量 legacy Streamable HTTP（rmcp / TS SDK 等）逐事件关闭通知流或不下发 event id；下游首次流关闭后 resources/updated、日志、进度、server→client 请求等通知**永久静默**（工具 POST 调用仍可用，故非会话死亡，但通知语义已坏）。phase11 仅做到「不误判死亡」，本轮才闭环，判 P0 |

---

## 3. P1（3 项）

| 级别 | 改动 | 上游证据 | 下游现状 | 判定说明 |
|---|---|---|---|---|
| **P1** | 双 era stdio「discover-first」重探（TS SDK v2 `serveStdio` 把 era 钉在首请求） | `mcp/host/peers.ts:906`（`probeStdio`）、`:957`（`discoverFirst`）；changelog 19.4.4 `#21673`；commit `e4f72852cc`（merge `eacc7612e5`） | `host/peers.ts:457` `probeStdio` 仍为「先 initialize 再 discover」，无 `discoverFirst`（`grep discoverFirst` = 0） | SDK v2 双 era 服务器被误判 handshake-era，可能导致 era 能力错配或每会话独立起进程而非共享；新版 rmcp/TS SDK 生态常见 |
| **P1** | MCP 会话级服务器放行清单 `mcp.allowedServers` / `--only-mcp`，及 `mcp.acpServers` | `mcp/settings.ts`（`cfgMcpAllowedServers`/`cfgMcpAcpServers`）、`config.ts`（`allowedServers`）、`manager.ts`（透传）；changelog 19.4.3 `#19573`/`#16783` | 下游 `McpServerConfig` 无 `allowedServers`（`grep` = 0）；仅有 `disabledServers`/`enabledServers` 与按 agent 的 `AgentMcpConfig`（`resolveAssistantMcpTools.ts`） | 缺少「整会话只允许具名 server」这一安全边界与 `--only-mcp` 一次性开关；ACP 额外加载磁盘 server 的能力未见对应 |
| **P1** | 扩展代答工具审批（`ctx.resolveToolApproval`/`getPendingToolApprovals` + `ApprovalBroker`，首答获胜） | `extensibility/extensions/{types,runner,wrapper}.ts`、`tools/approval.ts`；`#21356`；commit `895a9d45cc`/`58f8b483d6`/`018c96cb7f`/`3c83a09112` | 下游有**渲染层 gate**：`aiRuntime/ide/chat/agentInteractionCore.ts`（`resolveToolApproval`/`tool_approval_request`/超时/agentId·threadId）；但**未通过扩展/插件上下文暴露**，非上游 `ExtensionContext.resolveToolApproval` 契约 | 下游审批由 UI 闭环，插件无法代答（远程设备/协作转答场景缺失）；接入点与现有 `cordis`/`dsh` 运行时需对齐 |

---

## 4. P2 / P3 / N-A

| 级别 | 改动 | 上游证据 | 下游现状 | 判定 |
|---|---|---|---|---|
| **P2** | 服务器级 `platforms`（跨平台跳过并在 `/mcp list` 列出） | `mcp/types.ts`、`config.ts`；changelog `#20909` | 下游 `McpServerConfig` 无 `platforms` | 缺；跨平台配置可加 skip 语义 |
| **P2** | 按 agent `mcp:` 作用域（工具/指令/资源/通知裁剪 + 链路交集） | `mcp/server-scope.ts`（`scopeMCPManager`/`intersectMCPServers`）；changelog `#8599` | 下游有 `AgentMcpConfig`（`mcpServerIds`+`mcpMode`+`excludedServerIds`）与 `resolveAssistantMcpTools`，概念已覆盖，缺「子 agent 取交集 / 通知过滤」细化 | 部分具备 |
| **P2** | Skills：显式 `--skill <path>` + agent `skills` glob 允许清单 + 扩展 `ctx.hideSkill` | `extensibility/skills.ts`（`loadSkillPath`/`filterSkillsByAllowlist`/`isSkillListed`）；`#8766`/`#21665`/`#21279` | 下游 `SkillService` 有安装/启用/`enableForAllAgents`，agent 侧有 `manualSkills` glob 与 `inheritedSkillOverrides`；无 `--skill` 显式路径、无扩展 hide | 部分具备 |
| **P2** | 插件加载 Windows `EUNKNOWN`（RedirectionGuard）跳过 | `plugins/loader.ts`；`#14315` | 下游 `pluginFs.ts`/`pluginDiscoveryVersion.ts` 未见 `EUNKNOWN` 特判（需复核 cordis 加载路径） | 缺/待核 |
| **P2** | `shared-events` `tool_result.content: UserContentBlock`（audio/video）+ `auto_compaction_*` 增 `spotlight`/`smolscan` | `extensibility/shared-events.ts`；audio 原生输入 `70a428cdf5`[post-tag] | 下游 hooks 为自研 schema（`ide/hooks/*`），有 `additionalContext`，事件 kind 与形状不同 | 自研契约，需产品确认 |
| **P2** | `enabledExtensions` / `disabledExtensions` 分层合并、`/extensions` 显示锁定原因 | `extensibility/settings.ts`；`#22389` | 下游以 `disabledExtensions`（含 `skill:<name>`）+ 插件 `pluginToggle` 管理，无 `enabledExtensions` 叠加语义 | 缺；分层语义需评估 |
| **P2** | `manager` 连接横幅/健康检查 abort 收敛 + 先发工具后发 `connected` | `mcp/manager.ts`（`#isServerIdle`/`#emitDisconnectedIfIdle`/`published`）；`#22202` | 下游 `McpService`/`McpClientRuntime`/`mcpProgressDisplayCore` 自有进度，语义相近 | 部分/TUI 专属 |
| **P2** | `@int:` Integrations mention（Computer/Browser prelude）+ `mention.mcp`→`mention.integration` | `autocomplete/mentions/sources/integrations.ts`；`#21531`；commit `dbcf02bc87` | 下游 `composerMcpAssets`/`@` mention 为文件/agent/命令模型，无 `@mcp:`/`@int:` | 缺；产品增量 |
| **P2** | 斜杠命令内联执行 + frecency 排序 + `/switch`·`/model` 速度后缀 + `/slow` bare-toggle + `/compact` spotlight 补全收窄 | `autocomplete/autocomplete.ts`、`builtin-modes.ts`、`builtin-registry.ts`、`builtin-completions.ts`；`cc70b2496d`/`6e8a4ab1b7`/`85003b0165`/`3a9f9bb8b6` | 下游自研命令集（`shared/ai/agentSlashCommands.ts`：compact/context/export/share/speak/…），无上述命令；composer 菜单/子命令补全自成体系 | 产品增量，Electron 入口需重设计 |
| **P3** | `/fast` `/ultrafast` 回退与提示、`/tan` 命名前卡片、`/effort persistent` 持久思考档 | `b5e15a9ea9`/`581c521189`/`6ef085418f`、`a37272ee7f`、`b4245732f1` | 下游 `serviceTier*` 已有 ultrafast 档位核心（降级省略已实现），但无 TUI 交互与 persistent 档 | **post-19.5.1**，默认待决 |
| **N-A** | MCP 工具参数 `properties` schema 被误改写 | `packages/ai/src/utils/schema/wire.ts`（`normalizeEmptySchemas`）；`#22536`；commit `7a4fdc4204` | 下游 `mcp/mcpToolBridgeCore.ts:53` `normalizeSchemaNode` **按 schema 位置分类递归**（`classifySchemaChild`+`insideSchemaMap`），`properties` 内属性按 schema 处理，**不受该缺陷影响** | 已具备/不适用 |
| **N-A** | `omp update` 签名构建清单校验 + 禁止降级 | `#22420`；commit `644feb5a4b` | 下游 Electron 自更新链路，非本轨文件范围；OMP 是 CLI 自更新 | 不适用本轨 |
| **P3** | `.omp/commands/{fix-issues,review-prs}.md` 文案 | 无运行时契约 | 下游无对应命令文件 | 记录 |

---

## 5. 破坏性 / 协议 / 依赖

### 5.1 MCP 协议 / 传输
1. **GET 监听重连契约**：发起 `GET Accept: text/event-stream` 后，流结束不等于逻辑会话结束；客户端应以 `Last-Event-ID`（若有）续传，否则新开监听，并以 `retry` 退避、限制无消息重连次数。下游若实现须保留「lost session 由下一次 POST 404 暴露」的既有判据。
2. **双 era 探测顺序**：对 stdio 服务器，`initialize` 成功后若 `server/discover` 返回 `-32601`（MethodNotFound），需以新进程 `server/discover` 作首请求重探；否则会误钉 era。
3. **服务器级 `platforms`** 与 **会话放行清单 `mcp.allowedServers`** 属于新的配置/发现语义：非空放行清单时其余 server「不存在」（而非不可调用）。
4. **按 agent MCP 作用域**：子 agent 的可见集 = 自身声明 ∩ 父级可访问；越权 `mount/unmount/restart/read` 抛错。

### 5.2 Skills / 扩展
1. `--skill <path>` 以显式声明**替换**同名发现技能（含 `--no-skills` 下的加载）。
2. agent `skills` 允许清单：缺省（undefined）= 全部；`[]` = 全无；元素按 glob。
3. `ctx.hideSkill` 仅影响 `<skills>` 列表与通知，不阻止 `skill://`/`/skill:` 加载。
4. `disabledExtensions` 语义从「层替换」变为「**append 叠加**」：项目层不能再整体覆盖全局禁用，需用 `enabledExtensions` 反选；`disabledExtensions: []` 仍清空。SDK 读写接口拆分（`cfgDisabledExtensionList` 写、`cfgDisabledExtensions` 只读有效集）。

### 5.3 扩展审批 API（新契约）
- `tool_approval_requested`：`{ approvalId, prompt{text,choices}, safetyChecks?, answerable, signal? }`。
- `tool_approval_resolved`：`{ approvalId, approved, by: 'extension' | 'local' }`；首答获胜，宿主对话框收到通知关闭；已批准后 abort 仍报 `approved:true` 但工具结果显示 abort。

### 5.4 斜杠 / 补全
- mention 作用域 `@mcp:` → `@int:`（破坏性改名）、主题符号改名。
- `/slow` 移除 `status` 子命令（破坏性：`/slow status` 不再识别）。
- `/model`、`/switch` 接受 `:<speed>` 后缀；`SlashCommandSpec` 增加 `inline`/`inlineArgumentCompleter`/`modelArgument`。

### 5.5 依赖 / 环境
- 插件依赖安装（`install --production --ignore-scripts`）属 round 11 已收敛项，本轮无新增契约（下游已具备 `DEPENDENCY_INSTALL_ARGS`）。
- `platforms` 依赖 `NodeJS.Platform`；Windows `EUNKNOWN` 判定仅 `win32` 分支匹配。

---

## 6. 测试与验收

> 本报告只读，未运行测试。落地时按下述口径补验。

- **MCP GET 重连**：假 legacy server 在每次事件后关闭流（有/无 event id 两例）→ 后续通知持续送达；`retry:` 退避生效；无消息连续重连达上限后停止；会话丢失仍由 POST 404 触发。
- **双 era 探测**：SDK v2 钉 era 的 stdio fixture 被判定 modern 且全程共享；rmcp 式拒绝/静默服务器保持 legacy。
- **MCP 放行清单**：`mcp.allowedServers` 非空 → 其余 server 不出现（list/工具/资源全无）；`--only-mcp` 一次性生效不改配置；`mcp.acpServers` 仅 ACP 会话额外加载。
- **按 agent 作用域**：两名子 agent 不同声明 → 各自只见交集；越权调用抛 `not available to this agent`；通知/资源同样裁剪。
- **扩展审批**：扩展 `resolveToolApproval` 首答获胜、宿主对话框关闭；无 UI/受限目录/provider 安全校验时 `answerable:false` 仅宿主可答；abort 后答案被拒。
- **Skills**：`--skill path` 覆盖同名技能；`skills: []` 子 agent 无技能、glob 命中生效；`hideSkill` 后列表消失但 `/skill:` 可加载。
- **schema `properties`**：构造参数名恰为 `properties` 的工具 schema，wire 归一化后其属性映射不被改写成 `true`（回归）。
- **斜杠**：内联执行保留草稿与附件；frecency 排序；`/switch opus:high:fast` 设置速度；`/slow` bare-toggle；`/compact` 仅对可用 Spotlight 账户给 `spotlight` 选项。

验收须在独立 worktree 通过 `pnpm run start:debug:ide` 实机核对明暗主题、无空白区块、无重复卡片；涉及后端逻辑走 TDD（jest）。

---

## 7. 风险与待决

1. **P0 边界**：GET 重连若实现不当，可能把「server 确实已丢弃会话」误判为可续传，导致空转重连；须保留「POST 404 定会话生死」的判据与重连上限。
2. **era 判定回归**：`discover-first` 新进程探测增加启动分叉，须以首个进程 `initialize` 耗时缩放时间上限，避免对慢启动服务器的二次冷启超时。
3. **放行清单与按 agent 作用域叠加**：`allowedServers`（会话级）与 `mcp:`（agent 级）交集语义、以及 `activate` 例外（临时激活已禁用 server 时是否绕过放行清单）需明确。
4. **审批双通道**：下游渲染 gate（`agentInteractionCore`）与上游扩展审批若并存，须统一「当前会话审批队列 / 首答 / 超时」语义，避免双重对话框。
5. **扩展配置分层变更**：`disabledExtensions` append 语义会影响既有 `vite` 分支的项目级禁用行为，迁移需评估旧配置兼容（`[]` 清空 vs 追加）。
6. **自研契约不可机械搬运**：下游 hooks（`ide/hooks/*` 8 个 core）、斜杠命令集（`shared/ai/agentSlashCommands.ts`）、skills 生命周期（`SkillService`/`SkillManagerService`/`SkillInstaller`）均为自研，需按产品入口重设计而非逐行移植。
7. **post-tag 提交**：`/fast` 回退提示、`/tan` 卡片、`/effort persistent`、原生音视频等位于 v19.5.1 之后，默认不纳入本轮；若 Sir 要求提前吸收，需单列并标注风险。
8. **未运行测试**：以上 P0/P1 判定均基于源码静态对照，落地前须在 worktree 补集成测试与实机验证。

### 待决问题
- 是否接受 `@mcp:`→`@int:` 的破坏性改名（下游 mention 模型是否要对齐）？
- `mcp.allowedServers`/按 agent `mcp:` 是否需要与下游既有 `AgentMcpConfig` 合并为统一作用域模型？
- 扩展代答审批是否纳入本轮（下游插件运行于进程内，远程代答价值待产品确认）？
- post-tag 的 `/fast` 回退、`/effort persistent` 是否提前吸收？

---

## 8. 建议摘要

- **先做 P0 全轨唯一项**：`remoteHttp.ts` 对齐上游 `#runSSEListener`/`#reopenSSEListener` 重连语义（有 `Last-Event-ID` 续传、无则新开、退避与重连上限、批消息 `sseJsonRpcMessages`），并保留「POST 404 定生死」。
- **P1 顺序**：① 双 era `discoverFirst` 探测；② MCP 会话放行清单 `allowedServers`/`--only-mcp` 与 `mcp.acpServers`；③ 扩展代答审批（在现有 `agentInteractionCore` gate 之上暴露扩展上下文 API）。
- **P2 按产品取舍**：`platforms` 跨平台跳过、Skills `--skill`/agent allowlist/`hideSkill`、插件 Windows `EUNKNOWN` 跳过、`@int:` mention、斜杠内联与补全收窄；hooks/shared-events 与斜杠命令按下游自研契约评估，不机械搬运。
- **N-A 明确记录**：`properties` schema 缺陷下游不受影响（`mcpToolBridgeCore` 已按键位分类）；`omp update` 签名清单属 CLI 自更新，不在本轨。
- **post-19.5.1 提交**（`/fast` 回退、`/tan` 卡片、`/effort persistent`、原生音视频）默认待决，除非 Sir 明确提前吸收。

### 证据索引（关键提交，`[in-tag]` 已验证为 v19.5.1 祖先）
- MCP GET 重连：`7de7408012`（merge `eee510b805`）`[in-tag]`
- 双 era discover-first：`e4f72852cc`（merge `eacc7612e5`）`[in-tag]`
- 管理端状态收敛：`3b2ef2abea`、`7b87843257` `[in-tag]`
- MCP 放行清单/`platforms`/acpServers：`#19573`/`#16783`/`#20909`（sweep）`[in-tag]`
- 按 agent 作用域：`1541f0deef`、`9c318a1ea9` `[in-tag]`
- schema `properties` 修复：`7a4fdc4204` `[in-tag]`
- 扩展审批：`895a9d45cc`、`58f8b483d6`、`018c96cb7f`、`3c83a09112` `[in-tag]`
- Skills `--skill`/allowlist/hideSkill：`91be0a8307`、`9c318a1ea9`、`e440107609`、`#21279` `[in-tag]`
- enabled/disabledExtensions：`0cd1160e2e`、`31cebd1df4`、`e0d5c841c1` `[in-tag]`
- 插件 EUNKNOWN：`#14315` `[in-tag]`
- `@int:` mention：`dbcf02bc87` `[in-tag]`
- 斜杠内联/frecency/速度/`/slow`：`cc70b2496d`、`6e8a4ab1b7`、`85003b0165`、`eca5412f32`、`3a9f9bb8b6` `[in-tag]`
- 持久采样：`246aaec28e` `[in-tag]`
- `omp update` 签名清单：`644feb5a4b`（不适用本轨）`[in-tag]`
- **post-tag**：`b5e15a9ea9`、`581c521189`、`6ef085418f`、`a37272ee7f`、`b4245732f1`、`70a428cdf5`
