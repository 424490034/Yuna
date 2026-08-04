## ADDED Requirements

### Requirement: 适配层提供模型列表
系统 SHALL 提供 `useModels` hook，将 yuan-platform 的 `useModelsCatalog` 返回的模型目录转换为 ChatComposer 期望的 `Model[]` 格式。

#### Scenario: 成功获取模型列表
- **WHEN** ChatComposer 调用 `useModels()` 
- **THEN** 返回的 `models` 数组包含从 `useModelsCatalog` 转换的所有模型
- **THEN** 每个模型包含 `id`、`name`、`providerId`、`supportsVision` 字段

#### Scenario: 模型列表为空
- **WHEN** `useModelsCatalog` 返回空列表
- **THEN** `useModels` 返回 `{ models: [] }`

### Requirement: 适配层提供 Provider 列表
系统 SHALL 提供 `useProviders` hook，将 yuan-platform 的 `useProviderList` 返回的 Provider 列表转换为 ChatComposer 期望的格式。

#### Scenario: 成功获取 Provider 列表
- **WHEN** ChatComposer 调用 `useProviders()`
- **THEN** 返回的 `providers` 数组包含从 `useProviderList` 转换的所有 Provider

### Requirement: 适配层提供知识库列表
系统 SHALL 提供 `useKnowledgeBases` hook，将 yuan-platform 的 `useAIKnowledgeList` 返回的知识库列表转换为 ChatComposer 期望的格式，其中 `id` 从 `number` 转换为 `string`。

#### Scenario: 成功获取知识库列表
- **WHEN** ChatComposer 调用 `useKnowledgeBases()`
- **THEN** 返回的 `bases` 数组包含转换后的知识库
- **THEN** 每个知识库的 `id` 为 `string` 类型

### Requirement: 适配层提供缓存读写
系统 SHALL 提供 `useCache` hook，将 yuan-platform 的 `useElectronStoreValue` 包装为 ChatComposer 期望的 `[T | undefined, (value: T) => void]` 接口，支持字符串 key。

#### Scenario: 读取缓存值
- **WHEN** ChatComposer 调用 `useCache('chat.web_search.searching')`
- **THEN** 返回当前存储的值或 `undefined`

#### Scenario: 写入缓存值
- **WHEN** ChatComposer 调用 `setValue(true)`
- **THEN** 底层存储更新为 `true`

### Requirement: 适配层提供偏好设置
系统 SHALL 提供 `usePreference` hook，读取 ChatComposer 使用的偏好设置（发送快捷键、拼写检查、字体大小、窄模式、工具栏固定工具等）。

#### Scenario: 读取偏好设置
- **WHEN** ChatComposer 调用 `usePreference('chat.input.send_message_shortcut')`
- **THEN** 返回当前偏好值或 `undefined`

### Requirement: 适配层提供消息提示
系统 SHALL 提供模块级 `toast` 对象，支持 `error` 和 `warning` 方法，使用 antd 的 `message` 静态方法，不依赖 React hook。

#### Scenario: 显示错误提示
- **WHEN** ChatComposer 调用 `toast.error('操作失败')`
- **THEN** 屏幕显示错误提示消息

### Requirement: 适配层提供事件发射器
系统 SHALL 提供 `EventEmitter` 对象，支持 `emit` 和 `on` 方法，底层使用 `window.dispatchEvent` / `window.addEventListener`。

#### Scenario: 发射事件
- **WHEN** ChatComposer 调用 `EventEmitter.emit('focus-chat-composer', payload)`
- **THEN** 注册的监听器收到 `payload`

#### Scenario: 注册事件监听
- **WHEN** ChatComposer 调用 `EventEmitter.on('locate-message', handler)`
- **THEN** 返回取消注册函数
- **THEN** 调用取消注册函数后监听器不再收到事件

### Requirement: 适配层提供快捷键命令
系统 SHALL 提供 `useCommandHandler` hook，将 ChatComposer 的命令名映射到 yuan-platform 的快捷键系统。

#### Scenario: 注册快捷键命令
- **WHEN** ChatComposer 调用 `useCommandHandler('topic.create', handler)`
- **THEN** 命令触发时执行 `handler`

### Requirement: 适配层提供话题流状态
系统 SHALL 提供 `useTopicStreamStatus` hook，将 `useChatStore.sending` 包装为 ChatComposer 期望的 `{ isPending, isFulfilled, markSeen }` 接口。

#### Scenario: 正在流式输出
- **WHEN** `useChatStore.sending` 为 `true`
- **THEN** `isPending` 为 `true`，`isFulfilled` 为 `false`

#### Scenario: 流式输出完成
- **WHEN** `useChatStore.sending` 从 `true` 变为 `false`
- **AND** `markSeen` 已被调用
- **THEN** `isFulfilled` 为 `true`

### Requirement: 适配层提供审批等待状态
系统 SHALL 提供 `useTopicAwaitingApproval` hook，返回是否有待处理的工具审批请求。

#### Scenario: 有待审批请求
- **WHEN** `useAiChat.pendingApprovals` 长度大于 0
- **THEN** `useTopicAwaitingApproval()` 返回 `true`

### Requirement: 适配层提供话题变更
系统 SHALL 提供 `useTopicMutations` hook，支持更新话题的 `assistantId` 等属性。

#### Scenario: 更新话题
- **WHEN** ChatComposer 调用 `updateTopic(topicId, { assistantId: 'new-agent' })`
- **THEN** 话题的 `assistantId` 变更为新值

### Requirement: 适配层提供模型工具函数
系统 SHALL 提供 `modelUtils` 工具函数，包含 `canModelUseAssistantWebSearch`、`isGPT5SeriesReasoningModel`、`isOpenAIWebSearchModel`、`resolveReasoningEffortForModel`、`canEditAssistantMessageParts`、`getKnowledgeBaseIdsFromParts`、`withKnowledgeScopePart`。

#### Scenario: 判断模型是否支持联网搜索
- **WHEN** 模型 `providerId` 为 `'openai'`
- **THEN** `canModelUseAssistantWebSearch(model)` 返回 `true`

### Requirement: 适配层提供文件工具函数
系统 SHALL 提供 `fileUtils` 工具函数，包含 `buildFilePartsForAttachments`、`withComposerFilePartMeta`、`createComposerUserMessageParts`、`trimComposerDraftBoundaryBlankLines`。

#### Scenario: 从附件构建消息 parts
- **WHEN** 传入附件列表
- **THEN** `buildFilePartsForAttachments` 返回 `CherryMessagePart[]` 数组

### Requirement: 适配层提供助手上下文
系统 SHALL 提供 `useAssistant` hook，将 yuan-platform 的 `useFeatureAgentConfig` 和模型目录组合为 ChatComposer 期望的 `AssistantContext`。

#### Scenario: 获取助手上下文
- **WHEN** ChatComposer 调用 `useAssistant(assistantId)`
- **THEN** 返回 `{ assistant, isLoading, model, isModelPending, isModelMissing, setModel, updateAssistantSettings }`

#### Scenario: 切换模型
- **WHEN** ChatComposer 调用 `setModel(nextModel)`
- **THEN** 调用 `useFeatureAgentConfig.updateConfig` 更新 `modelId`

#### Scenario: 更新助手设置
- **WHEN** ChatComposer 调用 `updateAssistantSettings({ enableWebSearch: true })`
- **THEN** 调用 `useFeatureAgentConfig.updateConfig` 更新设置