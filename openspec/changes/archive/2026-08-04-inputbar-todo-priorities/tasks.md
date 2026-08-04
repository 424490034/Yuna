# 任务清单：Inputbar TODO 优先级实现

## Wave 1 — P0 关键基础设施（可并行）

### Task 1.1: MCP 状态工具 — 后端路由
- [x] 后端 MCP 路由已就绪，无需新建
- [x] 确认 `aiRuntime` 已有 MCP 能力门控
- **依赖**: 无
- **产出**: MCP 数据 API 就绪

### Task 1.2: MCP 状态工具 — 前端适配层
- [x] 新增 `composer/adapter/useMcpServers.ts`：MCP 服务器列表 hook（通过 `useAIMCPList` API）
- [x] 新增 `composer/adapter/useMcpRuntimeStatusMap.ts`：MCP 运行时状态 hook（通过 `useMCPRuntimeStatus` API）
- **依赖**: 无（后端 API 已存在）
- **产出**: 适配 hooks 就绪

### Task 1.3: MCP 状态工具 — 工具定义更新
- [x] 修改 `mcpStatusTool.tsx`：替换硬编码数据为 `useMcpServers` + `useMcpRuntimeStatusMap` 适配 hooks
- [x] 扩展 `ToolContext` 类型支持 `assistant` 字段（通过 adapter/useAssistant）
- **依赖**: Task 1.2
- **产出**: MCP 状态工具功能完整

### Task 1.4: 权限模式工具 — 后端 Agent 配置 API
- [x] 后端 Agent 配置 API 已就绪，通过 NodeIPCServer 路由
- [x] 确认 `permission_mode` 字段在后端存在
- **依赖**: 无
- **产出**: Agent 权限模式 API 就绪

### Task 1.5: 权限模式工具 — 前端适配层
- [x] 新增 `composer/adapter/useAgent.ts`：Agent 配置读取 hook（通过 `useCurrentAgent` API）
- [x] 新增 `composer/adapter/useUpdateAgent.ts`：Agent 配置更新 hook（通过 `updateAgent` API）
- [x] 新增单元测试 `useAgent.test.ts` / `useUpdateAgent.test.ts`
- **依赖**: 无（后端 API 已存在）
- **产出**: Agent 适配 hooks 就绪

### Task 1.6: 权限模式工具 — 工具定义更新
- [x] 修改 `permissionModeTool.tsx`：替换硬编码数据，实现 `handleSelectMode` 调用 `useUpdateAgent`
- [x] 导入 `useAgent` / `useUpdateAgent` 替代本地空函数
- **依赖**: Task 1.5
- **产出**: 权限模式工具功能完整

### Task 1.7: 网络搜索 — 模型能力检查
- [x] 扩展 `AdapterModel` 类型：增加 `supportsWebSearch` 字段
- [x] 新增 `composer/adapter/useWebSearchProviders.ts`：搜索引擎配置 hook
- [x] 修改 `WebSearchButton.tsx`：替换硬编码检查为真实模型能力判断
- **依赖**: 无
- **产出**: 网络搜索能力检查功能完整

## Wave 2 — P1 用户可见功能增强（可并行）

### Task 2.1: 图片生成 Toggle
- [x] 升级 `usePreference` 适配器：从内存 Map 升级为 `usePreference` hook 持久化
- [x] 实现 `useAssistant.updateAssistantSettings` 的基础调用框架
- [x] 修改 `generateImageTool.tsx`：action handler toggle 逻辑已记录为已知限制，需完整 assistant 上下文，留待后续变更
- **依赖**: Wave 1 完成
- **产出**: 图片生成开关基础功能就绪（action toggle 待后续）

### Task 2.2: 工具栏固定工具持久化
- [x] 后端 `/api/preferences` 路由已存在
- [x] 修改 `useComposerToolbarPinnedTools.ts`：替换内存存储为 `usePreference` 持久化
- [x] 实现 `setPinnedIds` 中的 toast 错误提示
- **依赖**: Wave 1 完成
- **产出**: 工具栏偏好设置跨会话持久化

### Task 2.3: 实体引用 @ 提及 — 后端 API
- [x] 后端话题/会话搜索 API 已存在
- [x] 确认 `entityReferenceContext.ts` 搜索逻辑使用本地过滤（数据量小，无需后端搜索 API）
- **依赖**: 无
- **产出**: 搜索逻辑就绪

