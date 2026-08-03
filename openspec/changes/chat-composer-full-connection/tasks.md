## 1. Adapter 层基础模块

- [x] 1.1 创建 `composer/adapter/` 目录结构和 `index.ts` barrel 导出
- [x] 1.2 创建 `types.ts`：类型映射定义（Model, Provider, KnowledgeBase, ReasoningEffortOption 等）和转换函数（toModel, toProvider, toKnowledgeBase）
- [x] 1.3 创建 `logger.ts`：日志适配（简单的 console 包装）
- [x] 1.4 创建 `toast.ts`：消息提示适配（antd message 静态方法）
- [x] 1.5 创建 `EventEmitter.ts`：事件发射器适配（window.dispatchEvent + addEventListener）
- [x] 1.6 创建 `useIsActiveTab.ts`：活跃标签页适配（返回 `true` 或使用 `document.visibilityState`）
- [x] 1.7 创建 `getSendMessageShortcutLabel.ts`：快捷键标签适配（返回 `'Enter'`）
- [x] 1.8 创建 `ConversationTopBarPortal.tsx`：顶部栏 Portal 空壳组件
- [x] 1.9 创建 `useConversationTopBarPortalLayout.ts`：顶部栏布局适配
- [x] 1.10 创建 `NewConversationIcon.tsx`：新建对话图标组件（从 ChatComposer.tsx stub 提取）
- [x] 1.11 创建 `ResourceEditDialogEventHost.tsx`：资源编辑对话框事件宿主空壳组件
- [x] 1.12 创建 `useActiveComposerOverride.ts`：Composer 覆盖层适配（返回 `null`）

## 2. Adapter 层数据适配

- [x] 2.1 创建 `useModels.ts`：模型列表适配（useModelsCatalog → Model[]）
- [x] 2.2 创建 `useProviders.ts`：Provider 列表适配（useProviderList → Provider[]）
- [x] 2.3 创建 `useKnowledgeBases.ts`：知识库列表适配（useAIKnowledgeList → KnowledgeBase[]，number id → string）
- [x] 2.4 创建 `useCache.ts`：缓存适配（useElectronStoreValue → useCache 接口，支持字符串 key）
- [x] 2.5 创建 `usePreference.ts`：偏好设置适配（读取发送快捷键、拼写检查、字体大小等）
- [x] 2.6 创建 `useTopicStreamStatus.ts`：话题流状态适配（useChatStore.sending → { isPending, isFulfilled, markSeen }）
- [x] 2.7 创建 `useTopicAwaitingApproval.ts`：审批等待适配（useAiChat.pendingApprovals）
- [x] 2.8 创建 `useTopicMutations.ts`：话题变更适配（switchSession 包装 updateTopic）
- [x] 2.9 创建 `useAssistant.ts`：助手上下文适配（核心，useChatStore → AssistantContext，支持 2 参数签名）
- [x] 2.10 创建 `useCommandHandler.ts`：快捷键命令适配（命令名 → 快捷键映射，支持 3 参数签名）

## 3. Adapter 层工具函数

- [x] 3.1 创建 `modelUtils.ts`：模型工具函数（canModelUseAssistantWebSearch、isGPT5SeriesReasoningModel、isOpenAIWebSearchModel、resolveReasoningEffortForModel、canEditAssistantMessageParts、getKnowledgeBaseIdsFromParts）
- [x] 3.2 创建 `fileUtils.ts`：文件工具函数（buildFilePartsForAttachments、withComposerFilePartMeta、createComposerUserMessageParts、trimComposerDraftBoundaryBlankLines、withKnowledgeScopePart）

## 4. Context 创建

- [x] 4.1 创建 `ChatWriteContext.tsx`：聊天写入上下文 Provider，实现 pause（abortRun）、startNewContext（newSession）、editMessage（placeholder）、forkAndResend（sendMessage）
- [x] 4.2 创建 `MessageEditingContext.tsx`：消息编辑上下文 Provider，实现编辑态管理（startEditing、cancelEditing、stopEditing），支持 Messages 区域触发编辑

## 5. ChatComposer.tsx 改造

- [x] 5.1 删除 ChatComposer.tsx 的全部 48 个本地 stub 定义
- [x] 5.2 替换为 adapter 模块的 import 语句，适配 ChatWriteContext + MessageEditingContext
- [x] 5.3 修复所有 28 个类型错误（useAssistant 2 参数签名、Model/AdapterModel 兼容、ReasoningEffortOption 扩展、adapter 函数签名对齐等）
- [x] 5.4 运行 `pnpm typecheck` 验证编译通过

## 6. V2ChatContent 接入

- [x] 6.1 V2ChatContent/index.tsx：将 ChatComposerAdapter 替换为 ChatHomeComposer + ChatWriteProvider
- [x] 6.2 调整 `handleSendMessage` 回调签名匹配 ChatHomeComposer.onSend
- [x] 6.3 新增 `handleNewTopic`、`handleCreateEmptyTopic`、`handleDraftAssistantChange` 回调
- [x] 6.4 V2ChatContentChat.tsx：传递必要的 props（如 agentId）
- [x] 6.5 运行 `pnpm typecheck` 和 `pnpm lint` 全量验证

## 7. 清理与验证

- [x] 7.1 确认 ChatComposerAdapter 无引用后删除
- [x] 7.2 更新 Inputbar.tsx 的 @deprecated 注释引用
- [x] 7.3 运行 `pnpm typecheck` 确认无类型错误

## 8. 业务接入逻辑检查

- [x] 8.1 Adapter 层接口契约检查：7 个 adapter hook 全部与 ChatComposer 期望接口结构兼容（useAssistant 的 reasoning_effort/Model 类型结构兼容，其余完全匹配）
- [x] 8.2 类型转换正确性检查：toKnowledgeBase（number→string）正确、toModel（supportsImage→supportsVision）正确、空值边界处理安全
- [x] 8.3 ChatWriteContext 绑定检查：pause→abortRun、startNewContext→newSession 绑定正确；editMessage 为占位实现；forkAndResend 仅发送文本
- [x] 8.4 MessageEditingContext 通信检查：startEditing/cancelEditing/stopEditing 均正确工作
- [x] 8.5 V2ChatContent 回调签名匹配检查：handleSend 与 onSendMessage 签名适配正确
- [x] 8.6 发送 payload 完整性检查：attachments/knowledgeBaseIds/reasoningEffort/fastMode 已包含；webSearch 缺失；buildFilePartsForAttachments 为占位
- [x] 8.7 回归检查：AgentChatContent 仍使用旧 Inputbar；V2ChatContent 消息列表/会话管理不受影响