# Tasks: AgentComposer Stub 全面修复

## Wave 1 — 基础 adapter 替换（低风险，机械操作）

- [x] 1.1 AgentComposer imports：添加 adapter 导入（logger/toast/EventEmitter/usePreference/useIsActiveTab/useCommandHandler/useTopicStreamStatus/useAgent/useUpdateAgent/useKnowledgeBases/ConversationTopBarPortal/ResourceEditDialogEventHost）
- [x] 1.2 删除本地 stub：logger/toast/EventEmitter/ipcApi/usePreference/useIsActiveTab/useCommandHandler/useTopicStreamStatus/useAgent/useUpdateAgent/useKnowledgeBases/ConversationTopBarPortal/useConversationTopBarPortalLayout/ResourceEditDialogEventHost 同名定义
- [x] 1.3 类型适配：新增 toAgentEntity/toSession/toModel/toKnowledgeBase 薄转换层，适配 adapter 返回结构与本地类型

## Wave 2 — 新建会话专属 hook（中等风险，对接后端）

- [x] 2.1 新建 `adapter/useAgentSession.ts`：useAgentSession + useUpdateAgentSession（对接 sessions/detail、sessions/patch）
- [x] 2.2 新建 `adapter/useAgentSkills.ts`：useAvailableSkills（对接 skills/list）+ useAgentSessionSlashCommands
- [x] 2.3 新建 `adapter/useAgentSessionStats.ts`：useAgentSessionContextUsage + useAgentSessionCompaction
- [x] 2.4 新建 `adapter/useAgentWorkspaceWarning.ts`：useAgentWorkspaceWarning
- [x] 2.5 AgentComposer 中替换对应 stub，删除本地定义

## Wave 3 — 工具函数与文件元数据（高风险，需后端适配）

- [x] 3.1 替换 buildFilePartsForAttachments/withComposerFilePartMeta/getKnowledgeBaseIdsFromParts/withKnowledgeScopePart → 复用 adapter/fileUtils + modelUtils
- [x] 3.2 修复 ipcApi.request(file.batch_get_metadata)：查找并适配真实文件元数据端点
- [x] 3.3 替换 ContextUsageSummary 与 openResourceEditDialog stub

## Wave 5 — 集成与收尾（用户追加）

- [x] 5.1 集成到业务流程检查：确认 AgentComposer 无外部消费方。架构结论：AgentComposer（Cherry Studio 移植，openclaw 契约）与 AgentManager（aiRuntime 体系，featureType=agent 未注册）**相互独立、无关联**；AgentComposer 属于 openclaw 组件体系，接入目标应为 openclaw 聊天场景，本轮暂缓接入（用户确认）
- [x] 5.2 残留代码移除：替换后检查 AgentComposer 中是否残留未使用的本地类型（AgentEntity/Session/LocalSkill 等）与死代码，全部清理
- [x] 5.3 全量 lint/typecheck 复核：确认无 unused 导入、无重复定义、无残留 stub 引用

## Wave 4 — 测试与验证

- [x] 4.1 新建 hook 单元测试（useAgentSession/useAvailableSkills/useAgentSessionContextUsage 等）
- [x] 4.2 AgentComposer 全文件 tsc + eslint 通过
- [x] 4.3 composer 全套 jest 测试通过（无回归）
- [x] 4.4 确认 3 个导出组件（AgentComposer/AgentHomeComposer/MissingAgentHomeComposer）类型正确

