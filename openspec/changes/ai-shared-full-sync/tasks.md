# Tasks: AI Shared 全面同步

## Phase 1: Composer 工具运行时系统（P0）

- [ ] T1: 创建 `toolRuntime/types.ts` — 工具运行时类型定义（ComposerToolState, ComposerToolAction, ToolLauncherAction 等）
- [ ] T2: 创建 `toolRuntime/ComposerToolRuntimeProvider.tsx` — 工具状态管理 Provider（useReducer + Context）
- [ ] T3: 创建 `toolRuntime/ComposerToolRuntimeHost.tsx` — 根据 scope 渲染工具运行时组件
- [ ] T4: 创建 `toolRuntime/ComposerToolDerivedStateProvider.tsx` — 派生状态 Provider（文件能力、扩展名、知识库作用域）
- [ ] T5: 创建 `toolRuntime/ComposerToolLauncherController.ts` — 工具启动器注册和调度（register/unregister/dispatch）
- [ ] T6: 创建 `toolRuntime/ComposerTokenReconcile.ts` — 编辑器 token 与工具状态双向同步
- [ ] T7: 创建 `surface/ComposerSurface.tsx` — 统一 Composer 表面组件（toolbarSlot + belowSlot）
- [ ] T8: 创建 `surface/ComposerCore.tsx` — 覆盖层管理和焦点管理

## Phase 2: 工具栏系统 + 内置工具（P0）

- [ ] T9: 创建 `toolbar/ComposerToolbarShortcuts.tsx` — 可固定工具栏快捷方式
- [ ] T10: 创建 `toolbar/ComposerToolMenuControls.tsx` — 溢出菜单组件
- [ ] T11: 创建 `toolbar/ComposerBelowControls.tsx` — 输入框下方控制区域
- [ ] T12: 创建 `toolbar/useComposerToolbarPinnedTools.ts` — 固定工具 ID 持久化 hook
- [ ] T13: 创建 `tools/quickPhrasesTool.tsx` — 快捷短语工具定义
- [ ] T14: 创建 `tools/slashCommandsTool.tsx` — 斜杠命令工具定义
- [ ] T15: 创建 `tools/ComposerToolProvider.tsx` — 工具 Provider 组件

## Phase 3: 输入增强（P1）

- [ ] T16: 创建 `plugins/useInputHistory.ts` — 上下箭头浏览已发送消息
- [ ] T17: 创建 `plugins/useFollowupQueue.ts` + `plugins/QueuedFollowupsDock.tsx` — 流式输出期间消息排队
- [ ] T18: 创建 `plugins/chatDraftCache.ts` — 全局草稿持久化和恢复
- [ ] T19: 创建 `plugins/MessageEditingContext.tsx` — 消息编辑状态管理
- [ ] T20: 创建 `plugins/ComposerSpeedControl.tsx` — 推理力度和快速模式控制
- [ ] T21: 创建 `plugins/useComposerQuoteInsertion.ts` — 从消息引用文本插入
- [ ] T22: 创建 `plugins/useComposerFileCapabilities.ts` — 根据模型检测文件类型支持
- [ ] T23: 创建 `plugins/useComposerKnowledgeBaseScope.ts` — 按 scope 管理知识库选择

## Phase 4: 消息渲染增强（P1-P2）

- [ ] T24: 创建 `components/MessageFrame/MessageFrame.tsx` — 富消息框架（头像+内容+菜单）
- [ ] T25: 创建 `components/MessageTokens/MessageTokens.tsx` — Token 使用详情 hover card
- [ ] T26: 创建 `components/CitationsList/CitationsList.tsx` — 引用/来源展示
- [ ] T27: 创建 `components/MessageGroup/MessageGroup.tsx` — 消息分组显示

## Phase 5: Agent 工具渲染增强（P1-P2）

- [ ] T28: 创建 `AskUserQuestionCard.tsx` + `AgentToolCallCard.tsx` + `AgentToolDisclosure.tsx`
- [ ] T29: 创建 `AgentFileDiffRenderer.tsx` + `ReportArtifacts.tsx`
- [ ] T30: 创建 `WorkflowToolRenderer.tsx` + `StructuredAgentToolRenderer.tsx`
- [ ] T31: 创建 `GenericToolsRenderer.tsx` + `WebSearchToolRenderer.tsx` + `MessageMetaToolRenderer.tsx`
- [ ] T32: 更新 `toolRendererRegistry.ts` 注册全部 10 个新渲染器

## Phase 6: 后端端点 + 集成（P0-P1）

