# components/ai/shared 死代码分析报告

> 分析日期：2026-08-06
> 分析范围：`src/renderer/src/components/ai/shared` 目录下"定义了但从未被消费"的功能
> 分析方法：全库 import 索引扫描 + 逐符号引用核查 + 后台 explore agent 深挖（citations/frame/actions、sync、composer、hooks/类型/杂项四组并行）

## 结论速览

| 处置 | 范围 | 理由 |
|---|---|---|
| **删除** | sync 目录（除 useAgentSessionSync 链）、citations/、frame/、actions/、`useComposerEditor`+`preset.ts`、`ClaudePermissionModeSelector`、`PromptVariableToken`、`useFileOcr`、`ChatOverridesContext.tsx`、`shared.tsx` 5 组件、`Messages/types.ts` 8 类型 | 有完整活跃替代 / 从未接线 |
| **保留** | `useAgentSessionSync`+`useSyncOperation`+`useRetry`、`ReferenceComposerToken`、`Sources.tsx`、`ocrImageToText.ts`、结构承载类型 | 有活跃数据源/消费者 |
| **可升级为完整实现** | `CitationsPanel`/`CitationTooltip`（文本内标注+悬停）、快捷短语 CRUD（后端已有端点，缺前端 UI） | 用户确认产品需要后接线 |
| **取消 export（非删文件）** | `INPUTBAR_DRAFT_CACHE_KEY`/`INPUT_HISTORY_LIMIT`/`V2ChatOverridesContext`/`AgentSkill`/`MarkdownLink`/`quoteToken` 3 导出 | 文件活跃仅导出死 |

---

## ⚠️ 误报修正说明

基于正则的孤儿扫描存在**大规模误报**（漏检路径 import 与 JSX 直接引用）。以下符号**实际活跃**，从死代码清单移除：

- `promptVariables.ts` 全部（ComposerSurface 活跃使用 5 个函数）、`tokenNode.tsx`、`composerTokenMarkers.ts`、`heights.ts`、`useInputHistory`、`toolRuntime` 注册表、`chatDraftCache` 的 read/write 函数
- `AgentExecutionTimeline` 全部子组件（被聚合组件消费）、`Sources`、`MessageProcessGroup`、`MessageOutline`、`ToolBlockGroup`、`CompactionAnchorBlock`、`MessageAnchorLine`、`MessageGroup`、`MessageListLoading`、`MessageNavigation`、`FlowViewPanel`、`BlockErrorFallback`、`HorizontalScrollContainer`、`KnowledgeReferenceDisplay`
- `Messages/context/EditingContext.tsx`（XMessageList 用 `EditingProvider` 包裹）、`useAiChat` 的类型（结构承载）、`branchWithoutIds`（useV2ChatOverrides 用）、`shareSettledPartReferences`（内部用+有测试）、`ocrImageToText`（useAiChat:405 用）

---

## 一、sync 目录（31 文件死模块 + 19 测试）

**功能**：预构建的**云端同步基础设施**——草稿/输入历史/消息编辑/快捷短语/工具栏配置/浏览器九类数据/通知设置/定时任务/双向同步/离线队列/冲突解决/加密/校验，配套完整 nodeServer 后端端点（`server/ai/*` + `server/ai/sync/*`，已注册于 `router/ai/composer.ts:88-168`）。

**为什么没用**：`sync/Readmd.md` 自我承认——"当前产品阶段不需要远程同步，所有数据走 localStorage 本地缓存"。产品决策走**本地优先**，云端同步从未接线。

**活跃替代**（均比 sync 更简单且已激活）：

