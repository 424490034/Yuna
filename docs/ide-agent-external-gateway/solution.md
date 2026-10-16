---
pulse_change: ide-agent-external-gateway
workflow: solution
solution_version: 1
status: draft
---

# IDE 对外智能体网关（MCP + Skill 双形态）技术方案

## 1. 背景与目标

`docs/ide.md` 已定义「IDE 对外智能体网关（方案 B）」：独立白名单路由 + API Key 鉴权、Node API 取整段（权威）+ WS 流式（加速）、专属 `openclaw-editor` surface 承载调用身份、门回执闭环、skill 封装。本方案在其基础上补齐四项诉求：

1. **对外形态**：新增 **MCP** 形态，与 Skill 双形态并存（MCP 为主）。
2. **消费方**：覆盖 **hermes 与 openclaw**，且对「目标未安装」做**安装感知**交付。
3. **交付通道**：借 `src/renderer/packages/ide` 的**编码 CLI 注入**链路把能力分发到目标工具。
4. **后台运行**：接管窗口 **`show:false` 隐藏**，不展示前台。

**目标**：把 yuna IDE 智能体能力（**工作区 / 会话历史 / 取指定会话输出 / 向指定会话提交**）以 MCP + Skill 双形态对外提供，供 hermes / openclaw 调用；提交链路闭环（可完整取回结果 + 可响应交互门）。

## 2. 范围与非范围

**范围**：

- 新增 MCP server `yuna-ide-agent`（yuna in-process 内置 server），双传输：streamableHttp（`/agent-api/mcp`）+ stdio shim（`yuna-mcp-ide-agent`）。
- 扩展编码 CLI 注入链路：`buildPlatformMcpForCli` / `buildConfigFiles` 覆盖 hermes + openclaw，并按 `shareWithOpenclaw` 过滤。
- 新增隐藏 `openclaw-editor` surface（`show:false`，一窗多线程）。
- 事件外发通道（订阅 + 定向 emit）+ 门回执闭环。
- Skill 双落点封装。
- 「默认智能体」设置（全局 + 工作区级）与「外部网关」开关（默认关闭）。
- IDE 设置-编码 CLI 内新增**临时「收回接管」入口**。

**非范围**：

- 不做公网暴露；仅本机 / 局域网。
- 不改造 yuna→openclaw 正向链路（GatewayManager 客户端行为不变）。
- 不做无窗口身份的 headless（用隐藏窗口替代）。
- 不改会话存储模型与上下文压缩实现。
- 不修改用户窗口工作区身份与「上次工作区」全局种子。

## 3. 现状与约束

**现状（代码依据，来自 `docs/ide.md` §3 与本次核查）**：

- 对外 HTTP 已内置于 Electron 主进程（`nodeServer/index.ts`：`/api` 全量 + 内网校验、`/public-api` 白名单 + TOTP、`/manage-api`），端口写 `ready.json` 供外部发现。
- WS 有基建但**无服务端主动推送**（`registerSocket.ts:26` 仅请求-响应）。
- IDE 能力已全是主进程 RPC（`IdeWorkspaceRpc` / `IdeChatRpc` / `IdeSettingsRpc` / `yuna/window/*`），信封 `{ action, args, yunaWinId }`。
- 提交链路有 `chat-in-flight` 硬门（`chatRpc.ts:1666-1668`），同 thread 不会并发两轮。
- 输出事件只进 Electron 窗口（`pushIdeChatEvent`），窗口不存在则回退宿主、再不行**静默丢弃**；live 有 **20k 尾部截断**（`ideChatService.ts:595-597`）。
- `YunaWindowSurface` 布局窗口 childKey = `layout:${surface}`，新增 surface 天然获得独立子窗口键。
- 平台 MCP 目录 `McpServerStore` 已有 `shareWithOpenclaw` 字段（默认 true），但 `buildPlatformMcpForCli` **当前未按它过滤**，且 **hermes 只注入 model、openclaw 无注入分支**。
- yuna 已内置 in-process MCP server 注册表（`@modelcontextprotocol/sdk` 的 `McpServer` + InMemoryTransport）。
- openclaw 技能发现链现成（`systemSkillSources.discoverSystemSkills`）。
- 鉴权基建：`totpGateway` + `ApiKeyManager`（`list/create/revoke`）。

