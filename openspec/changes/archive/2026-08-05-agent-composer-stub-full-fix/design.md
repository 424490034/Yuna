# Design: AgentComposer Stub 全面修复

## 背景

AgentComposer.tsx（2573 行）是从 Cherry Studio 移植的 Agent 场景输入栏。骨架完整，但所有"外部依赖"被本地 stub 替代（15 hook + 6 工具函数 + 4 组件）。根本原因：移植时 adapter 层尚未建立，作者用 stub 占位等待后续集成；但 adapter 层已在本项目建立并逐步补全，AgentComposer 从未回填。

## 架构决策

### D1: 优先复用 adapter 层（不重复造轮子）

`composer/adapter/` 已提供全部基础能力（useAgent/useUpdateAgent/useKnowledgeBases/useTimer/usePreference/useIsActiveTab/useCommandHandler/logger/toast/EventEmitter/ConversationTopBarPortal/ResourceEditDialogEventHost/useTopicStreamStatus/fileUtils/modelUtils）。AgentComposer 中同名的本地 stub 全部删除，改为 import adapter。

**签名适配策略**：AgentComposer 本地类型（AgentEntity/Session/Model/KnowledgeBase/LocalSkill）与 adapter 返回结构（AgentConfig 等）存在字段差异。在 AgentComposer 内保留薄转换层（如 `toAgentEntity(agentConfig)`），不修改 adapter 本身——adapter 已被 ChatComposer 消费，改动会扩大爆炸半径。

### D2: 新建 4 个 adapter hook 文件（会话专属能力）

adapter 层没有 Agent 会话专属 hook，按业务域新建：

| 文件 | 导出 | 对接端点 |
|---|---|---|
| `adapter/useAgentSession.ts` | `useAgentSession`、`useUpdateAgentSession` | `OpenClawSessionsDetail`、`OpenClawSessionsPatch` |
| `adapter/useAgentSkills.ts` | `useAvailableSkills`、`useAgentSessionSlashCommands` | `OpenClawSkillsList` |
| `adapter/useAgentSessionStats.ts` | `useAgentSessionContextUsage`、`useAgentSessionCompaction` | `OpenClawSessionsSummaries` / 上下文用量相关端点 |
| `adapter/useAgentWorkspaceWarning.ts` | `useAgentWorkspaceWarning` | 本地路径校验（fs 通过 nodeServer 暴露，或复用现有 workspace 端点） |

**关键决策**：会话详情数据结构需先验证后端 `sessions/detail` 响应（含 workspace 字段与否）。若后端不返回 workspace，则 useAgentSession 退化为仅 agentId 关联，workspace 由上层 prop 注入（AgentComposer 已有 `workspaceId` prop 通道）。

### D3: 文件元数据端点替代 ipcApi.request

`ipcApi.request('file.batch_get_metadata')` stub 需替换。优先查找现有文件元数据端点（`OpenClawFilesThumbnails` 或 nodeServer file/get），若签名不匹配则新增薄封装。**风险点**：`requestAccessiblePathMetadata` 期望 `{ key: { kind, mime } }` 结构，后端返回可能不同，需在 adapter 转换。

### D4: 保留 AgentComposer 内部结构，不重构

仅替换 stub 区块（约 400 行），不重排 AgentComposer 内部逻辑。理由：
- 组件零消费者，重构收益低
- 替换 stub 是机械操作，风险集中在签名适配
- 保留结构便于后续与上游 Cherry Studio 同步

## 数据流

```
AgentComposerRoot
 ├─ useAgentSession(sessionId) ──→ openclaw/sessions/detail ──→ Session{workspace, agentId}
 ├─ useAgent(agentId) ──→ adapter/useAgent ──→ openclaw/agents/detail ──→ AgentEntity
 ├─ useModelById(agent.model) ──→ adapter/useModels 过滤 ──→ Model
 ├─ useAvailableSkills(agentId) ──→ openclaw/skills/list ──→ LocalSkill[]
 ├─ useAgentSessionContextUsage ──→ 上下文用量 ──→ ContextUsageSummary
 └─ send ──→ buildFilePartsForAttachments(adapter/fileUtils) ──→ AgentFilePart[] → chatSendMessage
```

## 风险与缓解

| 风险 | 缓解 |
|---|---|
| adapter hook 签名与 AgentComposer 本地类型不兼容 | AgentComposer 内保留薄转换层（toAgentEntity 等） |
| sessions/detail 后端不返回 workspace | useAgentSession 退化为 agentId 关联，workspace 走已有 prop 通道 |
| file.batch_get_metadata 无对应端点 | 复用文件元数据端点并适配，或降级为"无元数据时不抛错" |
| 改动面大（10+ 文件） | 分 3 波：① 基础 adapter 替换 ② 新建 hook ③ 工具函数与 ipcApi |