| sync 功能 | 活跃替代 | 完整度 |
|---|---|---|
| 草稿同步 | `chatDraftCache`/`agentDraftCache`（localStorage） | ✅ 单机完整 |
| 输入历史 | `useInputHistory`（localStorage） | ✅ 单机完整 |
| 消息编辑 | `messageEditingDraft`（本地） | ✅ 完整 |
| 快捷短语 | `adapter/usePrompts`→`AIQuickPhraseList` | ⚠️ **仅 list**，create/update/delete 无前端调用方 |
| 工具栏配置 | `useComposerToolbarPinnedTools`+`usePreference` | ✅ 完整 |
| 浏览器数据 ×9 | Edge feature（`apis/edge/*`+`features/edge/*`，用独立 `Edge*` 端点） | ✅ 更丰富 |
| 定时任务 | `apis/aiRuntime/scheduledTask.ts` | ✅ 完整 |
| codeCli / prompt | `apis/aiRuntime/codeCli.ts` / `prompt.ts` | ✅ 完整（**同一后端端点**） |
| 通知设置/文件上传历史/搜索历史 | **无替代** | ❌ 纯废弃 |

**结论**：删除除 `useAgentSessionSync`（AgentChatContent 活跃消费）+ 其依赖 `useSyncOperation`/`useRetry` 外的**全部 31 文件**。`useAgentSessionSync` 是 agent 会话状态机（预热/发送/关闭），非云同步，保留。后端端点是否保留取决于是否要支持快捷短语 CRUD 管理 UI。

**删除涉及文件清单**：
- `apiClient.ts`、`encryption.ts`、`index.ts`、`SyncConflictResolver.tsx`、`syncEventBus.ts`、`SyncStatusIndicator.tsx`、`types.ts`、`validation.ts`、`Readmd.md`
- `useBidirectionalSync`/`useCodeCliSync`/`useDraftSync`/`useFileUploadHistorySync`/`useInputHistorySync`/`useMessageEditSync`/`useNotificationSettingsSync`/`useOfflineQueue`/`usePromptSync`/`useQuickPhraseSync`/`useScheduledTaskSync`/`useSyncOrchestrator`/`useToolbarConfigSync`/`useWebBrowser*Sync`（9个）等 20+ hook
- `__tests__/` 下 19 个测试文件（测试死代码，一并删除）

---

## 二、citations/ 目录（引用来源面板 + 悬停提示）

**功能**：`CitationsPanel`（480px 侧边 Drawer，按消息分组+搜索过滤引用来源）、`CitationTooltip`（文本内 `[n]` 上标 + 悬停 tooltip）、`citationNormalizer`（规范化+去重）。

**为什么没用**：Phase 3 重构标注（`Messages/index.ts:44-58`），写完从未接线。同批 ErrorDiagnosis/ContextUsageSummary 已激活，唯独 citations 未激活。

**活跃替代**：`BubbleContent.tsx:280-281` → **`Sources.tsx`（活跃）** 内联渲染引用列表（序号/标题/摘要/空过滤）；知识库引用走 `KnowledgeReferenceDisplay`。main 进程有独立数据管线（`gateway/converters/citationNormalizer.ts:166-179` → `data-citation` part → BubbleContent）。

**完整度评估**：Sources 覆盖"引用列表"核心，但**缺失**：①分组 Drawer ②搜索过滤 ③对话/知识库类型标签 ④**CitationTooltip 的文本内 `[n]` 标注+悬停在活跃路径完全无等价物**（当前引用无锚点标记，只有气泡底部列表）。

**结论**：**删除或按需升级**。若产品只要"看到引用来源"→ Sources 已够，删；若要"侧边栏/悬停提示"体验 → 属于**可升级为完整实现**（当前无任何接线点）。

---

## 三、frame/ + actions/ 目录（MessageFrame 统一消息框架 + ActionRegistry）

**功能**：`MessageFrame`（Slot 模式消息容器）+ `MessageHeader`（头像/用户名/模型名/时间戳）+ `MessageMenuBar`（ActionRegistry 驱动的操作栏，chat/session 双 scope）；`ActionRegistry` 泛型 Action 注册中心。

**为什么没用**：`MessageItemRenderer.tsx:84` 的 `useMessageFrame` 开关**默认 false 且全库无调用方传 true**（XMessageList.tsx:265-283 未传该 prop）。这是 Phase 2 引入的"过渡开关"，**从未被打开**——说明 MessageFrame 路线被放弃，XBubble 路线胜出。ActionRegistry 仅被 frame 消费 → 连带死。