- [ ] T33: 创建 `server/ai/draftCache.ts` — 草稿缓存端点（POST save + GET load + DELETE remove）
- [ ] T34: 创建 `server/ai/inputHistory.ts` — 输入历史端点（GET history）
- [ ] T35: 创建 `server/ai/messageEdit.ts` — 消息编辑端点（POST edit + POST fork）
- [ ] T36: 创建 `server/ai/toolbarConfig.ts` — 工具栏配置端点（POST save + GET load）
- [ ] T37: 创建 `server/ai/quickPhrases.ts` — 快捷短语 CRUD 端点（GET list + POST create）
- [ ] T38: 更新 `nodeServer/consts/router.ts` + `nodeServer/router/index.ts` 注册新路由
- [ ] T39: 更新 `consts/request.ts` 添加新端点 URL 枚举
- [ ] T40: 更新 `Inputbar/Inputbar.tsx` 集成 ComposerSurface + ToolRuntime
- [ ] T41: 端到端集成测试 — 全面验证前后端同步功能

## Phase 7: 前后端协同同步基础设施（P0）

- [ ] T42: 创建 `sync/validation.ts` — 前端统一数据校验框架（Zod schemas + useValidatedSubmit hook）
- [ ] T43: 创建 `sync/useSyncOperation.ts` — 前端统一状态反馈系统（loading/success/error + toast）
- [ ] T44: 创建 `sync/useBidirectionalSync.ts` — 前端实时双向同步 hook（防抖/冲突解决/脏检测）
- [ ] T45: 创建 `sync/types.ts` — 同步协议类型定义（ApiResponse、SyncErrorCode、SyncOperationState）
- [ ] T46: 创建 `server/ai/sync/errorHandler.ts` — 后端统一错误处理器（withErrorHandler + requestId + timing log）
- [ ] T47: 创建 `server/ai/sync/storage.ts` — 后端数据存储抽象层（ISyncStorage + MemorySyncStorage + FileSyncStorage）
- [ ] T48: 创建 `server/ai/sync/transaction.ts` — 后端事务管理器（TransactionManager + TransactionStep + 逆序回滚）
- [ ] T49: 创建 `server/ai/sync/schemas.ts` — 后端 Zod 数据校验 schemas（draft/message/toolbar/quickPhrase）
- [ ] T50: 重构 `server/ai/draftCache.ts` 使用 SyncErrorHandler + Schema 校验 + 事务管理
- [ ] T51: 重构 `server/ai/inputHistory.ts` 使用 SyncErrorHandler + Schema 校验
- [ ] T52: 重构 `server/ai/messageEdit.ts` 使用 SyncErrorHandler + Schema 校验 + 事务回滚
- [ ] T53: 重构 `server/ai/toolbarConfig.ts` 使用 SyncErrorHandler + Schema 校验
- [ ] T54: 重构 `server/ai/quickPhrases.ts` 使用 SyncErrorHandler + Schema 校验 + 冲突检测

## Phase 8: 端到端测试验证（P0）

- [ ] T55: 创建 `sync/__tests__/validation.test.ts` — 前端数据校验单元测试（valid/invalid/edge cases）
- [ ] T56: 创建 `sync/__tests__/useSyncOperation.test.ts` — 状态反馈系统测试（loading/success/error 状态转换）
- [ ] T57: 创建 `sync/__tests__/useBidirectionalSync.test.ts` — 双向同步测试（防抖/冲突解决/脏检测）
- [ ] T58: 创建 `server/ai/sync/__tests__/errorHandler.test.ts` — 后端错误处理测试（正常/异常/超时）
- [ ] T59: 创建 `server/ai/sync/__tests__/storage.test.ts` — 存储抽象层测试（CRUD/TTL/并发）
- [ ] T60: 创建 `server/ai/sync/__tests__/transaction.test.ts` — 事务管理器测试（提交/回滚/多步骤）
- [ ] T61: 创建 `sync/__tests__/syncIntegration.test.ts` — 草稿缓存端到端测试（保存→加载→TTL→并发）
- [ ] T62: 创建 `sync/__tests__/syncIntegration.test.ts` — 输入历史端到端测试（查询→分页→空列表）
- [ ] T63: 创建 `sync/__tests__/syncIntegration.test.ts` — 消息编辑端到端测试（编辑→事务回滚→Fork）
- [ ] T64: 创建 `sync/__tests__/syncIntegration.test.ts` — 工具栏配置端到端测试（保存→加载→校验失败）
- [ ] T65: 创建 `sync/__tests__/syncIntegration.test.ts` — 快捷短语端到端测试（创建→冲突→删除）
- [ ] T66: 创建 `sync/__tests__/syncIntegration.test.ts` — 错误处理端到端测试（网络断开/存储满/校验失败）
- [ ] T67: 创建 `sync/__tests__/syncIntegration.test.ts` — 状态反馈端到端测试（loading/成功toast/失败toast）