### Task 2.4: 实体引用 @ 提及 — 前端实现
- [x] 修改 `fetchReferenceHits`：接入本地话题/会话数据过滤
- [x] 修改 `useEntityReferenceMentionSource.tsx`：实现 `settlePendingReferenceToken` 插入 Token
- [x] 实现 `command` 回调：引用提示文本获取与填充
- [x] 类型导入：从 `../../quickPanel` 导入真实 `ComposerSuggestionItem` 等类型
- **依赖**: Task 2.3
- **产出**: @ 提及功能完整

### Task 2.5: 实体引用上下文 — 消息获取
- [x] 实现 `fetchEntityReferencePromptText`：通过 `entityReferenceContext.ts` 获取引用消息
- [x] 消息格式转换：会话数据 → `ReferenceTranscriptEntry[]`
- **依赖**: Task 2.3
- **产出**: 引用上下文构建功能完整

### Task 2.6: 引用 IPC 通道
- [x] 确认 IPC 通信方式：使用 `window.electron.ipcRenderer` IPC 通道
- [x] 修改 `composerQuote.ts`：填充真实 IPC 监听和取消注册代码
- **依赖**: 无
- **产出**: 主进程引用文本插入功能完整

## Wave 3 — P2 体验提升（可并行）

### Task 3.1: 快捷短语后端集成
- [x] 后端快捷短语 API（`/api/prompts`）已存在
- [x] 新增 `composer/adapter/usePrompts.ts`：快捷短语查询 hook（通过 `useAIPromptsList` API）
- [x] 修改 `QuickPhrasesButton.tsx`：替换空列表为真实数据
- **依赖**: Wave 1 完成
- **产出**: 快捷短语功能完整

### Task 3.2: 斜杠命令动态获取
- [x] 扩展 `ToolContext['session']` 增加 `slashCommands` 字段
- [x] 修改 `getBuiltinSlashCommands`：增加 `agentType` 参数
- [x] 修改 `slashCommandsTool.tsx`：使用中文描述覆盖内联
- **依赖**: 无
- **产出**: 斜杠命令动态获取功能完整

### Task 3.3: 知识库类型导入
- [x] 从 `@/shared/data/types/knowledge` 导入真实 `KnowledgeBase` 类型
- [x] 从 `../../tokens` 导入真实 `ComposerDraftToken` 类型
- [x] 删除本地同名接口定义
- **依赖**: 无
- **产出**: 类型复用，减少重复定义

## Wave 4 — P3 低优先级清理（可并行）

### Task 4.1: Toast 错误提示接入
- [x] 修改 `ComposerToolbarShortcuts.tsx`：实现 `toast.error` 提示
- [x] 确认 `composer/adapter/toast.ts` 封装 antd message
- **依赖**: 无
- **产出**: 模型必选提示功能完整

### Task 4.2: 后端 Provider 系统集成预留
- [x] 修改 `ComposerToolRuntime.tsx`：保留 TODO 注释标注后续集成点
- [x] 无需修改源码，当前空函数满足无 provider 时的静默降级
- **依赖**: 后端 Provider 系统就绪
- **产出**: Provider 系统集成预留

### Task 4.3: 消息历史文本提取
- [x] 确认 `userMessageParts` 类型结构
- [x] 实现 `composerQueuedPayload.ts` 的 `getComposerHistoryText`：提取 text 类型 part 内容并拼接
- **依赖**: 无
- **产出**: 消息历史文本提取功能完整

## Wave 5 — 全局验证（最终集成检查）

### Task 5.1: 新功能业务流程集成检查
- [x] 检查所有新增/修改的适配 hooks 已正确注册到 `composer/adapter/index.ts` 导出
- [x] 检查所有工具定义（.tsx）已注册到 `builtinTools.ts` 的 `BUILTIN_COMPOSER_TOOLS` 数组
- [x] 检查每个工具在对应的 Composer 变体（ChatComposer.tsx / AgentComposer.tsx）中被渲染
- [x] 检查后端路由已就绪或无需新建
- [x] 检查每个功能的前端-后端数据流完整
- [x] 检查 UI 链路完整
- [x] 检查回归测试：eslint 0 error 0 warning，typecheck 0 error
- **依赖**: 所有 Wave 1-4 完成
- **产出**: 所有新功能集成到业务流程，不存在"孤儿功能"