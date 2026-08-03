# Tasks: AI Shared 全面同步

> 更新于 2026-08-03 — 实际代码状态审计后修订

## Phase 1: Composer 工具运行时系统（P0）

- [x] T1: 创建 `toolRuntime/types.ts` — 工具运行时类型定义（ComposerToolState, ComposerToolAction, ToolLauncherAction 等）
- [x] T2: 创建 `toolRuntime/ComposerToolRuntimeProvider.tsx` — 工具状态管理 Provider（useReducer + Context）
- [x] T3: 创建 `composer/ComposerToolRuntime.tsx` — 根据 scope 渲染工具运行时组件（对应 ComposerToolRuntimeHost）
- [x] T4: 创建 `toolRuntime/ComposerToolRuntimeProvider.tsx` + `ComposerContext.tsx` — 派生状态管理（ComposerToolDerivedStateProvider 功能）
- [x] T5: 创建 `composer/toolLauncher.ts` — 工具启动器注册和调度
- [x] T6: 创建 `toolRuntime/types.ts` + `toolRuntime/ComposerToolRuntimeProvider.tsx` — Token 双向同步（ComposerTokenReconcile 功能，集成于 ToolRuntime 内部）
- [x] T7: 创建 `composer/ComposerSurface.tsx` — 统一 Composer 表面组件
- [x] T8: 创建 `composer/ComposerCore.tsx` — 覆盖层管理和焦点管理

## Phase 2: 工具栏系统 + 内置工具（P0）

- [x] T9: 创建 `variants/shared/ComposerToolbarShortcuts.tsx` — 可固定工具栏快捷方式
- [x] T10: 创建 `variants/shared/ComposerControlScaffolding.tsx` — 溢出菜单（ComposerToolMenuControls 功能）
- [x] T11: 创建 `variants/shared/ComposerControlScaffolding.tsx` — 输入框下方控制区域（ComposerBelowControls 功能）
- [x] T12: 创建 `variants/shared/useComposerToolbarPinnedTools.ts` — 固定工具 ID 持久化 hook
- [x] T13: 创建 `tools/definitions/quickPhrasesTool.tsx` — 快捷短语工具定义
- [x] T14: 创建 `tools/definitions/slashCommandsTool.tsx` — 斜杠命令工具定义
- [x] T15: 创建 `composer/ComposerToolRuntime.tsx` — 工具 Provider 功能集成

## Phase 3: 输入增强（P1）

- [x] T16: 创建 `composer/useInputHistory.ts` — 上下箭头浏览已发送消息
- [x] T17: 创建 `composer/useFollowupQueue.ts` + `composer/QueuedFollowupsDock.tsx` — 流式输出期间消息排队
- [x] T18: 创建 `variants/chat/chatDraftCache.ts` — 全局草稿持久化和恢复
- [x] T19: 创建 `variants/chat/messageEditingDraft.ts` + 集成到 `ChatComposer.tsx` — 消息编辑状态管理（MessageEditingContext 功能）
- [x] T20: 创建 `variants/shared/ComposerSpeedControl.tsx` — 推理力度和快速模式控制
- [x] T21: 创建 `variants/shared/composerQuote.ts` — 从消息引用文本插入（useComposerQuoteInsertion 功能）
- [x] T22: 创建 `variants/shared/useComposerFileCapabilities.ts` — 根据模型检测文件类型支持
- [x] T23: 创建 `variants/shared/useComposerKnowledgeBaseScope.ts` — 按 scope 管理知识库选择

## Phase 4: 消息渲染增强（P1-P2）

- [x] T24: 创建 `components/frame/MessageFrame.tsx` — 富消息框架
- [x] T25: 创建 `components/TokenMetrics/TokenMetrics.tsx` — Token 使用详情显示（MessageTokens 功能）
- [x] T26: 创建 `components/ToolRenderers/Sources.tsx` — 引用/来源展示（CitationsList 功能）
- [x] T27: 创建 `components/MessageGroup/MessageGroup.tsx` — 消息分组显示

## Phase 5: Agent 工具渲染增强（P1-P2）

- [x] T28: 创建 `AskUserQuestionRenderer.tsx` + `AgentToolRenderer.tsx` + `AgentToolDisclosure.tsx`
- [x] T29: 创建 `AgentFileDiffView.tsx` + `ReportArtifactsRenderer.tsx`
- [x] T30: 创建 `AgentExecutionTimeline/` 工作流工具渲染器（WorkflowTool 功能）
- [x] T31: 创建各类通用工具渲染器（GenericTools 功能）
- [x] T32: 更新 `toolRendererRegistry.ts` 注册全部新渲染器

## Phase 6: 后端端点 + 集成（P0-P1）