**硬约束**：

| 约束 | 来源 |
|---|---|
| WS live 20k 尾部截断，不得作正文源 | `ideChatService.ts:595-597` |
| `pushIdeChatEvent` 无窗口静默丢弃 → 必须隐藏窗口 | `ideChatService.ts:8661` |
| 同 thread 已有 `chat-in-flight` 硬门 | `chatRpc.ts:1666-1668` |
| 新 surface 漏改 `isEditorSurfaceWindow` / 渲染层白名单 → 身份污染 | `workspaceRpc.ts:1016-1018` / `AppMainWorkspace.tsx:352-355` |
| 审批等待器无超时 → 门回执必须成对交付 | `docs/agent-debug.md` |
| 主进程逻辑 TDD；严禁 mock / 占位 | 项目规则 |

## 4. 需求澄清结果

| 议题 | 结论 |
|---|---|
| 总体架构 | 方案 A：网关复用 + yuna 内置 MCP server（双传输）+ 隐藏窗口 |
| 对外形态 | **MCP + Skill 双形态**（MCP 为主） |
| 消费方 | **hermes + openclaw**，安装感知交付 |
| MCP 传输 | **streamableHttp（主）+ stdio shim（兜底）** |
| 网关闭鉴权 | **复用 `/agent-api` + `ApiKeyManager`** |
| 调用身份 | **隐藏 `openclaw-editor` 窗口（`show:false`）** |
| 窗口复用策略 | **一窗多线程**（按 `threadId` 切换） |
| 后台窗口生命周期 | **关闭即中止外部会话 + 通知订阅方** |
| 默认智能体覆盖粒度 | **全局 + 工作区级** |
| 门默认策略 | **只读工具自动放行，其余挂起等外部回执** |
| 收回接管入口 | **IDE 设置-编码 CLI 内临时入口** |
| 产出形式 | Idea solution 工作流（本方案） |

## 5. 方案选项对比

| 维度 | 方案 A（采纳） | 方案 B（仅 Skill） | 方案 C（headless 独立进程） |
|---|---|---|---|
| 对外形态 | MCP + Skill ✅ | 仅 Skill（不满足 MCP 诉求） | MCP（仅 stdio） |
| MCP 宿主 | yuna in-process | 无 | 独立 node 进程 |
| 调用身份 | 隐藏窗口 | 同 A | **无窗口 → 需新造投递目标** |
| 门/事件 | 复用既有旁路 | 同 A | **需新造投递目标+身份登记+审批闭环** |
| 稳定性 | 高 | 高（能力弱） | 低 |
| 改动量 | 中 | 小 | 大 |

**推荐 A**：以最小扩展点复用既有链路；隐藏窗口是「身份 + 事件」都可用且用户不可见的最稳解；C 正是文档 §8 判定「三项齐备前做不稳」的高风险路径。

## 6. 推荐方案

方案 A。核心链路：

```
hermes / openclaw（消费方）
   │  ① MCP 工具调用（streamableHttp /agent-api/mcp  或  stdio shim）  ② Skill 指引
   ▼
┌──────────────────────────────────────────────┐
│ yuna IDE Agent 对外网关（新增 /agent-api）      │
│  · MCP server: yuna-ide-agent                  │
│    tools: workspace_get / thread_list /        │
│           thread_messages / chat_send /        │
│           chat_status / chat_gate_respond      │
│  · 鉴权: ApiKeyManager（复用）                  │
│  · 白名单: 独立路由（不复用 /api 全量）          │
└──────────────┬───────────────────────────────┘
               │ 调用身份绑定（一窗多线程）
               ▼
   隐藏窗口 openclaw-editor（show:false，不占前台）
               │
               ▼
   既有 IDE RPC（workspaceRpc / chatRpc / settingsRpc）+ 门回执
```

