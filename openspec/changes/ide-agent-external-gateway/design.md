# 高层架构决策 — IDE 对外智能体网关（MCP + Skill 双形态）

> 本文件是 open 阶段的高层架构决策基线；详细技术方案在 design 阶段产出到 `docs/<change>/solution.md`。

## 决策 1：对外形态 = MCP 为主 + Skill 为辅（双形态）

- **选择**：同时提供 MCP server 与 `SKILL.md`，**MCP 为主**（结构化工具调用），**Skill 为辅**（人读指引 + 不支持 MCP 的兜底）。
- **理由**：MCP 是程序化调用的强契约；Skill 覆盖「消费方不支持 MCP」与「需要人读说明」的场景。二者共享同一后端网关，不重复状态机。
- **落点**：MCP = `yuna-ide-agent`；Skill = `SKILL.md` 双落点（`.yuna/skills/` + `~/.openclaw/skills/`）。

## 决策 2：MCP server 归属 = yuna in-process 内置 server + 双传输

- **选择**：MCP server 作为 yuna 既有 in-process MCP 注册表（`@modelcontextprotocol/sdk` 的 `McpServer`）中的**内置 server**（`yuna-ide-agent`）；对外同时暴露 **streamableHttp（`/agent-api/mcp`）** 与 **stdio shim**（`yuna-mcp-ide-agent`）。
- **理由（已验证）**：yuna 已用 `McpServer` + `InMemoryTransport` 承载内置 server，新增一个内置 server 是**最小扩展点**。
- **传输取舍**：HTTP 为默认（消费方只填 url，无需分发进程）；stdio 为兜底（不支持远程传输的消费方）。

## 决策 3：网关闭鉴权底座 = 复用 `/agent-api` + `ApiKeyManager`

- **选择**：MCP 端点挂在 `/agent-api/mcp` 下，复用既有 `totpGateway` / `localNetworkCheck` / `ApiKeyManager`；不新造鉴权。
- **理由**：文档 §6.3 已判定「API Key 最适合本机长期程序化调用」；`ApiKeyManager` 提供 `list / create / revoke`，支持吊销、不硬编码。
- **暴露面**：新建独立白名单路由，**不复用 `/api` 全量**；默认仅本机回环可达。

## 决策 4：交付通道 = 扩展 packages/ide 编码 CLI 注入链路

- **选择**：把 `yuna-ide-agent` 作为平台 MCP 目录（`McpServerStore`）中带共享语义的条目；扩展 `buildPlatformMcpForCli`（hermes / openclaw 方言投影）与 `buildConfigFiles`（新增分支），并按既有 `shareWithOpenclaw` 字段过滤；`configWriter` 原子写入。
- **理由（已验证）**：`buildPlatformMcpForCli` 已实现「平台 MCP 目录 → 各 CLI 方言」投影；但目前**未按 `shareWithOpenclaw` 过滤**且**未覆盖 hermes / openclaw**。补这两点即可复用整条注入链路。
- **hermes 现状**：其 builder **只注入 model（yaml + env），不注入 MCP** → 需扩展 `config.yaml` 增加 MCP / 网关接入段。

## 决策 5：调用身份 = 隐藏 `openclaw-editor` 窗口（`show:false`）

- **选择**：复用 `docs/ide.md` §6.4 的 `openclaw-editor` surface 承载身份；但创建时 `show:false`，**不展示前台、不入用户视图**。
- **理由（硬约束）**：`pushIdeChatEvent` 找不到窗口会**静默丢弃**（§3.5），纯 headless 需新造投递目标（§8 P3，远期）。隐藏窗口是「零改造身份 + 事件可用」的最稳解。
- **生命周期**：照搬 §6.9——`closed` → 中止该窗口承载的外部会话 + 通知订阅方，不裸奔到宿主。
- **无遮罩**：窗口用户不可见，无需 §6.8 的接管态遮罩。

## 决策 6：完成结果获取 = 「提交 + 轮询 + 拉取」为权威，WS 仅加速

- **选择**：默认策略为 `chat.send` → 循环 `chat.status` 至 `running=false` → `thread.messages` 取末条完整正文；WS 仅提供过程信号与门事件。
- **理由（硬约束）**：WS live 有 20k 尾部截断（§3.5），**不能作权威源**。数据权威性纪律：任何时刻都能用 Node API 拉回完整正文与终态。

## 决策 7：门回执闭环（P0，必须与事件通道成对交付）

- **选择**：门事件经事件外发通道推给订阅方（`chat.gate.request`）；外部经 `chat.gateRespond` 回执（映射 `agent:toolApprovalRespond`）。
- **理由**：审批等待器**无超时**，无回执则该轮**永久挂起**（§6.6）。异步提交若不带门闭环即为致命缺陷。

## 决策 8：安装感知交付（应对 hermes 未安装）

- **选择**：MCP 能力本体宿主在 yuna，**与目标工具是否安装解耦**；注入环节做安装探测——已安装则注入，未安装则标记「待注入」+ 提供可复制片段；用户安装后由 launcher 首次启动补注入。
- **理由**：MCP server 一直随 yuna 运行，消费方只需地址即可接入；注入只是分发，不是能力本体。

## 关键约束汇总

| 约束 | 来源 |
|---|---|
| WS live 有 20k 尾部截断，不得作正文源 | `ideChatService.ts:595-597` |
| `pushIdeChatEvent` 无窗口静默丢弃 → 必须隐藏窗口 | `ideChatService.ts:8661` |
| 同 thread 已有 `chat-in-flight` 硬门 | `chatRpc.ts:1666-1668` |
| 新增 surface 漏改 `isEditorSurfaceWindow` / 渲染层白名单 → 身份污染 | `workspaceRpc.ts:1016-1018` / `AppMainWorkspace.tsx:352-355` |
| 审批等待器无超时 → 门回执必须成对交付 | `docs/agent-debug.md` |
| 主进程逻辑 TDD | 项目规则 |
| 严禁 mock / 占位实现 | 项目规则 |
