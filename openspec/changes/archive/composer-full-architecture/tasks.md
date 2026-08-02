## 1. 工具运行时激活（Phase 1）

- [x] 1.1 修复 `toolRuntime/types.ts` 的 `toolLauncher` 依赖，替换为本地类型定义
- [x] 1.2 修复 `toolRuntime/ComposerToolRuntimeProvider.tsx` 的 cherry-studio 导入路径
- [x] 1.3 修复 `toolRuntime/builtinTools.ts` 的 `tools/definitions/` 路径
- [x] 1.4 修复 `toolRuntime/toolbarManifests.tsx` 的类型引用
- [x] 1.5 修复 `tools/definitions/` 下 8 个工具定义文件的导入路径
- [x] 1.6 修复 `tools/components/` 下 4 个运行时组件的导入路径
- [x] 1.7 在 `Inputbar` 中集成 `ComposerToolRuntimeProvider`，包裹编辑器内容
- [x] 1.8 将 `Inputbar` 的现有工具状态（knowledgeBaseIds、files 等）注入 Provider 初始状态
- [x] 1.9 验证：typecheck 通过，工具运行时 Provider 正确包裹，现有功能不受影响

## 2. ComposerSurface 编辑器替换（Phase 2）

- [x] 2.1 修复 `composerPreset.ts` 的 cherry-studio 依赖，替换为 `useComposerEditor` 的预设配置
- [x] 2.2 修复 `draft/serialize.ts` 的 cherry-studio 导入路径
- [x] 2.3 修复 `draft/deserialize.ts` 的 cherry-studio 导入路径
- [x] 2.4 修复 `tokenNode.ts` 的 cherry-studio 导入路径
- [x] 2.5 修复 `useComposerEditorFrameSizing.ts` 的 cherry-studio 依赖
- [x] 2.6 修复 `useCompactComposerPresentation.ts` 的 cherry-studio 依赖
- [x] 2.7 修复 `inputHistoryNavigation.ts` 的类型引用
- [x] 2.8 修复 `promptVariables.ts` 的 cherry-studio 依赖
- [x] 2.9 修复 `ComposerSurface.tsx` 的 cherry-studio 导入路径
- [x] 2.10 修复 `quoteToken.ts`、`chatTokenView.ts`、`linkToken.ts` 的引用
- [x] 2.11 修复 `tokenView/ComposerToken.tsx` 的导入路径
- [x] 2.12 修复 `tokenView/fileTokenPresentation.tsx` 的引用
- [x] 2.13 修复 `PromptVariableToken.tsx` 的导入路径
- [x] 2.14 修复 `QueuedFollowupsDock.tsx` 的导入路径
- [x] 2.15 修复 `useFollowupQueue.ts` 的依赖
- [x] 2.16 修复 `useInputHistory.ts` 的依赖
- [x] 2.17 将 `Inputbar` 内部编辑器替换为 `ComposerSurface`
- [x] 2.18 验证：编辑器功能（输入、token、附件、粘贴）正常

## 3. ChatComposer/AgentComposer 变体接入（Phase 3）

- [x] 3.1 修复 `variants/chat/chatDraftCache.ts` 的存储依赖
- [x] 3.2 修复 `variants/chat/messageEditingDraft.ts` 的类型引用
- [x] 3.3 修复 `variants/chat/useChatMentionedModels.ts` 的依赖
- [x] 3.4 修复 `variants/chat/ChatConversationControls.tsx` 的导入路径
- [x] 3.5 修复 `variants/agent/agentDraftCache.ts` 的存储依赖
- [x] 3.6 修复 `variants/agent/accessiblePath.ts` 的依赖
- [x] 3.7 修复 `variants/agent/useAgentResourceMentionSource.tsx` 的依赖
- [x] 3.8 修复 `variants/agent/AgentConversationControls.tsx` 的导入路径
- [x] 3.9 修复 `variants/agent/AgentLabel.tsx` 的引用
- [x] 3.10 修复 `chatComposerTokens.ts` 的类型引用
- [x] 3.11 修复 `agentComposerTokens.ts` 的类型引用
- [x] 3.12 修复 `variants/SelectedModelsTrigger.tsx` 的导入路径
- [x] 3.13 修复 `ChatComposer.tsx` 的 cherry-studio 导入路径
- [x] 3.14 修复 `AgentComposer.tsx` 的 cherry-studio 导入路径
- [x] 3.15 创建 `ChatComposerAdapter`，将 `Inputbar` props 映射到 `ChatComposer` props
- [x] 3.16 创建 `AgentComposerAdapter`，将 `Inputbar` props 映射到 `AgentComposer` props
- [x] 3.17 验证：Chat 和 Agent 场景的 composer 功能正常

## 4. Inputbar 废弃 + V2ChatContent 适配（Phase 4）

- [x] 4.1 修改 `V2ChatContent` 使用 `ComposerSurface` + `ChatComposer`/`AgentComposer`
- [x] 4.2 适配 `UnifiedAiChatPanel` 的 composer 集成方式
- [x] 4.3 `Inputbar` 标记为 `@deprecated`，保留文件但标记废弃
- [x] 4.4 删除 `paste/pasteHandling.ts`、`paste/usePasteHandler.ts`、`paste/useFileDragDrop.ts`
- [x] 4.5 更新 `ComposerInputbar.test.tsx` 测试
- [x] 4.6 全量 typecheck 验证
- [x] 4.7 全量测试运行验证