交付通道（编码 CLI 注入）：`McpServerStore`（内置 `yuna-ide-agent`，`shareWithOpenclaw=1`）→ `buildPlatformMcpForCli`（hermes / openclaw 方言 + 过滤）→ `buildConfigFiles`（新增分支）→ `configWriter`（原子写入）；openclaw 额外落技能目录。

## 7. 架构与模块设计

| 模块 | 位置 | 职责 |
|---|---|---|
| MCP server `yuna-ide-agent` | `src/main/utils/aiRuntime/...`（内置 server 注册表） | 对外工具契约；内部映射既有 IDE RPC |
| 对外网关路由 | `src/main/utils/nodeServer/`（`/agent-api`、`/agent-api/mcp`） | 鉴权 + 白名单 + 身份绑定 |
| 事件外发通道 | `nodeServer` socket 层（旁路 `pushIdeChatEvent`） | 订阅 / 定向 emit / 节流 |
| 隐藏 surface | `src/main/utils/routerWin/ide/yunaAppWindow.ts` + `asyncWindow/*` | 承载身份与事件（`show:false`） |
| 注入扩展 | `codeCli/configBuilders/{mcp,index,hermes}.ts` + `configWriter.ts` | 方言投影 + 安装感知注入 |
| 默认智能体设置 | `settingsRpc.ts`（`agent` 域） | `defaultComposerMode`（global + workspace） |
| Skill 封装 | `.yuna/skills/<slug>/` + `~/.openclaw/skills/<slug>/` | 人读指引与兜底 |
| 收回接管入口 | 渲染层 IDE 设置-编码 CLI | 中止外部会话并通知 |

每个模块单一职责、接口明确、可独立测试。

## 8. API / 交互 / 数据流

### 8.1 MCP 工具契约（对外）

| 工具 | 入参 | 出参 | 内部映射 |
|---|---|---|---|
| `workspace_get` | — | `{ root, folders[] }` | `workspace:get` |
| `thread_list` | `{ workspaceRoot? }` | 轻量会话列表 | `threads:listLight` |
| `thread_messages` | `{ threadId }` | 全量消息 + 会话快照 | `threads:messages` |
| `chat_send` | `{ threadId, text, mode?, modelId? }` | `{ ok }`（异步） | `chat:send` |
| `chat_status` | `{ threadId }` | `{ running }` | `isIdeChatRunning` 口径 |
| `chat_gate_respond` | `{ threadId, gateId, decision, ... }` | `{ ok }` | `agent:toolApprovalRespond` |

> 补充（仅 Skill / HTTP 直调路径）：`thread_create` / `thread_set_model` / `thread_search` / `chat_abort` / `workspace_set_root` / `fs_read` / `fs_write`，映射 §6.1 同名 action。

### 8.2 推荐调用流程（权威）

```
1. chat_send / chat.send          → { ok }
2. 循环 chat_status / chat.status → 退避轮询至 running === false
3. thread_messages / thread.messages → 取末条 assistant 完整正文
```

WS 仅加速：`chat.stream.delta`（节流，**非权威**）/ `chat.status` / `chat.gate.request` / `chat.gate.resolved` / `chat.turn.done`。

### 8.3 鉴权与身份

- 请求头携带 API Key（复用 `ApiKeyManager`）；仅回环可达。
- 每次外部调用绑定隐藏 `openclaw-editor` 窗口；一窗多线程，按 `threadId` 切换；外部会话 `rememberThreadWin` 钉到该窗口，不占用户视图。

### 8.4 mode / model 解析

```
mode:  payload.mode → workspace 级 defaultComposerMode → 全局 defaultComposerMode → 'agent'
model: 显式 modelId → defaultModel → 首条目（链不变）
```

## 9. 数据与存储