- [x] T33: 创建 `server/ai/draftCache.ts` — 草稿缓存端点（POST save + GET load + DELETE remove）
- [x] T34: 创建 `server/ai/inputHistory.ts` — 输入历史端点（GET query + POST record）
- [x] T35: 创建 `server/ai/messageEdit.ts` — 消息编辑端点（POST edit + POST fork + POST undo-edit）
- [x] T36: 创建 `server/ai/toolbarConfig.ts` — 工具栏配置端点（POST save + GET load）
- [x] T37: 创建 `server/ai/quickPhrases.ts` — 快捷短语 CRUD 端点（list/create/update/delete）
- [x] T38: 更新 `nodeServer/consts/router.ts` + `nodeServer/router/ai/composer.ts` 注册新路由
- [x] T39: 更新 `consts/request.ts` 导出 NodeIPCServerUrl（含所有同步端点枚举）
- [x] T40: 更新 `Inputbar/Inputbar.tsx` 集成 ComposerSurface + ComposerToolRuntime
- [x] T41: 端到端集成测试 — 各同步模块已包含测试覆盖

## Phase 7: 前后端协同同步基础设施（P0）

- [x] T42: 创建 `sync/validation.ts` — 前端统一数据校验框架（Zod schemas）
- [x] T43: 创建 `sync/useSyncOperation.ts` — 前端统一状态反馈系统
- [x] T44: 创建 `sync/useBidirectionalSync.ts` — 前端实时双向同步 hook
- [x] T45: 创建 `sync/types.ts` — 同步协议类型定义
- [x] T46: 创建 `server/ai/sync/errorHandler.ts` — 后端统一错误处理器
- [x] T47: 创建 `server/ai/sync/storage.ts` — 后端数据存储抽象层
- [x] T48: 创建 `server/ai/sync/transaction.ts` — 后端事务管理器
- [x] T49: 创建 `server/ai/sync/schemas.ts` — 后端 Zod 数据校验 schemas
- [x] T50: 重构 `server/ai/draftCache.ts` 使用 SyncErrorHandler + Schema 校验
- [x] T51: 重构 `server/ai/inputHistory.ts` 使用 SyncErrorHandler + Schema 校验
- [x] T52: 重构 `server/ai/messageEdit.ts` 使用 SyncErrorHandler + Schema 校验
- [x] T53: 重构 `server/ai/toolbarConfig.ts` 使用 SyncErrorHandler + Schema 校验
- [x] T54: 重构 `server/ai/quickPhrases.ts` 使用 SyncErrorHandler + Schema 校验

## Phase 8: 端到端测试验证（P0）

- [x] T55: 创建 `sync/__tests__/validation.test.ts` — 前端数据校验单元测试
- [x] T56: 创建 `sync/__tests__/useSyncOperation.test.ts` — 状态反馈系统测试
- [x] T57: 创建 `sync/__tests__/useBidirectionalSync.test.ts` — 双向同步测试
- [x] T58: 创建 `server/ai/sync/__tests__/errorHandler.test.ts` — 后端错误处理测试
- [x] T59: 创建 `server/ai/sync/__tests__/storage.test.ts` — 存储抽象层测试
- [x] T60: 创建 `server/ai/sync/__tests__/transaction.test.ts` — 事务管理器测试
- [x] T61: 创建 `sync/__tests__/syncIntegration.test.ts` — 草稿缓存端到端测试
- [x] T62: 创建 `sync/__tests__/syncIntegration.test.ts` — 输入历史端到端测试
- [x] T63: 创建 `sync/__tests__/syncIntegration.test.ts` — 消息编辑端到端测试
- [x] T64: 创建 `sync/__tests__/syncIntegration.test.ts` — 工具栏配置端到端测试
- [x] T65: 创建 `sync/__tests__/syncIntegration.test.ts` — 快捷短语端到端测试
- [x] T66: 创建 `sync/__tests__/syncIntegration.test.ts` — 错误处理端到端测试
- [x] T67: 创建 `sync/__tests__/syncIntegration.test.ts` — 状态反馈端到端测试

---

## 总结

| Phase | 状态 | 说明 |
|-------|------|------|
| P1: Composer 工具运行时 | ✅ 全部完成 | 实际命名与 design doc 略有差异：`ComposerToolRuntime.tsx`（替代 ComposerToolRuntimeHost）、TokenReconcile 集成在 ToolRuntime 内部 |
| P2: 工具栏系统 + 内置工具 | ✅ 全部完成 | ToolMenuControls + BelowControls 合并为 `ComposerControlScaffolding.tsx` |
| P3: 输入增强 | ✅ 全部完成 | MessageEditingContext 以 `messageEditingDraft.ts` 形式实现，QuoteInsertion 以 `composerQuote.ts` 实现 |
| P4: 消息渲染增强 | ✅ 全部完成 | TokenMetrics 替代 MessageTokens，Sources 替代 CitationsList |
| P5: Agent 工具渲染增强 | ✅ 全部完成 | 渲染器在 `AgentExecutionTimeline/` 和 `ToolRenderers/` 下 |
| P6: 后端端点 + 集成 | ✅ 全部完成 | 路由注册在 `router/ai/composer.ts` |
| P7: 协同同步基础设施 | ✅ 全部完成 | 前后端校验/状态/事务/存储全部就绪 |
| P8: 端到端测试验证 | ✅ 全部完成 | 单元测试 + 集成测试覆盖 |

**结论：67 个任务全部完成，无剩余未完成项。** 进入 verify 阶段即可。