## Why

AgentComposer.tsx 是从 Cherry Studio 移植的 Agent 场景输入栏，骨架完整（编辑器、工具栏、Token 系统、QuickPanel 全部复用 ChatComposer 基础设施），但 **15 个 hook + 6 个工具函数 + 4 个组件被本地 stub 替代**，导致 Agent 配置加载、会话管理、技能注入、工作区引用、上下文用量等核心业务全部失效。其中最严重的是 `buildFilePartsForAttachments` 返回 `[]`，附件在发送时被静默丢弃。当前 AgentComposer 的 3 个导出组件（AgentComposer / AgentHomeComposer / MissingAgentHomeComposer）零消费者，属于"骨架完整但功能失效"的孤儿组件，一旦集成将踩 20+ 坑。

## What Changes

- **替换 9 个已有 adapter 真实实现的 stub**：`useAgent`、`useUpdateAgent`、`useKnowledgeBases`、`useTimer`、`useTopicStreamStatus`、`usePreference`、`useIsActiveTab`、`useCommandHandler`、`logger`/`toast`/`EventEmitter` → 改为 import `composer/adapter/` 真实实现
- **替换 4 个已有 UI 组件 stub**：`ConversationTopBarPortal`、`useConversationTopBarPortalLayout`、`ResourceEditDialogEventHost`、`ContextUsageSummary` → 改为 import 真实组件（`adapter/` 与 `Messages/components/ContextUsageSummary/`）
- **替换 6 个工具函数 stub**：`buildFilePartsForAttachments`、`withComposerFilePartMeta`、`getKnowledgeBaseIdsFromParts`、`withKnowledgeScopePart` → 改为复用 `adapter/fileUtils.ts` 与 `adapter/modelUtils.ts`（本轮已实现真实逻辑）
- **新建 6-7 个会话专属 hook**：`useSession`、`useUpdateSession`（对接 openclaw sessions API）、`useAvailableSkills`（对接 openclaw skills API）、`useAgentSessionSlashCommands`、`useAgentSessionContextUsage`、`useAgentSessionCompaction`、`useAgentWorkspaceWarning` → 对接已存在的后端端点
- **修复 `ipcApi.request`（file.batch_get_metadata）**：对接真实文件元数据端点，使 Agent 工作区文件引用可解析
- **新增单元测试**：为新建的 hook 与替换的工具函数补充 jest 测试

## Capabilities

### New Capabilities
- `agent-composer`: Agent 场景输入栏的完整能力，涵盖 Agent 会话加载、Agent 配置读写、技能注入、工作区文件引用、上下文用量展示。AgentComposer 三个导出组件在 stub 替换后具备完整可用性。

### Modified Capabilities
- `composer-adapter-layer`: 适配层现有 hook（useAgent/useUpdateAgent/useKnowledgeBases/useTimer/usePreference 等）将被 AgentComposer 消费，要求这些 hook 的签名与返回结构与 AgentComposer 期望的本地类型兼容。

## Impact

- **主要文件**：`src/renderer/src/components/ai/shared/Messages/Inputbar/composer/variants/AgentComposer.tsx`（2573 行，删除全部 stub 区块约 400 行，改为 import 真实实现）
- **新建文件**：`composer/adapter/useAgentSession.ts`（useSession/useUpdateSession）、`composer/adapter/useAgentSkills.ts`（useAvailableSkills/useAgentSessionSlashCommands）、`composer/adapter/useAgentSessionStats.ts`（useAgentSessionContextUsage/useAgentSessionCompaction）、`composer/adapter/useAgentWorkspaceWarning.ts` + 对应测试
- **后端依赖**：openclaw API 已全部存在（`OpenClawAgentsDetail`/`OpenClawAgentsEdit`/`OpenClawSessionsDetail`/`OpenClawSessionsPatch`/`OpenClawSkillsList` 等），无需新增端点
- **无破坏性变更**：AgentComposer 无消费者，替换 stub 不影响现有 ChatComposer 路径
