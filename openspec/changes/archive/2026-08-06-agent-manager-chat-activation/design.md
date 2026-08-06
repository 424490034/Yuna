# Design: AgentManager 聊天功能激活

## 背景

AgentManager（aiRuntime 体系，管理子智能体 Subagent）聊天从未接通：AgentChatContent 使用废弃旧版 Inputbar + mock 发送（setTimeout 假回复）+ 会话管理用失效的 featureType='agent'。

## 深度检查结论（重要修正）

**后端 100% 完整，无需任何后端改动**：

| 层 | 状态 | 位置 |
|---|---|---|
| AgentSession 运行时核心 | ✅ 完整 | `AgentSessionRuntimeService`（beginTurn/enqueueUserMessage/markTurnTerminal/closeSession/primeConnection）|
| 7 个端点 handler | ✅ 完整 | `server/ai/agentSession.ts`（prewarm/close-warm）+ `server/ai/agentSessionTurn.ts`（begin-turn/enqueue/dispatch-approval/mark-turn-terminal/close-session）|
| 路由注册 | ✅ 完整 | `router/ai/basics.ts:333-349`（全部 7 个）|

**前端已有封装但未接入业务**：
- `components/ai/shared/sync/apiClient.ts`：AgentSession IPC 封装（prewarm/beginTurn/sendMessage/closeWarm）✅ 存在
- `components/ai/shared/sync/useAgentSessionSync.ts`：会话同步 hook（prewarm/beginTurn/sendMessage/close）✅ 存在
- **两者均未被任何业务页面使用**（仅测试引用）

**真正缺口（全部在前端接入层）**：
- AgentChatContent（541 行）：废弃 Inputbar + mock handleSubmit + 失效 featureType='agent' 会话管理

## 架构决策

### D0: AgentSession API 迁移到 apis 目录（用户要求）

项目 API 专属位置是 `src/renderer/src/apis`。当前 AgentSession API 散落在 `components/ai/shared/sync/`（apiClient.ts + useAgentSessionSync.ts），需迁移：

- **迁移** `apiClient.ts` 的 5 个 agentSession 方法 + 4 个类型 → `src/renderer/src/apis/aiRuntime/agentSession.ts`
- **迁移** `useAgentSessionSync.ts` → `src/renderer/src/apis/aiRuntime/` 或 `hooks/`
- **形态**：遵循项目 API 约定（useRequest + NodeIPCServerUrl），改用 HTTP 路径（`/ai/agent-session/begin-turn` 等，与后端 basics.ts 注册一致）
- **清理**：从 apiClient.ts 删除已迁移方法，避免重复实现

### D1: 复用迁移后的 AgentSession 前端链路

`apis/aiRuntime/agentSession.ts`（迁移后）提供 prewarm/beginTurn/sendMessage/close 全套能力，接入 AgentChatContent 业务流。

### D2: AgentChatContent 单会话接入（复用 useAgentSessionSync）

**用户决策**：复用 shared 下 `useAgentSessionSync` 的 Agent 会话模式（按 agent 维度单会话），而非自建会话列表。

- 去掉失效的会话列表 + `featureType='agent'` 逻辑
- 会话管理：`useAgentSessionSync.prewarm`（建会话）/ `close`（关闭）
- 输入栏：废弃 `Inputbar` → `AgentComposer`
- 发送：mock `handleSubmit` → `useAgentSessionSync.sendMessage`（适配 `AgentSessionSendMessageRequest`）
- 停止：`stop` 中止当前 turn
- 消息渲染：现有 ChatMessage 列表 + isGenerating

### D3: 集成确认

AgentComposer（此前无消费者）通过本 change 被 AgentManager 聊天页真实消费，验证其完整可用性。

## 数据流

```
AgentChatContent
 ├─ AgentComposer（替换废弃 Inputbar）
 │     └─ sendMessage(text, parts) ──→ apis/aiRuntime/agentSession.sendMessage
 │           └─ useRequest ──→ /ai/agent-session/enqueue-user-message（HTTP）
 │                 └─ agentSessionTurn handler ──→ AgentSessionRuntimeService
 │                       └─ Claude Code 运行时 → 流式输出
 └─ 会话管理 ──→ apis/aiRuntime/agentSession.prewarm/close（替换失效 featureType='agent'）
```

## 风险与缓解

| 风险 | 缓解 |
|---|---|
| 迁移后 AgentSession API 与 AgentComposer sendMessage 契约需适配 | 在 AgentChatContent 层做适配（AgentComposerSendBody → AgentSessionSendMessageRequest）|
| apiClient 迁移影响 sync 既有引用 | 迁移时同步更新 useAgentSessionSync 引用方（当前无业务引用，仅测试）|
| AgentComposer 无消费者验证 | 本 change 即接入点，集成后完整验证 |
| 消息流式渲染复杂度 | 复用现有消息列表 + isStreaming 状态 |