**活跃替代（XBubble 路径，功能超集）**：
- `XBubbleHeader`（模型名+Token 用量）替代 MessageHeader
- `XBubbleFooter`（copy/export/regenerate/pause/edit/delete/extraActions/SiblingNavigator）替代 MessageMenuBar，**多出 pause、自定义操作、分支导航**
- XBubbleFooter 唯一缺失：头像+用户名（产品可能不需要）

**结论**：**删除**。XBubble 是完整激活替代。删除时需同步清理 `MessageItemRenderer` 的 useMessageFrame 分支、`XMessageList.mocks.ts:99-101` 的 jest.mock、`Messages/index.ts:10-58` 的 barrel 导出（保留 ErrorDiagnosis/ContextUsageSummary）。

---

## 四、composer 模块真死代码

| 文件 | 功能 | 活跃替代 | 结论 |
|---|---|---|---|
| `useComposerEditor.ts` + `preset.ts` | 编辑器创建 hook+preset | `useComposerEditorFrameSizing` + `composerPreset.ts`（活跃） | 删除（preset 仅被死 hook 消费） |
| `ClaudePermissionModeSelector.tsx` | 5 模式权限选择 Radio | `tools/definitions/permissionModeTool.tsx`（4 模式 quick-panel 子菜单，updateAgent 持久化） | 删除 |
| `PromptVariableToken.tsx` | 独立提示变量 token 组件 | tokenView 的 `PromptVariableComposerToken` + promptVariables 逻辑 | 删除 |
| `linkToken.ts` 的 `createComposerLinkToken` | link token 创建 | 无生产者（link 类型 token 从不产生） | 删除（`parseComposerLink`/`ComposerLink` 仅被死 LinkComposerToken 用） |
| `tokenView/ComposerToken.tsx` 的 `LinkComposerToken`/`FolderComposerToken` | token 渲染 | 无对应 token 生产者 | 删除 |
| `ReferenceComposerToken` | reference token 渲染 | `insertEntityReference`（活跃）产生 reference token，但编辑器内走 `ComposerTokenNode`，dock 走 ComposerToken | ⚠️ 保留（有活跃数据源） |
| `quoteToken.ts` 的 `formatQuoteTooltipContent`/`normalizeQuoteTokenPromptText`/`formatQuoteTokenPromptText` | quote 工具提示 | 内部死导出（`getQuoteTooltipContent` 活跃） | 删除 3 个死导出 |
| `quickPanel/bridge.ts` 4 导出 | 快捷面板触发上下文 | 活跃 suggestionExtension 自算上下文 | 删除 |
| `entityReferenceSource` 的 `clearEntityReferenceCache`/`onPendingReferenceChange` | 引用缓存 | 无监听者 | 删除 |
| `builtinTools` 的 `getTool` | 按 key 查工具 | `getAllTools`/`getToolsForScope` 活跃 | 删除 |
| `INPUTBAR_DRAFT_CACHE_KEY`/`INPUT_HISTORY_LIMIT` | 常量导出 | 仅文件内部用 | 取消 export（文件活跃） |
| `COMPOSER_PROMPT_VARIABLE_EDIT_EVENT` | 编辑事件 | **无任何 addEventListener**（fire-and-forget） | 删除机制（保留 dispatch 调用） |

---

## 五、hooks/类型/杂项真死代码

