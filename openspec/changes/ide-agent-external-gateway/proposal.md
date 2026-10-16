# IDE 对外智能体网关（MCP + Skill 双形态）技术方案

## Why（问题与目标）

`docs/ide.md` 已给出「IDE 对外智能体网关（方案 B）」设计：独立白名单路由 + API Key 鉴权、Node API 取整段（权威）+ WS 流式（加速）、专属 `openclaw-editor` surface 承载调用身份、门回执闭环、skill 封装。但该文档**未覆盖**以下三点诉求：

1. **对外形态**：文档只写了 skill 封装，未提供 **MCP** 形态。
2. **消费方范围**：文档只面向 openclaw，未覆盖 **hermes**（且 hermes 可能尚未安装）。
3. **交付通道**：文档未说明如何借助 `src/renderer/packages/ide` 的**编码 CLI 注入**链路把能力分发到目标工具。

此外，文档把 `headless` 无窗口身份列为**远期 P3**，但本次需求要求「接管窗口时后台运行、不展示前台」。

**目标**：

1. 把 yuna IDE 智能体能力（**工作区 / 会话历史 / 取指定会话输出 / 向指定会话提交**）以 **MCP + Skill 双形态**对外提供，供 **hermes / openclaw** 调用。
2. 交付走 `packages/ide` 的**编码 CLI 注入链路**（`buildPlatformMcpForCli` → `buildConfigFiles` → `configWriter`），并做**安装感知**（目标未安装时不阻塞、标记待注入、提供可复制片段）。
3. 鉴权复用 **`/agent-api` + `ApiKeyManager`**；MCP 端点挂在 `/agent-api/mcp` 下。
4. 调用身份由**隐藏的 `openclaw-editor` 窗口**（`show:false`）承载，不占用用户视图、不展示前台。
5. 提交链路**必须闭环**：外部可拿到完整结果，也可响应**交互门**，不出现会话永久挂起。

## What Changes（变更范围）

- **新增 MCP server `yuna-ide-agent`**：对内挂进 yuna 既有 in-process MCP 注册表（`@modelcontextprotocol/sdk` 的 `McpServer`），对外同时提供 **streamableHttp（指向 `/agent-api/mcp`）** 与 **stdio shim（`yuna-mcp-ide-agent`）** 两种传输。工具集：`workspace_get` / `thread_list` / `thread_messages` / `chat_send` / `chat_status` / `chat_gate_respond`。
- **扩展编码 CLI 注入链路**：`buildPlatformMcpForCli` / `buildConfigFiles` 新增 **hermes + openclaw** 投影分支，并按既有 `shareWithOpenclaw` 字段过滤；`configWriter` 原子写入目标工具配置。
- **新增隐藏 `openclaw-editor` surface**：按 `docs/ide.md` §6.5 改动清单落地，但窗口创建时 `show:false`，承载外部调用身份与事件（规避 `pushIdeChatEvent` 无窗口静默丢弃）。
- **事件外发 + 门回执**：按 §6.2 / §6.6 在 `pushIdeChatEvent` 旁路订阅通道；外部经 `chat.gateRespond` 回执 `agent:toolApprovalRespond`。
- **skill 封装**：产出 `SKILL.md`，双落点（`.yuna/skills/<slug>/` 恒可用；`~/.openclaw/skills/<slug>/` 仅 openclaw 存在时落盘）。
- **安装感知交付**：探测目标工具是否安装（复用现有二进制/路径探测）；未安装则「待注入队列」+ 可复制 MCP 接入片段。

## Non-Goals（非范围）

- 不做公网暴露；仅面向本机 / 局域网内的 hermes / openclaw 调用。
- 不改造现有 yuna→openclaw 正向链路（GatewayManager 客户端行为不变）。
- 不做「无窗口身份」的 headless（本期用隐藏窗口替代；§8 P3 仍为远期）。
- 不改会话存储模型与上下文压缩实现。
- 不新增第二套会话 / 工作区内核；复用既有 IDE RPC。
- 不修改用户窗口的工作区身份与「上次工作区」全局种子。

## Success Criteria（验收标准）

1. 外部（hermes / openclaw）经 MCP 或 skill 能完成「提交 → 轮询 → 拉取完整结果」端到端闭环。
2. 产生超 2 万字符输出时，末条 assistant 正文**完整**（含开头），证明未使用 WS live 尾部截断作为正文源。
3. 缺省 `mode` 取新增「默认智能体」设置；缺省 `modelId` 取 `defaultModel`；显式值均生效。
4. 同 thread 并发提交返回 `chat-in-flight`，不产生第二条并发轮（无脏写）。
5. 工具审批 / 结构化提问门可被外部回执并继续，无永久挂起。
6. 专属窗口用户不可见（`show:false`）；用户窗口无外部会话事件串入；专属窗口关闭后外部会话被中止且订阅方收到通知。
7. 无 Key / 错误 Key 调用网关被拒；白名单外 action 未授权；错误不泄露内部细节。
8. 目标工具未安装时，网关能力仍可被任意 MCP 客户端接入（MCP 与安装解耦），且提供可复制片段。
9. 主进程逻辑具备 Jest 测试且通过；typecheck / lint 通过。

## 关联文档

- `docs/ide.md` — 对外智能体网关（方案 B）基线设计。
- `docs/agent-debug.md` — RPC 调用约定与 `chat:send` 的 `yunaWinId` 约束。
- `docs/yuna-software-agent-mcp-feasibility.md` — 软件 Agent MCP 可行性。