- API Key：复用 `ApiKeyManager` 既有存储（支持 revoke），不新增密钥库。
- 内置 MCP server：以 `isBuiltin=1` + `builtinId` + `shareWithOpenclaw=1` 幂等 seed 写入 `McpServerStore`。
- 默认智能体设置：写入 `settingsRpc` 的 `agent` 域（`defaultComposerMode`），工作区级覆盖写入工作区设置层。
- 不新增业务表；不改会话存储模型。

## 10. 安全、权限与合规

- 仅本机回环可达（`localNetworkCheck` 思路）；不复用 `/api` 全量。
- 独立白名单路由 + API Key；白名单外 action 未授权。
- Key 不硬编码、支持 revoke；错误响应不泄露内部细节。
- 隐藏窗口用户不可见，杜绝视图串扰与门双弹；外部会话与用户会话按窗口身份隔离。
- `shareWithOpenclaw` 作为显式共享门，避免把非共享 server 泄漏给外部 CLI。

## 11. 异常、边界与降级

| 场景 | 处理 |
|---|---|
| 目标工具未安装（hermes 等） | 不报错；标记「待注入」+ 提供可复制 MCP 片段；MCP 能力本身不受影响 |
| 同 thread 并发提交 | 返回 `chat-in-flight`，不产生第二并发轮 |
| WS 断线 | 回退 Node API 拉取完整正文与终态 |
| 专属窗口关闭/崩溃 | 中止该窗口承载的外部会话 + 通知订阅方（不裸奔宿主） |
| 门无外部回执 | 只读工具自动放行；其余按策略挂起（需在方案确认策略约束下评估超时） |
| 轮询风暴 | 退避轮询 + WS 状态事件辅助 |
| 门双回执 | 回执幂等语义按 P0 实测结论处理 |

## 12. 测试与验证策略

- **主进程 Jest**：surface 解析与身份隔离、网关鉴权、MCP 工具映射与错误码、门回执推进、事件订阅隔离与断线清理、方言投影与过滤、安装探测、原子写入。
- **渲染层**：收回接管入口、外部网关开关、默认智能体设置读写。
- **端到端实机验收**：AC-1~AC-8（见 `docs/ide.md` §9）逐条验证，含「超 2 万字符完整正文」与「窗口关闭中止」。

## 13. 迁移、发布与回滚

- **迁移**：纯新增（新 surface / 新路由 / 新注入分支），内置 server 幂等 seed；不破坏既有数据。
- **发布**：IDE 设置-通用「外部网关」开关**默认关闭**；关闭时路由不注册、不注入。
- **回滚**：关闭开关 + 清除受管注入片段（保留用户自定义配置）；内置 server 可停用。

## 14. 风险与取舍

| 风险 | 等级 | 缓解 |
|---|---|---|
| 会话挂死 | 最高 | 事件通道与门回执成对交付；默认策略明确 |
| 结果不完整 | 高 | 强制 API 为正文源；WS 仅过程信号 |
| 身份污染 | 高 | §6.5 逐项核对 + 实机验收 |
| 暴露面过大 | 中 | 独立白名单 + API Key + 仅回环 |
| 事件串扰 | 中 | 生命周期纪律（关闭即中止） |
| Key 泄漏 | 中 | 复用 `ApiKeyManager` + revoke + 不硬编码 |
| 轮询风暴 | 中 | 退避轮询 + WS 状态事件 |
| 新增 surface 漏改 | 高 | 单点极小、清单化核对 |

## 15. 待确认问题

无（文档 §10 与本次 6 项决策均已拍板）。

## 16. 后续实施任务草案

见 `openspec/changes/ide-agent-external-gateway/tasks.md`（Phase 0~7）。

## 17. 修订记录

| 版本 | 日期 | 变更 |
|---|---|---|
| 1 | 2026-10-16 | 首版：方案 A 定稿（MCP+Skill、hermes+openclaw、安装感知、隐藏窗口一窗多线程、复用 ApiKeyManager、全局+工作区默认智能体、只读门自动放行、编码 CLI 收回入口） |