| 文件 | 功能 | 替代 | 结论 |
|---|---|---|---|
| `useFileOcr.ts` | OCR hook 薄封装 | `useAiChat` 直接调 `ocrImagesToText`（活跃） | 删除（`ocrImageToText.ts` 保留） |
| `context/ChatOverridesContext.tsx` | useChatOverrides | `context/V2ChatContext.ts` 的 `useV2Chat`（活跃） | 删除整文件 |
| `context/V2ChatContext.ts` 的 `V2ChatOverridesContext` | 私有 context 导出 | 仅 useV2Chat 内部用 | 取消 export（文件活跃） |
| `Messages/shared.tsx` 的 `TimeLabel`/`ModelBadge`/`CodeLanguage`/`CitationsContainer`/`LoadMoreContainer` | 5 个展示组件 | XMessageList 用其他渲染 | 删除 |
| `Messages/types.ts` 8 类型（`MessageProps`/`PartsRendererProps`/`MainTextBlockProps` 等） | 旧类型定义 | XMessageList.types 等 | 删除 |
| `Messages/Markdown/Link.tsx` 的 `MarkdownLink` re-export | 别名 | `Link` 组件本身活跃 | 取消 re-export |
| `adapter/useAgentSkills.ts` 的 `AgentSkill` 接口 | 接口 | hook 活跃但接口无外部消费 | 取消 export |
| `types/parts.ts` 的 `YuanTools` 等 | 类型 | **结构承载**（YuanDataPartTypes 映射用） | ⚠️ 保留（删除会破坏类型系统） |
| `useAiChat` 的 `AiChatTokenUsage`/`AiChatApiFn`/`UseAiChatParams` | 类型 | hook 活跃（11 callers） | ⚠️ 保留（结构必需） |
| `SessionResourceList.tsx` | 会话资源列表 | `ConversationsResourceList` 用 `ResourceListFrame` 但自身零消费 | 删除 |

---

## 六、保留原因说明

- **`useAgentSessionSync` + `useSyncOperation` + `useRetry`**：`AgentChatContent.tsx` 活跃消费（prewarm/beginTurn/sendMessage/closeSession 生命周期 + 状态机 + 重试），是 sync 目录唯一存活链
- **`ReferenceComposerToken`**：`insertEntityReference`（活跃）产生 reference 类型 token，编辑器内走 `ComposerTokenNode`，dock 走 ComposerToken 分发
- **`Sources.tsx`**：`BubbleContent.tsx:280-281` 活跃渲染引用列表，是 citations 的活跃替代
- **`ocrImageToText.ts`**：`useAiChat.ts:405` 活跃调用（图片附件 OCR）
- **结构承载类型**（`types/parts.ts` 的 part data 接口、`useAiChat` 的类型）：被 `YuanDataPartTypes`/`AiChatMessage` 类型映射引用，删除会破坏类型系统

---

## 七、注意事项

- `ChatComposerProps`/`ChatConversationControlsSnapshot` 等类型导出**看似无直接 import**，但被 V2ChatContent 等通过 JSX 推断/`Pick` 使用，属公开 API 表面，**不应删除**
- 删除 frame 时需同步：`MessageItemRenderer` 的 useMessageFrame 分支、`XMessageList.mocks.ts:99-101` 的 jest.mock、`Messages/index.ts:10-58` 的 barrel 导出
- 删除 citations 时需同步清理 `Messages/index.ts:44-67` 的 barrel 导出（Phase 3 标注段）
- sync 目录删除前确认后端 `router/ai/composer.ts` 中对应端点是否一并移除（涉及 `server/ai/*` 与 `server/ai/sync/*`）
- 涉及多处复用组件的删除（如 `Messages/types.ts` 类型可能被其他模块引用）需先确认引用方

## 八、建议执行顺序

1. **第一批**：sync 目录（31 文件 + 19 测试）→ 验证 tsc/jest
2. **第二批**：citations/ + frame/ + actions/（含 barrel 与分支清理）→ 验证 tsc/jest
3. **第三批**：composer 死代码（useComposerEditor/preset/ClaudePermissionModeSelector/PromptVariableToken/bridge 等）→ 验证 tsc/jest
4. **第四批**：hooks/类型/杂项（useFileOcr/ChatOverridesContext/shared.tsx 5 组件/Messages/types.ts 8 类型等）→ 验证 tsc/jest
5. **取消 export 项**：随各批次顺带处理
